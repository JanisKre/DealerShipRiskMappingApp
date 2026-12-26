import type { z } from "zod";
import { RUNS_MAX, RunRecordSchema } from "@shared/agent-runs";
import { PROPOSALS_MAX, ProposalSchema } from "@shared/proposals";
import {
  AnalyzedDealershipSchema,
  BoundaryEditStateSchema,
  BoundaryResultSchema,
  DealershipInputSchema,
  DetectionResultSchema,
  ParameterLogEntrySchema,
  RiskParametersSchema,
  type AnalyzedDealership,
  type BoundaryEditState,
  type DealershipInput,
  type ParameterLogEntry,
  type RiskParameters,
  type Session,
} from "@shared/types";
import { PARAMETER_LOG_MAX } from "@shared/constants";
import { stripRetiredPerils } from "@shared/retired-perils";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { getDb } from "../db/database";

/**
 * Portfolios in SQLite: one row per portfolio in `sessions` (name,
 * parameters, queue, location order) and one per location in
 * `session_sites`, so a save rewrites only what changed.
 */

export function listSessions(): Array<{
  id: string;
  name: string;
  updatedAt: string;
  snapshotOf?: string;
}> {
  const rows = getDb()
    .prepare(
      `SELECT id, name, updated_at as updatedAt,
              CASE WHEN json_valid(data)
                   THEN json_extract(data, '$.snapshotOf') END as snapshotOf
         FROM sessions ORDER BY updated_at DESC`,
    )
    .all() as Array<{
    id: string;
    name: string;
    updatedAt: string;
    snapshotOf: unknown;
  }>;
  return rows.map(({ snapshotOf, ...row }) =>
    typeof snapshotOf === "string" && snapshotOf.length > 0
      ? { ...row, snapshotOf }
      : row,
  );
}

/**
 * What a site holds that no export or other read-only consumer reads: the
 * vehicle boxes (with their corners), the map points of a manual count,
 * alternative outlines, the outline before a manual edit and the outlines
 * of earlier periods. A box-heavy site spends most of its load time on
 * them (docs/performance.md).
 */
const READ_ONLY_OMITTED = [
  "$.detection.boxes",
  "$.detection.manualVehiclePoints",
  "$.detection.manualVehicleRemovedPoints",
  "$.boundary.candidates",
  "$.boundaryBeforeManualEdit",
  "$.boundaryPeriods",
] as const;

/**
 * A stored site without the parts in `READ_ONLY_OMITTED`. Everything else
 * is validated as on a full load; the left-out fields are optional, so the
 * result is still an `AnalyzedDealership`.
 */
const ReadOnlySiteSchema = AnalyzedDealershipSchema.omit({
  boundaryBeforeManualEdit: true,
  boundaryPeriods: true,
}).extend({
  detection: DetectionResultSchema.omit({
    boxes: true,
    manualVehiclePoints: true,
    manualVehicleRemovedPoints: true,
  }).optional(),
  boundary: BoundaryResultSchema.omit({ candidates: true }).optional(),
});

/** How a portfolio is loaded: whole, or without what read-only use skips. */
type LoadMode = "full" | "readOnly";

/** A saved portfolio, whole: for the window and the portfolio file. */
export function loadSession(id: string): Session | null {
  return loadStoredSession(id, "full");
}

/**
 * A saved portfolio for exports and other read-only consumers (reports,
 * the read-only view, the comparison): its sites come without vehicle
 * boxes, manual map points and other outlines than the current one
 * (`READ_ONLY_OMITTED`), which are neither parsed nor validated. Broken
 * rows are repaired as on a full load. Never save what this returns: the
 * left-out parts would be lost.
 */
export function loadSessionForReport(id: string): Session | null {
  return loadStoredSession(id, "readOnly");
}

