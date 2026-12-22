import type { AnalyzedDealership, Session } from "@shared/types";
import { diffPortfolios, type LocationDiff } from "@shared/portfolio-diff";
import {
  buildChangeReport,
  changeReportCounts,
  type ChangeLookup,
  type ChangeReportCounts,
  type LocationChange,
} from "@shared/change-report";
import { noticeSites, type NoticeSite } from "@shared/event-notice";
import {
  computeHailEventImpact,
  type HailEventDetail,
  type HailEventSummary,
} from "@shared/hail-events";
import { RADAR_HAIL_RADIUS_KM } from "@shared/radar-hail";
import {
  IMAGERY_STALE_AFTER_YEARS,
  imageryAgeYears,
} from "@shared/imagery-metadata";
import type { DealershipChangeKind } from "@shared/types";
import type { GatewayData } from "./gateway-data";
import { SCREENING_LIMITATIONS } from "./portfolio-facts";

/**
 * The comparison, change report and event exposure as other agents read
 * them through the gateway. The same pure rules the app's own panels use
 * (shared/portfolio-diff.ts, shared/change-report.ts, shared/event-notice.ts),
 * over stored data only: nothing here downloads anything. Same data
 * minimisation as portfolio-facts.ts: names and ids, no notes, addresses,
 * coordinates or geometry, and no loss amounts for a hail event.
 */

// --- Portfolio comparison --------------------------------------------------

export const COMPARE_DEFAULT_ROWS = 20;
export const COMPARE_MAX_ROWS = 100;

export interface ComparisonResult {
  portfolioId: string;
  portfolioName: string;
  baselineId: string;
  baselineName: string;
  totals: {
    added: number;
    removed: number;
    changed: number;
    unchanged: number;
    vehicleDelta: number;
    hailEalDeltaEur: number;
  };
  /** Changed, added and removed locations, largest EAL change first. */
  changes: ComparisonRow[];
  /** Changes not listed because of `limit`. */
  notListed: number;
  limitations: string[];
}

const roundOrNull = (n: number | null): number | null =>
  n == null ? null : Math.round(n);

/** One changed location as passed on. */
export interface ComparisonRow {
  id: string;
  name: string;
  status: LocationDiff["status"];
  vehicles: LocationDiff["vehicles"];
  eal: LocationDiff["eal"];
  hailZone: LocationDiff["hailZone"];
}

/**
 * Picks the passed-on fields by name: the diff row may carry more (an
 * address, contract fields) that the gateway does not pass on.
 */
function roundedRow(row: LocationDiff): ComparisonRow {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    hailZone: { from: row.hailZone.from, to: row.hailZone.to },
    vehicles: {
      from: roundOrNull(row.vehicles.from),
      to: roundOrNull(row.vehicles.to),
      delta: Math.round(row.vehicles.delta),
    },
    eal: {
      from: roundOrNull(row.eal.from),
      to: roundOrNull(row.eal.to),
      delta: Math.round(row.eal.delta),
    },
  };
}

/**
 * The baseline a comparison means: the given id, else the newest saved
 * comparison state (snapshot) of the portfolio.
 */
