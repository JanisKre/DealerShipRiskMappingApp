import { countingModel } from "@shared/model-release";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { notify } from "@renderer/lib/notify";
import { RefreshCw } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { sourceLabel } from "@shared/natcat-catalog";
import {
  siteLimitations,
  limitationText,
  provenanceText,
} from "@shared/provenance-text";
import { Button } from "@renderer/components/ui/button";
import { useAppStore } from "@renderer/store/appStore";
import { currentLanguage } from "@renderer/i18n";
import { pct } from "@renderer/lib/format";
import {
  dealershipHailZone,
  estimateHailZoneFromScore,
} from "@shared/risk-math";
import { HAIL_ZONE_MODEL } from "@shared/hail-zones";
import { Disclosure } from "./shared";

/** Evidence source of the postcode zone (main/services/analysis/risk/evidence.ts). */
const POSTCODE_ZONE_SOURCE = "Postcode hail zones";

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
  const limitations = siteLimitations(d);
  const language = currentLanguage();
  const evidence = d.risk.evidence ?? [];
  const detector = countingModel(d.detection);

  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h4 className="font-semibold">{t("ui.modelConfidence")}</h4>
        <span className="text-muted-foreground">
          {pct(d.risk.confidence, 0)}
          {d.risk.modelVersion ? ` · ${d.risk.modelVersion}` : ""}
        </span>
      </div>
      {detector && (
        <p className="text-xs text-muted-foreground">
          {t("dashboard.detailDialog.detectionModelUsed", { model: detector })}
        </p>
      )}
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
                  {provenanceText(item.source, language)}
                </span>
                <span className="text-muted-foreground">
                  {" "}
                  · {provenanceText(item.method, language)}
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
                {limitationText(d, limitation, language)}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  );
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
          {provenanceText(assessment.evidence.source, currentLanguage())}
          {assessment.dataVersion ? ` · ${assessment.dataVersion}` : ""}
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
                <li key={note}>{provenanceText(note, currentLanguage())}</li>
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
