import { z } from "zod";
import type { AsIfSite } from "./as-if-history";
import { hasEalBasis } from "./estimates";
import {
  HailEventCellSchema,
  MAX_EVENT_CELLS,
  bboxCenterLat,
  classDamageFromParameters,
  computeHailEventImpact,
  eventSiteScope,
  shiftCells,
  type EventShift,
  type HailEventDetail,
  type HailEventSource,
} from "./hail-events";
import {
  contractTerms,
  isAssumedLotEstimate,
  netEventLossEur,
  summedExposureEur,
} from "./risk-math";
import { isDeclined } from "./review-scope";
import type { RadarHailClass } from "./radar-hail";
import type { AnalyzedDealership, RiskParameters } from "./types";

/**
 * The hit list of a hail event as a file (CL-9, KR-16): the same scope,
 * reach and stress-test loss as the event card, plus the net view per site.
 * Pure and deterministic; the main process computes it from the stored
 * portfolio, so the window sends no rows. Methodology: docs/risk-model.md,
 * "Exporting an event".
 */

/** Largest distance a storm can be moved in a request (km per axis). */
const MAX_SHIFT_KM = 20_000;

export const EventShiftSchema = z.object({
  eastKm: z.number().min(-MAX_SHIFT_KM).max(MAX_SHIFT_KM),
  northKm: z.number().min(-MAX_SHIFT_KM).max(MAX_SHIFT_KM),
});

/**
 * A storm that exists only in the window. Its source can only be a
 * synthetic one: a real event is named by id and read in the main process,
 * so the window cannot pass a generated storm off as a real one.
 */
export const GeneratedStormSchema = z.object({
  source: z.enum(["simulation", "drawn"]),
  name: z.string().max(200),
  cells: z.array(HailEventCellSchema).min(1).max(MAX_EVENT_CELLS),
  /** Tracks compared, when the storm is the result of a search. */
  searched: z.number().int().nonnegative().max(1_000_000).optional(),
});
export type GeneratedStorm = z.infer<typeof GeneratedStormSchema>;

/** Error of an export whose stored event no longer exists. */
export const HAIL_EVENT_GONE = "HAIL_EVENT_GONE";

/**
 * What kind of event the file describes. `moved` covers a real or imported
 * storm shifted on the map: it did not happen like this.
 */
export type EventReality =
  "real" | "imported" | "simulation" | "drawn" | "moved";

export function eventReality(
  source: HailEventSource,
  shift: EventShift,
): EventReality {
  if (source === "simulation" || source === "drawn") return source;
  if (isShifted(shift)) return "moved";
  return source === "import" ? "imported" : "real";
}

export function isShifted(shift: EventShift): boolean {
  return shift.eastKm !== 0 || shift.northKm !== 0;
}

/** Points a reader of a row has to know, in print order. */
export type EventRowRemark =
  | "newBusiness"
  | "declined"
  | "notAnalyzed"
  | "noVehicleCount"
  | "deductibleText";

export interface EventExportRow {
  /** 1 = largest gross loss. */
  rank: number;
  site: AnalyzedDealership;
  existingBusiness: boolean;
  hailClass: RadarHailClass;
  distanceKm: number;
  /** First time reached (Unix ms); null for a footprint without times. */
  firstAt: number | null;
  /** Null when the site has no analysis result. */
  exposureEur: number | null;
  damageRate: number;
  grossLossEur: number | null;
  /** Gross less the deductible (EUR), at most the maximum indemnity. */
  netLossEur: number | null;
  remarks: EventRowRemark[];
}

export interface EventExport {
  reality: EventReality;
  rows: EventExportRow[];
  totals: {
    sites: number;
    existingBusiness: number;
    exposureEur: number;
    grossLossEur: number;
    netLossEur: number;
  };
  /** Sites of the counted scope (reached or not). */
  sitesChecked: number;
  /** New business reached while it is not counted. */
  newBusinessLeftOut: number;
  /** Rows whose net figure ignores a deductible stated only as text. */
  deductibleTextRows: number;
}

