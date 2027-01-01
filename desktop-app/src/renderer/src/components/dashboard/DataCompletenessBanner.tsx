import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { RefreshCw, ScanEye } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { ealCoverage } from "@shared/estimates";
import { unlocatedSumInsured, type UnlocatedRow } from "@shared/unlocated-rows";
import {
  isAreaEstimatedDetection,
  isCountUnavailable,
  isDoubtfulImageCount,
  isOutageCount,
} from "@shared/risk-math";
import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { useModelAvailable } from "@renderer/lib/useModelAvailable";
import { eur } from "@renderer/lib/format";
import { useAppStore } from "@renderer/store/appStore";

/**
 * How complete the figures below are, before anyone reads them: the hail
 * EAL sums only the locations with a vehicle count, so a portfolio with
 * estimated counts or open boundaries shows a provisional total. Reported
 * rows without a location are in no figure at all and are named with their
 * sum insured. Counts of an earlier version that may have been made on a
 * blank image are named as well. Names the gap and the step that closes it
 * (reanalyze, set up detection). What else is open stands in the work status above
 * (components/work/WorkStatusCard.tsx).
 */
export function DataCompletenessBanner({
  dealerships,
  unlocated = [],
}: Readonly<{
  dealerships: AnalyzedDealership[];
  /** Reported rows without a location that match the filter. */
  unlocated?: UnlocatedRow[];
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const modelAvailable = useModelAvailable();
  const analyzing = useAppStore((s) => s.analyzing);
  const reanalyze = useAppStore((s) => s.reanalyzeDealerships);
  const { withBasis, analyzed } = ealCoverage(dealerships);
  const estimatedIds = dealerships
    .filter((d) => isAreaEstimatedDetection(d.detection))
    .map((d) => d.id);
  // Sites whose image did not load: a re-analysis asks for it again.
  const noImageIds = dealerships
    .filter((d) => isCountUnavailable(d.detection))
    .map((d) => d.id);
  // Counts of an earlier version that may have been made on a blank image.
  const doubtfulIds = dealerships
    .filter((d) => isDoubtfulImageCount(d.detection))
    .map((d) => d.id);
  // Counted on a coarse image while the service of a sharper one was away.
  const outageIds = dealerships
    .filter((d) => isOutageCount(d.detection))
    .map((d) => d.id);
  const questionable = doubtfulIds.length + outageIds.length;
  const recountIds = [...noImageIds, ...doubtfulIds, ...outageIds];
  const missing = analyzed - withBasis;
  if (unlocated.length === 0 && missing === 0 && questionable === 0)
    return null;
  const sum = unlocatedSumInsured(unlocated);
  const unlocatedText =
    unlocated.length === 0
      ? null
      : sum.withValue > 0
        ? t("dashboard.completeness.unlocatedWithSum", {
            count: unlocated.length,
            sum: eur(sum.totalEur),
          })
        : t("dashboard.completeness.unlocated", { count: unlocated.length });
  return (
    <Alert variant="warning">
      <AlertTitle>
        {missing > 0
          ? t("dashboard.completeness.provisional", {
              count: missing,
              total: analyzed,
            })
          : (unlocatedText ??
            t("dashboard.completeness.doubtfulImageTitle", {
              count: questionable,
            }))}
      </AlertTitle>
      <AlertDescription>
        {missing > 0
          ? t("dashboard.completeness.provisionalHint")
          : unlocatedText && t("dashboard.completeness.unlocatedHint")}
        {unlocatedText && missing > 0 && (
          <span className="block">
            {unlocatedText}. {t("dashboard.completeness.unlocatedHint")}
          </span>
        )}
        {doubtfulIds.length > 0 && (
          <span className="block">
            {t("dashboard.completeness.doubtfulImageHint", {
              count: doubtfulIds.length,
            })}
          </span>
        )}
        {outageIds.length > 0 && (
          <span className="block">
            {t("dashboard.completeness.outageHint", {
              count: outageIds.length,
            })}
          </span>
        )}
      </AlertDescription>
      {(estimatedIds.length > 0 || recountIds.length > 0) && (
        <AlertActions>
          {recountIds.length > 0 && (
            <Button
              size="xs"
              disabled={analyzing}
              onClick={() => void reanalyze(recountIds)}
            >
              <RefreshCw />
              {questionable > 0
                ? t("map.page.reanalyzeDoubtfulImage", {
                    count: recountIds.length,
                  })
                : t("map.page.reanalyzeNoImage", { count: noImageIds.length })}
            </Button>
          )}
          {estimatedIds.length === 0 ? null : modelAvailable ? (
            <Button
              size="xs"
              disabled={analyzing}
              onClick={() => void reanalyze(estimatedIds)}
            >
              <RefreshCw />
              {t("map.page.reanalyzeEstimated", {
                count: estimatedIds.length,
              })}
            </Button>
          ) : (
            <Button
              size="xs"
              variant="outline"
              onClick={() => navigate("/settings?section=data")}
            >
              <ScanEye />
              {t("map.page.setupDetection")}
            </Button>
          )}
        </AlertActions>
      )}
    </Alert>
  );
}
