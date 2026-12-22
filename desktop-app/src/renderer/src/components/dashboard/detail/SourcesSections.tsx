import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type TFunction } from "i18next";
import { notify } from "@renderer/lib/notify";
import { RefreshCw } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { sourceLabel } from "@shared/natcat-catalog";
import { CUSTOM_MODEL_LIMITATION } from "@shared/model-manifest";
import { Button } from "@renderer/components/ui/button";
import { useAppStore } from "@renderer/store/appStore";
import { isoDate, num, pct } from "@renderer/lib/format";
import {
  dealershipHailZone,
  estimateHailZoneFromScore,
} from "@shared/risk-math";
import { HAIL_ZONE_MODEL } from "@shared/hail-zones";
import { Disclosure } from "./shared";
import { boundaryRoleLabel } from "./boundaryText";

/** Evidence source of the postcode zone (main/services/analysis/risk/evidence.ts). */
const POSTCODE_ZONE_SOURCE = "Postcode hail zones";

/** The analysis's limitation text (main/services/analysis/risk/evidence.ts). */
const BOUNDARY_DISAGREEMENT = "Boundary sources do not sufficiently agree";

/**
 * Risk-model provenance: confidence at a glance, with the full limitations
 * and evidence-source list (required to stay reproducible/source-aware)
 * behind a single "Show details" disclosure rather than always spelled out.
 */
