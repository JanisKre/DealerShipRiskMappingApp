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
import type { HailFrequency } from "@shared/hail-engine/frequency";

/**
 * The installed hail model's answer for a location: λ by class, class
 * shares and severities; `site` is null outside Germany and the model's domain.
 */
export interface HailModelLookup {
  modelVersion: string;
  site: HailModelSite | null;
  /**
   * The same location with another number of vehicles: λ and S depend on the
   * lot size, so a range of counts cannot be scaled from one result.
   */
  forVehicles?: (vehicles: number) => HailModelSite | null;
}

export type HailModelSite = HailFrequency &
  Pick<
    NonNullable<HailEalDetail["hailModel"]>,
    "severityEur" | "severityNetEur" | "terms"
  >;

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

/**
 * Hail EAL (`EAL = N × λ × Σ p_k·S_k`). Where an installed hail model covers
 * the location, λ, p_k and S_k all come from it: its λ counts events at the
 * lot and its S is the loss per vehicle on the lot, so neither is combined
 * with the per-vehicle values of the loss table, a provider or the
 * parameters. Otherwise see `resolveHailFrequency`.
 */
export function computeEalBreakdown(
  detection: DetectionResult | undefined,
  perils: PerilScore[],
  hailZone?: HailZone,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  natCat?: NatCatAssessment,
  postalCode?: string,
  hailModel?: HailModelLookup | null,
): EalBreakdown {
  const { vehicles, source: vehicleSource } = hailVehicleBasis(detection);
  const { zone, source: zoneSource } = resolveHailZone(
    perils,
    hailZone,
    natCat,
  );
  const severity = hailModel?.site ?? undefined;
  const { frequency, source: frequencySource } = severity
    ? { frequency: severity.lambda, source: "hailModel" as const }
    : resolveHailFrequency(zone, parameters, postalCode, natCat);
  const ealOf = (n: number): ReturnType<typeof computeHailEal> =>
    computeHailEal({ vehicles: n, zone, frequency, severity }, parameters);
  const result = ealOf(vehicles);
  const hail = round(result.eal);
  const range = stockRangeVehicles(detection, vehicles, vehicleSource);
  const ealFor = (n: number): number => {
    const at = severity ? hailModel?.forVehicles?.(n) : null;
    return round(
      at
        ? computeHailEal(
            { vehicles: n, zone, frequency: at.lambda, severity: at },
            parameters,
          ).eal
        : ealOf(n).eal,
    );
  };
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
      ...(hailModel ? { hailModelVersion: hailModel.modelVersion } : {}),
      ...(severity
        ? {
            hailModel: {
              lambdaS: severity.lambdaS,
              lambdaM: severity.lambdaM,
              lambdaL: severity.lambdaL,
              pS: severity.pS,
              pM: severity.pM,
              pL: severity.pL,
              severityEur: severity.severityEur,
              ...(severity.severityNetEur
                ? { severityNetEur: severity.severityNetEur }
                : {}),
              ...(severity.terms ? { terms: severity.terms } : {}),
            },
          }
        : {}),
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
