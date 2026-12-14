import type {
  DetectionResult,
  HailZone,
  NatCatAssessment,
  RiskAssessment,
} from "@shared/types";
import {
  fetchWeather,
  NEUTRAL_WEATHER_METRICS,
  openMeteoProvider,
} from "../hail/weather.service";
import { capacityForArea, estimatedExposureEur } from "./risk/exposure";
import {
  overallConfidence,
  riskEvidence,
  riskLimitations,
} from "./risk/evidence";
import { computeEalBreakdown, RISK_MODEL_VERSION } from "./risk/financial-loss";
import { primaryHailScore, scorePerils } from "./risk/hazard-models";
import { effectiveVehicleCount, hailCalibration } from "@shared/risk-math";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type { RiskParameters } from "@shared/types";
import type { RiskBoundary } from "@shared/recompute-site";

/**
 * Orchestrator for the risk pipeline:
 * hazard → exposure → vulnerability/financial loss → portfolio output.
 * The individual layers live under ./risk so provider and model changes do
 * not require changes in the IPC or renderer layers.
 */
export async function scoreRisk(
  lat: number,
  lon: number,
  assetValue = 0,
  detection?: DetectionResult,
  /** Area and quality are read; the outline is not needed. */
  boundary?: RiskBoundary,
  hailZone?: HailZone,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  natCat?: NatCatAssessment,
): Promise<RiskAssessment> {
  // The weather proxy only decides the hail score when neither a licensed
  // provider nor the postcode table delivers one. Otherwise no coordinates
  // are sent to Open-Meteo and it is not listed as evidence.
  const providerHail = natCat?.hazards.some(
    (hazard) => hazard.peril === "hail",
  );
  const weatherNeeded = hailZone == null && !providerHail;
  let weatherFallbackUsed = false;
  const weather = weatherNeeded
    ? await fetchWeather(lat, lon).catch((error: unknown) => {
        // A transient Open-Meteo failure (outage, rate limit, timeout) must
        // degrade the weather-driven score, not abort the whole analysis —
        // boundary detection and vehicle counting already succeeded by now.
        console.warn("Weather lookup failed; using a neutral fallback", error);
        weatherFallbackUsed = true;
        return NEUTRAL_WEATHER_METRICS;
      })
    : NEUTRAL_WEATHER_METRICS;

  const perils = scorePerils(weather, hailZone, natCat);
  const overallScore = primaryHailScore(perils);

  const exposureEur = estimatedExposureEur(detection, assetValue, parameters);
  const exposureAreaSqm = boundary?.areaSqm ?? 0;
  const capacityEstimate = capacityForArea(exposureAreaSqm, parameters);
  const carCount = effectiveVehicleCount(detection);
  const utilisation = capacityEstimate > 0 ? carCount / capacityEstimate : 0;
  const ealBreakdown = computeEalBreakdown(
    detection,
    perils,
    hailZone,
    parameters,
    natCat,
  );

  const hazardEvidence =
    natCat?.evidence ??
    (!weatherNeeded
      ? undefined
      : weatherFallbackUsed
        ? {
            ...openMeteoProvider.evidence(),
            confidence: 0.15,
            fallbackUsed: true,
            limitations: [
              "Live weather lookup failed; using conservative neutral defaults",
            ],
          }
        : openMeteoProvider.evidence());
  const evidence = riskEvidence(
    boundary,
    detection,
    hazardEvidence,
    ealBreakdown.hailDetail,
  );
  const calibration = hailCalibration(parameters);
  const confidence = round(
    overallConfidence(evidence, hazardEvidence?.source, calibration),
  );

  return {
    overallScore: round(overallScore),
    perils,
    eal: ealBreakdown.total,
    ealBreakdown,
    exposureEur: round(exposureEur),
    utilisation: round(utilisation),
    capacityEstimate: Math.round(capacityEstimate),
    confidence,
    modelVersion: RISK_MODEL_VERSION,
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
