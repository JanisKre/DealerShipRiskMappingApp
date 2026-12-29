import { hailDefaultsNote } from "@renderer/lib/hailDefaults";
import { useTranslation } from "react-i18next";
import { type TFunction } from "i18next";
import type {
  AnalyzedDealership,
  EalBreakdown,
  HailEalDetail,
  HailRiskTier,
} from "@shared/types";
import { eur, num, pct } from "@renderer/lib/format";
import {
  appliedTerms,
  displayedHailVehicleSource,
  hailCalibration,
  isCountUnavailable,
  siteNetHail,
  type HailCalibration,
} from "@shared/risk-math";
import { hasDeclaredExposure } from "@shared/estimates";
import { HAIL_ZONE_MODEL } from "@shared/hail-zones";
import { hailZoneSourceKey } from "@shared/hail-zone-source";
import { useAppStore } from "@renderer/store/appStore";
import { Disclosure } from "./shared";

/** The screening qualification, worded after the calibration status. */
const SCREENING_KEYS: Record<HailCalibration["status"], string> = {
  placeholder: "dashboard.hailEalDetail.screeningShort",
  own: "dashboard.hailEalDetail.screeningShortOwn",
  calibrated: "dashboard.hailEalDetail.screeningShortCalibrated",
};

/** The hail model's λ counts events at the lot, not hits per vehicle. */
function formulaKey(detail: HailEalDetail): string {
  return detail.hailModel
    ? "dashboard.hailEalDetail.formulaModel"
    : "dashboard.hailEalDetail.formula";
}

/** Locale keys for the stored (English) hail risk tier values. */
const RISK_TIER_KEYS: Record<HailRiskTier, string> = {
  "Very Low": "veryLow",
  Low: "low",
  Moderate: "moderate",
  High: "high",
  "Very High": "veryHigh",
};

/**
 * How the EAL in the header was derived: the formula and the one sentence
 * that qualifies it. Where each input comes from, the placeholder note in
 * full and the range over time sit one click away.
 */
export function HailOverview({
  d,
}: {
  d: AnalyzedDealership;
}): React.JSX.Element {
  const { t } = useTranslation();
  const parameters = useAppStore((s) => s.parameters);
  const eb = d.risk?.ealBreakdown;
  const detail = eb?.hailDetail;
  if (!eb) return <></>;
  const calibration = hailCalibration(parameters);
  const net = siteNetHail(d, parameters);
  return (
    <div className="space-y-2 text-sm">
      <h4 className="text-sm font-semibold">
        {t("dashboard.hailEalDetail.title")}
      </h4>
      {detail ? (
        <>
          {detail.vehicles > 0 ? (
            <p className="rounded-md bg-muted/40 px-3 py-2 font-medium tabular-nums">
              {t(formulaKey(detail), {
                vehicles: num(detail.vehicles),
                frequency: num(detail.frequency, 5),
                severity: eur(detail.meanSeverityEur),
                eal: eur(eb.hail),
              })}
            </p>
          ) : (
            // "0 Fahrzeuge × … = 0 €" next to "≈2.896 Fahrzeuge" in the
            // header read as a contradiction: say why there is no EAL.
            <p className="rounded-md bg-muted/40 px-3 py-2 text-sm">
              {d.detection?.manualVehicleCount === 0
                ? t("dashboard.hailEalDetail.manualZero")
                : (d.detection?.vehicleCount ?? 0) > 0
                  ? t("dashboard.hailEalDetail.noCountedVehicles", {
                      estimate: num(d.detection?.vehicleCount ?? 0),
                    })
                  : t(
                      isCountUnavailable(d.detection)
                        ? "dashboard.hailEalDetail.noImage"
                        : "dashboard.hailEalDetail.noVehicles",
                    )}
              {hasDeclaredExposure(d) &&
                ` ${t("dashboard.hailEalDetail.declaredExposure")}`}
            </p>
          )}
          {/* Gross and net side by side: the EAL above is gross; the net
              figure applies the site's deductible and maximum indemnity
              per event (docs/risk-model.md, "Net view"). */}
          <NetFigures net={net} deductibleText={d.deductibleText?.trim()} />
          {/* λ, p and S are uncalibrated defaults (UX-06): the
              qualification stays in view, the long form is below. */}
          <p className="text-xs text-muted-foreground">
            {t(
              detail.hailModel
                ? "dashboard.hailEalDetail.screeningShortModel"
                : SCREENING_KEYS[calibration.status],
            )}
          </p>
          {/* A range counted over archived images is a result, not a
              footnote: it stays in view once it exists. */}
          {detail.stockRange && (
            <p className="text-xs tabular-nums">
              {t("dashboard.hailEalDetail.stockRange", {
                count: detail.stockRange.images,
                low: eur(detail.stockRange.ealLow),
                median: eur(detail.stockRange.ealMedian),
                high: eur(detail.stockRange.ealHigh),
                vehiclesLow: num(detail.stockRange.vehiclesLow),
                vehiclesHigh: num(detail.stockRange.vehiclesHigh),
              })}{" "}
              {detail.stockRange.snapshot !== "typical" &&
                t(
                  `dashboard.hailEalDetail.stockSnapshot.${detail.stockRange.snapshot}`,
                )}{" "}
              {detail.stockRange.scaledToManual &&
                t("dashboard.hailEalDetail.stockScaled")}
            </p>
          )}
          <Disclosure title={t("dashboard.hailEalDetail.inputsToggle")}>
            <HailEalInputs d={d} eb={eb} calibration={calibration} />
          </Disclosure>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("dashboard.hailEalDetail.legacy", { eal: eur(eb.total) })}
        </p>
      )}
    </div>
  );
}

