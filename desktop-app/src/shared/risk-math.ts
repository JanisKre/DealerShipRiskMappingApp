import type {
  AccumulationCluster,
  AnalyzedDealership,
  ClusterRiskEntry,
  DetectionResult,
  HailstormScenario,
  HailZone,
  HailRiskTier,
  PmlResult,
  ScenarioImpact,
} from "./types";
import { ACCUMULATION_REINSURE_THRESHOLD_EUR } from "./constants";
import { DEFAULT_RISK_PARAMETERS } from "./parameters";
import type { RiskParameters } from "./types";
import { EARTH_RADIUS_KM, haversineKm } from "./geo";
import {
  DETECTION_MAX_RESOLUTION_M,
  STATE_DOP_SERVICES,
} from "./imagery-sources";
import { withoutDeclined } from "./review-scope";

/** Returns the count used for underwriting, preferring a human adjustment. */
export function effectiveVehicleCount(
  detection: DetectionResult | undefined,
): number {
  return detection?.manualVehicleCount ?? detection?.vehicleCount ?? 0;
}

/**
 * Portfolio aggregate math (PML, cluster heatmap, scenario impact).
 * Pure functions without I/O — computed from the portfolio in the renderer,
 * ported exactly from the original (riskScoring/clusterRisk/scenarioSimulation),
 * but mapped onto this app's hail score model:
 *   - Exposure comes from risk.exposureEur (vehicle value on-site)
 *   - EAL comes from risk.eal
 *   - Risk level is tracked via risk.overallScore (0..100) instead of RiskLevel
 */

/** Great-circle distance in km (haversine, shared/geo.ts). */
export { haversineKm };

function exposureOf(d: Pick<AnalyzedDealership, "risk">): number {
  return d.risk?.exposureEur ?? 0;
}

/**
 * A site whose lot is only the fallback circle, so that its figures follow
 * from the assumed radius: lot area ÷ space per vehicle (150 m make some
 * 2 900 vehicles), or whatever the detector counted within the circle, the
 * street and the neighbours included (123 vehicles at a workshop with 3 in
 * the check of December 2026). They are shown at the site but enter no sum
 * over sites. A reviewed count, a declared value or a boundary a user
 * confirmed is a figure of its own and does count.
 */
export function isAssumedLotEstimate(
  d: Pick<AnalyzedDealership, "boundary" | "detection" | "assetValue">,
): boolean {
  if (d.boundary?.source !== "synthetic" || d.boundary.confirmedAt != null)
    return false;
  const source = exposureSource(d.detection, d.assetValue);
  return source === "areaEstimate" || source === "detected";
}

/** Hail EAL of a site as it enters a sum over sites (EUR per year). */
export function summedEalEur(d: AnalyzedDealership): number {
  return isAssumedLotEstimate(d) ? 0 : (d.risk?.eal ?? 0);
}

/** Exposure of a site as it enters a sum over sites (EUR). */
export function summedExposureEur(d: AnalyzedDealership): number {
  return isAssumedLotEstimate(d) ? 0 : exposureOf(d);
}

/** Vehicles of a site as they enter a sum over sites. */
export function summedVehicles(d: AnalyzedDealership): number {
  return isAssumedLotEstimate(d) ? 0 : effectiveVehicleCount(d.detection);
}

function hailScoreOf(d: AnalyzedDealership): number {
  return d.risk?.perils.find((p) => p.peril === "hail")?.score ?? 0;
}

/**
 * Mean hail score of the analysed locations only: a site without a risk
 * assessment has no score, not a score of 0. 0 when none is analysed.
 */
function meanHailScoreOf(members: readonly AnalyzedDealership[]): number {
  const scores = members.filter((m) => m.risk).map(hailScoreOf);
  return scores.length ? scores.reduce((s, x) => s + x, 0) / scores.length : 0;
}

/** Stable, short hash (djb2) of a string — for deterministic IDs. */
function shortHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/**
 * Probable Maximum Loss for a return period.
 * Finds the cluster with the highest total exposure within
 * PML_CLUSTER_RADIUS_KM and applies the return-period damage fraction.
 */
export function computePML(
  dealerships: AnalyzedDealership[],
  returnPeriod: 10 | 50 | 100,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): PmlResult {
  const withExposure = dealerships.filter((d) => summedExposureEur(d) > 0);

  let bestClusterExposure = 0;
  let bestClusterCount = 0;

  for (const anchor of withExposure) {
    const inCluster = withExposure.filter(
      (d) =>
        haversineKm(anchor.lat, anchor.lon, d.lat, d.lon) <=
        parameters.pmlClusterRadiusKm,
    );
    const clusterExposure = inCluster.reduce(
      (sum, d) => sum + summedExposureEur(d),
      0,
    );
    if (clusterExposure > bestClusterExposure) {
      bestClusterExposure = clusterExposure;
      bestClusterCount = inCluster.length;
    }
  }

  return {
    returnPeriod,
    estimatedLossEur: Math.round(
      bestClusterExposure *
        {
          10: parameters.pmlDamageFraction10,
          50: parameters.pmlDamageFraction50,
          100: parameters.pmlDamageFraction100,
        }[returnPeriod],
    ),
    dealershipsInScenario: bestClusterCount,
    clusterRadiusKm: parameters.pmlClusterRadiusKm,
  };
}

/** Groups dealerships into lat/lon grid cells and aggregates EAL + max score. */
export function computeClusterRisk(
  dealerships: AnalyzedDealership[],
  gridSizeDeg = 0.5,
): ClusterRiskEntry[] {
  const cells = new Map<
    string,
    {
      totalEalEur: number;
      count: number;
      maxScore: number;
      lats: number[];
      lons: number[];
    }
  >();

  for (const d of dealerships) {
    const gridLat = Math.floor(d.lat / gridSizeDeg) * gridSizeDeg;
    const gridLon = Math.floor(d.lon / gridSizeDeg) * gridSizeDeg;
    const key = `${gridLat.toFixed(4)}_${gridLon.toFixed(4)}`;

    const eal = summedEalEur(d);
    const score = d.risk?.overallScore ?? 0;

    const existing = cells.get(key);
    if (existing) {
      existing.totalEalEur += eal;
      existing.count += 1;
      existing.maxScore = Math.max(existing.maxScore, score);
      existing.lats.push(d.lat);
      existing.lons.push(d.lon);
    } else {
      cells.set(key, {
        totalEalEur: eal,
        count: 1,
        maxScore: score,
        lats: [d.lat],
        lons: [d.lon],
      });
    }
  }

  return Array.from(cells.entries()).map(([cellId, cell]) => ({
    cellId,
    centerLat: cell.lats.reduce((a, b) => a + b, 0) / cell.lats.length,
    centerLon: cell.lons.reduce((a, b) => a + b, 0) / cell.lons.length,
    totalEalEur: Math.round(cell.totalEalEur),
    dealershipCount: cell.count,
    maxScore: cell.maxScore,
  }));
}

