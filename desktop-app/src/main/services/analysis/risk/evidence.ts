import { BOUNDARY_DISAGREEMENT } from "@shared/provenance-text";
import { boundarySourcesCompared } from "@shared/boundary-review";
import type {
  DetectionResult,
  HailEalDetail,
  NatCatAssessment,
  RiskAssessment,
  RiskEvidence,
} from "@shared/types";
import type { NatCatFailure } from "@shared/natcat-routing";
import { RISK_MODEL_VERSION } from "./financial-loss";
import {
  hailCalibration,
  UNCALIBRATED_CONFIDENCE_CAP,
  type HailCalibration,
} from "@shared/risk-math";
import { HAIL_ZONE_MODEL } from "@shared/hail-zones";
import { HAIL_ZONE_PLACEHOLDER_PREFIX } from "@shared/hail-zone-source";
import type { RiskBoundary } from "@shared/recompute-site";

export function riskEvidence(
  boundary: RiskBoundary | undefined,
  detection: DetectionResult | undefined,
  hazardEvidence?: RiskEvidence,
  hailDetail?: HailEalDetail,
): RiskEvidence[] {
  const now = new Date().toISOString();
  // The hazard source is listed only when it contributed: with a postcode
  // zone no weather data is fetched (see scoreRisk).
  const evidence: RiskEvidence[] = hazardEvidence ? [hazardEvidence] : [];

  // The hail zone drives λ_z in the EAL, so its source is evidence in its
  // own right. A provider zone is already covered by the provider evidence.
  if (hailDetail?.zoneSource === "postcode") {
    evidence.push({
      source: "Postcode hail zones",
      retrievedAt: now,
      dataVersion: HAIL_ZONE_TABLE_VERSION,
      spatialResolution: "postcode",
      method: "postcode hail-zone lookup",
      confidence: 0.7,
      fallbackUsed: false,
      limitations: [HAIL_ZONE_REGIONAL],
    });
  } else if (hailDetail?.zoneSource === "estimated") {
    // Named after what really delivered the score: Open-Meteo only when it
    // answered; a switched-off or failed weather service is not a source.
    const noService = hazardEvidence?.source === NO_WEATHER_SERVICE_SOURCE;
    const failed = !noService && hazardEvidence?.fallbackUsed === true;
    evidence.push({
      source: noService
        ? ZONE_SOURCE_NO_SERVICE
        : failed
          ? ZONE_SOURCE_UNREACHABLE
          : "Open-Meteo",
      retrievedAt: now,
      spatialResolution: noService || failed ? "none" : "model grid",
      method:
        noService || failed
          ? "hail zone from a neutral placeholder score: no postcode zone and no weather data"
          : "hail zone estimated from weather-based hail score",
      confidence: 0.3,
      fallbackUsed: true,
      limitations: [
        noService
          ? HAIL_ZONE_NO_SERVICE
          : failed
            ? HAIL_ZONE_UNREACHABLE
            : HAIL_ZONE_ESTIMATED,
      ],
    });
  }

  if (hailDetail?.frequencySource === "hailModel") {
    evidence.push({
      source: HAIL_MODEL_SOURCE,
      retrievedAt: now,
      dataVersion: hailDetail.hailModelVersion,
      spatialResolution: "2 km grid",
      method:
        "hail events per year at the lot from a storm catalogue, by lot size",
      // At the cap for uncalibrated values: the model must not raise the
      // confidence of a result; no measurement stands behind a higher value.
      confidence: UNCALIBRATED_CONFIDENCE_CAP,
      fallbackUsed: false,
      limitations: [HAIL_MODEL_SHORT_RECORD],
    });
  }

  if (boundary) {
    evidence.push(
      boundary.evidence ?? {
        source: boundary.source.toUpperCase(),
        retrievedAt: now,
        method:
          boundary.source === "synthetic"
            ? "synthetic radius fallback"
            : "geospatial boundary lookup",
        confidence: boundary.confidence,
        fallbackUsed: boundary.source === "synthetic",
        limitations:
          boundary.source === "synthetic"
            ? ["Manual boundary review recommended"]
            : [],
      },
    );
  }
  if (detection) {
    evidence.push(
      detection.evidence ?? {
        source: detection.model,
        retrievedAt: now,
        method:
          detection.model === "stub-area-heuristic"
            ? "area-based estimate"
            : "aerial object detection",
        confidence: detection.confidence,
        fallbackUsed: detection.model === "stub-area-heuristic",
        limitations:
          detection.model === "stub-area-heuristic"
            ? ["Vehicle count is estimated; install the detector model"]
            : [],
      },
    );
  }
  return evidence;
}

