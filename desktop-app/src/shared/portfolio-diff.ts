import type { AnalyzedDealership, RiskParameters } from "./types";
import {
  computeAccumulationClusters,
  countedVehicles,
  dealershipHailZone,
  summedExposureEur,
  summedVehicles,
  summedEalEur,
} from "./risk-math";
import { matchRenewalRows } from "./renewal";
import { declinedCount, isDeclined, withoutDeclined } from "./review-scope";

/**
 * Location-by-location comparison of two portfolio states (the active
 * portfolio against a saved snapshot or another portfolio). Locations are
 * matched like a renewal import (`matchRenewalRows`): contract number, then
 * id, then address, then name, so a re-imported file with new ids still
 * lines up. A step with several candidates pairs nothing (a chain's
 * same-named branches are never swapped by guess), and each baseline
 * location is paired at most once. Pure and deterministic: the comparison
 * table and the optional AI explanation read the same result.
 */

export type DiffStatus = "added" | "removed" | "changed" | "unchanged";

/** A figure before and after; null where the site had none. */
export interface NumberDiff {
  from: number | null;
  to: number | null;
  delta: number;
}

export interface LocationDiff {
  /** Id in the current portfolio, or in the baseline for removed locations. */
  id: string;
  name: string;
  address?: string;
  status: DiffStatus;
  vehicles: NumberDiff;
  eal: NumberDiff;
  hailZone: { from: number | null; to: number | null };
  /** Vehicle exposure of the risk result (EUR). */
  exposure: NumberDiff;
  /** Declared value from the portfolio file (EUR). */
  assetValue: NumberDiff;
  /** Product limit (EUR). */
  limit: NumberDiff;
  /** Deductible per loss (EUR). */
  deductible: NumberDiff;
  /**
   * Exposure of the accumulation the site belongs to (two or more sites
   * within the accumulation radius); null when it stands alone or when no
   * parameters were given.
   */
  accumulation: { from: number | null; to: number | null };
  /** The site is declined on that side: listed, but in none of its totals. */
  declined: { from: boolean; to: boolean };
  /** Only for a location whose count, exposure or EAL changed. */
  differences: DiffReason[];
}

/**
 * Portfolio totals of one side of the comparison, without declined sites
 * (shared/review-scope.ts), as the dashboard and the reports count.
 */
export interface DiffSideTotals {
  sites: number;
  /** Declined sites the figures leave out. */
  declined: number;
  vehicles: number;
  exposure: number;
  eal: number;
  assetValue: number;
  limit: number;
  /** Accumulations of two or more sites (null without parameters). */
  accumulations: number | null;
  /** Exposure of the largest accumulation (null without parameters). */
  largestAccumulation: number | null;
}

export interface PortfolioDiff {
  rows: LocationDiff[];
  totals: {
    added: number;
    removed: number;
    changed: number;
    unchanged: number;
    /** After minus before, so sites declined on a side do not count there. */
    vehicleDelta: number;
    ealDelta: number;
  };
  /** Portfolio totals of the baseline and of the current portfolio. */
  before: DiffSideTotals;
  after: DiffSideTotals;
}

/**
 * What else differs between the two states of a location whose figures
 * changed. Says what is different, not how much each part explains.
 */
export const DIFF_REASONS = [
  "model",
  "parameters",
  "boundary",
  "image",
  "manualCount",
  "vehicleValue",
] as const;
export type DiffReason = (typeof DIFF_REASONS)[number];

function differences(
  from: AnalyzedDealership,
  to: AnalyzedDealership,
): DiffReason[] {
  const differs = <T>(
    pick: (d: AnalyzedDealership) => T | undefined,
  ): boolean => pick(from) !== pick(to);
  const model = differs((d) => d.risk?.modelVersion);
  const found: Record<DiffReason, boolean> = {
    model,
    // A new model version changes the parameters with it.
    parameters: !model && differs((d) => d.risk?.parametersId),
    boundary:
      differs((d) => d.boundary?.source) ||
      differs((d) => d.boundary && Math.round(d.boundary.areaSqm)),
    image:
      differs((d) => d.detection?.imagery?.chosen.capturedAt) ||
      differs((d) => d.detection?.imagery?.chosen.id),
    manualCount: differs((d) => d.detection?.manualVehicleCount),
    vehicleValue: differs((d) => d.vehicleValueEur),
  };
  return DIFF_REASONS.filter((reason) => found[reason]);
}

/** Parameters of each side, for the accumulations (radius and values). */
export interface DiffOptions {
  currentParameters?: RiskParameters;
  baselineParameters?: RiskParameters;
}

