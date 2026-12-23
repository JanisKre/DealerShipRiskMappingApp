import { z } from "zod";
import { isLoopbackUrl } from "./llm-config";
import { stripInvisible } from "./prompt-fence";

/**
 * External MCP servers the user connects (Streamable HTTP only; the app
 * starts no local programs). The app lists a server's tools and, when the
 * user asks in the chat, may call a tool only if the server marks it
 * read-only and the user allowed it: the read-only mark is the server's own
 * claim, the allowance is the user's. The allowance covers the tool as the
 * user saw it; a tool whose description or inputs changed since needs a new
 * one. Results are untrusted data, fenced like every other lookup.
 */

export const MCP_CLIENT_MAX_SERVERS = 8;
export const MCP_CLIENT_MAX_TOOLS = 50;
/** Characters of one tool result passed on. */
export const MCP_CLIENT_RESULT_MAX_CHARS = 8_000;
/** Names a remote tool may have. */
export const MCP_TOOL_NAME_PATTERN = /^[\w.\-/]{1,128}$/;

/**
 * Where the user's allowance of a tool stands:
 *  - `none`: never allowed (or withdrawn),
 *  - `unconfirmed`: allowed by name in a version that did not remember what
 *    the tool looked like, so nobody can say it is still the same one,
 *  - `changed`: description or inputs differ from what was allowed,
 *  - `allowed`: unchanged since the user allowed it.
 */
export type ToolApproval = "none" | "unconfirmed" | "changed" | "allowed";

export function toolApproval(
  server: Pick<McpServerConfig, "allowedTools" | "toolDigests">,
  tool: Pick<McpRemoteTool, "name" | "digest">,
): ToolApproval {
  if (!(server.allowedTools ?? []).includes(tool.name)) return "none";
  const approved = server.toolDigests?.[tool.name];
  if (typeof approved !== "string") return "unconfirmed";
  return approved === tool.digest ? "allowed" : "changed";
}

/** Whether the chat may call this tool of this server. */
export function isToolAllowed(
  server: Pick<McpServerConfig, "allowedTools" | "toolDigests">,
  tool: Pick<McpRemoteTool, "name" | "readOnly" | "digest">,
): boolean {
  return tool.readOnly && toolApproval(server, tool) === "allowed";
}

/** The server entry with the tool allowed as it is now, or not at all. */
export function withToolAllowed(
  server: McpServerConfig,
  tool: Pick<McpRemoteTool, "name" | "digest">,
  allow: boolean,
): McpServerConfig {
  const names = (server.allowedTools ?? []).filter((n) => n !== tool.name);
  const allowedTools = allow ? [...names, tool.name] : names;
  const digests = allow
    ? { ...server.toolDigests, [tool.name]: tool.digest }
    : { ...server.toolDigests };
  return {
    ...server,
    allowedTools,
    // Only for tools that are allowed: nothing is left of a withdrawn one.
    toolDigests: Object.fromEntries(
      Object.entries(digests).filter(([name]) => allowedTools.includes(name)),
    ),
  };
}

export const McpServerConfigSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: z.string().min(1).max(60),
  url: z.string().min(1).max(500),
  enabled: z.boolean().default(true),
  /** A bearer token is stored in the OS keychain, never here. */
  hasToken: z.boolean().optional(),
  /**
   * Tools the user allowed the chat to call. Cleared when the address
   * changes; a tool is still refused unless the server marks it read-only.
   */
  allowedTools: z
    .array(z.string().regex(MCP_TOOL_NAME_PATTERN))
    .max(MCP_CLIENT_MAX_TOOLS)
    .optional(),
  /**
   * What each allowed tool looked like when the user allowed it
   * (`McpRemoteTool.digest`). A tool without an entry here was allowed by an
   * earlier version and is not called until the user confirms it.
   */
  toolDigests: z.record(z.string(), z.string().max(64)).optional(),
});
export type McpServerConfig = z.infer<typeof McpServerConfigSchema>;

