import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

/**
 * The four send/receive streams (chat and explanations, vehicle model,
 * local AI model, dealer directory) through their registration: a stand-in
 * `ipcMain` collects the listeners, the services behind them are faked.
 */

type Listener = (event: unknown, raw: unknown) => void;

const electron = vi.hoisted(() => ({
  listeners: new Map<string, (event: unknown, raw: unknown) => void>(),
  mainWindow: { id: 1 },
}));

vi.mock("electron", () => ({
  app: { isPackaged: true, getPath: () => "unused", on: () => undefined },
  BrowserWindow: {
    fromWebContents: (sender: { window?: unknown }) => sender.window ?? null,
  },
  ipcMain: {
    on: (channel: string, fn: Listener) => electron.listeners.set(channel, fn),
    handle: () => undefined,
  },
  session: { defaultSession: {} },
  safeStorage: { isEncryptionAvailable: () => false },
  net: {},
  nativeImage: {},
  utilityProcess: {},
  shell: {},
  dialog: {},
}));

vi.mock("../../services/search/dealer-directory.service", () => ({
  refreshDealerDirectory: vi.fn(),
}));
vi.mock("../../services/ai/llm-agents.service", () => ({
  explainStream: vi.fn(),
}));
vi.mock("../../services/ai/llm.service", () => ({
  portfolioChatStream: vi.fn(),
}));
vi.mock("../../services/imagery/model.service", () => ({
  installModel: vi.fn(),
  ModelDownloadUnavailableError: class extends Error {},
}));
vi.mock("../../services/ai/ollama.service", () => ({
  pullOllamaModel: vi.fn(),
  OllamaUnreachableError: class extends Error {},
}));

import { IPC } from "@shared/ipc-channels";
import { APP_ENTRY_URL } from "../../app-protocol";
import { currentAiFeature } from "../../services/ai/ai-log.service";
import { explainStream } from "../../services/ai/llm-agents.service";
import { portfolioChatStream } from "../../services/ai/llm.service";
import {
  OllamaUnreachableError,
  pullOllamaModel,
} from "../../services/ai/ollama.service";
import {
  installModel,
  ModelDownloadUnavailableError,
} from "../../services/imagery/model.service";
import { refreshDealerDirectory } from "../../services/search/dealer-directory.service";
import { setMainWindowProvider } from "../handle";
import { registerStreamHandlers } from "./streams";

const STREAM = "6f1f6f0e-0d6b-4a54-9a11-0c2f6a5d1b01";
const OTHER_STREAM = "6f1f6f0e-0d6b-4a54-9a11-0c2f6a5d1b02";

interface AppWindow {
  event: unknown;
  sent: Array<{ channel: string; chunk: unknown }>;
  destroyed: { value: boolean };
  chunks: () => unknown[];
}

/** A window as the listeners see it, with what main sent to it. */
function appWindow(url = APP_ENTRY_URL): AppWindow {
  const sent: Array<{ channel: string; chunk: unknown }> = [];
  const destroyed = { value: false };
  const frame = { url };
  const sender = {
    window: electron.mainWindow,
    mainFrame: frame,
    isDestroyed: () => destroyed.value,
    send: (channel: string, chunk: unknown) => sent.push({ channel, chunk }),
  };
  return {
    event: { sender, senderFrame: frame },
    sent,
    destroyed,
    chunks: () => sent.map((s) => s.chunk),
  };
}