function loadStoredSession(id: string, mode: LoadMode): Session | null {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT id, name, created_at, updated_at, data FROM sessions WHERE id = ?",
    )
    .get(id) as
    | {
        id: string;
        name: string;
        created_at: string;
        updated_at: string;
        data: string;
      }
    | undefined;
  if (!row) return null;
  let stored: unknown[] | StoredEnvelope;
  try {
    stored = JSON.parse(row.data) as unknown[] | StoredEnvelope;
  } catch {
    return null;
  }
  // `null` or a scalar in the column (damaged or hand-edited row).
  if (typeof stored !== "object" || stored === null) return null;
  const inline: unknown = Array.isArray(stored) ? stored : stored.dealerships;
  const sites = restoreSites(
    id,
    Array.isArray(inline)
      ? mode === "readOnly"
        ? inline.map(withoutReadOnlyOmitted)
        : inline
      : storedSites(id, Array.isArray(stored) ? undefined : stored.order, mode),
    mode,
  );
  const dealerships = sites.dealerships;
  const parameters = Array.isArray(stored)
    ? undefined
    : restoreParameters(id, stored.parameters);
  const pendingAnalysis = [
    ...(!Array.isArray(stored) && stored.pendingAnalysis
      ? validPendingAnalysis(stored.pendingAnalysis)
      : []),
    ...sites.unanalysed,
  ];
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    dealerships,
    ...(parameters ? { parameters } : {}),
    ...(!Array.isArray(stored) &&
    typeof stored.parametersRevision === "number" &&
    Number.isInteger(stored.parametersRevision) &&
    stored.parametersRevision >= 0
      ? { parametersRevision: stored.parametersRevision }
      : {}),
    ...(!Array.isArray(stored) && stored.boundaryEdits
      ? { boundaryEdits: validBoundaryEdits(stored.boundaryEdits) }
      : {}),
    ...(pendingAnalysis.length > 0 ||
    (!Array.isArray(stored) && stored.pendingAnalysis)
      ? { pendingAnalysis }
      : {}),
    ...(!Array.isArray(stored) && stored.pendingErrors
      ? { pendingErrors: validPendingErrors(stored.pendingErrors) }
      : {}),
    ...(!Array.isArray(stored) && stored.parameterLog
      ? validParameterLog(stored.parameterLog)
      : {}),
    ...(!Array.isArray(stored) ? validWork(stored) : {}),
    ...(!Array.isArray(stored) &&
    typeof stored.snapshotOf === "string" &&
    stored.snapshotOf.length > 0
      ? { snapshotOf: stored.snapshotOf }
      : {}),
  };
}

/**
 * The locations of a portfolio stored one per row, in the saved `order`;
 * rows the order does not name (it should name all) follow in insert
 * order. A row that no longer parses is skipped. A read-only load has
 * SQLite drop the `READ_ONLY_OMITTED` parts before the row reaches
 * JavaScript, so they are not even parsed; a row that is not valid JSON
 * comes as stored and is skipped below.
 */
function storedSites(
  sessionId: string,
  order: unknown,
  mode: LoadMode,
): unknown[] {
  const data =
    mode === "readOnly"
      ? `CASE WHEN json_valid(data) THEN json_remove(data, ${READ_ONLY_OMITTED.map(
          (path) => `'${path}'`,
        ).join(", ")}) ELSE data END`
      : "data";
  const rows = getDb()
    .prepare(
      `SELECT site_id, ${data} AS data FROM session_sites WHERE session_id = ? ORDER BY rowid`,
    )
    .all(sessionId) as Array<{ site_id: string; data: string }>;
  // Raw JSON values: `restoreSites` validates them.
  const byId = new Map<string, unknown>();
  for (const row of rows) {
    try {
      byId.set(row.site_id, JSON.parse(row.data) as unknown);
    } catch {
      console.error("Stored location is not JSON; skipped", {
        event: "session-site-unreadable",
        sessionId,
        siteId: row.site_id,
      });
    }
  }
  const out: unknown[] = [];
  if (Array.isArray(order)) {
    for (const id of order) {
      const site = typeof id === "string" ? byId.get(id) : undefined;
      if (!site) continue;
      out.push(site);
      byId.delete(id as string);
    }
  }
  return [...out, ...byId.values()];
}