export function ModelConfidenceSummary({
  d,
}: {
  d: AnalyzedDealership;
}): React.JSX.Element | null {
  const { t } = useTranslation();
  if (!d.risk) return null;
  const limitations = d.risk.limitations ?? [];
  const boundaryConfirmed =
    d.boundary?.source === "manual" || d.boundary?.confirmedAt != null;
  const evidence = d.risk.evidence ?? [];

  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h4 className="font-semibold">{t("ui.modelConfidence")}</h4>
        <span className="text-muted-foreground">
          {pct(d.risk.confidence, 0)}
          {d.risk.modelVersion ? ` · ${d.risk.modelVersion}` : ""}
        </span>
      </div>
      {evidence.length > 0 && (
        <Disclosure
          title={t("dashboard.detailDialog.sourcesUsedCount", {
            count: evidence.length,
          })}
        >
          <ul className="space-y-1 text-xs">
            {evidence.map((item) => (
              <li key={`${item.source}-${item.method}`}>
                <span className="font-medium">
                  {localizedRiskText(t, item.source)}
                </span>
                <span className="text-muted-foreground">
                  {" "}
                  · {localizedRiskText(t, item.method)}
                  {item.fallbackUsed
                    ? t("dashboard.detailDialog.evidenceFallbackSuffix")
                    : ""}
                  {/* The table is an own zoning model, not an official or
                      tariff table: said wherever the zone source appears. */}
                  {item.source === POSTCODE_ZONE_SOURCE
                    ? ` · ${t("dashboard.detailDialog.riskText.hailZoneModel", {
                        date: HAIL_ZONE_MODEL.stateDate,
                      })}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
      {limitations.length > 0 && (
        <Disclosure
          title={t("dashboard.detailDialog.limitationsToggle", {
            count: limitations.length,
          })}
        >
          <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
            {limitations.map((limitation) => (
              <li key={limitation}>
                {/* Written at analysis time; a later confirmation by hand
                    would otherwise read as a contradiction. */}
                {limitation === BOUNDARY_DISAGREEMENT && boundaryConfirmed
                  ? t(
                      "dashboard.detailDialog.riskText.boundaryDisagreementConfirmed",
                    )
                  : localizedRiskText(t, limitation)}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  );
}

/** Localizes persisted provenance text while keeping unknown provider text intact. */
export function localizedRiskText(t: TFunction, text: string): string {
  // The analysis appends where the point came from ("…; anchor: official
  // house coordinate (ALKIS Sachsen)"): translate both parts.
  const anchored = /^(.*); anchor: (.+)$/.exec(text);
  if (anchored) {
    const official = /^official house coordinate \((.+)\)$/.exec(anchored[2]);
    return `${localizedRiskText(t, anchored[1])}; ${t(
      "dashboard.detailDialog.riskText.anchor",
      {
        source: official
          ? t("dashboard.detailDialog.riskText.anchorOfficial", {
              register: official[1],
            })
          : anchored[2],
      },
    )}`;
  }
  const exact: Record<string, string> = {
    "cascade stage 1: cadastral parcels of the site (site model)":
      "dashboard.detailDialog.riskText.cascadeSiteParcels",
    "cascade stage 4: cadastral parcels at the point, no vehicle lot seen":
      "dashboard.detailDialog.riskText.cascadeParcelsNoLot",
    "Hazard values are location-level proxies and should be validated before underwriting decisions":
      "dashboard.detailDialog.riskText.hazardProxy",
    "Not a catastrophe-model or engineering assessment":
      "dashboard.detailDialog.riskText.notEngineeringAssessment",
    "92-day weather window with screening proxies":
      "dashboard.detailDialog.riskText.weatherWindow",
    "summer half-year CAPE frequency with screening proxies":
      "dashboard.detailDialog.riskText.weatherSeasons",
    "Postcode hail zone describes regional hazard, not the individual site":
      "dashboard.detailDialog.riskText.hailZoneRegional",
    "Open-Meteo free API: non-commercial use only; data CC BY 4.0":
      "dashboard.detailDialog.riskText.openMeteoLicence",
    "no postcode hail zone, no weather service: neutral placeholder":
      "dashboard.detailDialog.riskText.noWeatherMethod",
    "Hail score is a neutral placeholder, not an estimate: the site has no postcode hail zone and the weather service is switched off":
      "dashboard.detailDialog.riskText.noWeatherLimitation",
    "synthetic radius fallback":
      "dashboard.detailDialog.riskText.syntheticBoundaryMethod",
    "geospatial boundary lookup":
      "dashboard.detailDialog.riskText.boundaryLookupMethod",
    "Manual boundary review recommended":
      "dashboard.detailDialog.riskText.manualBoundaryReview",
    "area-based estimate": "dashboard.detailDialog.riskText.areaEstimateMethod",
    "aerial object detection":
      "dashboard.detailDialog.riskText.aerialDetectionMethod",
    [CUSTOM_MODEL_LIMITATION]: "dashboard.detailDialog.riskText.customModel",
    "Vehicle count is estimated; install the detector model":
      "dashboard.detailDialog.riskText.vehicleEstimate",
    "Synthetic lot boundary used":
      "dashboard.detailDialog.riskText.syntheticBoundary",
    "Boundary requires review before underwriting use":
      "dashboard.detailDialog.riskText.boundaryReviewRequired",
    "Boundary sources do not sufficiently agree":
      "dashboard.detailDialog.riskText.boundaryDisagreement",
    "Vehicle exposure is estimated because no ML model is installed":
      "dashboard.detailDialog.riskText.noMlModel",
    "Hail zone estimated from weather data; no postcode hail zone available":
      "dashboard.detailDialog.riskText.hailZoneEstimated",
    "Hail EAL frequency and severity parameters are uncalibrated placeholders":
      "dashboard.detailDialog.riskText.hailEalPlaceholders",
    "Hail EAL frequency and severity parameters are own values, not calibrated against loss data":
      "dashboard.detailDialog.riskText.hailEalOwnValues",
    "Hail EAL vehicle count derived from the declared asset value":
      "dashboard.detailDialog.riskText.hailVehiclesFromAssetValue",
    "Postcode hail zones": "dashboard.detailDialog.riskText.postcodeHailZones",
    "No postcode zone, no weather service":
      "dashboard.detailDialog.riskText.zoneNoService",
    "Weather service unreachable":
      "dashboard.detailDialog.riskText.zoneUnreachable",
    "Hail zone is a neutral placeholder, not an estimate: no postcode hail zone and the weather service is switched off":
      "dashboard.detailDialog.riskText.zoneNoServiceLimit",
    "Hail zone is a neutral placeholder, not an estimate: no postcode hail zone and the weather service could not be reached":
      "dashboard.detailDialog.riskText.zoneUnreachableLimit",
    "hail zone from a neutral placeholder score: no postcode zone and no weather data":
      "dashboard.detailDialog.riskText.zonePlaceholderMethod",
    "postcode hail-zone lookup":
      "dashboard.detailDialog.riskText.postcodeHailZoneMethod",
    "hail zone estimated from weather-based hail score":
      "dashboard.detailDialog.riskText.estimatedHailZoneMethod",
    "cascade stage 1: cadastral parcels holding the vehicle lot":
      "dashboard.detailDialog.riskText.cascadeVehicleParcels",
    "cascade stage 2: outline of the detected vehicle lot":
      "dashboard.detailDialog.riskText.cascadeVehicleHull",
    "cascade stage 3: car-dealer area at the point":
      "dashboard.detailDialog.riskText.cascadeOsmDealerArea",
    "cascade stage 4: cadastral parcel containing the point":
      "dashboard.detailDialog.riskText.cascadeParcel",
  };
  const key = exact[text];
  if (key) return t(key);
  // The vehicle detector describes itself technically ("dealer_vehicles
  // ONNX", "sliding-window oriented aerial vehicle detection at 0.1 m/px…").
  if (/^dealer_vehicles\b/.test(text))
    return t("dashboard.detailDialog.riskText.vehicleDetectorSource");
  const detector = text.match(
    /^sliding-window oriented aerial vehicle detection at ([\d.]+) m\/px/,
  );
  if (detector)
    return t("dashboard.detailDialog.riskText.vehicleDetectorMethod", {
      resolution: num(Number(detector[1]), 2),
    });
  // "Stock snapshot not typical: 97 vehicles … may understate typical stock".
  const stock = text.match(
    /^Stock snapshot not typical: .* may (overstate|understate) typical stock/,
  );
  if (stock)
    return t(
      `dashboard.hailEalDetail.stockSnapshot.${stock[1] === "overstate" ? "high" : "low"}`,
    );
  // Calibration status of λ, p and S with its documented source and date.
  const own = text.match(
    /^Hail EAL frequency and severity parameters are own values, not calibrated against loss data \((.+)\)$/,
  );
  if (own)
    return `${t("dashboard.detailDialog.riskText.hailEalOwnValues")} (${own[1]})`;
  const calibrated = text.match(/^Hail EAL parameters calibrated: (.+)$/);
  if (calibrated)
    return t("dashboard.detailDialog.riskText.hailEalCalibrated", {
      source:
        calibrated[1] === "source not stated"
          ? t("parameters.hailEal.calibration.sourceMissing")
          : calibrated[1],
    });
  // A NatCat provider with classes or scores only; the German wording is
  // how results stored before 21 Dec 2026 phrase it (AK-19).
  const scoresOnly = text.match(
    /^(.+?)(?: provides hazard classes\/scores only; without frequency or loss data the EAL remains a screening model| liefert Hazard-Klassen\/Scores; die EAL bleibt ohne Frequenz- oder Verlustdaten ein Screening-Modell)$/,
  );
  if (scoresOnly)
    return t("dashboard.detailDialog.riskText.natCatScoresOnly", {
      provider: scoresOnly[1],
    });
  const screening = text.match(/^Risk model (.+) is a screening model$/);
  if (screening)
    return t("dashboard.detailDialog.riskText.screeningModel", {
      version: screening[1],
    });
  const confirmed = text.match(
    /^Boundary confirmed by visual review on (\d{4}-\d{2}-\d{2}), not a cadastral survey$/,
  );
  if (confirmed)
    return t("dashboard.detailDialog.riskText.boundaryConfirmed", {
      date: isoDate(confirmed[1]),
    });
  const role = text.match(
    /^Boundary represents (.+), not a confirmed operational lot$/,
  );
  if (role)
    return t("dashboard.detailDialog.riskText.boundaryRole", {
      role: boundaryRoleLabel(t, role[1]),
    });
  return text;
}

export function NatCatSection({
  d,
}: {
  d: AnalyzedDealership;
}): React.JSX.Element {
  const { t } = useTranslation();
  const refreshNatCat = useAppStore((state) => state.refreshNatCat);
  const [refreshing, setRefreshing] = useState(false);
  const assessment = d.natCat ?? d.risk?.natCat;

  async function refresh(): Promise<void> {
    setRefreshing(true);
    try {
      await refreshNatCat(d.id);
    } catch (error) {
      notify.failed(error, t("common.loadFailed"));
    } finally {
      setRefreshing(false);
    }
  }

  const refreshButton = (
    <Button
      size="xs"
      variant="ghost"
      className="shrink-0"
      disabled={refreshing}
      onClick={() => void refresh()}
    >
      <RefreshCw className={refreshing ? "animate-spin" : undefined} />
      {refreshing
        ? t("dashboard.detailDialog.natCatRefreshing")
        : t("dashboard.detailDialog.natCatRefresh")}
    </Button>
  );

  // Without an external source there is nothing to show but that fact,
  // and nothing to query again.
  if (!assessment)
    return (
      <p className="text-xs text-muted-foreground">
        {dealershipHailZone(d)?.source === "estimated"
          ? // Outside the postcode table (abroad, unknown postcode) the
            // zone is an estimate from weather data, not a table value.
            t("dashboard.detailDialog.natCatNoneEstimated")
          : t("dashboard.detailDialog.natCatNone")}
      </p>
    );

  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold">
          {t("dashboard.detailDialog.natCatTitle")}
        </h4>
        {refreshButton}
      </div>
      <>
        <div className="text-xs text-muted-foreground">
          {assessment.evidence.source} · {assessment.dataVersion ?? "unknown"}
        </div>
        <div className="grid gap-1 text-xs sm:grid-cols-2">
          {assessment.hazards.map((hazard) => (
            <div key={`${hazard.peril}-${hazard.unit}`}>
              {t("dashboard.detailDialog.natCatHazard", {
                peril: hazard.peril,
                zone: estimateHailZoneFromScore(hazard.score),
                unit: hazard.unit,
              })}
              {/* Source per value in assessments combined by older builds. */}
              {assessment.provider === "composite" && hazard.provider && (
                <span className="text-muted-foreground">
                  {" "}
                  · {sourceLabel(hazard.provider)}
                </span>
              )}
            </div>
          ))}
        </div>
        {assessment.evidence.fallbackUsed && (
          <ul className="list-inside list-disc text-xs text-muted-foreground marker:text-warning-foreground">
            {assessment.evidence.limitations
              .filter((note) => note.includes(" used instead"))
              .map((note) => (
                <li key={note}>{note}</li>
              ))}
          </ul>
        )}
        {Object.entries(assessment.attributes).map(([name, value]) => (
          <div key={name} className="text-xs text-muted-foreground">
            {t("dashboard.detailDialog.natCatAttribute", {
              name,
              value: String(value),
            })}
          </div>
        ))}
      </>
    </div>
  );
}