function emit(channel: string, event: unknown, raw: unknown): void {
  const listener = electron.listeners.get(channel);
  if (!listener) throw new Error(`No listener for ${channel}`);
  listener(event, raw);
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

/** A promise settled from the test. */
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const chat = {
  streamId: STREAM,
  req: {
    kind: "chat",
    messages: [{ role: "user", content: "Welche Standorte sind offen?" }],
    sessionContext: "3 locations",
    toolResults: "lookup: none",
  },
};

beforeAll(() => {
  setMainWindowProvider(() => electron.mainWindow as never);
  registerStreamHandlers();
});

beforeEach(() => {
  vi.mocked(portfolioChatStream).mockReset();
  vi.mocked(explainStream).mockReset();
  vi.mocked(installModel).mockReset();
  vi.mocked(pullOllamaModel).mockReset();
  vi.mocked(refreshDealerDirectory).mockReset();
});

afterEach(() => vi.restoreAllMocks());

describe("the chat and explanation stream", () => {
  it("sends the tokens in order and ends with the model that answered", async () => {
    let feature = "";
    vi.mocked(portfolioChatStream).mockImplementation(async function* () {
      feature = currentAiFeature();
      yield "Zwei ";
      yield "Standorte.";
      return { model: "made-up-model" };
    });
    const window = appWindow();
    emit(IPC.llmStream, window.event, chat);
    await vi.waitFor(() => expect(window.sent).toHaveLength(3));

    expect(window.sent.every((s) => s.channel === `llm:stream:${STREAM}`)).toBe(
      true,
    );
    expect(window.chunks()).toEqual([
      { type: "token", token: "Zwei " },
      { type: "token", token: "Standorte." },
      { type: "done", model: "made-up-model" },
    ]);
    expect(vi.mocked(portfolioChatStream).mock.calls[0]?.slice(0, 2)).toEqual([
      chat.req.messages,
      "3 locations",
    ]);
    expect(vi.mocked(portfolioChatStream).mock.calls[0]?.[3]).toBe(
      "lookup: none",
    );
    // The record book files the request under the stream's kind.
    expect(feature).toBe("llm:stream:chat");
  });

  it("reports that the model is reasoning once, however often it says so", async () => {
    vi.mocked(explainStream).mockImplementation(
      async function* (_topic, _facts, _signal, _siteId, onThinking) {
        onThinking?.();
        onThinking?.();
        yield "Fertig.";
        return { model: "" };
      },
    );
    const window = appWindow();
    emit(IPC.llmStream, window.event, {
      streamId: STREAM,
      req: {
        kind: "explain",
        topic: "changes",
        facts: "EAL +3 %",
        siteId: "site-1",
      },
    });
    await vi.waitFor(() =>
      expect(window.chunks()).toEqual([
        { type: "thinking" },
        { type: "token", token: "Fertig." },
        // The provider named no model.
        { type: "done" },
      ]),
    );
    expect(vi.mocked(explainStream).mock.calls[0]?.slice(0, 2)).toEqual([
      "changes",
      "EAL +3 %",
    ]);
    expect(vi.mocked(explainStream).mock.calls[0]?.[3]).toBe("site-1");
  });

  it("answers with the error when the provider fails", async () => {
    vi.mocked(portfolioChatStream).mockImplementation(async function* () {
      yield "Zwei";
      throw new Error("provider gone");
    });
    const window = appWindow();
    emit(IPC.llmStream, window.event, chat);
    await vi.waitFor(() =>
      expect(window.chunks()).toEqual([
        { type: "token", token: "Zwei" },
        { type: "error", message: "provider gone" },
      ]),
    );
  });

  it("answers a request the schema refuses, so the window stops waiting", () => {
    const window = appWindow();
    emit(IPC.llmStream, window.event, {
      streamId: STREAM,
      req: { kind: "explain", topic: "changes", facts: "" },
    });
    expect(window.sent).toEqual([
      {
        channel: `llm:stream:${STREAM}`,
        chunk: {
          type: "error",
          message:
            "The request could not be sent: it is too long or incomplete.",
        },
      },
    ]);
    expect(explainStream).not.toHaveBeenCalled();
  });

  it("stays silent when a refused request names no usable stream", () => {
    const window = appWindow();
    emit(IPC.llmStream, window.event, null);
    emit(IPC.llmStream, window.event, { streamId: 7 });
    emit(IPC.llmStream, window.event, { streamId: "../settings", req: {} });
    expect(window.sent).toEqual([]);
  });

  it("aborts only the stream the cancel names", async () => {
    const signals: AbortSignal[] = [];
    vi.mocked(portfolioChatStream).mockImplementation(
      async function* (_messages, _context, signal) {
        if (signal) signals.push(signal);
        await new Promise<void>((resolve) =>
          signal?.addEventListener("abort", () => resolve()),
        );
        yield* [];
        throw new Error("stopped by the user");
      },
    );
    const window = appWindow();
    emit(IPC.llmStream, window.event, chat);
    emit(IPC.llmStream, window.event, { ...chat, streamId: OTHER_STREAM });
    await vi.waitFor(() => expect(signals).toHaveLength(2));

    emit("llm:stream:cancel", window.event, { streamId: "not-a-uuid" });
    expect(signals.map((s) => s.aborted)).toEqual([false, false]);
    emit("llm:stream:cancel", window.event, { streamId: STREAM });
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    await vi.waitFor(() =>
      expect(window.sent).toEqual([
        {
          channel: `llm:stream:${STREAM}`,
          chunk: { type: "error", message: "stopped by the user" },
        },
      ]),
    );
    emit("llm:stream:cancel", window.event, { streamId: OTHER_STREAM });
    await vi.waitFor(() => expect(window.sent).toHaveLength(2));
  });

  it("sends nothing to a window that was closed meanwhile", async () => {
    const gate = deferred<void>();
    let finished = false;
    vi.mocked(portfolioChatStream).mockImplementation(async function* () {
      await gate.promise;
      yield "zu spät";
      finished = true;
      return { model: "" };
    });
    const window = appWindow();
    emit(IPC.llmStream, window.event, chat);
    window.destroyed.value = true;
    gate.resolve();
    await vi.waitFor(() => expect(finished).toBe(true));
    expect(window.sent).toEqual([]);
  });
});

describe("the vehicle model download", () => {
  it("reports progress, then the end", async () => {
    vi.mocked(installModel).mockImplementation(async (_model, onProgress) => {
      onProgress(10, 100);
      onProgress(100, null);
    });
    const window = appWindow();
    emit(IPC.modelDownload, window.event, { streamId: STREAM });
    await vi.waitFor(() =>
      expect(window.sent).toEqual([
        {
          channel: `model:download:${STREAM}`,
          chunk: { type: "progress", receivedBytes: 10, totalBytes: 100 },
        },
        {
          channel: `model:download:${STREAM}`,
          chunk: { type: "progress", receivedBytes: 100, totalBytes: null },
        },
        { channel: `model:download:${STREAM}`, chunk: { type: "done" } },
      ]),
    );
    // Without a choice, the recommended model is installed.
    expect(vi.mocked(installModel).mock.calls[0]?.[0]).toBe("recommended");
  });

  it("tells a missing download source from a failed download", async () => {
    const window = appWindow();
    vi.mocked(installModel).mockRejectedValueOnce(
      new ModelDownloadUnavailableError(),
    );
    emit(IPC.modelDownload, window.event, { streamId: STREAM });
    await vi.waitFor(() =>
      expect(window.chunks()).toEqual([{ type: "unavailable" }]),
    );
    vi.mocked(installModel).mockRejectedValueOnce(new Error("disk full"));
    emit(IPC.modelDownload, window.event, { streamId: STREAM });
    await vi.waitFor(() =>
      expect(window.chunks()[1]).toEqual({
        type: "error",
        message: "disk full",
      }),
    );
    vi.mocked(installModel).mockRejectedValueOnce("plain text");
    emit(IPC.modelDownload, window.event, { streamId: STREAM });
    await vi.waitFor(() =>
      expect(window.chunks()[2]).toEqual({
        type: "error",
        message: "plain text",
      }),
    );
  });

  it("is aborted by its cancel", async () => {
    const gate = deferred<void>();
    vi.mocked(installModel).mockReturnValue(gate.promise);
    const window = appWindow();
    emit(IPC.modelDownload, window.event, { streamId: STREAM });
    const signal = vi.mocked(installModel).mock.calls[0]?.[2];
    emit("model:download:cancel", window.event, {});
    expect(signal?.aborted).toBe(false);
    emit("model:download:cancel", window.event, { streamId: STREAM });
    expect(signal?.aborted).toBe(true);
    gate.reject(new Error("aborted"));
    await vi.waitFor(() => expect(window.sent).toHaveLength(1));
  });
});

describe("the local AI model download", () => {
  const MODEL = "hf.co/example-owner/example-model-GGUF:Q4_K_M";

  it("passes the service's own progress and end on", async () => {
    vi.mocked(pullOllamaModel).mockImplementation(async (model, send) => {
      send({
        type: "progress",
        status: "pulling",
        completedBytes: 5,
        totalBytes: 10,
      });
      send({ type: "done", model });
    });
    const window = appWindow();
    emit(IPC.ollamaPull, window.event, { streamId: STREAM, model: MODEL });
    await vi.waitFor(() => expect(window.sent).toHaveLength(2));
    expect(window.sent[1]).toEqual({
      channel: `ollama:pull:${STREAM}`,
      chunk: { type: "done", model: MODEL },
    });
  });

  it("refuses a model reference outside the allowed list", () => {
    const window = appWindow();
    emit(IPC.ollamaPull, window.event, {
      streamId: STREAM,
      model: "https://example.com/model.gguf",
    });
    expect(pullOllamaModel).not.toHaveBeenCalled();
    expect(window.sent).toEqual([]);
  });

  it("says when no local server answers, apart from other errors", async () => {
    const window = appWindow();
    vi.mocked(pullOllamaModel).mockRejectedValueOnce(
      new OllamaUnreachableError("nothing listens"),
    );
    emit(IPC.ollamaPull, window.event, { streamId: STREAM, model: MODEL });
    await vi.waitFor(() =>
      expect(window.chunks()).toEqual([
        { type: "error", message: "nothing listens", code: "unreachable" },
      ]),
    );
    vi.mocked(pullOllamaModel).mockRejectedValueOnce(new Error("no space"));
    emit(IPC.ollamaPull, window.event, { streamId: STREAM, model: MODEL });
    await vi.waitFor(() =>
      expect(window.chunks()[1]).toEqual({
        type: "error",
        message: "no space",
        code: "error",
      }),
    );
  });

  it("does not report a download the user cancelled as an error", async () => {
    const gate = deferred<void>();
    vi.mocked(pullOllamaModel).mockReturnValue(gate.promise);
    const window = appWindow();
    emit(IPC.ollamaPull, window.event, { streamId: STREAM, model: MODEL });
    emit(IPC.ollamaPullCancel, window.event, { streamId: 1 });
    const signal = vi.mocked(pullOllamaModel).mock.calls[0]?.[2];
    expect(signal?.aborted).toBe(false);
    emit(IPC.ollamaPullCancel, window.event, { streamId: STREAM });
    expect(signal?.aborted).toBe(true);
    gate.reject(new Error("aborted"));
    await gate.promise.catch(() => undefined);
    await Promise.resolve();
    expect(window.sent).toEqual([]);
  });
});

describe("the dealer directory refresh", () => {
  const status = {
    release: "2026-12-17.0",
    retrievedAt: "2026-12-20T08:00:00.000Z",
    count: 1200,
  };

  it("reports progress and the new status", async () => {
    vi.mocked(refreshDealerDirectory).mockImplementation(async (onProgress) => {
      onProgress({
        phase: "read",
        doneRowGroups: 1,
        totalRowGroups: 4,
        found: 30,
      });
      return status;
    });
    const window = appWindow();
    emit(IPC.dealerDirectoryRefresh, window.event, { streamId: STREAM });
    await vi.waitFor(() =>
      expect(window.sent).toEqual([
        {
          channel: `${IPC.dealerDirectoryRefresh}:${STREAM}`,
          chunk: {
            type: "progress",
            phase: "read",
            doneRowGroups: 1,
            totalRowGroups: 4,
            found: 30,
          },
        },
        {
          channel: `${IPC.dealerDirectoryRefresh}:${STREAM}`,
          chunk: { type: "done", status },
        },
      ]),
    );
  });

  it("is aborted by its cancel and answers with the reason", async () => {
    const gate = deferred<never>();
    vi.mocked(refreshDealerDirectory).mockReturnValue(gate.promise);
    const window = appWindow();
    emit(IPC.dealerDirectoryRefresh, window.event, { streamId: STREAM });
    const signal = vi.mocked(refreshDealerDirectory).mock.calls[0]?.[1];
    emit(IPC.dealerDirectoryRefreshCancel, window.event, undefined);
    expect(signal?.aborted).toBe(false);
    emit(IPC.dealerDirectoryRefreshCancel, window.event, { streamId: STREAM });
    expect(signal?.aborted).toBe(true);
    gate.reject(new Error("stopped"));
    await vi.waitFor(() =>
      expect(window.chunks()).toEqual([{ type: "error", message: "stopped" }]),
    );
  });
});

describe("untrusted or malformed messages", () => {
  const starts = [
    [IPC.llmStream, chat, portfolioChatStream],
    [IPC.modelDownload, { streamId: STREAM }, installModel],
    [
      IPC.ollamaPull,
      { streamId: STREAM, model: "hf.co/example-owner/model:Q4_K_M" },
      pullOllamaModel,
    ],
    [IPC.dealerDirectoryRefresh, { streamId: STREAM }, refreshDealerDirectory],
  ] as const;

  it.each(starts)(
    "%s ignores a page that is not the app",
    (channel, payload, service) => {
      const stranger = appWindow("https://example.com/");
      emit(channel, stranger.event, payload);
      expect(service).not.toHaveBeenCalled();
      expect(stranger.sent).toEqual([]);
    },
  );

  it.each(starts.slice(1))(
    "%s ignores a payload without a valid stream id",
    (channel, _payload, service) => {
      const window = appWindow();
      emit(channel, window.event, { streamId: "1; drop" });
      expect(service).not.toHaveBeenCalled();
      expect(window.sent).toEqual([]);
    },
  );

  it("does not let a foreign page cancel a running download", async () => {
    const downloads = [
      [IPC.modelDownload, "model:download:cancel", installModel, 2],
      [IPC.ollamaPull, IPC.ollamaPullCancel, pullOllamaModel, 2],
      [
        IPC.dealerDirectoryRefresh,
        IPC.dealerDirectoryRefreshCancel,
        refreshDealerDirectory,
        1,
      ],
    ] as const;
    const stranger = appWindow("https://example.com/");
    for (const [channel, cancel, service, signalAt] of downloads) {
      const gate = deferred<never>();
      vi.mocked(service as typeof installModel).mockReturnValue(gate.promise);
      const window = appWindow();
      emit(channel, window.event, {
        streamId: STREAM,
        ...(channel === IPC.ollamaPull
          ? { model: "hf.co/example-owner/model:Q4_K_M" }
          : {}),
      });
      const signal = (
        vi.mocked(service as typeof installModel).mock
          .calls[0] as readonly unknown[]
      )[signalAt] as AbortSignal;
      emit(cancel, stranger.event, { streamId: STREAM });
      expect(signal.aborted).toBe(false);
      gate.reject(new Error("end"));
      await vi.waitFor(() => expect(window.sent).toHaveLength(1));
    }
  });

  it("does not let a foreign page cancel a running answer", async () => {
    const gate = deferred<void>();
    let signal: AbortSignal | undefined;
    vi.mocked(portfolioChatStream).mockImplementation(
      async function* (_messages, _context, given) {
        signal = given;
        await gate.promise;
        yield "ok";
        return { model: "" };
      },
    );
    const window = appWindow();
    emit(IPC.llmStream, window.event, chat);
    emit("llm:stream:cancel", appWindow("https://example.com/").event, {
      streamId: STREAM,
    });
    expect(signal?.aborted).toBe(false);
    gate.resolve();
    await vi.waitFor(() => expect(window.sent).toHaveLength(2));
  });
});