function vehicles(d: AnalyzedDealership | undefined): number | null {
  return countedVehicles(d?.detection);
}

function zone(d: AnalyzedDealership | undefined): number | null {
  return d ? (dealershipHailZone(d)?.zone ?? null) : null;
}

/** EAL changes below one euro are rounding, not a change. */
const EAL_EPSILON = 1;

function numberDiff(from: number | null, to: number | null): NumberDiff {
  return { from, to, delta: (to ?? 0) - (from ?? 0) };
}

/** Exposure of each site's accumulation (sites in clusters of ≥ 2). */
function accumulationBySite(
  sites: AnalyzedDealership[],
  parameters: RiskParameters | undefined,
): { bySite: Map<string, number>; count: number; largest: number } | null {
  if (!parameters) return null;
  const clusters = computeAccumulationClusters(
    sites.filter((d) => d.lat != null && d.lon != null),
    parameters.accumulationRadiusKm,
    parameters,
  ).filter((c) => c.count >= 2);
  const bySite = new Map<string, number>();
  let largest = 0;
  for (const c of clusters) {
    largest = Math.max(largest, c.totalExposureEur);
    for (const id of c.memberIds) bySite.set(id, c.totalExposureEur);
  }
  return { bySite, count: clusters.length, largest };
}

function sideTotals(
  sites: AnalyzedDealership[],
  accumulation: ReturnType<typeof accumulationBySite>,
): DiffSideTotals {
  let vehicleSum = 0;
  let exposure = 0;
  let eal = 0;
  let assetValue = 0;
  let limit = 0;
  const counted = withoutDeclined(sites);
  for (const d of counted) {
    vehicleSum += vehicles(d) == null ? 0 : summedVehicles(d);
    exposure += summedExposureEur(d);
    eal += summedEalEur(d);
    assetValue += d.assetValue ?? 0;
    limit += d.productLimitEur ?? 0;
  }
  return {
    sites: counted.length,
    declined: declinedCount(sites),
    vehicles: vehicleSum,
    exposure,
    eal,
    assetValue,
    limit,
    accumulations: accumulation?.count ?? null,
    largestAccumulation: accumulation ? accumulation.largest : null,
  };
}

/** Whether a contract figure (declared value, limit, deductible) moved. */
function contractMoved(a: NumberDiff): boolean {
  return a.from !== a.to;
}

