import {
  marginalAccumulation,
  zoneCapacities,
  type CapacityStatus,
} from "./capacity";
import { isDeclined } from "./review-scope";
import {
  computeAccumulationClusters,
  dealershipHailZone,
  groupSummary,
  productLimitBreach,
  reinsuranceVerdict,
} from "./risk-math";
import type {
  AccumulationCluster,
  AnalyzedDealership,
  RiskParameters,
} from "./types";

/**
 * The underwriting notices the app marks as critical, as codes without
 * wording: what puts a location on the review list. The dashboard words the
 * same findings (UnderwritingMessages.tsx); the main process needs them for
 * the list it passes to other agents, where no translation is loaded. A test
 * holds both to the same answer. Screening hints, no underwriting decision.
 */
export const CRITICAL_NOTICES = [
  /** High hail score. */
  "hail",
  /** The medium damage scenario exceeds the maximum indemnity. */
  "limit",
  /** The accumulation is above the reinsurance check threshold. */
  "accumulation",
  /** The capacity of the accumulation or the hail zone is used up. */
  "capacity",
  /** The group's locations together are above the check threshold. */
  "group",
] as const;
export type CriticalNotice = (typeof CRITICAL_NOTICES)[number];

/** Hail score from which the hail notice is critical. */
export const CRITICAL_HAIL_SCORE = 60;

const clusterCache = new WeakMap<
  readonly AnalyzedDealership[],
  { parameters: RiskParameters; clusters: AccumulationCluster[] }
>();

/**
 * The accumulations around `d`. A review queue asks for every location of
 * the same portfolio, so they are formed once per list and parameters; a
 * location that is not (or no longer) in the list gets its own.
 */
function clustersFor(
  d: AnalyzedDealership,
  all: readonly AnalyzedDealership[],
  parameters: RiskParameters,
): AccumulationCluster[] {
  const form = (sites: AnalyzedDealership[]): AccumulationCluster[] =>
    computeAccumulationClusters(
      sites,
      parameters.accumulationRadiusKm,
      parameters,
    );
  const located = (o: AnalyzedDealership): boolean =>
    Number.isFinite(o.lat) && Number.isFinite(o.lon);
  if (!all.includes(d))
    return form([d, ...all.filter((o) => o.id !== d.id && located(o))]);
  const cached = clusterCache.get(all);
  if (cached?.parameters === parameters) return cached.clusters;
  const clusters = form(all.filter(located));
  clusterCache.set(all, { parameters, clusters });
  return clusters;
}

function accumulationCritical(
  d: AnalyzedDealership,
  all: readonly AnalyzedDealership[],
  parameters: RiskParameters,
): boolean {
  if (isDeclined(d)) return false;
  const cluster = clustersFor(d, all, parameters).find((c) =>
    c.memberIds.includes(d.id),
  );
  return (
    cluster != null &&
    cluster.count >= 2 &&
    reinsuranceVerdict(
      cluster.totalExposureEur,
      parameters.accumulationReinsureThresholdEur,
    ).reinsure
  );
}

function capacityCritical(
  d: AnalyzedDealership,
  all: AnalyzedDealership[],
  parameters: RiskParameters,
): boolean {
  if (!d.risk || isDeclined(d)) return false;
  const zone = dealershipHailZone(d)?.zone;
  const others = all.filter((o) => o.id !== d.id);
  const statuses: Array<CapacityStatus | undefined> = [
    marginalAccumulation(d, all, parameters)?.status,
    zone
      ? zoneCapacities([d, ...others], parameters)[zone - 1]?.use?.status
      : undefined,
  ];
  return statuses.includes("exhausted");
}

/** The critical notices of a location; empty when there is none. */
export function criticalNotices(
  d: AnalyzedDealership,
  all: AnalyzedDealership[],
  parameters: RiskParameters,
): CriticalNotice[] {
  const notices: CriticalNotice[] = [];
  const hail = d.risk?.perils.find((p) => p.peril === "hail")?.score;
  if (
    hail != null &&
    hail >= CRITICAL_HAIL_SCORE &&
    dealershipHailZone(d)?.zone != null
  )
    notices.push("hail");
  if (productLimitBreach(d, parameters).severity === "breach")
    notices.push("limit");
  if (accumulationCritical(d, all, parameters)) notices.push("accumulation");
  if (capacityCritical(d, all, parameters)) notices.push("capacity");
  const group = groupSummary(d, all, parameters);
  if (group && group.memberCount >= 2 && group.reinsure) notices.push("group");
  return notices;
}