/**
 * Hail EAL and the medium loss scenario net of the site's terms, next to
 * the gross figures. Names only the terms that were applied; a deductible
 * kept as text ("2 %, min. 1,000 €") is said to be left out.
 */
function NetFigures({
  net,
  deductibleText,
}: Readonly<{
  net: ReturnType<typeof siteNetHail>;
  deductibleText?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const applied = appliedTerms(net.terms);
  return (
    <div className="space-y-0.5 text-xs tabular-nums">
      {net.ealNetEur != null && net.ealGrossEur != null && (
        <p>
          {applied !== "none"
            ? t(`dashboard.hailEalDetail.net.${applied}`, {
                gross: eur(net.ealGrossEur),
                net: eur(net.ealNetEur),
              })
            : t("dashboard.hailEalDetail.net.noTerms")}
        </p>
      )}
      {net.midEventGrossEur > 0 && (
        <p>
          {t("dashboard.hailEalDetail.net.scenario", {
            pct: pct(net.scenarioDamage),
            gross: eur(net.midEventGrossEur),
            net: eur(net.midEventNetEur),
          })}
        </p>
      )}
      {deductibleText && (
        <p>
          {t("dashboard.hailEalDetail.net.deductibleText", {
            text: deductibleText,
          })}
        </p>
      )}
    </div>
  );
}

/** The calibration status of λ, p and S in one sentence. */
function calibrationText(t: TFunction, calibration: HailCalibration): string {
  const documented = [calibration.source, calibration.date]
    .filter(Boolean)
    .join(", ");
  if (calibration.status === "placeholder")
    return t("dashboard.hailEalDetail.placeholdersShort");
  if (calibration.status === "own")
    return t("dashboard.hailEalDetail.calibrationOwn");
  return t("dashboard.hailEalDetail.calibrationCalibrated", {
    source: documented || t("parameters.hailEal.calibration.sourceMissing"),
  });
}

/** Source of each input of N × λ_z × S̄, the caveats and the range over time. */
function HailEalInputs({
  d,
  eb,
  calibration,
}: Readonly<{
  d: AnalyzedDealership;
  eb: EalBreakdown;
  calibration: HailCalibration;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const detail = eb.hailDetail;
  if (!detail) return null;
  return (
    <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
      <li>
        {t(
          `dashboard.hailEalDetail.vehicleSource.${displayedHailVehicleSource(detail.vehicleSource, d.detection)}`,
        )}
      </li>
      <li>
        {/* A zone from a neutral placeholder score (weather service off
            or unreachable) is no estimate from weather data (AK-14). */}
        {t(
          `dashboard.hailEalDetail.zoneSource.${hailZoneSourceKey(detail.zoneSource, d.risk?.limitations)}`,
          { date: HAIL_ZONE_MODEL.stateDate },
        )}
        {/* The zone itself is the badge in the header; the hazard level
            derived from it is no tariff class (the zones are no GDV or
            tariff zones). */}
        {d.hailRiskTier &&
          ` ${t("dashboard.detailDialog.hailZoneKasko", {
            tier: t(
              `dashboard.detailDialog.riskTier.${RISK_TIER_KEYS[d.hailRiskTier]}`,
            ),
          })}.`}
        {detail.hailModel && ` ${t("dashboard.hailEalDetail.zoneNotUsed")}`}
      </li>
      {detail.hailModel ? (
        <li>
          {t("dashboard.hailEalDetail.hailModel", {
            version: detail.hailModelVersion ?? "–",
            lambdaS: num(detail.hailModel.lambdaS, 4),
            lambdaM: num(detail.hailModel.lambdaM, 4),
            lambdaL: num(detail.hailModel.lambdaL, 4),
            pS: pct(detail.hailModel.pS),
            pM: pct(detail.hailModel.pM),
            pL: pct(detail.hailModel.pL),
            sS: eur(detail.hailModel.severityEur.S),
            sM: eur(detail.hailModel.severityEur.M),
            sL: eur(detail.hailModel.severityEur.L),
          })}
        </li>
      ) : (
        <>
          <li>
            {t("dashboard.hailEalDetail.severityNote")}
            {detail.frequencySource &&
              ` ${t(`dashboard.hailEalDetail.frequencySource.${detail.frequencySource}`)}`}
          </li>
          <li>
            {[calibrationText(t, calibration), hailDefaultsNote(t, calibration)]
              .filter(Boolean)
              .join(" ")}
          </li>
        </>
      )}
      {detail.hailModel?.terms ? (
        <>
          <li>
            {t(
              detail.hailModel.terms.ownLimit
                ? "dashboard.hailEalDetail.limitOwn"
                : "dashboard.hailEalDetail.limitUsual",
              { limit: eur(detail.hailModel.terms.limitEur) },
            )}
          </li>
          <li>{t("dashboard.hailEalDetail.net.methodScatter")}</li>
        </>
      ) : (
        <li>{t("dashboard.hailEalDetail.net.method")}</li>
      )}
      {!detail.stockRange && (
        <li>{t("dashboard.hailEalDetail.stockRangeMissing")}</li>
      )}
    </ul>
  );
}
