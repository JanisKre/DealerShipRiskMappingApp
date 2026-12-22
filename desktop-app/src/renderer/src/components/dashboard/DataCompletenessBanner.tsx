import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { RefreshCw, ScanEye } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { ealCoverage } from "@shared/estimates";
import { unlocatedSumInsured, type UnlocatedRow } from "@shared/unlocated-rows";
import {
  isAreaEstimatedDetection,
  isCountUnavailable,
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
 * sum insured. Names the gap and the step that closes it (reanalyze, set up detection). Open
 * review points are started from the page header's "Review" button, the
 * one entry point for the review run.
 */
export function DataCompletenessBanner({
  dealerships,
  openReviews,
  unlocated = [],
}: Readonly<{
  dealerships: AnalyzedDealership[];
  /** Open review points of the review run, null while counting. */
  openReviews: number | null;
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
  const missing = analyzed - withBasis;
  if (
    unlocated.length === 0 &&
    (analyzed === 0 || (missing === 0 && !openReviews))
  )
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
  // Rows missing from every sum come before open reviews.
  const unlocatedLeads = missing === 0 && unlocatedText != null;
  return (
    <Alert variant="warning">
      <AlertTitle>
        {missing > 0
          ? t("dashboard.completeness.provisional", {
              count: missing,
              total: analyzed,
            })
          : unlocatedLeads
            ? unlocatedText
            : t("dashboard.completeness.reviewsOpen", {
                count: openReviews ?? 0,
              })}
      </AlertTitle>
      <AlertDescription>
        {missing > 0
          ? t("dashboard.completeness.provisionalHint")
          : unlocatedLeads
            ? t("dashboard.completeness.unlocatedHint")
            : t("dashboard.completeness.reviewsOpenHint")}
        {unlocatedText && !unlocatedLeads && (
          <span className="block">
            {unlocatedText}. {t("dashboard.completeness.unlocatedHint")}
          </span>
        )}
      </AlertDescription>
      {(estimatedIds.length > 0 || noImageIds.length > 0) && (
        <AlertActions>
          {noImageIds.length > 0 && (
            <Button
              size="xs"
              disabled={analyzing}
              onClick={() => void reanalyze(noImageIds)}
            >
              <RefreshCw />
              {t("map.page.reanalyzeNoImage", { count: noImageIds.length })}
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
