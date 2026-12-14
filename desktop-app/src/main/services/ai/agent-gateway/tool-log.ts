/**
 * What the agent gateway files in the AI record book per tool call: the
 * tool, a short summary of its arguments, who called, how much it passed
 * on and how long it took. Pure helpers; the recorder itself is injected
 * (gateway.service.ts wires it to `recordToolCall`), so the routes stay
 * testable without a database.
 */

export interface GatewayToolCall {
  route: "gateway:mcp" | "gateway:a2a";
  tool: string;
  argsSummary: string;
  /** The calling client as it names itself; absent when it names none. */
  caller?: string;
  /** Characters of the result passed back (its JSON). */
  resultChars: number;
  startedAt: number;
  /** Text of a tool error; absent when the call succeeded. */
  error?: string;
}

export type ToolCallRecorder = (call: GatewayToolCall) => void;

/** Longest arguments summary stored per call. */
export const ARGS_SUMMARY_MAX_CHARS = 300;

/** A value that reads as an id, enum value or date; anything else is text. */
const ID_LIKE = /^[\w.:@/+-]{1,80}$/;

function summarizeValue(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (typeof value === "string") {
    // Free text (a question, a name with spaces) is counted, never stored.
    return ID_LIKE.test(value)
      ? JSON.stringify(value)
      : `<text, ${value.length} chars>`;
  }
  if (Array.isArray(value)) {
    const shown = value.slice(0, 5).map(summarizeValue).join(", ");
    return value.length > 5
      ? `[${shown}, … ${value.length} items]`
      : `[${shown}]`;
  }
  if (typeof value === "object") return "{…}";
  return `<${typeof value}>`;
}

/**
 * The arguments as `key=value` pairs: ids, enum values, numbers and flags
 * as given; free text only as its length; nested objects elided.
 */
export function summarizeToolArgs(args: unknown): string {
  if (args == null) return "{}";
  if (typeof args !== "object" || Array.isArray(args))
    return summarizeValue(args).slice(0, ARGS_SUMMARY_MAX_CHARS);
  const parts = Object.entries(args as Record<string, unknown>).map(
    ([key, value]) =>
      `${ID_LIKE.test(key) ? key : "<key>"}=${summarizeValue(value)}`,
  );
  const text = `{${parts.join(", ")}}`;
  return text.length > ARGS_SUMMARY_MAX_CHARS
    ? `${text.slice(0, ARGS_SUMMARY_MAX_CHARS - 1)}…`
    : text;
}

/** Strips control characters and caps a self-reported client name. */
function cleanName(text: string): string {
  const printable = [...text]
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 0x20 || code === 0x7f ? " " : ch;
    })
    .join("");
  return printable.trim().slice(0, 120);
}

/**
 * The caller as it names itself: MCP `clientInfo` (name and version) when
 * the request carries it in `_meta`, else the HTTP User-Agent. Both are the
 * client's own claim, not an identity check (the token is that).
 */
export function callerOf(
  clientInfo: unknown,
  userAgent: string | undefined,
): string | undefined {
  if (clientInfo && typeof clientInfo === "object") {
    const { name, version } = clientInfo as Record<string, unknown>;
    if (typeof name === "string" && name.trim()) {
      const label =
        typeof version === "string" && version.trim()
          ? `${name} ${version}`
          : name;
      return cleanName(label) || undefined;
    }
  }
  return userAgent ? cleanName(userAgent) || undefined : undefined;
}

/** Size of a result as passed on (its JSON). */
export function resultChars(result: unknown): number {
  try {
    return JSON.stringify(result)?.length ?? 0;
  } catch {
    return 0;
  }
}
