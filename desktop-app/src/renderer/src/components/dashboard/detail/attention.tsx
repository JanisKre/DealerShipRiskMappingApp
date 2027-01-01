import { type TFunction } from "i18next";
import type { AnalyzedDealership, RiskParameters } from "@shared/types";
import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { isoDate } from "@renderer/lib/format";
import { lowCountReasons } from "@renderer/lib/imageryFormat";
import {
  IMAGERY_STALE_AFTER_YEARS,
  imageryAgeYears,
} from "@shared/imagery-metadata";
import {
  countedImageDate,
  isAreaEstimatedDetection,
  isCountUnavailable,
  isDoubtfulImageCount,
  isOutageCount,
} from "@shared/risk-math";
import { hasEalBasis } from "@shared/estimates";
import { sharedLots } from "@shared/shared-lots";
import type { HailVehicleSource } from "@shared/risk-math";
import { buildUnderwritingMessages } from "../UnderwritingMessages";
import { boundaryReviewText } from "./boundaryText";

export type DetailTab = "overview" | "site" | "contract" | "sources";

interface Attention {
  key: string;
  tone: "warning" | "danger";
  title: string;
  detail?: string;
  action?: { label: string; run: () => void };
}

/**
 * One notice: what is wrong, why, and what to do — the app's one notice
 * (`Alert`, as on the map and the dashboard banner), with the action inside
 * it, so every notice of the dialog has the same width and look.
 */
export function AttentionRow({
  item,
}: Readonly<{ item: Attention }>): React.JSX.Element {
  return (
    <Alert variant={item.tone === "danger" ? "destructive" : "warning"}>
      <AlertTitle>{item.title}</AlertTitle>
      {item.detail && <AlertDescription>{item.detail}</AlertDescription>}
      {item.action && (
        <AlertActions>
          <Button size="xs" variant="outline" onClick={item.action.run}>
            {item.action.label}
          </Button>
        </AlertActions>
      )}
    </Alert>
  );
}

/**
 * Where the vehicle figure in the header comes from. "aus dem Luftbild" only
 * for a model count; an area estimate is never presented as seen on the
 * aerial image (UW-03).
 */
export function vehicleHint(
  t: TFunction,
  source: HailVehicleSource,
  detection: AnalyzedDealership["detection"],
): string | undefined {
  if (!detection) return undefined;
  if (source === "manual") return t("dashboard.detailDialog.kpiVehiclesManual");
  if (isCountUnavailable(detection))
    return t("dashboard.detailDialog.kpiVehiclesNoImage");
  if (source === "detected") {
    // "Counted, on which image": the two things asked first about the count.
    const capturedAt = detection.imagery?.chosen.capturedAt;
    const date = capturedAt ? new Date(capturedAt) : null;
    return date && !Number.isNaN(date.getTime())
      ? t("dashboard.detailDialog.kpiVehiclesDetectedOn", {
          // The app's one date format, as everywhere in the dialog.
          date: isoDate(capturedAt),
        })
      : t("dashboard.detailDialog.kpiVehiclesDetected");
  }
  if (isAreaEstimatedDetection(detection))
    return t("dashboard.detailDialog.kpiVehiclesAreaEstimate");
  if (source === "estimated" || source === "assetValue")
    return t("dashboard.detailDialog.kpiVehiclesEstimated");
  return undefined;
}

export function KeyFigure({
  label,
  value,
  hint,
  tone,
}: Readonly<{
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: "warning";
}>): React.JSX.Element {
  return (
    <div
      className={`rounded-lg border px-2.5 py-2 ${
        tone === "warning" ? "border-warning/40 bg-warning/10" : ""
      }`}
    >
      {/* Wraps instead of cutting: in a narrow dialog the EAL label read
          "Erwarteter Hagelschaden p…". */}
      <div className="text-xs leading-snug break-words text-muted-foreground">
        {label}
      </div>
      <div className="mt-0.5 truncate text-base font-semibold">{value}</div>
      {/* Two lines: "estimate · rank 3 of 10 with an EAL" did not fit
          one, and the cut-off part was the point of the hint. */}
      {hint && (
        <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
          {hint}
        </div>
      )}
    </div>
  );
}

/**
 * Notices that ask for an action. Positive or purely descriptive messages
 * ("low hail risk") are left out: the numbers above already say that.
 */
