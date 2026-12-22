import type {
  DetectionResult,
  EalBreakdown,
  HailEalDetail,
  HailZone,
  NatCatAssessment,
  PerilScore,
} from "@shared/types";
import {
  computeHailEal,
  estimateHailZoneFromScore,
  hailFrequencyForZone,
  hailVehicleBasis,
} from "@shared/risk-math";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { stockRangeVehicles } from "@shared/vehicle-timeline";
import type { RiskParameters } from "@shared/types";
import { lookupHailDamageFrequency } from "@shared/hail-loss-table";

export { RISK_MODEL_VERSION } from "@shared/constants";

/**
 * Hail zone for the EAL. A licensed provider's hail score is authoritative,
 * then the postcode table; without either, the zone is estimated from the
 * weather-based hail score and flagged as such.
 */
export function resolveHailZone(
  perils: PerilScore[],
  hailZone?: HailZone,
  natCat?: NatCatAssessment,
): { zone: HailZone; source: HailEalDetail["zoneSource"] } {
  const hailScore = perils.find((p) => p.peril === "hail")?.score ?? 0;
  if (natCat?.hazards.some((hazard) => hazard.peril === "hail")) {
    return { zone: estimateHailZoneFromScore(hailScore), source: "provider" };
  }
  if (hailZone != null) return { zone: hailZone, source: "postcode" };
  return { zone: estimateHailZoneFromScore(hailScore), source: "estimated" };
}

/**
 * λ delivered by a licensed provider for hail: its annual exceedance
 * probability, else 1 / return period. Null when it only delivers a score
 * or class, then the zone's λ is used.
 */
export function providerHailFrequency(
  natCat?: NatCatAssessment,
): number | null {
  const hail = natCat?.hazards.find((hazard) => hazard.peril === "hail");
  if (!hail) return null;
  if (hail.annualExceedanceProbability != null)
    return hail.annualExceedanceProbability;
  if (hail.returnPeriodYears != null && hail.returnPeriodYears > 0)
    return 1 / hail.returnPeriodYears;
  return null;
}

/**
 * λ of a site and where it comes from: a licensed provider, then a zone value
 * the user changed on the parameters page (it applies to the whole zone),
 * then the postcode loss table, then the zone's default.
 */
export function resolveHailFrequency(
  zone: HailZone,
  parameters: RiskParameters,
  postalCode?: string,
  natCat?: NatCatAssessment,
): {
  frequency: number | undefined;
  source: NonNullable<HailEalDetail["frequencySource"]>;
} {
  const provider = providerHailFrequency(natCat);
  if (provider != null) return { frequency: provider, source: "provider" };
  const ownZoneValue =
    hailFrequencyForZone(zone, parameters) !==
    hailFrequencyForZone(zone, DEFAULT_RISK_PARAMETERS);
  const table =
    !ownZoneValue && postalCode ? lookupHailDamageFrequency(postalCode) : null;
  return table != null
    ? { frequency: table, source: "postcode" }
    : { frequency: undefined, source: "zone" };
}

/** Hail EAL (`EAL = N × λ × Σ p_k·S_k`). */
export function computeEalBreakdown(
  detection: DetectionResult | undefined,
  perils: PerilScore[],
  hailZone?: HailZone,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  natCat?: NatCatAssessment,
  postalCode?: string,
): EalBreakdown {
  const { vehicles, source: vehicleSource } = hailVehicleBasis(detection);
  const { zone, source: zoneSource } = resolveHailZone(
    perils,
    hailZone,
    natCat,
  );
  const { frequency, source: frequencySource } = resolveHailFrequency(
    zone,
    parameters,
    postalCode,
    natCat,
  );
  const result = computeHailEal({ vehicles, zone, frequency }, parameters);
  const hail = round(result.eal);
  const range = stockRangeVehicles(detection, vehicles, vehicleSource);
  const ealFor = (n: number): number =>
    round(computeHailEal({ vehicles: n, zone, frequency }, parameters).eal);
  return {
    hail,
    total: hail,
    hailDetail: {
      vehicles: round(vehicles),
      exposedVehicles: round(result.exposedVehicles),
      vehicleSource,
      zone,
      zoneSource,
      frequency: result.frequency,
      frequencySource,
      meanSeverityEur: round(result.meanSeverityEur),
      ...(range
        ? {
            stockRange: {
              ...range,
              ealLow: ealFor(range.vehiclesLow),
              ealMedian: ealFor(range.vehiclesMedian),
              ealHigh: ealFor(range.vehiclesHigh),
            },
          }
        : {}),
    },
  };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
