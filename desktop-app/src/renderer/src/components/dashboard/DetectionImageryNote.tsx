import { useTranslation } from "react-i18next";
import { Satellite } from "lucide-react";
import type { DetectionResult } from "@shared/types";
import {
  IMAGERY_STALE_AFTER_YEARS,
  imageryAgeYears,
} from "@shared/imagery-metadata";
import { IMAGERY_FULL_COVERAGE } from "@shared/imagery-sources";
import { isAreaEstimatedDetection, isImageMissing } from "@shared/risk-math";
import { isoDate, num, pct } from "@renderer/lib/format";
import { cn } from "@renderer/lib/utils";
import {
  imageryDisplayName,
  imageryGapLines,
} from "@renderer/lib/imageryFormat";

/**
 * Which image the vehicle count was made on (or, for an area estimate, which
 * image of the lot was fetched). Analyses from before automatic
 * source selection carry no record; the note then says so instead of
 * implying a date.
 */
export function DetectionImageryNote({
  detection,
}: Readonly<{ detection?: DetectionResult }>): React.JSX.Element | null {
  const { t, i18n } = useTranslation();
  if (!detection) return null;
  const imagery = detection.imagery;
  // The source was tried, but nothing was counted on it.
  if (isImageMissing(detection)) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Satellite className="size-3.5 shrink-0" />
        {imagery
          ? t("dashboard.detailDialog.imageryNotLoadedFrom", {
              source: imageryDisplayName(imagery.chosen, t, i18n.language),
            })
          : t("dashboard.detailDialog.imageryNotLoaded")}
      </p>
    );
  }
  if (!imagery) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Satellite className="size-3.5 shrink-0" />
        {t("dashboard.detailDialog.imageryUnrecorded")}
      </p>
    );
  }

  const c = imagery.chosen;
  const date = c.capturedAt
    ? isoDate(c.capturedAt)
    : t("map.legend.imageryUnknown");
  const ageYears = c.capturedAt ? imageryAgeYears(c.capturedAt) : null;
  const stale = ageYears != null && ageYears >= IMAGERY_STALE_AFTER_YEARS;
  const areaEstimate = isAreaEstimatedDetection(detection);
  // Rounded down, so 94.9 % does not read as the 95 % that would be enough.
  const incomplete =
    !areaEstimate &&
    imagery.coverage != null &&
    imagery.coverage < IMAGERY_FULL_COVERAGE
      ? pct(Math.floor(imagery.coverage * 100) / 100)
      : null;
  const resolution =
    c.resolutionM != null ? ` · ${num(c.resolutionM, 2)}\u00a0m` : "";

  return (
    <div className="flex items-start gap-1.5 text-xs">
      <Satellite className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      <div>
        <span className="text-muted-foreground">
          {/* An area estimate counted nothing on the image. */}
          {areaEstimate
            ? t("dashboard.detailDialog.imageryOfLot")
            : t("dashboard.detailDialog.imageryCountedOn")}{" "}
        </span>
        <span className="font-medium">
          {imageryDisplayName(c, t, i18n.language)}
        </span>
        {" · "}
        <span className={cn(stale && "text-warning-foreground")}>
          {date}
          {stale && ` (${t("map.legend.imageryAge", { count: ageYears })})`}
        </span>
        {resolution}
        <span className="text-muted-foreground">
          {" — "}
          {t(`map.legend.imageryReasons.${imagery.reason}`)}
        </span>
        {imagery.fallbackFrom && (
          <span className="text-muted-foreground">
            {". "}
            {t("map.legend.imageryOwnSourceGap", {
              name: imagery.fallbackFrom.label,
            })}
          </span>
        )}
        {imageryGapLines(
          imagery,
          t,
          i18n.language,
          areaEstimate ? "shown" : "counted",
        ).map((line) => (
          <p key={line} className="text-muted-foreground">
            {line}
          </p>
        ))}
        {incomplete && (
          <p className="text-warning-foreground">
            {t("dashboard.detailDialog.imageryIncomplete", {
              share: incomplete,
            })}
          </p>
        )}
      </div>
    </div>
  );
}