export function buildAttention(
  t: TFunction,
  d: AnalyzedDealership,
  dealerships: AnalyzedDealership[],
  parameters: RiskParameters,
  openSite: () => void,
  openSettings: () => void,
  /** Opens the image history; the site tab otherwise. */
  openImageryHistory: () => void = openSite,
  reanalyze?: () => void,
): Attention[] {
  const items: Attention[] = [];
  if (isCountUnavailable(d.detection)) {
    items.push({
      key: "noImage",
      tone: "warning",
      title: t("dashboard.detailDialog.attentionNoImageTitle"),
      detail: t("dashboard.detailDialog.attentionNoImageDetail"),
      ...(reanalyze
        ? { action: { label: t("review.reanalyze"), run: reanalyze } }
        : {}),
    });
  }
  // Counted before blank images were told apart (up to 0.8.2).
  if (isDoubtfulImageCount(d.detection)) {
    items.push({
      key: "doubtfulImage",
      tone: "warning",
      title: t("dashboard.detailDialog.attentionDoubtfulImageTitle"),
      detail: t("dashboard.detailDialog.attentionDoubtfulImageDetail"),
      ...(reanalyze
        ? { action: { label: t("review.reanalyze"), run: reanalyze } }
        : {}),
    });
  }
  const lowCount = lowCountReasons(d.detection, t);
  const outage = isOutageCount(d.detection);
  if (lowCount.length > 0) {
    items.push({
      key: "lowCount",
      tone: "warning",
      title: t("dashboard.detailDialog.attentionLowCountTitle"),
      detail: `${lowCount.join(" ")} ${t(
        outage
          ? "dashboard.detailDialog.attentionLowCountOutage"
          : "dashboard.detailDialog.attentionLowCountDetail",
      )}`,
      ...(outage && reanalyze
        ? { action: { label: t("review.reanalyze"), run: reanalyze } }
        : {}),
    });
  }
  if (d.boundary?.reviewRequired) {
    const because = boundaryReviewText(t, d.boundary, parameters);
    items.push({
      key: "boundary",
      tone: "warning",
      title: t("dashboard.detailDialog.attentionBoundaryTitle"),
      // "Grund: …" has no full stop of its own.
      detail: because
        ? `${because.replace(/([^.!?])$/u, "$1.")} ${t("dashboard.detailDialog.attentionBoundaryDetail")}`
        : t("dashboard.detailDialog.attentionBoundaryDetail"),
      action: {
        label: t("dashboard.detailDialog.attentionBoundaryAction"),
        run: openSite,
      },
    });
  }
  const onSameLot = sharedLots(dealerships).get(d.id);
  if (onSameLot) {
    items.push({
      key: "sharedLot",
      tone: "warning",
      title: t("dashboard.detailDialog.attentionSharedLotTitle"),
      detail: t("dashboard.detailDialog.attentionSharedLotDetail", {
        names: onSameLot.map((other) => other.name).join(", "),
      }),
      action: {
        label: t("dashboard.detailDialog.attentionBoundaryAction"),
        run: openSite,
      },
    });
  }
  // A reviewed count replaces the estimate, so nothing is left to set up.
  if (
    isAreaEstimatedDetection(d.detection) &&
    d.detection?.manualVehicleCount == null
  ) {
    items.push({
      key: "model",
      tone: "warning",
      title: t("dashboard.detailDialog.attentionModelTitle"),
      detail: t("dashboard.detailDialog.attentionModelDetail"),
      action: {
        label: t("dashboard.detailDialog.attentionModelAction"),
        run: openSettings,
      },
    });
  }
  const capturedAt = countedImageDate(d.detection);
  const age = capturedAt ? imageryAgeYears(capturedAt) : null;
  if (age != null && age >= IMAGERY_STALE_AFTER_YEARS) {
    items.push({
      key: "imagery",
      tone: "warning",
      title: t("dashboard.detailDialog.attentionImageryTitle", { count: age }),
      detail: t("dashboard.detailDialog.attentionImageryDetail"),
      action: {
        label: t("dashboard.detailDialog.attentionImageryAction"),
        run: openImageryHistory,
      },
    });
  }
  for (const [index, message] of buildUnderwritingMessages(
    t,
    d,
    dealerships,
    parameters,
  ).entries()) {
    if (message.severity !== "warning" && message.severity !== "danger") {
      continue;
    }
    items.push({
      key: `uw-${index}`,
      tone: message.severity,
      title: message.title,
      detail: message.detail,
    });
  }
  return items;
}

/**
 * Position of this location when the portfolio is sorted by hail EAL,
 * highest first. Null below three locations, where a rank says nothing.
 */
export function portfolioRank(
  d: AnalyzedDealership,
  dealerships: AnalyzedDealership[],
): { rank: number; total: number } | null {
  // Only sites with a vehicle count have a hail EAL to rank by.
  if (!hasEalBasis(d)) return null;
  const own = d.risk?.eal;
  if (own == null) return null;
  const eals = dealerships
    .filter(hasEalBasis)
    .map((x) => x.risk?.eal)
    .filter((eal): eal is number => eal != null);
  if (eals.length < 3) return null;
  return {
    rank: eals.filter((eal) => eal > own).length + 1,
    total: eals.length,
  };
}
