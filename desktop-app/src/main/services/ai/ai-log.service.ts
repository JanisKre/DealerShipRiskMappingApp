import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import {
  GATEWAY_LOG_PROVIDER,
  MCP_SERVER_LOG_PROVIDER,
  clipForLog,
  endpointHostOf,
  requestForLog,
  type AiLogDetail,
} from "@shared/ai-log";
import { addUsage, NO_USAGE, type RunUsage } from "@shared/agent-runs";
import { isLoopbackUrl } from "@shared/llm-config";

/**
 * Records every request to an AI provider in the local record book
 * (shared/ai-log.ts). The sink is injected at start-up (main/index.ts), so
 * this module has no database import and the LLM client stays testable.
 * Recording never fails a request: a sink error is only logged.
 */

export type AiLogSink = (entry: Omit<AiLogDetail, "id">) => void;

let sink: AiLogSink | null = null;
let enabled: () => boolean = () => true;

/** Wires the record book; `isEnabled` reads the user's setting per call. */
export function configureAiLog(
  nextSink: AiLogSink | null,
  isEnabled: () => boolean = () => true,
): void {
  sink = nextSink;
  enabled = isEnabled;
}

/** What the record book files a request under, set by whoever asked. */
interface AiCallContext {
  feature?: string;
  /** Prompt template and version, e.g. `reviewPlan@1`. */
  promptId?: string;
  /** The location the request concerns. */
  siteId?: string;
  /** The run the request belongs to (shared/agent-runs.ts). */
  runId?: string;
}

const callContext = new AsyncLocalStorage<AiCallContext>();

function withContext<T>(patch: AiCallContext, fn: () => T): T {
  return callContext.run({ ...callContext.getStore(), ...patch }, fn);
}

/** Runs `fn` with `feature` as the origin of the AI calls made inside it. */
export function withAiFeature<T>(feature: string, fn: () => T): T {
  return withContext({ feature }, fn);
}

/** Files the AI calls made inside `fn` under a prompt template and version. */
export function withAiPrompt<T>(promptId: string, fn: () => T): T {
  return withContext({ promptId }, fn);
}

/** Files the AI calls made inside `fn` under one location. */
export function withAiSite<T>(siteId: string | undefined, fn: () => T): T {
  return siteId ? withContext({ siteId }, fn) : fn();
}

/** Files the AI calls made inside `fn` under a run and counts them for it. */
export function withAiRun<T>(runId: string | undefined, fn: () => T): T {
  return runId ? withContext({ runId }, fn) : fn();
}

/** Runs whose requests are counted at once; the oldest is forgotten. */
const COUNTED_RUNS_MAX = 20;
const runUsage = new Map<string, RunUsage>();

/**
 * What a run has sent since the app started. Counted for every request that
 * left the app, also a failed one or while the record book is switched off:
 * a budget must not depend on that setting.
 */
export function aiRunUsage(runId: string): RunUsage {
  return runUsage.get(runId) ?? NO_USAGE;
}

function countForRun(call: AiCallRecord): void {
  const runId = callContext.getStore()?.runId;
  if (!runId) return;
  const tokens = usageFields(call.usage);
  const next = addUsage(aiRunUsage(runId), {
    requests: 1,
    images: call.imageCount ?? 0,
    inputTokens: tokens.inputTokens ?? 0,
    outputTokens: tokens.outputTokens ?? 0,
  });
  runUsage.delete(runId);
  runUsage.set(runId, next);
  for (const oldest of runUsage.keys()) {
    if (runUsage.size <= COUNTED_RUNS_MAX) break;
    runUsage.delete(oldest);
  }
}

export function currentAiFeature(): string {
  return callContext.getStore()?.feature ?? "other";
}

/** SHA-256 of the system prompt as sent, first 16 hex digits. */
export function promptHashOf(
  messages: ReadonlyArray<{ role: string; content: string }>,
): string | undefined {
  const system = messages.find((m) => m.role === "system")?.content;
  if (!system) return undefined;
  return createHash("sha256").update(system).digest("hex").slice(0, 16);
}

/** Token counts as the provider reported them. */
export interface AiUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
}

const tokenCount = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : undefined;

/** Only the counts the provider actually reported. */
function usageFields(usage: AiUsage | undefined): AiUsage {
  const inputTokens = tokenCount(usage?.inputTokens);
  const outputTokens = tokenCount(usage?.outputTokens);
  const cachedInputTokens = tokenCount(usage?.cachedInputTokens);
  return {
    ...(inputTokens == null ? {} : { inputTokens }),
    ...(outputTokens == null ? {} : { outputTokens }),
    ...(cachedInputTokens == null ? {} : { cachedInputTokens }),
  };
}

export interface AiCallRecord {
  provider: string;
  model: string;
  baseUrl: string;
  /** Where the server at `baseUrl` forwards the request, if it does. */
  destination?: string;
  messages: ReadonlyArray<{ role: string; content: string }>;
  imageCount?: number;
  startedAt: number;
  response?: string;
  error?: unknown;
  aborted?: boolean;
  /** The model id the provider reported in its answer. */
  resolvedModel?: string;
  usage?: AiUsage;
  /** Overrides the location of the surrounding context. */
  siteId?: string;
  /**
   * Overrides the prompt template of the surrounding context (a stream's
   * body runs outside the context it was created in).
   */
  promptId?: string;
}

