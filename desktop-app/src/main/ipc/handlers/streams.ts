import { ipcMain } from "electron";
import { z } from "zod";
import { IPC } from "@shared/ipc-channels";
import {
  DealerDirectoryRefreshEnvelopeSchema,
  LlmStreamEnvelopeSchema,
  LlmStreamRequestSchema,
  ModelDownloadEnvelopeSchema,
  OllamaPullEnvelopeSchema,
  StreamCancelSchema,
  type DealerDirectoryChunk,
  type LlmStreamChunk,
  type ModelDownloadChunk,
  type OllamaPullChunk,
} from "@shared/ipc-schema";
import { withAiFeature } from "../../services/ai/ai-log.service";
import { refreshDealerDirectory } from "../../services/search/dealer-directory.service";
import { explainStream } from "../../services/ai/llm-agents.service";
import { portfolioChatStream } from "../../services/ai/llm.service";
import {
  installModel,
  ModelDownloadUnavailableError,
} from "../../services/imagery/model.service";
import {
  OllamaUnreachableError,
  pullOllamaModel,
} from "../../services/ai/ollama.service";
import { isTrustedSender } from "../handle";

/**
 * Streams that do not run over invoke but over a send/receive pattern: the
 * renderer sends `<channel>` with a stream id, the main process answers on
 * `<channel>:<streamId>`, and a cancel channel aborts it. Every listener
 * checks the sender and validates its envelope first.
 */
export function registerStreamHandlers(): void {
  registerLlmStreaming();
  registerModelDownload();
  registerOllamaPull();
  registerDealerDirectoryRefresh();
}

/**
 * Overture dealer directory download — same send/receive pattern as
 * `model:download`: `dealerDirectory:refresh` starts, progress/result come
 * over `dealerDirectory:refresh:<streamId>`, `…:cancel` aborts it.
 */
function registerDealerDirectoryRefresh(): void {
  const active = new Map<string, AbortController>();

  ipcMain.on(IPC.dealerDirectoryRefresh, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = DealerDirectoryRefreshEnvelopeSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId } = parsed.data;
    const channel = `${IPC.dealerDirectoryRefresh}:${streamId}`;
    const controller = new AbortController();
    active.set(streamId, controller);

    const send = (chunk: DealerDirectoryChunk): void => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, chunk);
    };

    refreshDealerDirectory(
      (progress) => send({ type: "progress", ...progress }),
      controller.signal,
    )
      .then((status) => send({ type: "done", status }))
      .catch((err: unknown) =>
        send({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        }),
      )
      .finally(() => {
        active.delete(streamId);
      });
  });

  ipcMain.on(IPC.dealerDirectoryRefreshCancel, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = StreamCancelSchema.safeParse(raw);
    if (!parsed.success) return;
    active.get(parsed.data.streamId)?.abort();
    active.delete(parsed.data.streamId);
  });
}

/**
 * Local model install — same send/receive pattern as `model:download`:
 * `ollama:pull` starts, progress/result come over `ollama:pull:<streamId>`,
 * `ollama:pull:cancel` aborts it. The model reference is validated against
 * the `hf.co/<owner>/<repo>:<quant>` pattern before anything is sent.
 */
function registerOllamaPull(): void {
  const active = new Map<string, AbortController>();

  ipcMain.on(IPC.ollamaPull, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = OllamaPullEnvelopeSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId, model } = parsed.data;
    const channel = `${IPC.ollamaPull}:${streamId}`;
    const controller = new AbortController();
    active.set(streamId, controller);

    const send = (chunk: OllamaPullChunk): void => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, chunk);
    };

    pullOllamaModel(model, send, controller.signal)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        send({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
          code: err instanceof OllamaUnreachableError ? "unreachable" : "error",
        });
      })
      .finally(() => {
        active.delete(streamId);
      });
  });

  ipcMain.on(IPC.ollamaPullCancel, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = StreamCancelSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId } = parsed.data;
    active.get(streamId)?.abort();
    active.delete(streamId);
  });
}

