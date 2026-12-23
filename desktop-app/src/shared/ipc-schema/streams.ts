import { z } from "zod";
import { INSTALLABLE_MODEL_IDS } from "../model-catalog";
import { CHAT_TOOL_RESULTS_MAX_CHARS } from "../chat-tools";
import { isLocalDecisionModel } from "../decision-engines";
import { OLLAMA_HF_MODEL_PATTERN } from "../llm-config";
import { ChatMessageSchema } from "../types";
import { DealerDirectoryStatusSchema } from "./places";

/**
 * Streaming payloads (channel `llm:stream`, NOT via invoke).
 * The renderer starts a stream with one of these payloads; the main process
 * sends chunks back (see LlmStreamChunkSchema).
 */
/** Upper bound for the portfolio context a stream request may carry. */
export const LLM_CONTEXT_MAX_CHARS = 60_000;
/** Facts of one explanation request (a few dozen lines). */
export const LLM_EXPLAIN_MAX_CHARS = 12_000;

export const llmStreamRequest = {
  chat: z.object({
    kind: z.literal("chat"),
    messages: z.array(ChatMessageSchema).max(20),
    sessionContext: z.string().max(LLM_CONTEXT_MAX_CHARS).optional(),
    /** Results of the lookups the app ran for this question (optional AI planner). */
    toolResults: z.string().max(CHAT_TOOL_RESULTS_MAX_CHARS).optional(),
  }),
  /**
   * Optional AI explanation of facts the app computed (comparison, change
   * report, dealer questionnaire). The main process picks the prompt by
   * topic; the facts are fenced as data.
   */
  explain: z.object({
    kind: z.literal("explain"),
    topic: z.enum([
      "comparison",
      "changes",
      "questionnaire",
      "challenge",
      "eventNotice",
    ]),
    facts: z.string().min(1).max(LLM_EXPLAIN_MAX_CHARS),
    /** The location the explanation is about, for the AI record book. */
    siteId: z.string().max(200).optional(),
  }),
} as const;

export const LlmStreamRequestSchema = z.discriminatedUnion("kind", [
  llmStreamRequest.chat,
  llmStreamRequest.explain,
]);
export type LlmStreamRequest = z.infer<typeof LlmStreamRequestSchema>;

/** Validated envelopes for the send/receive streaming IPC channels. */
const StreamIdSchema = z.string().uuid();
export const LlmStreamEnvelopeSchema = z.object({
  streamId: StreamIdSchema,
  req: LlmStreamRequestSchema,
});
export const StreamCancelSchema = z.object({ streamId: StreamIdSchema });
export const ModelDownloadEnvelopeSchema = z.object({
  streamId: StreamIdSchema,
  /** Which model of the wizard's list to install. */
  model: z.enum(INSTALLABLE_MODEL_IDS).default("recommended"),
});
export const OllamaPullEnvelopeSchema = z.object({
  streamId: StreamIdSchema,
  // A Hugging Face GGUF, or one of the listed open decision models.
  model: z
    .string()
    .max(300)
    .refine(
      (m) => OLLAMA_HF_MODEL_PATTERN.test(m) || isLocalDecisionModel(m),
      "Not a model that can be installed",
    ),
});

/** A single chunk that the main process sends over the stream response channel. */
export const LlmStreamChunkSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("token"), token: z.string() }),
  // The model reasons before it answers; its reasoning is not sent along.
  z.object({ type: z.literal("thinking") }),
  // `model`: the model id the provider reported for the answer, if any.
  z.object({ type: z.literal("done"), model: z.string().max(200).optional() }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type LlmStreamChunk = z.infer<typeof LlmStreamChunkSchema>;

/**
 * Chunks of the model download (channel `model:download`, same send/receive
 * pattern as `llm:stream`). `unavailable` = no download source configured
 * -> the renderer shows the manual installation instructions instead.
 */
export const DealerDirectoryRefreshEnvelopeSchema = z.object({
  streamId: StreamIdSchema,
});

/** Chunks of `dealerDirectory:refresh` (same pattern as `model:download`). */
export const DealerDirectoryChunkSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("progress"),
    phase: z.enum(["discover", "read"]),
    doneRowGroups: z.number().int().nonnegative(),
    totalRowGroups: z.number().int().nonnegative(),
    found: z.number().int().nonnegative(),
  }),
  z.object({ type: z.literal("done"), status: DealerDirectoryStatusSchema }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type DealerDirectoryChunk = z.infer<typeof DealerDirectoryChunkSchema>;

export const ModelDownloadChunkSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("progress"),
    receivedBytes: z.number().nonnegative(),
    totalBytes: z.number().nonnegative().nullable(),
  }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({ type: z.literal("unavailable") }),
]);
export type ModelDownloadChunk = z.infer<typeof ModelDownloadChunkSchema>;

/**
 * Chunks of an Ollama model pull (channel `ollama:pull`, same send/receive
 * pattern as `model:download`). `status` is Ollama's own progress label.
 */
export const OllamaPullChunkSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("progress"),
    status: z.string(),
    completedBytes: z.number().nonnegative().nullable(),
    totalBytes: z.number().nonnegative().nullable(),
  }),
  z.object({ type: z.literal("done"), model: z.string() }),
  z.object({
    type: z.literal("error"),
    message: z.string(),
    /** `unreachable` = no Ollama listening → the renderer shows install hints. */
    code: z.enum(["unreachable", "error"]),
  }),
]);
export type OllamaPullChunk = z.infer<typeof OllamaPullChunkSchema>;
