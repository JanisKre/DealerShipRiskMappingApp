import { z } from "zod";

/**
 * AI record book ("KI-Protokollbuch"): one entry per request the app sent to
 * an AI provider, kept locally so the user can show what was asked, what
 * came back and which model answered. Written by the main process only;
 * nothing here is sent anywhere, and the diagnostics report leaves it out.
 */

/**
 * Retention: entries kept unless the user sets another limit. Model
 * governance needs a longer history than a few days of use, so the default
 * is generous; each entry is at most two clipped texts of 20 000 characters.
 *
 * Calls of other agents through the gateway are counted on their own, with
 * the same limit: how often they call is not in the user's hand, and they
 * must never push out the record of what the app itself sent.
 */
export const AI_LOG_DEFAULT_MAX_ENTRIES = 5_000;
/** Bounds of the entry limit the user can set. */
export const AI_LOG_MIN_ENTRIES = 100;
export const AI_LOG_MAX_ENTRIES_LIMIT = 100_000;
/** Bounds of the age limit (days); unset means no age limit. */
export const AI_LOG_MAX_DAYS_LIMIT = 3_650;

/** How long the record book keeps entries (Settings → AI → AI record book). */
export const AiLogRetentionSchema = z.object({
  /** Newest entries kept, gateway calls counted apart; pruned on insert. */
  maxEntries: z
    .number()
    .int()
    .min(AI_LOG_MIN_ENTRIES)
    .max(AI_LOG_MAX_ENTRIES_LIMIT)
    .optional(),
  /** Entries older than this many days are pruned; unset: no age limit. */
  maxDays: z.number().int().min(1).max(AI_LOG_MAX_DAYS_LIMIT).optional(),
});
export type AiLogRetention = z.infer<typeof AiLogRetentionSchema>;

/** The retention in force: the user's setting over the defaults. */
export function effectiveAiLogRetention(retention?: AiLogRetention): {
  maxEntries: number;
  maxDays: number | null;
} {
  return {
    maxEntries: retention?.maxEntries ?? AI_LOG_DEFAULT_MAX_ENTRIES,
    maxDays: retention?.maxDays ?? null,
  };
}
/** Stored characters of the request and of the answer per entry. */
export const AI_LOG_TEXT_MAX_CHARS = 20_000;
/** Entries per page in the settings list. */
export const AI_LOG_PAGE_SIZE = 50;

export const AiLogStatusSchema = z.enum(["ok", "error", "aborted"]);
export type AiLogStatus = z.infer<typeof AiLogStatusSchema>;

/**
 * What an entry records: a request to an AI model, or a tool call. The
 * provider tells the two kinds of tool call apart: one another agent made
 * through the local agent gateway, or one the app sent to a connected MCP
 * server.
 */
export const AiLogKindSchema = z.enum(["model", "tool"]);
export type AiLogKind = z.infer<typeof AiLogKindSchema>;
/** `provider` of a call that came in through the agent gateway. */
export const GATEWAY_LOG_PROVIDER = "agent-gateway";
/** `provider` of a call that went to an MCP server the user connected. */
export const MCP_SERVER_LOG_PROVIDER = "mcp-server";

const TokenCount = z.number().int().nonnegative();

export const AiLogEntrySchema = z.object({
  id: z.number().int().nonnegative(),
  kind: AiLogKindSchema,
  /** ISO timestamp of the request. */
  at: z.string(),
  /** What asked: the IPC channel or gateway route, e.g. `llm:reviewPlan`. */
  feature: z.string().max(80),
  provider: z.string().max(40),
  model: z.string().max(200),
  /** Host the request went to (no path, no credentials). */
  endpointHost: z.string().max(255),
  /** True when the endpoint is on this computer. */
  local: z.boolean(),
  status: AiLogStatusSchema,
  durationMs: z.number().nonnegative(),
  /** Full sizes; the stored texts may be cut at AI_LOG_TEXT_MAX_CHARS. */
  requestChars: z.number().int().nonnegative(),
  responseChars: z.number().int().nonnegative(),
  /** Images attached to the request (aerial imagery for the site check). */
  imageCount: z.number().int().nonnegative(),
  error: z.string().max(500).optional(),
  /**
   * The model id the provider reports in its answer (e.g. a dated snapshot
   * behind an alias); absent when the provider reports none. For a gateway
   * tool call: the calling client as it names itself.
   */
  resolvedModel: z.string().max(200).optional(),
  /** Tokens as the provider reports them; absent when it reports none. */
  inputTokens: TokenCount.optional(),
  outputTokens: TokenCount.optional(),
  /** Input tokens the provider read from its prompt cache. */
  cachedInputTokens: TokenCount.optional(),
  /** Prompt template and its version, e.g. `reviewPlan@1`. */
  promptId: z.string().max(120).optional(),
  /** SHA-256 (first 16 hex digits) of the system prompt as sent. */
  promptHash: z.string().max(64).optional(),
  /** The location the request concerns, when it concerns one. */
  siteId: z.string().max(200).optional(),
  /** The run it belongs to (shared/agent-runs.ts). */
  runId: z.string().max(80).optional(),
});
export type AiLogEntry = z.infer<typeof AiLogEntrySchema>;

/** One entry with the stored request and answer text. */
export const AiLogDetailSchema = AiLogEntrySchema.extend({
  request: z.string(),
  response: z.string(),
});
export type AiLogDetail = z.infer<typeof AiLogDetailSchema>;

export const AiLogPageSchema = z.object({
  entries: z.array(AiLogEntrySchema),
  total: z.number().int().nonnegative(),
});
export type AiLogPage = z.infer<typeof AiLogPageSchema>;

/** Cuts a text for storage and marks the cut, so a reader sees it is partial. */
export function clipForLog(
  text: string,
  max: number = AI_LOG_TEXT_MAX_CHARS,
): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… [${text.length - max} more characters not stored]`;
}

/**
 * The request as stored text: role-prefixed messages. Images are never
 * stored, only counted.
 */
export function requestForLog(
  messages: ReadonlyArray<{ role: string; content: string }>,
  imageCount = 0,
): string {
  const text = messages
    .map((m) => `[${m.role}]\n${m.content}`)
    .join("\n\n")
    .concat(imageCount > 0 ? `\n\n[${imageCount} image(s) attached]` : "");
  return clipForLog(text);
}

/** Host of an endpoint URL for the log; "unknown" when it does not parse. */
export function endpointHostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host.slice(0, 255);
  } catch {
    return "unknown";
  }
}