export type McpUrlCheck =
  | { ok: true; url: string }
  | { ok: false; problem: "invalid" | "scheme" | "credentials" | "insecure" };

/**
 * A server URL must be HTTPS, or plain HTTP on this computer; credentials in
 * the URL are refused (they would end up in logs).
 */
export function validateMcpServerUrl(raw: string): McpUrlCheck {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, problem: "invalid" };
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    return { ok: false, problem: "scheme" };
  }
  if (url.username || url.password)
    return { ok: false, problem: "credentials" };
  if (url.protocol === "http:" && !isLoopbackUrl(url.toString())) {
    return { ok: false, problem: "insecure" };
  }
  url.hash = "";
  return { ok: true, url: url.toString() };
}

export const McpRemoteToolSchema = z.object({
  name: z.string().min(1).max(128),
  description: z.string().max(1_000),
  /** True only when the server annotates the tool `readOnlyHint: true`. */
  readOnly: z.boolean(),
  inputSchema: z.unknown().optional(),
  /** SHA-256 of `toolFingerprint`, computed in the main process. */
  digest: z.string().max(64),
});
export type McpRemoteTool = z.infer<typeof McpRemoteToolSchema>;

export const McpServerToolsSchema = z.object({
  serverName: z.string().max(200),
  protocolVersion: z.string().max(40),
  tools: z.array(McpRemoteToolSchema).max(MCP_CLIENT_MAX_TOOLS),
});
export type McpServerTools = z.infer<typeof McpServerToolsSchema>;

/** JSON with sorted keys: a server may send the same schema in any order. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, part: unknown) =>
    typeof part === "object" && part !== null && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : part,
  );
}

/**
 * Everything of a tool that reaches the model or decides what is sent to
 * the server. Two tools with the same text here are the same to the app.
 */
export function toolFingerprint(tool: Omit<McpRemoteTool, "digest">): string {
  return canonicalJson({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema ?? null,
  });
}

/** Tools from a `tools/list` result, cleaned and capped. */
export function cleanRemoteTools(
  raw: unknown,
): Array<Omit<McpRemoteTool, "digest">> {
  const list =
    typeof raw === "object" && raw !== null
      ? (raw as { tools?: unknown }).tools
      : null;
  if (!Array.isArray(list)) return [];
  const tools: Array<Omit<McpRemoteTool, "digest">> = [];
  for (const entry of list) {
    if (typeof entry !== "object" || entry === null) continue;
    const t = entry as Record<string, unknown>;
    if (typeof t.name !== "string" || !MCP_TOOL_NAME_PATTERN.test(t.name))
      continue;
    const annotations = (t.annotations ?? {}) as Record<string, unknown>;
    tools.push({
      name: t.name,
      description:
        typeof t.description === "string"
          ? // Shown to the user as the model reads it, nothing hidden.
            stripInvisible(t.description).slice(0, 1_000)
          : "",
      readOnly: annotations.readOnlyHint === true,
      inputSchema: t.inputSchema,
    });
    if (tools.length === MCP_CLIENT_MAX_TOOLS) break;
  }
  return tools;
}

/** Text of a `tools/call` result (text parts only), capped. */
export function toolResultText(raw: unknown): {
  text: string;
  isError: boolean;
} {
  const result = (raw ?? {}) as { content?: unknown; isError?: unknown };
  const parts = Array.isArray(result.content) ? result.content : [];
  const text = parts
    .map((part) =>
      typeof part === "object" &&
      part !== null &&
      (part as { type?: unknown }).type === "text" &&
      typeof (part as { text?: unknown }).text === "string"
        ? (part as { text: string }).text
        : "",
    )
    .filter(Boolean)
    .join("\n")
    .slice(0, MCP_CLIENT_RESULT_MAX_CHARS);
  return { text, isError: result.isError === true };
}

export const McpToolCallResultSchema = z.object({
  text: z.string().max(MCP_CLIENT_RESULT_MAX_CHARS),
  isError: z.boolean(),
});
export type McpToolCallResult = z.infer<typeof McpToolCallResultSchema>;
