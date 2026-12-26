import {
  AI_LOG_DEFAULT_MAX_ENTRIES,
  AI_LOG_PAGE_SIZE,
  GATEWAY_LOG_PROVIDER,
  type AiLogDetail,
  type AiLogEntry,
  type AiLogKind,
  type AiLogPage,
  type AiLogStatus,
} from "@shared/ai-log";
import { getDb } from "./database";

/** AI record book persistence (see shared/ai-log.ts). */

export type NewAiLogEntry = Omit<AiLogDetail, "id">;

/** Limits applied on every insert (Settings → AI → AI record book). */
export interface AiLogPruning {
  /** For gateway calls and for everything else, each counted on its own. */
  maxEntries: number;
  /** Entries older than this many days go; null: no age limit. */
  maxDays: number | null;
}

interface Row {
  id: number;
  kind: string | null;
  at: string;
  feature: string;
  provider: string;
  model: string;
  endpoint_host: string;
  local: number;
  status: string;
  duration_ms: number;
  request_chars: number;
  response_chars: number;
  image_count: number;
  error: string | null;
  resolved_model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cached_input_tokens: number | null;
  prompt_id: string | null;
  prompt_hash: string | null;
  site_id: string | null;
  run_id: string | null;
  request?: string;
  response?: string;
}

const SUMMARY_COLUMNS =
  "id, kind, at, feature, provider, model, endpoint_host, local, status, duration_ms, request_chars, response_chars, image_count, error, resolved_model, input_tokens, output_tokens, cached_input_tokens, prompt_id, prompt_hash, site_id, run_id";

/** Optional fields: present only when stored. */
function optional<K extends string, V>(
  key: K,
  value: V | null,
): Partial<Record<K, V>> {
  return value == null ? {} : ({ [key]: value } as Record<K, V>);
}

function toEntry(row: Row): AiLogEntry {
  return {
    id: row.id,
    kind: (row.kind ?? "model") as AiLogKind,
    at: row.at,
    feature: row.feature,
    provider: row.provider,
    model: row.model,
    endpointHost: row.endpoint_host,
    local: row.local === 1,
    status: row.status as AiLogStatus,
    durationMs: row.duration_ms,
    requestChars: row.request_chars,
    responseChars: row.response_chars,
    imageCount: row.image_count,
    ...(row.error ? { error: row.error } : {}),
    ...optional("resolvedModel", row.resolved_model),
    ...optional("inputTokens", row.input_tokens),
    ...optional("outputTokens", row.output_tokens),
    ...optional("cachedInputTokens", row.cached_input_tokens),
    ...optional("promptId", row.prompt_id),
    ...optional("promptHash", row.prompt_hash),
    ...optional("siteId", row.site_id),
    ...optional("runId", row.run_id),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Removes entries beyond the limits; returns how many went. */
export function pruneAiLog(
  pruning: AiLogPruning,
  now: Date = new Date(),
): number {
  const db = getDb();
  const keep = Math.max(1, Math.floor(pruning.maxEntries));
  let removed = 0;
  for (const group of ["provider = ?", "provider <> ?"]) {
    // Up to the newest entry beyond the limit; none: nothing is deleted.
    removed += db
      .prepare(
        `DELETE FROM ai_log WHERE ${group} AND id <=
           (SELECT id FROM ai_log WHERE ${group} ORDER BY id DESC LIMIT 1 OFFSET ?)`,
      )
      .run(GATEWAY_LOG_PROVIDER, GATEWAY_LOG_PROVIDER, keep).changes;
  }
  if (pruning.maxDays != null) {
    const cutoff = new Date(now.getTime() - pruning.maxDays * DAY_MS);
    removed += db
      .prepare("DELETE FROM ai_log WHERE at < ?")
      .run(cutoff.toISOString()).changes;
  }
  return removed;
}

/** Appends an entry and prunes what the retention no longer keeps. */
export function insertAiLogEntry(
  entry: NewAiLogEntry,
  pruning: AiLogPruning = {
    maxEntries: AI_LOG_DEFAULT_MAX_ENTRIES,
    maxDays: null,
  },
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO ai_log (kind, at, feature, provider, model, endpoint_host, local, status,
       duration_ms, request_chars, response_chars, image_count, error,
       resolved_model, input_tokens, output_tokens, cached_input_tokens,
       prompt_id, prompt_hash, site_id, run_id, request, response)
     VALUES (@kind, @at, @feature, @provider, @model, @endpointHost, @local, @status,
       @durationMs, @requestChars, @responseChars, @imageCount, @error,
       @resolvedModel, @inputTokens, @outputTokens, @cachedInputTokens,
       @promptId, @promptHash, @siteId, @runId, @request, @response)`,
  ).run({
    ...entry,
    local: entry.local ? 1 : 0,
    durationMs: Math.round(entry.durationMs),
    error: entry.error ?? null,
    resolvedModel: entry.resolvedModel ?? null,
    inputTokens: entry.inputTokens ?? null,
    outputTokens: entry.outputTokens ?? null,
    cachedInputTokens: entry.cachedInputTokens ?? null,
    promptId: entry.promptId ?? null,
    promptHash: entry.promptHash ?? null,
    siteId: entry.siteId ?? null,
    runId: entry.runId ?? null,
  });
  pruneAiLog(pruning);
}

/** Newest first. */
export function listAiLog(offset = 0, limit = AI_LOG_PAGE_SIZE): AiLogPage {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM ai_log ORDER BY id DESC LIMIT ? OFFSET ?`,
    )
    .all(limit, offset) as Row[];
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM ai_log").get() as {
    n: number;
  };
  return { entries: rows.map(toEntry), total: n };
}

export function getAiLogEntry(id: number): AiLogDetail | null {
  const row = getDb()
    .prepare(
      `SELECT ${SUMMARY_COLUMNS}, request, response FROM ai_log WHERE id = ?`,
    )
    .get(id) as Row | undefined;
  if (!row) return null;
  return {
    ...toEntry(row),
    request: row.request ?? "",
    response: row.response ?? "",
  };
}

/** Every stored entry with its texts, oldest first (export). */
export function allAiLogEntries(): AiLogDetail[] {
  const rows = getDb()
    .prepare(
      `SELECT ${SUMMARY_COLUMNS}, request, response FROM ai_log ORDER BY id ASC`,
    )
    .all() as Row[];
  return rows.map((row) => ({
    ...toEntry(row),
    request: row.request ?? "",
    response: row.response ?? "",
  }));
}

/**
 * Empties the record book. One entry stays behind that says when and how
 * many entries were removed, so a cleared book is visible as cleared.
 */
export function clearAiLog(now: Date = new Date()): number {
  const db = getDb();
  const removed = db.prepare("DELETE FROM ai_log").run().changes;
  insertAiLogEntry({
    kind: "model",
    at: now.toISOString(),
    feature: "aiLog:clear",
    provider: "app",
    model: "",
    endpointHost: "",
    local: true,
    status: "ok",
    durationMs: 0,
    requestChars: 0,
    responseChars: 0,
    imageCount: 0,
    request: `Record book cleared by the user: ${removed} entries removed.`,
    response: "",
  });
  return removed;
}