// --- Hailstorm scenario ------------------------------------------------------

/**
 * Distance from point P to segment AB, in km. The nearest point on AB is
 * found in a local frame where a degree of longitude is shortened by
 * cos(latitude), as on the ground; in raw degrees it lands off the true
 * foot point on a diagonal track and the corridor came out up to 7 %
 * narrower than set (at 50° N).
 */
export function pointToSegmentDistKm(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number,
): number {
  const kx = Math.cos((pLat * Math.PI) / 180);
  const abLat = bLat - aLat;
  const abLon = (bLon - aLon) * kx;
  const apLat = pLat - aLat;
  const apLon = (pLon - aLon) * kx;
  const ab2 = abLat ** 2 + abLon ** 2;
  if (ab2 === 0) return haversineKm(pLat, pLon, aLat, aLon);
  const t = Math.max(0, Math.min(1, (apLat * abLat + apLon * abLon) / ab2));
  return haversineKm(
    pLat,
    pLon,
    aLat + t * (bLat - aLat),
    aLon + t * (bLon - aLon),
  );
}

function isInCorridor(
  lat: number,
  lon: number,
  path: [number, number][],
  halfWidthKm: number,
): boolean {
  for (let i = 0; i < path.length - 1; i++) {
    const [aLon, aLat] = path[i];
    const [bLon, bLat] = path[i + 1];
    if (pointToSegmentDistKm(lat, lon, aLat, aLon, bLat, bLon) <= halfWidthKm)
      return true;
  }
  return false;
}

export function computeScenarioImpact(
  scenario: HailstormScenario,
  dealerships: AnalyzedDealership[],
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): ScenarioImpact {
  const halfWidth = scenario.widthKm / 2;
  const affected = dealerships.filter((d) =>
    isInCorridor(d.lat, d.lon, scenario.pathCoordinates, halfWidth),
  );

  const exposureMultiplier = scenario.exposureMultiplier ?? 1;
  const totalExposureEur =
    affected.reduce((sum, d) => sum + summedExposureEur(d), 0) *
    exposureMultiplier;
  const damageFraction =
    {
      LOW: parameters.scenarioDamageLow,
      MEDIUM: parameters.scenarioDamageMedium,
      HIGH: parameters.scenarioDamageHigh,
      EXTREME: parameters.scenarioDamageExtreme,
    }[scenario.intensityLevel] ?? parameters.scenarioDamageMedium;

  return {
    affectedDealershipIds: affected.map((d) => d.id),
    totalExposureEur,
    estimatedLossEur: Math.round(totalExposureEur * damageFraction),
    scenario,
    modelVersion: scenario.modelVersion ?? "scenario-screening-0.2.0",
    assumptions: scenario.assumptions ?? [
      "All affected locations experience the selected corridor intensity",
      `Exposure multiplier: ${exposureMultiplier.toFixed(2)}`,
    ],
    evidence: [
      {
        source: "Portfolio geometry",
        retrievedAt: new Date().toISOString(),
        method: "distance-to-path corridor screening",
        confidence: 0.8,
        fallbackUsed: false,
        limitations: [
          "Scenario loss is a deterministic stress estimate, not a catastrophe simulation",
        ],
      },
    ],
  };
}

// --- Accumulation of a single location (underwriting) -----------------------

/** An insured neighbor with distance to the subject. */
export interface NearbyInsured {
  dealership: AnalyzedDealership;
  distanceKm: number;
}

/**
 * Already-insured locations within `radiusKm` of the subject (the subject
 * itself excluded), sorted ascending by distance.
 */