/** Version of the static postcode table in `shared/hail-zones.ts`. */
export const HAIL_ZONE_TABLE_VERSION = HAIL_ZONE_MODEL.dataVersion;
export const HAIL_ZONE_REGIONAL =
  "Postcode hail zone describes regional hazard, not the individual site";
export const HAIL_ZONE_ESTIMATED =
  "Hail zone estimated from weather data; no postcode hail zone available";
/** Source of `weather.service.ts` evidence when the service is off. */
const NO_WEATHER_SERVICE_SOURCE = "No weather service";
/** Zone evidence names when no weather data stands behind the zone. */
export const ZONE_SOURCE_NO_SERVICE = "No postcode zone, no weather service";
export const ZONE_SOURCE_UNREACHABLE = "Weather service unreachable";
export const HAIL_ZONE_NO_SERVICE = `${HAIL_ZONE_PLACEHOLDER_PREFIX}: no postcode hail zone and the weather service is switched off`;
export const HAIL_ZONE_UNREACHABLE = `${HAIL_ZONE_PLACEHOLDER_PREFIX}: no postcode hail zone and the weather service could not be reached`;
/** Printed while λ, p and S are the shipped defaults (hail-loss-table.ts). */
export const HAIL_EAL_PLACEHOLDERS =
  "Hail EAL frequency and severity are default values from a postcode loss table (price level 2025) whose data source is not documented; not confirmed as calibrated";
/** λ of the postcode: what the number is, next to a site's own exposure. */
export const HAIL_FREQUENCY_FROM_TABLE =
  "Hail frequency is the postcode's average damage rate per vehicle, not a rate for vehicles on a dealer's lot";
/** Evidence name of the installed hail model (shared/hail-engine). */
export const HAIL_MODEL_SOURCE = "Hail model";
export const HAIL_MODEL_SHORT_RECORD =
  "The hail model rests on a short radar record; regional differences are uncertain";
/** Replaces the calibration line where the hail model gave λ, p and S. */
export const HAIL_EAL_MODEL =
  "Hail EAL frequency, class shares and loss amounts come from the installed hail model, calibrated on insurer claims; the frequency counts events at the lot, the loss amounts are averages over all vehicles on it";
export const HAIL_EAL_OWN_VALUES =
  "Hail EAL frequency and severity parameters are own values, not calibrated against loss data";
/**
 * Follows the provider name when a NatCat provider returns hazard classes or
 * scores without frequencies or return periods. Stored in English like every
 * other limitation and translated in the UI (AK-19).
 */
export const NATCAT_SCORES_ONLY_SUFFIX =
  " provides hazard classes/scores only; without frequency or loss data the EAL remains a screening model";
/**
 * What a site's EAL still takes from the shipped defaults although λ, p and
 * S are marked as own or calibrated values: one line per block.
 */
export const HAIL_FREQUENCY_IS_DEFAULT =
  "The hail frequency of this site is an unchanged default value whose data source is not documented";
export const HAIL_SHARES_ARE_DEFAULTS =
  "The shares of the hail damage classes are unchanged default values whose data source is not documented";
export const HAIL_SEVERITIES_ARE_DEFAULTS =
  "The hail loss amounts are unchanged default values whose data source is not documented";