function errorText(error: unknown): string | undefined {
  if (error == null) return undefined;
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

export function recordAiCall(call: AiCallRecord): void {
  countForRun(call);
  if (!sink) return;
  try {
    if (!enabled()) return;
    const response = call.response ?? "";
    const requestChars = call.messages.reduce(
      (sum, m) => sum + m.content.length,
      0,
    );
    const error = errorText(call.error);
    const context = callContext.getStore() ?? {};
    const siteId = call.siteId ?? context.siteId;
    const promptId = call.promptId ?? context.promptId;
    const promptHash = promptHashOf(call.messages);
    const endpoint = call.destination ?? call.baseUrl;
    sink({
      kind: "model",
      at: new Date(call.startedAt).toISOString(),
      feature: currentAiFeature().slice(0, 80),
      provider: call.provider,
      model: call.model.slice(0, 200),
      endpointHost: endpointHostOf(endpoint),
      local: isLoopbackUrl(endpoint),
      status: call.aborted ? "aborted" : call.error == null ? "ok" : "error",
      durationMs: Math.max(0, Date.now() - call.startedAt),
      requestChars,
      responseChars: response.length,
      imageCount: call.imageCount ?? 0,
      ...(error ? { error } : {}),
      ...(call.resolvedModel
        ? { resolvedModel: call.resolvedModel.slice(0, 200) }
        : {}),
      ...usageFields(call.usage),
      ...(promptId ? { promptId: promptId.slice(0, 120) } : {}),
      ...(promptHash ? { promptHash } : {}),
      ...(siteId ? { siteId: siteId.slice(0, 200) } : {}),
      ...(context.runId ? { runId: context.runId.slice(0, 80) } : {}),
      request: requestForLog(call.messages, call.imageCount ?? 0),
      response: clipForLog(response),
    });
  } catch (error) {
    console.warn("Writing the AI record book failed:", error);
  }
}

/** One tool call the app sent to an MCP server the user connected. */
export interface ExternalToolCallRecord {
  tool: string;
  /** Address of the server; only its host is stored. */
  url: string;
  args: Record<string, unknown>;
  startedAt: number;
  response?: string;
  error?: unknown;
}

/**
 * Files a call to a connected MCP server: what was sent where, and what came
 * back. Like a request to a model, and unlike a gateway call, it carries data
 * off this app, so the arguments are stored as sent.
 */
export function recordExternalToolCall(call: ExternalToolCallRecord): void {
  if (!sink) return;
  try {
    if (!enabled()) return;
    const request = `${call.tool} ${JSON.stringify(call.args)}`;
    const response = call.response ?? "";
    const error = errorText(call.error);
    sink({
      kind: "tool",
      at: new Date(call.startedAt).toISOString(),
      feature: `mcp:${call.tool}`.slice(0, 80),
      provider: MCP_SERVER_LOG_PROVIDER,
      model: call.tool.slice(0, 200),
      endpointHost: endpointHostOf(call.url),
      local: isLoopbackUrl(call.url),
      status: call.error == null ? "ok" : "error",
      durationMs: Math.max(0, Date.now() - call.startedAt),
      requestChars: request.length,
      responseChars: response.length,
      imageCount: 0,
      ...(error ? { error } : {}),
      request: clipForLog(request),
      response: clipForLog(response),
    });
  } catch (error) {
    console.warn("Writing the AI record book failed:", error);
  }
}

/** One tool call another agent made through the agent gateway. */
export interface ToolCallRecord {
  /** Route and tool, e.g. `gateway:mcp` and `get_location`. */
  route: string;
  tool: string;
  /** The calling client as it names itself (MCP `clientInfo`, User-Agent). */
  caller?: string;
  /** Short summary of the arguments (ids and flags; never free text). */
  argsSummary: string;
  /** Characters of the result passed back. */
  resultChars: number;
  startedAt: number;
  /** Host and port the gateway listens on. */
  endpoint: string;
  error?: string;
}

/**
 * Files a gateway tool call in the record book: which tool, with which
 * arguments, for whom, how much it passed on and how long it took. The
 * result itself is not stored, only its size.
 */
export function recordToolCall(call: ToolCallRecord): void {
  if (!sink) return;
  try {
    if (!enabled()) return;
    const request = clipForLog(`${call.tool} ${call.argsSummary}`, 2_000);
    sink({
      kind: "tool",
      at: new Date(call.startedAt).toISOString(),
      feature: `${call.route}:${call.tool}`.slice(0, 80),
      provider: GATEWAY_LOG_PROVIDER,
      model: call.tool.slice(0, 200),
      endpointHost: call.endpoint.slice(0, 255),
      local: true,
      status: call.error ? "error" : "ok",
      durationMs: Math.max(0, Date.now() - call.startedAt),
      requestChars: request.length,
      responseChars: Math.max(0, Math.round(call.resultChars)),
      imageCount: 0,
      ...(call.error ? { error: call.error.slice(0, 500) } : {}),
      ...(call.caller ? { resolvedModel: call.caller.slice(0, 200) } : {}),
      request,
      response: "",
    });
  } catch (error) {
    console.warn("Writing the AI record book failed:", error);
  }
}