/**
 * Stored locations, validated. Rows are written through the validated
 * `sessions:save` channel, but a row from an older version may no longer
 * match today's schema (a bound tightened, a field retired). Such a row is
 * repaired, not trusted and not dropped: the parts that do not parse are
 * removed (`salvageParse`), so the location keeps everything else. A
 * location that cannot be restored as analysed (no valid id or position)
 * but whose input still parses goes back into the analysis queue, so the
 * user can analyse it again. Only a row with no usable input is lost.
 * Every repair is logged.
 */
function restoreSites(
  sessionId: string,
  raw: unknown[],
  mode: LoadMode,
): { dealerships: AnalyzedDealership[]; unanalysed: DealershipInput[] } {
  const schema: z.ZodType<AnalyzedDealership> =
    mode === "readOnly" ? ReadOnlySiteSchema : AnalyzedDealershipSchema;
  const dealerships: AnalyzedDealership[] = [];
  const unanalysed: DealershipInput[] = [];
  for (const value of raw) {
    const siteId = idOf(value);
    const restored = salvageParse(schema, withoutRetiredPerils(value));
    if (restored) {
      if (restored.dropped.length > 0) {
        console.warn("Stored location repaired on load", {
          event: "session-site-repaired",
          sessionId,
          siteId,
          dropped: restored.dropped,
        });
      }
      dealerships.push(restored.data);
      continue;
    }
    const input = salvageParse(DealershipInputSchema, value);
    console.error("Stored location could not be restored", {
      event: "session-site-unreadable",
      sessionId,
      siteId,
      requeued: input !== null,
    });
    if (input) unanalysed.push(input.data);
  }
  return { dealerships, unanalysed };
}

/**
 * Session parameters, validated. A value that no longer parses (a bound
 * tightened since it was saved) is removed and takes today's default
 * (`DEFAULT_RISK_PARAMETERS`); every other value the user set is kept.
 * Without any usable value the session loads without its own parameters
 * and the renderer uses the defaults.
 */
function restoreParameters(
  sessionId: string,
  raw: unknown,
): RiskParameters | undefined {
  if (raw === undefined || raw === null) return undefined;
  const whole = RiskParametersSchema.safeParse(raw);
  if (whole.success) return whole.data;
  const valid = salvageParse(RiskParametersSchema.partial(), raw);
  const merged = valid
    ? RiskParametersSchema.safeParse({
        ...DEFAULT_RISK_PARAMETERS,
        ...valid.data,
      })
    : null;
  console.warn("Stored session parameters repaired on load", {
    event: "session-parameters-repaired",
    sessionId,
    dropped: valid && merged?.success ? valid.dropped : ["(all)"],
  });
  return merged?.success ? merged.data : undefined;
}

/** A raw stored location without the `READ_ONLY_OMITTED` parts. */
function withoutReadOnlyOmitted(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const {
    boundaryBeforeManualEdit: _before,
    boundaryPeriods: _periods,
    ...site
  } = value as Record<string, unknown>;
  const detection = site.detection;
  if (typeof detection === "object" && detection !== null) {
    const {
      boxes: _boxes,
      manualVehiclePoints: _added,
      manualVehicleRemovedPoints: _removed,
      ...rest
    } = detection as Record<string, unknown>;
    site.detection = rest;
  }
  const boundary = site.boundary;
  if (typeof boundary === "object" && boundary !== null) {
    const { candidates: _candidates, ...rest } = boundary as Record<
      string,
      unknown
    >;
    site.boundary = rest;
  }
  return site;
}

/** The id of a raw stored location, for logs. */
function idOf(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const id = (value as { id?: unknown }).id;
  return typeof id === "string" ? id.slice(0, 200) : undefined;
}

/**
 * `stripRetiredPerils` on a raw stored location, before validation, so a
 * session from before the hail-only model loads quietly. It reads only
 * `natCat` and `risk`; a row where those have another shape is passed on
 * as stored, and validation repairs it.
 */