/**
 * Streaming LLM does NOT run over invoke, but over a send/receive pattern:
 * the renderer sends `llm:stream` with `{ streamId, req }`; the main process streams
 * chunks back over `llm:stream:<streamId>` and finishes with `done`/`error`.
 * `llm:stream:cancel` aborts a running stream via AbortController.
 */
function registerLlmStreaming(): void {
  const active = new Map<string, AbortController>();

  ipcMain.on(IPC.llmStream, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsedEnvelope = LlmStreamEnvelopeSchema.safeParse(raw);
    if (!parsedEnvelope.success) {
      // A request the schema refuses (too long, say) still gets an answer:
      // without one the window waited on a spinner that never ended.
      const streamId = (raw as { streamId?: unknown } | null)?.streamId;
      if (typeof streamId === "string" && /^[\w-]{1,64}$/.test(streamId)) {
        event.sender.send(`${IPC.llmStream}:${streamId}`, {
          type: "error",
          message:
            "The request could not be sent: it is too long or incomplete.",
        } satisfies LlmStreamChunk);
      }
      return;
    }
    const { streamId, req: parsed } = parsedEnvelope.data;
    const channel = `${IPC.llmStream}:${streamId}`;
    const controller = new AbortController();
    active.set(streamId, controller);

    const send = (chunk: LlmStreamChunk): void => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, chunk);
    };

    void withAiFeature(`${IPC.llmStream}:${parsed.kind}`, () =>
      runStream(parsed, controller.signal, send),
    )
      .catch((err: unknown) => {
        send({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => {
        active.delete(streamId);
      });
  });

  ipcMain.on(`${IPC.llmStream}:cancel`, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = StreamCancelSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId } = parsed.data;
    active.get(streamId)?.abort();
    active.delete(streamId);
  });
}

/** Executes a stream request and pushes chunks via `send`. */
async function runStream(
  req: z.infer<typeof LlmStreamRequestSchema>,
  signal: AbortSignal,
  send: (chunk: LlmStreamChunk) => void,
): Promise<void> {
  // Once per answer: the window only shows that the model is reasoning.
  let thinking = false;
  const onThinking = (): void => {
    if (thinking) return;
    thinking = true;
    send({ type: "thinking" });
  };
  const stream =
    req.kind === "chat"
      ? portfolioChatStream(
          req.messages,
          req.sessionContext,
          signal,
          req.toolResults,
          onThinking,
        )
      : explainStream(req.topic, req.facts, signal, req.siteId, onThinking);
  // Read by hand: the stream's return value names the model that answered.
  for (;;) {
    const step = await stream.next();
    if (step.done) {
      const model = step.value?.model;
      send({ type: "done", ...(model ? { model } : {}) });
      return;
    }
    send({ type: "token", token: step.value });
  }
}

/**
 * Model download for the installation wizard — same send/receive pattern
 * as `llm:stream`: `model:download` starts, progress/result come over
 * `model:download:<streamId>`, `model:download:cancel` aborts it.
 */
function registerModelDownload(): void {
  const active = new Map<string, AbortController>();

  ipcMain.on(IPC.modelDownload, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = ModelDownloadEnvelopeSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId, model } = parsed.data;
    const channel = `${IPC.modelDownload}:${streamId}`;
    const controller = new AbortController();
    active.set(streamId, controller);

    const send = (chunk: ModelDownloadChunk): void => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, chunk);
    };

    installModel(
      model,
      (receivedBytes, totalBytes) =>
        send({ type: "progress", receivedBytes, totalBytes }),
      controller.signal,
    )
      .then(() => send({ type: "done" }))
      .catch((err: unknown) => {
        if (err instanceof ModelDownloadUnavailableError) {
          send({ type: "unavailable" });
        } else {
          send({
            type: "error",
            message: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .finally(() => {
        active.delete(streamId);
      });
  });

  ipcMain.on(`${IPC.modelDownload}:cancel`, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = StreamCancelSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId } = parsed.data;
    active.get(streamId)?.abort();
    active.delete(streamId);
  });
}
