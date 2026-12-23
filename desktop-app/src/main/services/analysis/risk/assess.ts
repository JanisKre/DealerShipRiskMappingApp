import type {
  DetectionResult,
  HailZone,
  NatCatAssessment,
  RiskAssessment,
  RiskEvidence,
  RiskParameters,
} from "@shared/types";
import type { RiskBoundary } from "@shared/recompute-site";
import {
  effectiveVehicleCount,
  hailCalibration,
  isAreaEstimatedDetection,
} from "@shared/risk-math";
import { riskParametersId } from "@shared/risk-parameters-id";
import { capacityForArea, estimatedExposureEur } from "./exposure";
import { overallConfidence, riskEvidence, riskLimitations } from "./evidence";
import {
  computeEalBreakdown,
  RISK_MODEL_VERSION,
  type HailModelLookup,
} from "./financial-loss";
import {
  primaryHailScore,
  scorePerils,
  type WeatherMetrics,
} from "./hazard-models";

export interface RiskInputs {
  assetValue: number;
  detection?: DetectionResult;
  /** Area and quality are read; the outline is not needed. */
  boundary?: RiskBoundary;
  hailZone?: HailZone;
  parameters: RiskParameters;
  natCat?: NatCatAssessment;
  /** Postcode of the site, for the hail loss table. */
  postalCode?: string;
  /** The installed hail model's answer for the site; null without one. */
  hailModel?: HailModelLookup | null;
  weather: WeatherMetrics;
  /** Where the hazard comes from, unless it is the hail zone table. */
  hazardEvidence?: RiskEvidence;
}

/**
 * The risk of one site from inputs that are all at hand: no network, no
 * database. The app calls it through `scoreRisk` (risk.service.ts), which
 * fetches the weather first when it is needed; the website's demo
 * (src/demo/replay.ts) calls it directly.
 */
export function assessRisk({
  assetValue,
  detection,
  boundary,
  hailZone,
  parameters,
  natCat,
  postalCode,
  hailModel,
  weather,
  hazardEvidence,
}: RiskInputs): RiskAssessment {
  const perils = scorePerils(weather, hailZone, natCat);
  const overallScore = primaryHailScore(perils);

  const exposureEur = estimatedExposureEur(detection, assetValue, parameters);
  const exposureAreaSqm = boundary?.areaSqm ?? 0;
  const capacityEstimate = capacityForArea(exposureAreaSqm, parameters);
  // The fallback detector's count is the lot area ÷ m² per vehicle, so
  // its "utilisation" only restates the ratio of the two m² figures (1.2
  // with 30 m² per parking space) and would raise an overcapacity alert on
  // every such site. Without a
  // counted or reviewed number utilisation is unknown, as N is for the EAL.
  const utilisationKnown =
    detection?.manualVehicleCount != null ||
    !isAreaEstimatedDetection(detection);
  const carCount = effectiveVehicleCount(detection);
  const utilisation = capacityEstimate > 0 ? carCount / capacityEstimate : 0;
  const ealBreakdown = computeEalBreakdown(
    detection,
    perils,
    hailZone,
    parameters,
    natCat,
    postalCode,
    hailModel,
  );

  const evidence = riskEvidence(
    boundary,
    detection,
    hazardEvidence,
    ealBreakdown.hailDetail,
  );
  const calibration = hailCalibration(parameters);
  // Parameters marked as calibrated lift the confidence cap only for results
  // that use them.
  const usesHailModel =
    ealBreakdown.hailDetail?.frequencySource === "hailModel";
  const confidence = round(
    overallConfidence(
      evidence,
      hazardEvidence?.source,
      usesHailModel ? { ...calibration, capsConfidence: true } : calibration,
    ),
  );

  return {
    overallScore: round(overallScore),
    perils,
    eal: ealBreakdown.total,
    ealBreakdown,
    exposureEur: round(exposureEur),
    ...(utilisationKnown ? { utilisation: round(utilisation) } : {}),
    capacityEstimate: Math.round(capacityEstimate),
    confidence,
    modelVersion: RISK_MODEL_VERSION,
    // The site's parameters (own vehicle value applied by the caller).
    parametersId: riskParametersId(parameters),
    evidence,
    ...(natCat ? { natCat } : {}),
    limitations: riskLimitations(
      boundary,
      detection,
      natCat,
      ealBreakdown.hailDetail,
      calibration,
      hazardEvidence,
    ),
    computedAt: new Date().toISOString(),
  };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
