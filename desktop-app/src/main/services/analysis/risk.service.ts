import type {
  DetectionResult,
  HailZone,
  NatCatAssessment,
  RiskAssessment,
  RiskEvidence,
} from "@shared/types";
import {
  fetchWeather,
  NEUTRAL_WEATHER_METRICS,
  openMeteoProvider,
} from "../hail/weather.service";
import { hailVehicleBasis } from "@shared/risk-math";
import type { SiteTerms } from "@shared/hail-engine/loss";
import { knownInGermany } from "@shared/german-site";
import { hailModelLookup } from "../hail/hail-model/hail-model.service";
import { assessRisk } from "./risk/assess";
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
  /** Postcode of the site, for the hail loss table. */
  postalCode?: string,
  /** Deductible and maximum payout, for a hail model with loss scatter. */
  terms: SiteTerms = {},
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

  // λ of the hail model depends on the lot size, so on the vehicle count
  // (none: its pooled value). Null without an installed model.
  const basis = hailVehicleBasis(detection);
  const hailModel = await hailModelLookup(
    lat,
    lon,
    basis.source === "none" ? null : basis.vehicles,
    knownInGermany({ hailZone, hailPostalCode: postalCode }),
    terms,
  ).catch((error: unknown) => {
    console.warn("Hail model lookup failed; scoring without it", error);
    return null;
  });

  return assessRisk({
    assetValue,
    detection,
    boundary,
    hailZone,
    parameters,
    natCat,
    postalCode,
    hailModel,
    weather,
    hazardEvidence:
      natCat?.evidence ??
      (!weatherNeeded
        ? undefined
        : weatherFallbackUsed
          ? weatherFailureEvidence()
          : openMeteoProvider.evidence()),
  });
}

/**
 * Evidence of a failed weather lookup. The source stays Open-Meteo (it was
 * asked), but no data came back: the method, resolution and data version
 * of a real CAPE answer would misdescribe the neutral placeholder score.
 */
function weatherFailureEvidence(): RiskEvidence {
  const { dataVersion: _dataVersion, ...rest } = openMeteoProvider.evidence();
  return {
    ...rest,
    spatialResolution: "none",
    method: WEATHER_FAILURE_METHOD,
    confidence: 0.15,
    fallbackUsed: true,
    limitations: [
      "Live weather lookup failed; using conservative neutral defaults",
    ],
  };
}

export const WEATHER_FAILURE_METHOD =
  "neutral placeholder after a failed weather lookup";