export function resolveBaseline(
  data: GatewayData,
  portfolioId: string,
  baselineId: string | undefined,
): Session | null {
  if (baselineId) return data.loadPortfolio(baselineId);
  const snapshot = data
    .listPortfolios()
    .filter((p) => p.snapshotOf === portfolioId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return snapshot ? data.loadPortfolio(snapshot.id) : null;
}

export function comparePortfolios(
  current: Session,
  baseline: Session,
  limit: number = COMPARE_DEFAULT_ROWS,
): ComparisonResult {
  const diff = diffPortfolios(current.dealerships, baseline.dealerships);
  const changes = diff.rows
    .filter((r) => r.status !== "unchanged")
    .sort(
      (a, b) =>
        Math.abs(b.eal.delta) - Math.abs(a.eal.delta) ||
        a.name.localeCompare(b.name),
    );
  const max = Math.min(COMPARE_MAX_ROWS, Math.max(1, Math.floor(limit)));
  return {
    portfolioId: current.id,
    portfolioName: current.name,
    baselineId: baseline.id,
    baselineName: baseline.name,
    totals: {
      added: diff.totals.added,
      removed: diff.totals.removed,
      changed: diff.totals.changed,
      unchanged: diff.totals.unchanged,
      vehicleDelta: Math.round(diff.totals.vehicleDelta),
      hailEalDeltaEur: Math.round(diff.totals.ealDelta),
    },
    changes: changes.slice(0, max).map(roundedRow),
    notListed: Math.max(0, changes.length - max),
    limitations: [
      ...SCREENING_LIMITATIONS,
      "Locations are matched by contract number, then id, address and name; several candidates in one step match nothing, and a renamed location with a new id, a new address and no contract number shows as removed and added.",
      "The comparison uses the stored hail EAL of each side; a location without a vehicle count enters the deltas with 0 EUR.",
      ...(diff.before.declined + diff.after.declined > 0
        ? [
            `Declined locations are listed but not in the total deltas (${diff.before.declined} in the baseline, ${diff.after.declined} now).`,
          ]
        : []),
    ],
  };
}

// --- Change report ---------------------------------------------------------

export const CHANGE_REPORT_MAX_ROWS = 100;

export interface ChangeReportResult {
  portfolioId: string;
  /** Analysed locations with coordinates that were checked. */
  checked: number;
  counts: ChangeReportCounts;
  rows: LocationChange[];
  notListed: number;
  radarArchive: { from: string | null; to: string | null } | null;
  limitations: string[];
}

/** Changes after which an earlier "reviewed" no longer holds. */
const REOPENING_CHANGES: ReadonlySet<DealershipChangeKind> = new Set([
  "analyzed",
  "boundaryChanged",
  "vehicleCountChanged",
  "locationChanged",
  "reviewUndone",
]);

function reviewCurrent(d: AnalyzedDealership): boolean {
  const history = d.history ?? [];
  for (let i = history.length - 1; i >= 0; i--) {
    const kind = history[i].kind;
    if (kind === "reviewed") return true;
    if (REOPENING_CHANGES.has(kind)) return false;
  }
  return false;
}

/**
 * Open review points the main process can judge: a boundary to check and
 * an outdated aerial image. The window's queue also counts critical
 * underwriting notices, which are built in the window and left out here.
 */
export function openReviewPoints(
  d: AnalyzedDealership,
  now: Date = new Date(),
): number {
  if (reviewCurrent(d)) return 0;
  let points = 0;
  if (d.boundary?.reviewRequired) points++;
  const capturedAt = d.detection?.imagery?.chosen.capturedAt;
  if (
    capturedAt &&
    imageryAgeYears(capturedAt, now) >= IMAGERY_STALE_AFTER_YEARS
  ) {
    points++;
  }
  return points;
}

export function changeReport(
  session: Session,
  data: GatewayData,
  limit: number = CHANGE_REPORT_MAX_ROWS,
  now: Date = new Date(),
): ChangeReportResult {
  const sites = session.dealerships.filter(
    (d) => d.risk != null && Number.isFinite(d.lat) && Number.isFinite(d.lon),
  );
  let archive: ChangeReportResult["radarArchive"] = null;
  const lookups: ChangeLookup[] = sites.map((d) => {
    const radar = data.radarHail ? data.radarHail(d.lat, d.lon) : null;
    if (radar && !archive)
      archive = { from: radar.archiveFrom, to: radar.archiveTo };
    return {
      dealership: d,
      // Newer imagery needs the imagery catalogues online: not looked up here.
      imagery: null,
      radar,
      openReviewPoints: openReviewPoints(d, now),
    };
  });
  const rows = buildChangeReport(lookups);
  const max = Math.min(CHANGE_REPORT_MAX_ROWS, Math.max(1, Math.floor(limit)));
  return {
    portfolioId: session.id,
    checked: sites.length,
    counts: changeReportCounts(rows),
    rows: rows.slice(0, max),
    notListed: Math.max(0, rows.length - max),
    radarArchive: archive,
    limitations: [
      "Newer aerial imagery is not checked here: that needs the online imagery catalogues. Run the change report in the app for it.",
      "Radar hail covers only the days on which the app ran (local KONRAD3D archive of the DWD), within 1 km of a location, after its last analysis. Radar shows where hail was likely, not damage.",
      "Open review points count a boundary to check and an aerial image older than two years; critical underwriting notices are counted only in the app.",
      ...(data.radarHail ? [] : ["The radar archive is not available."]),
    ],
  };
}

// --- Event exposure --------------------------------------------------------

export const EVENT_LIST_MAX = 20;
export const EVENT_SITES_MAX = 200;
export const EVENT_RADIUS_MAX_KM = 10;

/** An event as passed on: no cells, no geometry. */
export function eventInfo(summary: HailEventSummary): {
  id: string;
  source: string;
  name: string | null;
  start: string;
  end: string;
  maxClass: string;
  cells: number;
} {
  return {
    id: summary.id,
    source: summary.source,
    name: summary.name,
    start: new Date(summary.start).toISOString(),
    end: new Date(summary.end).toISOString(),
    maxClass: summary.maxClass,
    cells: summary.cells,
  };
}

/** Real events only: generated and drawn storms are scenarios, not events. */
export function realEvents(events: HailEventSummary[]): HailEventSummary[] {
  return events
    .filter((e) => e.source !== "simulation" && e.source !== "drawn")
    .sort((a, b) => b.start - a.start);
}

export interface EventExposureResult {
  portfolioId: string;
  event: ReturnType<typeof eventInfo>;
  radiusKm: number;
  /** Locations with coordinates that were tested. */
  checked: number;
  reached: number;
  sites: NoticeSite[];
  notListed: number;
  limitations: string[];
}

export function eventExposure(
  session: Session,
  detail: HailEventDetail,
  radiusKm: number = RADAR_HAIL_RADIUS_KM,
): EventExposureResult {
  const sites = session.dealerships.filter(
    (d) => Number.isFinite(d.lat) && Number.isFinite(d.lon),
  );
  const impact = computeHailEventImpact(
    detail.cells,
    sites.map((d) => ({ id: d.id, lat: d.lat, lon: d.lon, exposureEur: 0 })),
    { large: 0, hail: 0, mixed: 0 },
    radiusKm,
  );
  const names = new Map(sites.map((d) => [d.id, d.name]));
  const reached = noticeSites(impact.hits, names);
  return {
    portfolioId: session.id,
    event: eventInfo(detail.summary),
    radiusKm,
    checked: sites.length,
    reached: reached.length,
    sites: reached.slice(0, EVENT_SITES_MAX),
    notListed: Math.max(0, reached.length - EVENT_SITES_MAX),
    limitations: [
      "Radar shows where hail was likely, not damage; a listed location is not a loss.",
      "A location counts as reached when a hail cell outline passed within the radius of its coordinates.",
      ...detail.evidence.limitations,
    ],
  };
}