function withoutRetiredPerils(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  try {
    return stripRetiredPerils(value as AnalyzedDealership);
  } catch {
    return value;
  }
}

/** Passes over a stored value; each removes what the last parse rejected. */
const MAX_REPAIR_PASSES = 20;

/**
 * Parses a stored value with `schema`, removing what does not parse instead
 * of rejecting the whole value: an invalid field or array entry is removed
 * (so an optional field is absent and a defaulted one gets its default);
 * a missing required field removes the object that holds it. Returns the
 * parsed value and the removed paths, or null when even the root does not
 * parse. The input is not changed.
 */
export function salvageParse<T>(
  schema: z.ZodType<T>,
  value: unknown,
): { data: T; dropped: string[] } | null {
  // A valid value (nearly every stored row) is parsed once, without the
  // copy that a repair needs.
  const whole = schema.safeParse(value);
  if (whole.success) return { data: whole.data, dropped: [] };
  let current: unknown;
  try {
    current = structuredClone(value);
  } catch {
    return null;
  }
  const dropped: string[] = [];
  for (let pass = 0; pass < MAX_REPAIR_PASSES; pass++) {
    const parsed = schema.safeParse(current);
    if (parsed.success) return { data: parsed.data, dropped };
    const targets = new Map<string, PropertyKey[]>();
    for (const issue of parsed.error.issues) {
      const path = [...issue.path];
      if (issue.code === "unrecognized_keys") {
        for (const key of issue.keys)
          targets.set(label([...path, key]), [...path, key]);
        continue;
      }
      // A missing value is repaired by removing what should hold it.
      const target =
        valueAt(current, path) === undefined ? path.slice(0, -1) : path;
      if (target.length === 0) return null;
      targets.set(label(target), target);
    }
    // Deepest first, and later array entries before earlier ones, so a
    // removal never shifts a path still to be removed.
    const ordered = [...targets.values()].sort(
      (a, b) =>
        b.length - a.length || Number(b.at(-1) ?? 0) - Number(a.at(-1) ?? 0),
    );
    for (const path of ordered) {
      if (removeAt(current, path)) dropped.push(label(path));
    }
  }
  return null;
}

function label(path: readonly PropertyKey[]): string {
  return path.map(String).join(".");
}

function valueAt(root: unknown, path: readonly PropertyKey[]): unknown {
  let node = root;
  for (const key of path) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<PropertyKey, unknown>)[key];
  }
  return node;
}

function removeAt(root: unknown, path: readonly PropertyKey[]): boolean {
  const parent = valueAt(root, path.slice(0, -1));
  const key = path.at(-1);
  if (key === undefined || typeof parent !== "object" || parent === null) {
    return false;
  }
  if (Array.isArray(parent)) {
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= parent.length) {
      return false;
    }
    parent.splice(index, 1);
    return true;
  }
  if (!(key in parent)) return false;
  delete (parent as Record<PropertyKey, unknown>)[key];
  return true;
}

/** All JSON rows of a portfolio's locations (portfolio index). */
export function storedSiteRows(sessionId: string): string[] {
  return (
    getDb()
      .prepare("SELECT data FROM session_sites WHERE session_id = ?")
      .all(sessionId) as Array<{ data: string }>
  ).map((row) => row.data);
}

interface StoredEnvelope {
  dealerships?: unknown;
  order?: unknown;
  parameters?: unknown;
  parametersRevision?: unknown;
  boundaryEdits?: unknown;
  pendingAnalysis?: unknown;
  pendingErrors?: unknown;
  snapshotOf?: unknown;
  parameterLog?: unknown;
  runs?: unknown;
  proposals?: unknown;
}