export function nearbyInsured(
  subject: AnalyzedDealership,
  all: AnalyzedDealership[],
  radiusKm: number,
): NearbyInsured[] {
  return all
    .filter((d) => d.id !== subject.id && d.insured === true)
    .map((d) => ({
      dealership: d,
      distanceKm: haversineKm(subject.lat, subject.lon, d.lat, d.lon),
    }))
    .filter((n) => n.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

export interface AccumulationVerdict {
  radiusKm: number;
  neighborCount: number;
  /** Accumulated exposure (subject + insured neighbors) within the radius, EUR. */
  accumulatedExposureEur: number;
  /** Reinsurance recommended (accumulation above threshold)? */
  reinsure: boolean;
  /**
   * Pricing signal from the accumulation density: more accumulation ->
   * higher price. Null when no reinsurance threshold is set.
   */
  pricingHint: PricingHint | null;
}

/**
 * Assesses the accumulation risk of a subject based on the insured neighbors
 * within the radius. Reinsurance is recommended once the accumulated exposure
 * reaches the threshold; the pricing hint scales with the accumulation
 * density (below 50% of the threshold -> low, 50..100% -> normal, from 100%
 * -> high, i.e. exactly where reinsurance is recommended).
 */
export function accumulationVerdict(
  subject: AnalyzedDealership,
  neighbors: NearbyInsured[],
  radiusKm: number,
  reinsureThresholdEur: number = ACCUMULATION_REINSURE_THRESHOLD_EUR,
): AccumulationVerdict {
  const accumulatedExposureEur =
    summedExposureEur(subject) +
    neighbors.reduce((sum, n) => sum + summedExposureEur(n.dealership), 0);

  return {
    radiusKm,
    neighborCount: neighbors.length,
    accumulatedExposureEur: Math.round(accumulatedExposureEur),
    ...reinsuranceVerdict(accumulatedExposureEur, reinsureThresholdEur),
  };
}

export type PricingHint = "low" | "normal" | "high";

/**
 * Reinsurance flag and pricing signal from accumulated exposure / threshold.
 * "high" starts at 1, the same point where `reinsure` turns true. A
 * threshold of 0 or less counts as not set (as a capacity does in
 * capacity.ts): no recommendation and no pricing signal, instead of a
 * division by zero that read as "reinsure" with a "low" price.
 */
export function reinsuranceVerdict(
  exposureEur: number,
  thresholdEur: number,
): { reinsure: boolean; pricingHint: PricingHint | null } {
  if (!(thresholdEur > 0)) return { reinsure: false, pricingHint: null };
  const ratio = exposureEur / thresholdEur;
  return {
    reinsure: ratio >= 1,
    pricingHint: ratio >= 1 ? "high" : ratio >= 0.5 ? "normal" : "low",
  };
}

export interface ProductLimitBreach {
  severity: "none" | "warning" | "breach";
  limitEur: number | null;
  exposureEur: number;
  /** Medium loss scenario of the site, gross (EUR). */
  midEventLossEur: number;
  /** The same scenario net of deductible and maximum indemnity (EUR). */
  midEventNetLossEur: number;
}

/**
 * Checks the maximum indemnity (`productLimitEur`, the coverage cap per
 * site; not the sum insured, which is `assetValue`) against the exposure
 * (sum of insured vehicle values). `breach` when the exposure reaches or
 * exceeds the limit (the location cannot be fully covered); `warning` from
 * 70% of the limit (approaching the cap). The modeled loss of a mid-size
 * nat-cat event is provided as context.
 */
export function productLimitBreach(
  subject: AnalyzedDealership,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): ProductLimitBreach {
  const limitEur = subject.productLimitEur ?? null;
  const exposureEur = exposureOf(subject);
  // Same damage fraction as the accumulation loss scenario, so an edited
  // parameter changes both.
  const midEventLossEur = Math.round(
    exposureEur * parameters.scenarioDamageMedium,
  );
  const midEventNetLossEur = Math.round(
    netEventLossEur(midEventLossEur, contractTerms(subject)),
  );

  if (limitEur == null || limitEur <= 0) {
    return {
      severity: "none",
      limitEur,
      exposureEur,
      midEventLossEur,
      midEventNetLossEur,
    };
  }

  let severity: ProductLimitBreach["severity"] = "none";
  if (exposureEur >= limitEur) {
    severity = "breach";
  } else if (exposureEur >= 0.7 * limitEur) {
    severity = "warning";
  }

  return {
    severity,
    limitEur,
    exposureEur,
    midEventLossEur,
    midEventNetLossEur,
  };
}

// --- Group dealerships (corporate/chain network) -----------------------------

export interface GroupSummary {
  group: string;
  memberCount: number;
  /** Declined locations: in the counts, left out of every figure below. */
  declinedCount: number;
  insuredCount: number;
  /** Accumulated exposure of all group locations, EUR. */
  totalExposureEur: number;
  totalVehicles: number;
  totalEalEur: number;
  maxHailScore: number;
  meanHailScore: number;
  /** Number of locations that reach/exceed their product limit. */
  productLimitBreaches: number;
  /** Reinsurance recommended for the group (total exposure above threshold)? */
  reinsure: boolean;
  /** Pricing signal from the group's total exposure; null without threshold. */
  pricingHint: PricingHint | null;
}

/**
 * Aggregates all locations of the same group into one overall view —
 * independent of spatial distance, since a group is a single customer
 * relationship (unlike radius-based accumulation). Declined locations stay in
 * the counts but not in the figures (shared/review-scope.ts). Reinsurance is
 * recommended once the group's total exposure exceeds the threshold; the
 * pricing hint scales analogously to `accumulationVerdict`. Returns `null`
 * if the subject is not assigned to any group.
 */
export function groupSummary(
  subject: AnalyzedDealership,
  all: AnalyzedDealership[],
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): GroupSummary | null {
  const reinsureThresholdEur = parameters.accumulationReinsureThresholdEur;
  if (!subject.group) return null;
  const members = all.filter((d) => d.group === subject.group);
  const count = members.length;
  if (count === 0) return null;

  const counted = withoutDeclined(members);
  const totalExposureEur = counted.reduce(
    (s, m) => s + summedExposureEur(m),
    0,
  );
  const hailScores = counted.map(hailScoreOf);

  return {
    group: subject.group,
    memberCount: count,
    declinedCount: count - counted.length,
    insuredCount: members.filter((m) => m.insured === true).length,
    totalExposureEur: Math.round(totalExposureEur),
    totalVehicles: counted.reduce((s, m) => s + summedVehicles(m), 0),
    totalEalEur: Math.round(counted.reduce((s, m) => s + summedEalEur(m), 0)),
    maxHailScore: Math.max(0, ...hailScores),
    meanHailScore: Math.round(meanHailScoreOf(counted)),
    productLimitBreaches: counted.filter(
      (m) => productLimitBreach(m, parameters).severity === "breach",
    ).length,
    ...reinsuranceVerdict(totalExposureEur, reinsureThresholdEur),
  };
}

// --- Accumulation clusters (portfolio-wide) ----------------------------------

/**
 * Deterministic neighborhood clusters: locations connected via a chain of
 * pairs within `radiusKm` form a cluster (union-find / single-linkage).
 * Aggregates size/value/hail and the loss scenario (`natCatKpiEur` =
 * exposure x the medium scenario damage fraction, gross; `natCatKpiNetEur`
 * net of each member's deductible and maximum indemnity). The stable
 * clusterId is derived deterministically from the sorted member IDs. Result
 * sorted descending by the gross scenario (largest first). Sites the
 * underwriter declined are left out: they neither join nor link an
 * accumulation (shared/review-scope.ts).
 */
export function computeAccumulationClusters(
  sites: AnalyzedDealership[],
  radiusKm: number,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): AccumulationCluster[] {
  const dealerships = withoutDeclined(sites);
  const n = dealerships.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  // Sweep by latitude instead of testing every pair: two points are never
  // closer than their north-south distance, so only neighbours within the
  // radius in latitude need the exact distance. Same pairs, same clusters,
  // but near-linear for a portfolio spread over a country.
  const order: number[] = [];
  for (let i = 0; i < n; i++) {
    if (
      Number.isFinite(dealerships[i].lat) &&
      Number.isFinite(dealerships[i].lon)
    )
      order.push(i);
  }
  order.sort((a, b) => dealerships[a].lat - dealerships[b].lat);
  const latWindowDeg = (radiusKm / EARTH_RADIUS_KM) * (180 / Math.PI) + 1e-9;
  for (let a = 0; a < order.length; a++) {
    const from = dealerships[order[a]];
    for (let b = a + 1; b < order.length; b++) {
      const to = dealerships[order[b]];
      if (to.lat - from.lat > latWindowDeg) break;
      const i = Math.min(order[a], order[b]);
      const j = Math.max(order[a], order[b]);
      const dist = haversineKm(
        dealerships[i].lat,
        dealerships[i].lon,
        dealerships[j].lat,
        dealerships[j].lon,
      );
      if (dist <= radiusKm) union(i, j);
    }
  }

  const groups = new Map<number, AnalyzedDealership[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const arr = groups.get(root) ?? [];
    arr.push(dealerships[i]);
    groups.set(root, arr);
  }

  const clusters: AccumulationCluster[] = [];
  for (const members of groups.values()) {
    const count = members.length;
    const memberIds = members.map((m) => m.id).sort();
    const totalVehicles = members.reduce((s, m) => s + summedVehicles(m), 0);
    const totalExposureEur = members.reduce(
      (s, m) => s + summedExposureEur(m),
      0,
    );
    const totalEalEur = members.reduce((s, m) => s + summedEalEur(m), 0);
    const maxHailScore = Math.max(0, ...members.map(hailScoreOf));
    const meanHailScore = meanHailScoreOf(members);
    const natCatKpiEur = Math.round(
      totalExposureEur * parameters.scenarioDamageMedium,
    );
    // Net: each member's own deductible and maximum indemnity per event.
    const natCatKpiNetEur = Math.round(
      members.reduce(
        (s, m) =>
          s +
          netEventLossEur(
            summedExposureEur(m) * parameters.scenarioDamageMedium,
            contractTerms(m),
          ),
        0,
      ),
    );

    // Dominant sales partner (most frequent) in the cluster.
    const partnerCounts = new Map<string, number>();
    for (const m of members) {
      if (m.salesPartner)
        partnerCounts.set(
          m.salesPartner,
          (partnerCounts.get(m.salesPartner) ?? 0) + 1,
        );
    }
    let dominantSalesPartner: string | undefined;
    let best = 0;
    for (const [partner, c] of partnerCounts) {
      if (c > best) {
        best = c;
        dominantSalesPartner = partner;
      }
    }

    clusters.push({
      clusterId: memberIds.length
        ? `AC-${shortHash(memberIds.join("|"))}`
        : "empty",
      memberIds,
      count,
      centerLat: members.reduce((s, m) => s + m.lat, 0) / count,
      centerLon: members.reduce((s, m) => s + m.lon, 0) / count,
      totalVehicles,
      totalExposureEur: Math.round(totalExposureEur),
      totalEalEur: Math.round(totalEalEur),
      maxHailScore,
      meanHailScore: Math.round(meanHailScore),
      natCatKpiEur,
      natCatKpiNetEur,
      dominantSalesPartner,
    });
  }

  return clusters.sort((a, b) => b.natCatKpiEur - a.natCatKpiEur);
}

// --- Hail zone scoring --------------------------------------------------------

/**
 * Linear normalization: zone 1 -> 0.00, zone 6 -> 1.00.
 * Formula: zone_score = (zone - 1) / 5
 */
export function hailZoneToScore(zone: HailZone): number {
  return (zone - 1) / 5;
}

/** 0-100 hail score of a hail zone. */
export function hailZoneToScore100(zone: HailZone): number {
  return hailZoneToScore(zone) * 100;
}

/**
 * Risk tier from hail zone:
 * zone 1 -> Very Low, 2 -> Low, 3 -> Moderate, 4 -> High, 5-6 -> Very High.
 */
export function hailZoneToRiskTier(zone: HailZone): HailRiskTier {
  if (zone === 1) return "Very Low";
  if (zone === 2) return "Low";
  if (zone === 3) return "Moderate";
  if (zone === 4) return "High";
  return "Very High";
}

/**
 * Inverse of `hailZoneToScore100`: maps a 0–100 hail score (CAPE proxy or a
 * licensed provider score) onto the nearest hail zone. Used only when the
 * postcode table has no zone for the site.
 */
export function estimateHailZoneFromScore(score: number): HailZone {
  const zone = 1 + Math.round(Math.max(0, Math.min(100, score)) / 20);
  return Math.min(6, Math.max(1, zone)) as HailZone;
}

/**
 * Hail zone from which a location counts as "elevated" in the KPI row, the
 * report totals and the AI context. Fixed on purpose and separate from the
 * configurable `alertHailZone`, which only drives critical review notes.
 */
export const ELEVATED_HAIL_ZONE = 4;

/**
 * Hail zone of an analyzed location: the zone the EAL was computed with,
 * else the postcode zone, else an estimate from the stored hail score
 * (portfolios scored before screening-0.4.0).
 */
export function dealershipHailZone(
  d: AnalyzedDealership,
): { zone: HailZone; source: "postcode" | "provider" | "estimated" } | null {
  const detail = d.risk?.ealBreakdown?.hailDetail;
  if (detail) return { zone: detail.zone, source: detail.zoneSource };
  if (d.hailZone != null) return { zone: d.hailZone, source: "postcode" };
  if (d.risk) {
    return {
      zone: estimateHailZoneFromScore(d.risk.overallScore),
      source: "estimated",
    };
  }
  return null;
}

// --- Hail EAL -----------------------------------------------------------------

/** λ_z: damaging hail hits per vehicle and year, the value of the zone. */
export function hailFrequencyForZone(
  zone: HailZone,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): number {
  return parameters[`hailFrequencyZone${zone}`];
}

/**
 * Σ p_k·S_k: expected loss per exposed vehicle and hail event (EUR). The
 * class shares are weights normalized by their sum, so editing one share on
 * the parameters page never leaves the model in an invalid state. Each S_k
 * is capped at the vehicle value.
 */
export function meanHailSeverityEur(
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  model?: HailModelSeverity,
): number {
  return hailSeverityClasses(parameters, model).reduce(
    (sum, c) => sum + c.weight * c.lossEur,
    0,
  );
}

/**
 * Class shares and severities of the hail model at a location. They replace
 * those of the parameters where its λ is used (`HailEalDetail.hailModel`).
 */
export interface HailModelSeverity {
  pS: number;
  pM: number;
  pL: number;
  severityEur: { S: number; M: number; L: number };
}

/**
 * The three severity classes as normalized weights (p_k / Σ p) and loss
 * per vehicle S_k, each S_k capped at the vehicle value. Empty when the
 * shares sum to zero. `model`: the hail model's shares and severities
 * instead of the parameters'.
 */
export function hailSeverityClasses(
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  model?: HailModelSeverity,
): Array<{ weight: number; lossEur: number }> {
  // A loss per vehicle above the vehicle's value is not possible; an edited
  // severity is capped there (no cap without a vehicle value).
  const cap =
    parameters.vehicleValueCarEur > 0
      ? parameters.vehicleValueCarEur
      : Number.POSITIVE_INFINITY;
  const classes: ReadonlyArray<readonly [number, number]> = model
    ? [
        [model.pS, model.severityEur.S],
        [model.pM, model.severityEur.M],
        [model.pL, model.severityEur.L],
      ]
    : [
        [parameters.hailShareSmall, parameters.hailSeveritySmallEur],
        [parameters.hailShareMedium, parameters.hailSeverityMediumEur],
        [parameters.hailShareLarge, parameters.hailSeverityLargeEur],
      ];
  const shareSum = classes.reduce((sum, [share]) => sum + share, 0);
  if (shareSum <= 0) return [];
  return classes.map(([share, loss]) => ({
    weight: share / shareSum,
    lossEur: Math.min(cap, loss),
  }));
}

// --- Per-site vehicle value ------------------------------------------------

/**
 * The portfolio parameters as they apply to one site: a vehicle value set
 * on the site (`vehicleValueEur`) replaces the portfolio's vehicle value,
 * so it prices the counted vehicles (exposure) and caps S_k for that site.
 * Every rescoring of a site passes its parameters through here.
 */
export function siteRiskParameters(
  site: { vehicleValueEur?: number } | undefined,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): RiskParameters {
  const value = site?.vehicleValueEur;
  if (value == null || !(value > 0)) return parameters;
  return {
    ...parameters,
    vehicleValueCarEur: value,
    vehicleValueDefaultEur: value,
  };
}

// --- Declared value against the counted exposure ---------------------------

/**
 * Relative band within which a counted exposure and a declared value are
 * shown as matching. A screening tolerance for the vehicle value and the
 * count, not an underwriting threshold.
 */
export const DECLARED_VALUE_TOLERANCE = 0.1;

export interface DeclaredVsCounted {
  /** Exposure from the counted vehicles × vehicle value (EUR). */
  countedEur: number;
  /** Declared value (sum insured) from the portfolio (EUR). */
  declaredEur: number;
  /** countedEur − declaredEur. */
  differenceEur: number;
  /** countedEur ÷ declaredEur. */
  ratio: number;
  /**
   * |differenceEur| ÷ declaredEur: the gap as a share of the sum insured,
   * the figure the "N € more/less counted (x % of the sum insured)" line
   * quotes (not `ratio`, which is the counted share).
   */
  differenceShare: number;
  /**
   * `under`: more value counted than declared (possible under-insurance);
   * `over`: less counted than declared; `match`: within the tolerance.
   */
  indication: "under" | "over" | "match";
}

/**
 * Counted exposure against the declared value of a site. Only when both
 * exist: a count (manual or by the model) priced into the exposure, and a
 * declared value. Without a count the declared value is the exposure
 * itself, so there is nothing to compare; nor is there when the vehicles
 * were counted within the fallback circle.
 */
export function declaredVsCounted(
  d: Pick<AnalyzedDealership, "detection" | "assetValue" | "risk"> &
    Partial<Pick<AnalyzedDealership, "boundary">>,
): DeclaredVsCounted | null {
  const declaredEur = d.assetValue ?? 0;
  const countedEur = d.risk?.exposureEur;
  if (!(declaredEur > 0) || countedEur == null) return null;
  const source = exposureSource(d.detection, d.assetValue);
  if (source !== "manual" && source !== "detected") return null;
  if (isAssumedLotEstimate({ ...d, boundary: d.boundary })) return null;
  const ratio = countedEur / declaredEur;
  return {
    countedEur,
    declaredEur,
    differenceEur: countedEur - declaredEur,
    ratio,
    differenceShare: Math.abs(countedEur - declaredEur) / declaredEur,
    indication:
      ratio > 1 + DECLARED_VALUE_TOLERANCE
        ? "under"
        : ratio < 1 - DECLARED_VALUE_TOLERANCE
          ? "over"
          : "match",
  };
}

// --- Calibration status of λ, p and S ----------------------------------------

export type HailCalibrationStatus = RiskParameters["hailCalibrationStatus"];

/**
 * Upper bound of a result's overall confidence while λ, p and S are not
 * calibrated (main/services/analysis/risk/evidence.ts).
 */
export const UNCALIBRATED_CONFIDENCE_CAP = 0.6;

/** λ, p and S: the parameters whose calibration the status describes. */
const HAIL_EAL_KEYS = [
  "hailFrequencyZone1",
  "hailFrequencyZone2",
  "hailFrequencyZone3",
  "hailFrequencyZone4",
  "hailFrequencyZone5",
  "hailFrequencyZone6",
  "hailShareSmall",
  "hailShareMedium",
  "hailShareLarge",
  "hailSeveritySmallEur",
  "hailSeverityMediumEur",
  "hailSeverityLargeEur",
] as const satisfies ReadonlyArray<keyof RiskParameters>;

/** Blocks of the hail EAL parameters still at their shipped default. */
export interface HailDefaults {
  /** Zones whose λ is the default: their sites use the postcode's value. */
  zones: HailZone[];
  shares: boolean;
  severities: boolean;
}

/** Whether any block still is a default (see `HailCalibration.defaults`). */
export function hasHailDefaults(defaults: HailDefaults): boolean {
  return defaults.zones.length > 0 || defaults.shares || defaults.severities;
}

/** "1, 2, 4–6": hail zones with runs of three or more shortened. */
export function zoneRanges(zones: readonly HailZone[]): string {
  const runs: HailZone[][] = [];
  for (const zone of zones) {
    const run = runs.at(-1);
    if (run && zone === run[run.length - 1] + 1) run.push(zone);
    else runs.push([zone]);
  }
  return runs
    .map((run) =>
      run.length > 2 ? `${run[0]}–${run[run.length - 1]}` : run.join(", "),
    )
    .join(", ");
}

export interface HailCalibration {
  /**
   * The status in force: the stored one, except that "placeholder" with
   * edited λ, p or S counts as "own" — the values are no longer the
   * shipped placeholders, whatever the field says.
   */
  status: HailCalibrationStatus;
  /** The status as set on the parameters page. */
  stored: HailCalibrationStatus;
  source: string;
  /** ISO date or "". */
  date: string;
  /** Whether any of λ, p or S differs from the shipped default. */
  valuesEdited: boolean;
  /**
   * What still is the shipped default although the status says "own" or
   * "calibrated": one changed zone must not vouch for the other zones, the
   * shares and the loss amounts. Empty while the status is "placeholder",
   * which says it for all of them.
   */
  defaults: HailDefaults;
  /**
   * Whether the overall confidence stays capped: until the values are
   * calibrated, a reviewed boundary or count must not make the hail EAL
   * look more certain than its parameters are.
   */
  capsConfidence: boolean;
}

/**
 * Calibration status of the hail EAL parameters of a parameter set, for
 * the placeholder notice, the confidence cap, the exports and the
 * dashboard tile.
 */
export function hailCalibration(
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): HailCalibration {
  const stored = parameters.hailCalibrationStatus ?? "placeholder";
  const valuesEdited = HAIL_EAL_KEYS.some(
    (key) => parameters[key] !== DEFAULT_RISK_PARAMETERS[key],
  );
  const status = stored === "placeholder" && valuesEdited ? "own" : stored;
  const isDefault = (...keys: Array<(typeof HAIL_EAL_KEYS)[number]>): boolean =>
    keys.every((key) => parameters[key] === DEFAULT_RISK_PARAMETERS[key]);
  const defaults: HailDefaults =
    status === "placeholder"
      ? { zones: [], shares: false, severities: false }
      : {
          zones: ([1, 2, 3, 4, 5, 6] as const).filter((zone) =>
            isDefault(`hailFrequencyZone${zone}`),
          ),
          shares: isDefault(
            "hailShareSmall",
            "hailShareMedium",
            "hailShareLarge",
          ),
          severities: isDefault(
            "hailSeveritySmallEur",
            "hailSeverityMediumEur",
            "hailSeverityLargeEur",
          ),
        };
  return {
    status,
    stored,
    defaults,
    source: (parameters.hailCalibrationSource ?? "").trim(),
    date: parameters.hailCalibrationDate ?? "",
    valuesEdited,
    capsConfidence: status !== "calibrated",
  };
}

/**
 * Whether "calibrated" may be chosen: only with the evidence documented,
 * a source and a date (AK-3). The status is a record, not a switch.
 */
export function canMarkCalibrated(
  parameters: Pick<
    RiskParameters,
    "hailCalibrationSource" | "hailCalibrationDate"
  >,
): boolean {
  return (
    (parameters.hailCalibrationSource ?? "").trim() !== "" &&
    (parameters.hailCalibrationDate ?? "") !== ""
  );
}

/**
 * A parameter change as it is stored: once λ, p or S are calibrated, a
 * change to any of them (or removing the source or date) makes them the
 * underwriter's own values again, so an ad-hoc edit never keeps the
 * calibration seal and the lifted confidence cap (AK-3). A patch that sets
 * the status itself (a template, a reset, an undo) is taken as it is.
 */
export function withCalibrationFollowingEdit(
  current: RiskParameters,
  patch: Partial<RiskParameters>,
): Partial<RiskParameters> {
  if (
    (current.hailCalibrationStatus ?? "placeholder") !== "calibrated" ||
    patch.hailCalibrationStatus !== undefined
  )
    return patch;
  const valuesChanged = HAIL_EAL_KEYS.some(
    (key) => patch[key] !== undefined && patch[key] !== current[key],
  );
  const evidenceRemoved =
    (patch.hailCalibrationSource !== undefined ||
      patch.hailCalibrationDate !== undefined) &&
    !canMarkCalibrated({ ...current, ...patch });
  return valuesChanged || evidenceRemoved
    ? { ...patch, hailCalibrationStatus: "own" }
    : patch;
}

// --- Net view: deductible and maximum indemnity -----------------------------

/** Contract terms of a site as they enter the net view. */
export interface ContractTerms {
  /** Deductible per loss event (EUR); 0 when none is set. */
  deductibleEur: number;
  /** Maximum indemnity per loss event (EUR); null when none is set. */
  limitEur: number | null;
}

export function contractTerms(
  d: Pick<AnalyzedDealership, "deductibleEur" | "productLimitEur">,
): ContractTerms {
  const deductible = d.deductibleEur ?? 0;
  const limit = d.productLimitEur ?? 0;
  return {
    deductibleEur: deductible > 0 ? deductible : 0,
    limitEur: limit > 0 ? limit : null,
  };
}

/**
 * Whether a result was computed with another deductible or maximum indemnity
 * than the site has now. Only results of a hail model with a scatter of the
 * loss depend on them; they have to be computed again.
 */
export function hailTermsChanged(
  d: Pick<AnalyzedDealership, "risk" | "deductibleEur" | "productLimitEur">,
): boolean {
  const used = d.risk?.ealBreakdown?.hailDetail?.hailModel?.terms;
  if (!used) return false;
  const now = contractTerms(d);
  return (
    now.deductibleEur !== used.deductibleEur ||
    (now.limitEur == null) === used.ownLimit ||
    (now.limitEur != null && now.limitEur !== used.limitEur)
  );
}

/**
 * Which terms the net view really applies: a deductible kept as text
 * (`deductibleText`) is none, so no text may claim it was taken off.
 */
export function appliedTerms(
  terms: ContractTerms,
): "both" | "deductible" | "limit" | "none" {
  if (terms.deductibleEur > 0) return terms.limitEur ? "both" : "deductible";
  return terms.limitEur ? "limit" : "none";
}

/**
 * Net loss of one event: the gross loss less the deductible, never below
 * zero, capped at the maximum indemnity.
 *
 *   net = min(max(gross − D, 0), L)
 */
export function netEventLossEur(
  grossEur: number,
  terms: ContractTerms,
): number {
  const afterDeductible = Math.max(0, grossEur - terms.deductibleEur);
  return terms.limitEur == null
    ? afterDeductible
    : Math.min(afterDeductible, terms.limitEur);
}

export interface SiteNetHail {
  terms: ContractTerms;
  /** Whether a deductible or a maximum indemnity is set (else net = gross). */
  hasTerms: boolean;
  /** Hail EAL gross and net (EUR/year); null without an EAL basis. */
  ealGrossEur: number | null;
  ealNetEur: number | null;
  /** The medium loss scenario of the site, gross and net (EUR). */
  midEventGrossEur: number;
  midEventNetEur: number;
  /** Damage fraction of the scenario (`scenarioDamageMedium`). */
  scenarioDamage: number;
}

/**
 * Hail EAL and the medium loss scenario of a site, gross and net of its
 * deductible and maximum indemnity (docs/risk-model.md, "Net view").
 *
 * Net EAL ≈ λ × Σ_k w_k × min(max(N·S_k − D, 0), L)
 *
 * The terms are applied per event to each severity class, not to the mean
 * loss: a deductible takes more from small events than from large ones. A
 * hail model with a scatter of the loss gives the mean after the terms
 * itself (`severityNetEur`); its gross is limited to the maximum indemnity.
 * It stays an approximation: the classes stand for a spread of losses, the
 * deductible is taken per event (not per vehicle) and the limit per event
 * (not per year).
 */
export function siteNetHail(
  d: Pick<
    AnalyzedDealership,
    "risk" | "deductibleEur" | "productLimitEur" | "vehicleValueEur"
  >,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): SiteNetHail {
  const terms = contractTerms(d);
  const scenarioDamage = parameters.scenarioDamageMedium;
  const midEventGrossEur = Math.round(exposureOf(d) * scenarioDamage);
  const detail = d.risk?.ealBreakdown?.hailDetail;
  let ealGrossEur: number | null = null;
  let ealNetEur: number | null = null;
  if (detail && detail.exposedVehicles > 0) {
    // λ and S belong together: a λ of the hail model goes with its classes.
    const classes = hailSeverityClasses(
      siteRiskParameters(d, parameters),
      detail.hailModel,
    );
    const n = detail.exposedVehicles;
    ealGrossEur =
      detail.frequency *
      classes.reduce((sum, c) => sum + c.weight * n * c.lossEur, 0);
    // A model with a scatter of the loss gives the mean after the terms:
    // applying them to the mean loss would leave the scatter out.
    const netEur = detail.hailModel?.severityNetEur;
    ealNetEur =
      detail.frequency *
      (netEur && detail.hailModel
        ? hailSeverityClasses(siteRiskParameters(d, parameters), {
            ...detail.hailModel,
            severityEur: netEur,
          }).reduce((sum, c) => sum + c.weight * n * c.lossEur, 0)
        : classes.reduce(
            (sum, c) => sum + c.weight * netEventLossEur(n * c.lossEur, terms),
            0,
          ));
  }
  return {
    terms,
    hasTerms: terms.deductibleEur > 0 || terms.limitEur != null,
    ealGrossEur,
    ealNetEur,
    midEventGrossEur,
    midEventNetEur: Math.round(netEventLossEur(midEventGrossEur, terms)),
    scenarioDamage,
  };
}

export type HailVehicleSource =
  "manual" | "detected" | "estimated" | "assetValue" | "none";

/**
 * Model name of the area-based fallback detector (main process): it runs
 * when no vehicle detection model is installed and returns lot area ÷ m² per
 * vehicle as the "count". Its results carry no boxes.
 */
export const AREA_ESTIMATE_DETECTOR = "stub-area-heuristic";

/** Whether a detection result is an area-based estimate, not a model count. */
export function isAreaEstimatedDetection(
  detection: DetectionResult | undefined,
): boolean {
  return detection?.model === AREA_ESTIMATE_DETECTOR;
}

/** `evidence.method` of a detection that had no image to run on. */
export const NO_IMAGE_METHOD = "no image available";

/** Start of the evidence line naming the image a count was made on. */
export const COUNTED_ON_PREFIX = "Vehicles counted on ";

/**
 * Whether the detector never ran because no aerial image could be loaded
 * (every tile missing). Its stored `vehicleCount: 0` means "not seen", not
 * "no vehicles"; read from the evidence, so older portfolios are told
 * apart as well.
 */
export function isImageMissing(
  detection: Pick<DetectionResult, "evidence"> | undefined,
): boolean {
  return detection?.evidence?.method === NO_IMAGE_METHOD;
}

/**
 * Whether a site has no vehicle count because the image was missing: a
 * reviewed count stands in for the detector's.
 */
export function isCountUnavailable(
  detection:
    Pick<DetectionResult, "evidence" | "manualVehicleCount"> | undefined,
): boolean {
  return isImageMissing(detection) && detection?.manualVehicleCount == null;
}

/** From this day on Baden-Württemberg's service answered with white tiles. */
const BLANK_TILES_SINCE = "2026-12-01";

/**
 * Whether a stored count may come from a blank or partly blank image:
 * versions up to 0.8.2 counted on whatever a state orthophoto service
 * answered, also on plain white tiles. They stored no `imagery.coverage`;
 * every later count has one, so blank tiles were told apart there. Doubted
 * is every zero on such an image, and since December 2026 every count on a
 * service known to have gaps (it has an `alternate` endpoint): a lot half
 * white was counted too low. The count and the figures stay as stored; the
 * site is only offered for a re-analysis.
 */
export function isDoubtfulImageCount(
  detection: DetectionResult | undefined,
): boolean {
  const chosen = detection?.imagery?.chosen;
  if (
    !detection ||
    chosen?.kind !== "state-dop" ||
    detection.imagery?.coverage != null ||
    detection.manualVehicleCount != null ||
    isImageMissing(detection) ||
    isAreaEstimatedDetection(detection)
  )
    return false;
  if (detection.vehicleCount === 0) return true;
  const hasGaps =
    chosen.state != null &&
    !chosen.archive &&
    STATE_DOP_SERVICES[chosen.state]?.alternate != null;
  return (
    hasGaps && (detection.evidence?.retrievedAt ?? "") >= BLANK_TILES_SINCE
  );
}

/**
 * Whether a sharper image is probably to be had by asking again: the count was
 * made on an image too coarse for the detector because the service of a better
 * one did not answer. A place where that service has no image (`blank`,
 * `partial`) is not meant; asking again changes nothing there.
 */
export function isOutageCount(detection: DetectionResult | undefined): boolean {
  const imagery = detection?.imagery;
  if (
    !detection ||
    !imagery ||
    detection.manualVehicleCount != null ||
    isImageMissing(detection) ||
    isAreaEstimatedDetection(detection)
  )
    return false;
  const { resolutionM } = imagery.chosen;
  return (
    (resolutionM == null || resolutionM > DETECTION_MAX_RESOLUTION_M) &&
    (imagery.unavailable ?? []).some(
      ({ gap }) => gap === "unreachable" || gap === "http-error",
    )
  );
}

/**
 * The vehicle count to show; null without a detection and where no image
 * could be loaded. Sums keep `effectiveVehicleCount` (0 there).
 */
export function countedVehicles(
  detection: DetectionResult | undefined,
): number | null {
  return detection && !isCountUnavailable(detection)
    ? effectiveVehicleCount(detection)
    : null;
}

/**
 * Capture date of the image the vehicles were counted on; undefined where
 * the chosen source delivered no image (its date says nothing then).
 */
export function countedImageDate(
  detection: DetectionResult | undefined,
): string | null | undefined {
  return isImageMissing(detection)
    ? undefined
    : detection?.imagery?.chosen.capturedAt;
}

/**
 * The evidence of a detection. Results stored by older builds said
 * "Vehicles counted on …" although no image had loaded; that line is left
 * out.
 */
export function detectionEvidence(
  detection: DetectionResult | undefined,
): DetectionResult["evidence"] {
  const evidence = detection?.evidence;
  return evidence && isImageMissing(detection)
    ? {
        ...evidence,
        limitations: evidence.limitations.filter(
          (line) => !line.startsWith(COUNTED_ON_PREFIX),
        ),
      }
    : evidence;
}

/**
 * Where a location's exposure (vehicle value on the lot) comes from, in the
 * order `estimatedExposureEur` applies: a reviewed count, a model count, the
 * value declared in the imported portfolio, the lot-area estimate. A
 * declared value beats the area estimate (lot area ÷ m² per vehicle, often
 * of a fallback circle): it is the client's own figure, the estimate a
 * placeholder. A count by the model still beats the declared value.
 */
export type ExposureSource =
  "manual" | "detected" | "declared" | "areaEstimate" | "none";

export function exposureSource(
  detection: DetectionResult | undefined,
  assetValue: number | undefined,
): ExposureSource {
  if (detection?.manualVehicleCount != null) return "manual";
  const declared = assetValue != null && assetValue > 0;
  if (isAreaEstimatedDetection(detection)) {
    if (declared) return "declared";
    return (detection?.vehicleCount ?? 0) > 0 ? "areaEstimate" : "none";
  }
  const c = detection?.classCounts;
  if (c && c.car + c.van + c.truck + c.bus > 0) return "detected";
  if (detection && detection.vehicleCount > 0) return "detected";
  return declared ? "declared" : "none";
}

/**
 * N for the hail EAL: a reviewed count wins, then the detector count. Only
 * vehicles on the lot are counted; a number is never estimated (not from an
 * asset value, not from the lot area, not for cars inside the showroom).
 * `assetValue` and `estimated` stay in the source type so portfolios stored
 * by older builds still parse and are labelled honestly.
 */
export function hailVehicleBasis(detection: DetectionResult | undefined): {
  vehicles: number;
  source: HailVehicleSource;
} {
  if (detection?.manualVehicleCount != null) {
    return { vehicles: detection.manualVehicleCount, source: "manual" };
  }
  // Without a model the fallback detector derives a count from the lot
  // area; that is an estimate, not vehicles seen on the lot.
  if (detection?.model === AREA_ESTIMATE_DETECTOR) {
    return { vehicles: 0, source: "none" };
  }
  const c = detection?.classCounts;
  const classTotal = c ? c.car + c.van + c.truck + c.bus : 0;
  const detected = classTotal > 0 ? classTotal : (detection?.vehicleCount ?? 0);
  if (detected > 0) return { vehicles: detected, source: "detected" };
  return { vehicles: 0, source: "none" };
}

/**
 * The vehicle source to show for a stored EAL. Portfolios scored before the
 * `estimated` source existed stored area estimates as `detected`; the
 * detection result still tells them apart, so no rescoring is needed.
 */
export function displayedHailVehicleSource(
  stored: HailVehicleSource | undefined,
  detection: DetectionResult | undefined,
): HailVehicleSource {
  const source = stored ?? hailVehicleBasis(detection).source;
  return source === "detected" && isAreaEstimatedDetection(detection)
    ? "estimated"
    : source;
}

/**
 * Hail expected annual loss:
 *
 *   EAL = N × λ_z × (p_S·S_S + p_M·S_M + p_L·S_L)
 *
 * N is the number of vehicles counted on the lot; no share of them is
 * assumed to be under a roof or inside a building.
 *
 * A screening estimate — not an engineering, tariff, or insurance decision.
 */
export function computeHailEal(
  input: {
    vehicles: number;
    zone: HailZone;
    /**
     * λ from the hail model, the postcode loss table or a licensed provider
     * (annual exceedance probability or 1 / return period). Replaces the
     * zone's λ.
     */
    frequency?: number;
    /** Class shares and severities that go with a λ of the hail model. */
    severity?: HailModelSeverity;
  },
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): {
  eal: number;
  exposedVehicles: number;
  frequency: number;
  meanSeverityEur: number;
} {
  const exposedVehicles = Math.max(0, input.vehicles);
  const frequency =
    input.frequency != null && Number.isFinite(input.frequency)
      ? Math.max(0, Math.min(1, input.frequency))
      : hailFrequencyForZone(input.zone, parameters);
  const meanSeverityEur = meanHailSeverityEur(parameters, input.severity);
  return {
    eal: exposedVehicles * frequency * meanSeverityEur,
    exposedVehicles,
    frequency,
    meanSeverityEur,
  };
}

// --- Spatial co-occurrence (directional corridors) ---------------------------

/**
 * Projection radii for the three corridor tiers (WSW->ENE, bearing 70deg).
 * along = maximum extent along the track, cross = maximum cross-track width.
 */
const CORRIDOR_THRESHOLDS: Record<
  "tight" | "standard" | "stress",
  { alongKm: number; crossKm: number }
> = {
  tight: { alongKm: 80, crossKm: 15 },
  standard: { alongKm: 160, crossKm: 30 },
  stress: { alongKm: 300, crossKm: 60 },
};

/** Storm track bearing in degrees (WSW->ENE). */
const STORM_BEARING_DEG = 70;

/**
 * Decomposes the offset between two points into along-track and cross-track
 * components along the WSW->ENE storm track (70deg) and checks whether point
 * B lies within the corridor around point A.
 *
 * Coordinate projection onto a local Cartesian frame (haversine approximation):
 *   dx = dlon * cos(lat_mean) * R  [km, positive eastward]
 *   dy = dlat * R                   [km, positive northward]
 * Rotation by storm bearing theta:
 *   along =  dx * sin(theta) + dy * cos(theta)   [km, positive in track direction]
 *   cross = -dx * cos(theta) + dy * sin(theta)   [km, positive to the left of the track]
 */
export function isHailCoExposed(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
  tier: "tight" | "standard" | "stress" = "standard",
): boolean {
  const R = EARTH_RADIUS_KM;
  const DEG = Math.PI / 180;
  const latMid = ((a.lat + b.lat) / 2) * DEG;
  const theta = STORM_BEARING_DEG * DEG;

  const dx = (b.lon - a.lon) * Math.cos(latMid) * R * DEG;
  const dy = (b.lat - a.lat) * R * DEG;

  const along = dx * Math.sin(theta) + dy * Math.cos(theta);
  const cross = Math.abs(-dx * Math.cos(theta) + dy * Math.sin(theta));

  const { alongKm, crossKm } = CORRIDOR_THRESHOLDS[tier];
  return Math.abs(along) <= alongKm && cross <= crossKm;
}