function hailDefaultLimitations(
  { defaults }: HailCalibration,
  detail: HailEalDetail | undefined,
): string[] {
  const defaultFrequency =
    detail != null &&
    detail.frequencySource !== "provider" &&
    defaults.zones.includes(detail.zone);
  return [
    ...(defaultFrequency ? [HAIL_FREQUENCY_IS_DEFAULT] : []),
    ...(defaults.shares ? [HAIL_SHARES_ARE_DEFAULTS] : []),
    ...(defaults.severities ? [HAIL_SEVERITIES_ARE_DEFAULTS] : []),
  ];
}

/** Prefix of the limitation for calibrated values; source and date follow. */
export const HAIL_EAL_CALIBRATED_PREFIX = "Hail EAL parameters calibrated: ";

/** The limitation that states the calibration status of λ, p and S. */
export function hailCalibrationLimitation(
  calibration: HailCalibration,
): string {
  if (calibration.status === "placeholder") return HAIL_EAL_PLACEHOLDERS;
  const documented = [calibration.source, calibration.date]
    .filter(Boolean)
    .join(", ");
  if (calibration.status === "own")
    return documented
      ? `${HAIL_EAL_OWN_VALUES} (${documented})`
      : HAIL_EAL_OWN_VALUES;
  return `${HAIL_EAL_CALIBRATED_PREFIX}${documented || "source not stated"}`;
}
export const HAIL_VEHICLES_FROM_ASSET_VALUE =
  "Hail EAL vehicle count derived from the declared asset value";

/**
 * Upper bound of the overall confidence while λ, p and S are not
 * calibrated (placeholders or own values): a reviewed boundary or a checked
 * vehicle count must not make the hail EAL look more certain than its
 * parameters are. Calibrated values lift the cap.
 */
export const PLACEHOLDER_CONFIDENCE_CAP = UNCALIBRATED_CONFIDENCE_CAP;

/** Evidence entries that belong to the hail chain (hazard and zone). */
const HAIL_CHAIN_SOURCES = new Set([
  "Open-Meteo",
  "Postcode hail zones",
  HAIL_MODEL_SOURCE,
  ZONE_SOURCE_NO_SERVICE,
  ZONE_SOURCE_UNREACHABLE,
]);

/**
 * Overall confidence of an assessment: the mean of all evidence, but never
 * above the weakest link of the hail chain (provider, zone or weather
 * proxy) and, until λ, p and S are calibrated, never above
 * `PLACEHOLDER_CONFIDENCE_CAP`. Averaging alone let a confirmed boundary
 * lift the confidence of an estimated hail zone.
 */
export function overallConfidence(
  evidence: RiskEvidence[],
  hazardSource?: string,
  calibration: HailCalibration = hailCalibration(),
): number {
  if (evidence.length === 0) return 0;
  const mean =
    evidence.reduce((sum, item) => sum + item.confidence, 0) / evidence.length;
  const chain = evidence.filter(
    (item) =>
      HAIL_CHAIN_SOURCES.has(item.source) || item.source === hazardSource,
  );
  const weakest = chain.length
    ? Math.min(...chain.map((item) => item.confidence))
    : 1;
  return Math.min(
    mean,
    weakest,
    calibration.capsConfidence ? PLACEHOLDER_CONFIDENCE_CAP : 1,
  );
}

/** The limitation that says a chosen hail source failed. */
export function natCatFailureLimitation(failure: NatCatFailure): string {
  return `Selected hail source ${failure.provider} failed (${failure.reason}); the screening model scored hail instead`;
}

/**
 * Records on a screening risk that the chosen hail source failed: an
 * evidence entry with `fallbackUsed` and a limitation, so the score does not
 * read as a deliberate screening result. The entry delivered no value, so
 * its confidence is 0 and the overall confidence stays that of the
 * screening chain that did score the site.
 */