export function diffPortfolios(
  current: AnalyzedDealership[],
  baseline: AnalyzedDealership[],
  options: DiffOptions = {},
): PortfolioDiff {
  const accCurrent = accumulationBySite(current, options.currentParameters);
  const accBaseline = accumulationBySite(
    baseline,
    options.baselineParameters ?? options.currentParameters,
  );
  const accOf = (
    acc: ReturnType<typeof accumulationBySite>,
    d: AnalyzedDealership | undefined,
  ): number | null => (acc && d ? (acc.bySite.get(d.id) ?? null) : null);
  const byId = new Map(baseline.map((d) => [d.id, d]));
  // Same pairing as the renewal import: contract number first, so two
  // branches of a chain with the same name keep their own baseline row.
  const matches = matchRenewalRows(current, baseline);
  const matched = new Set<AnalyzedDealership>();

  const rows: LocationDiff[] = current.map((d, index) => {
    const match = matches[index];
    const base =
      match.kind === "matched" ? byId.get(match.existingId) : undefined;
    if (base) matched.add(base);
    const vFrom = vehicles(base);
    const vTo = vehicles(d);
    const eFrom = base ? (base.risk?.eal ?? null) : null;
    const eTo = d.risk?.eal ?? null;
    const zFrom = zone(base);
    const zTo = zone(d);
    const vehicleDelta = (vTo ?? 0) - (vFrom ?? 0);
    const ealDelta = (eTo ?? 0) - (eFrom ?? 0);
    const assetValue = numberDiff(
      base ? (base.assetValue ?? null) : null,
      d.assetValue ?? null,
    );
    const limit = numberDiff(
      base ? (base.productLimitEur ?? null) : null,
      d.productLimitEur ?? null,
    );
    const deductible = numberDiff(
      base ? (base.deductibleEur ?? null) : null,
      d.deductibleEur ?? null,
    );
    const status: DiffStatus = !base
      ? "added"
      : vehicleDelta !== 0 ||
          Math.abs(ealDelta) >= EAL_EPSILON ||
          zFrom !== zTo ||
          contractMoved(assetValue) ||
          contractMoved(limit) ||
          contractMoved(deductible) ||
          isDeclined(base) !== isDeclined(d)
        ? "changed"
        : "unchanged";
    const exposure = numberDiff(
      base ? (base.risk?.exposureEur ?? null) : null,
      d.risk?.exposureEur ?? null,
    );
    const figuresMoved =
      vehicleDelta !== 0 ||
      Math.abs(ealDelta) >= EAL_EPSILON ||
      Math.abs(exposure.delta) >= EAL_EPSILON;
    return {
      id: d.id,
      name: d.name,
      ...(d.address ? { address: d.address } : {}),
      status,
      vehicles: { from: vFrom, to: vTo, delta: vehicleDelta },
      eal: { from: eFrom, to: eTo, delta: ealDelta },
      hailZone: { from: zFrom, to: zTo },
      exposure,
      assetValue,
      limit,
      deductible,
      accumulation: {
        from: accOf(accBaseline, base),
        to: accOf(accCurrent, d),
      },
      declined: { from: base ? isDeclined(base) : false, to: isDeclined(d) },
      differences: base && figuresMoved ? differences(base, d) : [],
    };
  });

  for (const base of baseline) {
    if (matched.has(base)) continue;
    const vFrom = vehicles(base);
    const eFrom = base.risk?.eal ?? null;
    rows.push({
      id: base.id,
      name: base.name,
      ...(base.address ? { address: base.address } : {}),
      status: "removed",
      vehicles: { from: vFrom, to: null, delta: -(vFrom ?? 0) },
      eal: { from: eFrom, to: null, delta: -(eFrom ?? 0) },
      hailZone: { from: zone(base), to: null },
      exposure: numberDiff(base.risk?.exposureEur ?? null, null),
      assetValue: numberDiff(base.assetValue ?? null, null),
      limit: numberDiff(base.productLimitEur ?? null, null),
      deductible: numberDiff(base.deductibleEur ?? null, null),
      accumulation: { from: accOf(accBaseline, base), to: null },
      declined: { from: isDeclined(base), to: false },
      differences: [],
    });
  }

  const count = (status: DiffStatus): number =>
    rows.filter((r) => r.status === status).length;
  const before = sideTotals(baseline, accBaseline);
  const after = sideTotals(current, accCurrent);
  return {
    rows,
    totals: {
      added: count("added"),
      removed: count("removed"),
      changed: count("changed"),
      unchanged: count("unchanged"),
      vehicleDelta: after.vehicles - before.vehicles,
      ealDelta: after.eal - before.eal,
    },
    before,
    after,
  };
}

/** Most changed locations listed in the facts for the AI explanation. */
export const DIFF_FACT_ROWS = 15;

/**
 * Plain-text facts for the optional AI explanation: totals and the largest
 * changes by absolute EAL delta. The model only explains these lines; every
 * figure in them was computed here.
 */
export function portfolioDiffFacts(
  diff: PortfolioDiff,
  baselineName: string,
): string {
  const round = (n: number | null): string =>
    n == null ? "–" : String(Math.round(n));
  const t = diff.totals;
  const lines = [
    `Baseline: ${baselineName}`,
    `Locations added: ${t.added}, removed: ${t.removed}, changed: ${t.changed}, unchanged: ${t.unchanged}`,
    `Total vehicle change: ${round(t.vehicleDelta)}`,
    `Total hail EAL change (EUR): ${round(t.ealDelta)}`,
    `Total exposure (EUR): ${round(diff.before.exposure)} → ${round(diff.after.exposure)}`,
    `Total declared value (EUR): ${round(diff.before.assetValue)} → ${round(diff.after.assetValue)}`,
    `Total product limit (EUR): ${round(diff.before.limit)} → ${round(diff.after.limit)}`,
    ...(diff.before.declined + diff.after.declined > 0
      ? [
          `Declined sites, not in the totals: ${diff.before.declined} → ${diff.after.declined}`,
        ]
      : []),
  ];
  const notable = diff.rows
    .filter((r) => r.status !== "unchanged")
    .sort((a, b) => Math.abs(b.eal.delta) - Math.abs(a.eal.delta))
    .slice(0, DIFF_FACT_ROWS);
  if (notable.length > 0) {
    lines.push("Largest changes:");
    for (const r of notable) {
      lines.push(
        `- ${r.name} (${r.status}): vehicles ${round(r.vehicles.from)} → ${round(r.vehicles.to)}, hail EAL ${round(r.eal.from)} → ${round(r.eal.to)} EUR, hail zone ${r.hailZone.from ?? "–"} → ${r.hailZone.to ?? "–"}${r.differences.length > 0 ? `, also different: ${r.differences.join(", ")}` : ""}`,
      );
    }
  }
  return lines.join("\n");
}