/** Entries that still parse; the rest is dropped, not the portfolio. */
function validEntries<T>(value: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = schema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Stored runs and proposals. */
function validWork(
  stored: StoredEnvelope,
): Pick<Session, "runs" | "proposals"> {
  const runs = validEntries(stored.runs, RunRecordSchema).slice(-RUNS_MAX);
  const proposals = validEntries(stored.proposals, ProposalSchema).slice(
    -PROPOSALS_MAX,
  );
  return {
    ...(runs.length > 0 ? { runs } : {}),
    ...(proposals.length > 0 ? { proposals } : {}),
  };
}

/** Stored parameter change log; an entry that no longer parses is dropped. */
function validParameterLog(value: unknown): {
  parameterLog?: ParameterLogEntry[];
} {
  if (!Array.isArray(value)) return {};
  const log = value.flatMap((entry) => {
    const parsed = ParameterLogEntrySchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
  return log.length > 0 ? { parameterLog: log.slice(-PARAMETER_LOG_MAX) } : {};
}

/**
 * The inputs of an analysis that had not finished. An entry that no longer
 * parses is dropped: the location then simply is not offered for resuming.
 */
export function validPendingAnalysis(value: unknown): DealershipInput[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = DealershipInputSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * Undo steps are a convenience: an entry that no longer parses (older
 * schema, hand-edited file) is dropped instead of failing the whole load.
 */
export function validBoundaryEdits(
  value: unknown,
): Record<string, BoundaryEditState> {
  if (typeof value !== "object" || value === null) return {};
  const edits: Record<string, BoundaryEditState> = {};
  for (const [id, entry] of Object.entries(value)) {
    const parsed = BoundaryEditStateSchema.safeParse(entry);
    if (parsed.success) edits[id] = parsed.data;
  }
  return edits;
}

/** A session without its locations: what a save of changes carries. */
export type SessionMeta = Omit<Session, "dealerships">;

export type SaveChangesResult = { ok: true; revision: number } | { ok: false };

export interface SessionChanges {
  session: SessionMeta;
  /** The revision the renderer last saved; a newer one rejects the save. */
  baseRevision: number;
  /** Ids of all locations, in list order. */
  order: string[];
  /** Locations added or changed since `baseRevision`. */
  upserts: AnalyzedDealership[];
  /** Ids of locations removed since `baseRevision`. */
  removed: string[];
}

/** Writes the whole portfolio. Returns the new revision. */
export function saveSession(session: Session): { revision: number } {
  const db = getDb();
  const ids = session.dealerships.map((d) => d.id);
  const uniqueIds = new Set(ids).size === ids.length;
  return db.transaction(() => {
    const revision = writeSessionRow(
      session,
      // Locations without unique ids cannot be rows; they stay inline.
      uniqueIds ? { order: ids } : { dealerships: session.dealerships },
    );
    if (!uniqueIds) {
      db.prepare("DELETE FROM session_sites WHERE session_id = ?").run(
        session.id,
      );
      return { revision };
    }
    const keep = new Set(ids);
    const remove = db.prepare(
      "DELETE FROM session_sites WHERE session_id = ? AND site_id = ?",
    );
    for (const stored of storedSiteIds(session.id)) {
      if (!keep.has(stored)) remove.run(session.id, stored);
    }
    upsertSites(session.id, session.dealerships);
    return { revision };
  })();
}

/**
 * Writes only what changed since the renderer's last save. Refused (and
 * nothing written) when another save came in between, the stored portfolio
 * keeps its locations inline, or the changes do not add up to `order`; the
 * renderer then saves the whole portfolio.
 */
export function saveSessionChanges(changes: SessionChanges): SaveChangesResult {
  const db = getDb();
  return db.transaction((): SaveChangesResult => {
    const row = db
      .prepare("SELECT revision, data FROM sessions WHERE id = ?")
      .get(changes.session.id) as
      { revision: number; data: string } | undefined;
    if (!row || row.revision !== changes.baseRevision) return { ok: false };
    if (storesSitesInline(row.data)) return { ok: false };

    const order = new Set(changes.order);
    if (order.size !== changes.order.length) return { ok: false };
    const after = new Set(storedSiteIds(changes.session.id));
    for (const id of changes.removed) after.delete(id);
    for (const site of changes.upserts) after.add(site.id);
    if (after.size !== order.size || [...after].some((id) => !order.has(id))) {
      return { ok: false };
    }

    const revision = writeSessionRow(changes.session, { order: changes.order });
    const remove = db.prepare(
      "DELETE FROM session_sites WHERE session_id = ? AND site_id = ?",
    );
    for (const id of changes.removed) remove.run(changes.session.id, id);
    upsertSites(changes.session.id, changes.upserts);
    return { ok: true, revision };
  })();
}

function storesSitesInline(data: string): boolean {
  try {
    const stored = JSON.parse(data) as unknown;
    return (
      Array.isArray(stored) ||
      Array.isArray((stored as { dealerships?: unknown } | null)?.dealerships)
    );
  } catch {
    return true;
  }
}

function storedSiteIds(sessionId: string): string[] {
  return (
    getDb()
      .prepare("SELECT site_id FROM session_sites WHERE session_id = ?")
      .all(sessionId) as Array<{ site_id: string }>
  ).map((row) => row.site_id);
}

/** Rewrites a location only when its JSON changed. */
function upsertSites(sessionId: string, sites: AnalyzedDealership[]): void {
  const upsert = getDb().prepare(
    `INSERT INTO session_sites (session_id, site_id, data) VALUES (?, ?, ?)
     ON CONFLICT (session_id, site_id) DO UPDATE SET data = excluded.data
       WHERE session_sites.data <> excluded.data`,
  );
  for (const site of sites)
    upsert.run(sessionId, site.id, JSON.stringify(site));
}

/** Writes the portfolio row with everything but the locations. */
function writeSessionRow(
  session: SessionMeta,
  sites: { order: string[] } | { dealerships: AnalyzedDealership[] },
): number {
  const now = new Date().toISOString();
  const row = getDb()
    .prepare(
      `INSERT INTO sessions (id, name, created_at, updated_at, data, revision)
       VALUES (@id, @name, @createdAt, @updatedAt, @data, 1)
       ON CONFLICT(id) DO UPDATE SET
         name = @name, updated_at = @updatedAt, data = @data,
         revision = sessions.revision + 1
       RETURNING revision`,
    )
    .get({
      id: session.id,
      name: session.name,
      createdAt: session.createdAt || now,
      updatedAt: now,
      // Envelope format keeps session-scoped parameters together with the
      // portfolio while the loader above remains compatible with old arrays.
      data: JSON.stringify({
        ...sites,
        parameters: session.parameters,
        // Which defaults the parameters were saved under (see
        // PARAMETERS_REVISION): without it they are migrated on load.
        ...(session.parametersRevision != null
          ? { parametersRevision: session.parametersRevision }
          : {}),
        ...(session.boundaryEdits &&
        Object.keys(session.boundaryEdits).length > 0
          ? { boundaryEdits: session.boundaryEdits }
          : {}),
        // Inputs of an analysis cut short (app closed or crashed), so it can
        // be resumed after a restart.
        ...(session.pendingAnalysis && session.pendingAnalysis.length > 0
          ? { pendingAnalysis: session.pendingAnalysis }
          : {}),
        ...(session.pendingErrors &&
        Object.keys(session.pendingErrors).length > 0
          ? { pendingErrors: session.pendingErrors }
          : {}),
        ...(session.snapshotOf ? { snapshotOf: session.snapshotOf } : {}),
        ...(session.parameterLog && session.parameterLog.length > 0
          ? { parameterLog: session.parameterLog }
          : {}),
        ...(session.runs?.length ? { runs: session.runs } : {}),
        ...(session.proposals?.length ? { proposals: session.proposals } : {}),
      }),
    }) as { revision: number };
  return row.revision;
}

export function deleteSession(id: string): void {
  getDb().prepare("DELETE FROM sessions WHERE id = ?").run(id);
}

/** Stored reasons of failed queued inputs; anything else is dropped. */
function validPendingErrors(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [id, message] of Object.entries(value))
    if (typeof message === "string" && id.length <= 200)
      out[id] = message.slice(0, 500);
  return out;
}