export function withNatCatFailure(
  risk: RiskAssessment,
  failure: NatCatFailure | undefined,
): RiskAssessment {
  if (!failure) return risk;
  const limitation = natCatFailureLimitation(failure);
  return {
    ...risk,
    evidence: [
      {
        source: failure.provider,
        retrievedAt: new Date().toISOString(),
        spatialResolution: "none",
        method: "selected hail source failed; screening model used instead",
        confidence: 0,
        fallbackUsed: true,
        limitations: [limitation],
      },
      ...(risk.evidence ?? []),
    ],
    limitations: [...(risk.limitations ?? []), limitation],
  };
}

export const STOCK_SNAPSHOT_PREFIX = "Stock snapshot not typical: ";

export function riskLimitations(
  boundary: RiskBoundary | undefined,
  detection: DetectionResult | undefined,
  natCat?: NatCatAssessment,
  hailDetail?: HailEalDetail,
  calibration: HailCalibration = hailCalibration(),
  hazardEvidence?: RiskEvidence,
): string[] {
  const limitations = [
    `Risk model ${RISK_MODEL_VERSION} is a screening model`,
    "Hazard values are location-level proxies and should be validated before underwriting decisions",
    // The status of the parameters says nothing about a result that does
    // not use them.
    ...(hailDetail?.frequencySource === "hailModel"
      ? [HAIL_EAL_MODEL]
      : [
          hailCalibrationLimitation(calibration),
          ...hailDefaultLimitations(calibration, hailDetail),
        ]),
  ];
  if (hailDetail?.zoneSource === "estimated")
    limitations.push(
      hazardEvidence?.source === NO_WEATHER_SERVICE_SOURCE
        ? HAIL_ZONE_NO_SERVICE
        : hazardEvidence?.fallbackUsed
          ? HAIL_ZONE_UNREACHABLE
          : HAIL_ZONE_ESTIMATED,
    );
  if (hailDetail?.frequencySource === "postcode")
    limitations.push(HAIL_FREQUENCY_FROM_TABLE);
  if (hailDetail?.vehicleSource === "assetValue")
    limitations.push(HAIL_VEHICLES_FROM_ASSET_VALUE);
  const stock = hailDetail?.stockRange;
  if (stock && stock.snapshot !== "typical") {
    limitations.push(
      `${STOCK_SNAPSHOT_PREFIX}${hailDetail.vehicles} vehicles on the analysed image against a median of ${stock.vehiclesMedian} on ${stock.images} archived images: the point EAL may ${stock.snapshot === "high" ? "overstate" : "understate"} typical stock (range ${stock.ealLow}–${stock.ealHigh} EUR)`,
    );
  }
  if (
    natCat &&
    natCat.hazards.every(
      (hazard) =>
        hazard.annualExceedanceProbability == null &&
        hazard.returnPeriodYears == null,
    )
  ) {
    limitations.push(`${natCat.provider}${NATCAT_SCORES_ONLY_SUFFIX}`);
  }
  if (boundary?.source === "synthetic")
    limitations.push("Synthetic lot boundary used");
  if (boundary?.reviewRequired) {
    limitations.push("Boundary requires review before underwriting use");
  }
  if (boundary?.confirmedAt) {
    limitations.push(
      `Boundary confirmed by visual review on ${boundary.confirmedAt.slice(0, 10)}, not a cadastral survey`,
    );
  }
  if (
    boundary?.role &&
    boundary.role !== "operationalLot" &&
    boundary.role !== "synthetic" &&
    boundary.confirmedAt == null
  ) {
    limitations.push(
      `Boundary represents ${boundary.role}, not a confirmed operational lot`,
    );
  }
  if (
    boundarySourcesCompared(boundary) &&
    (boundary?.quality?.sourceAgreement ?? 0) < 0.35
  ) {
    limitations.push(BOUNDARY_DISAGREEMENT);
  }
  if (detection?.model === "stub-area-heuristic")
    limitations.push(
      "Vehicle exposure is estimated because no ML model is installed",
    );
  return limitations;
}