export function buildEventExport(
  event: Pick<HailEventDetail, "summary" | "cells">,
  dealerships: readonly AnalyzedDealership[],
  parameters: RiskParameters,
  options: {
    shift: EventShift;
    radiusKm: number;
    includeNewBusiness: boolean;
  },
): EventExport {
  const { summary } = event;
  const damage = classDamageFromParameters(parameters);
  const cells = shiftCells(
    event.cells,
    options.shift,
    bboxCenterLat(summary.bbox),
  );
  const located = dealerships
    .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lon))
    .map((d) => ({
      id: d.id,
      lat: d.lat,
      lon: d.lon,
      // A fallback circle is no lot: 0, as in every sum over sites.
      exposureEur: summedExposureEur(d),
      insured: d.insured,
    }));
  const { counted, left } = eventSiteScope(located, options.includeNewBusiness);
  const impact = computeHailEventImpact(
    cells,
    counted,
    damage,
    options.radiusKm,
  );
  const byId = new Map(dealerships.map((d) => [d.id, d]));
  const rows = [...impact.hits]
    .sort(
      (a, b) =>
        b.lossEur - a.lossEur ||
        a.firstAt - b.firstAt ||
        a.id.localeCompare(b.id),
    )
    .flatMap((hit): Array<Omit<EventExportRow, "rank">> => {
      const site = byId.get(hit.id);
      if (!site) return [];
      const analyzed = site.risk != null;
      const existingBusiness = site.insured === true;
      const remarks: EventRowRemark[] = [];
      if (!existingBusiness) remarks.push("newBusiness");
      if (isDeclined(site)) remarks.push("declined");
      if (!analyzed) remarks.push("notAnalyzed");
      else if (!hasEalBasis(site) || isAssumedLotEstimate(site))
        remarks.push("noVehicleCount");
      if (site.deductibleText?.trim()) remarks.push("deductibleText");
      return [
        {
          site,
          existingBusiness,
          hailClass: hit.hailClass,
          distanceKm: hit.distanceKm,
          firstAt: summary.timed ? hit.firstAt : null,
          exposureEur: analyzed ? hit.exposureEur : null,
          damageRate: damage[hit.hailClass],
          grossLossEur: analyzed ? hit.lossEur : null,
          netLossEur: analyzed
            ? Math.round(netEventLossEur(hit.lossEur, contractTerms(site)))
            : null,
          remarks,
        },
      ];
    })
    .map((row, i) => ({ rank: i + 1, ...row }));
  return {
    reality: eventReality(summary.source, options.shift),
    rows,
    totals: {
      sites: rows.length,
      existingBusiness: rows.filter((r) => r.existingBusiness).length,
      exposureEur: rows.reduce((s, r) => s + (r.exposureEur ?? 0), 0),
      grossLossEur: rows.reduce((s, r) => s + (r.grossLossEur ?? 0), 0),
      netLossEur: rows.reduce((s, r) => s + (r.netLossEur ?? 0), 0),
    },
    sitesChecked: counted.length,
    newBusinessLeftOut:
      left.length === 0
        ? 0
        : computeHailEventImpact(cells, left, damage, options.radiusKm).hits
            .length,
    deductibleTextRows: rows.filter((r) => r.remarks.includes("deductibleText"))
      .length,
  };
}

/**
 * The sites the as-if history is computed for: analysed and located. One
 * rule for the dashboard tile and its export.
 */
export function asIfSitesOf(
  dealerships: readonly AnalyzedDealership[],
): AsIfSite[] {
  return dealerships
    .filter((d) => d.risk && Number.isFinite(d.lat) && Number.isFinite(d.lon))
    .map((d) => ({
      id: d.id,
      lat: d.lat,
      lon: d.lon,
      exposureEur: Math.max(0, summedExposureEur(d)),
    }));
}
