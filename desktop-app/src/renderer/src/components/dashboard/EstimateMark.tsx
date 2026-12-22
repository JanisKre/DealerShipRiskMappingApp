import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Badge } from "@renderer/components/ui/badge";
import { cn } from "@renderer/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { isDeclined } from "@shared/review-scope";
import type { AnalyzedDealership } from "@shared/types";
import type { EstimateReason } from "./estimates";

/**
 * Muted "≈" before a figure that is an estimate (see `estimateReasons`),
 * with the reason in a tooltip and for screen readers.
 */
export function EstimateMark({
  reasons,
}: Readonly<{ reasons: EstimateReason[] }>): React.JSX.Element | null {
  const { t } = useTranslation();
  if (reasons.length === 0) return null;
  const text = reasons
    .map((reason) => t(`dashboard.table.estimate.${reason}`))
    .join(" ");
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <span
          className="mr-0.5 cursor-help text-muted-foreground"
          aria-label={`${t("dashboard.table.estimate.mark")}: ${text}`}
        >
          ≈
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{text}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Stands in for the hail EAL of a location without a vehicle count: the
 * model gives no EAL there (N = 0 by design), so "0 €" would read as a
 * result. The tooltip says how to get one.
 */
export function NoEalBadge({
  className,
  zeroCounted = false,
  noImage = false,
  declaredExposure = false,
}: Readonly<{
  className?: string;
  /** The detector counted 0 vehicles (`countedNoVehicles`), not none at all. */
  zeroCounted?: boolean;
  /** No aerial image could be loaded, so nothing was counted. */
  noImage?: boolean;
  /** The exposure is the declared sum insured: value without an EAL. */
  declaredExposure?: boolean;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const badge = noImage
    ? "dashboard.noEal.noImage"
    : zeroCounted
      ? "dashboard.noEal.zero"
      : declaredExposure
        ? "dashboard.noEal.declared"
        : "dashboard.noEal";
  // Where the exposure comes from the sum insured, that is what needs saying.
  const tooltip =
    declaredExposure && !noImage ? "dashboard.noEal.declared" : badge;
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <span className="inline-flex cursor-help">
          <Badge
            variant="outline"
            className={cn("font-normal text-muted-foreground", className)}
          >
            {t(`${badge}.badge`)}
          </Badge>
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">
        {t(`${tooltip}.tooltip`)}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * "≈" plus "davon X % geschätzt" next to an exposure-based figure
 * (accumulation, scenario) when part of the exposure is an estimate.
 */
export function estimatedShareSuffix(t: TFunction, share: number): string {
  if (share <= 0) return "";
  // A share that rounds to 0 % next to "≈" would contradict itself.
  const percent = Math.round(share * 100);
  return t("dashboard.estimatedShare", {
    share: percent < 1 ? "<\u00a01" : percent,
  });
}

/** Marks a declined site in lists whose sums leave it out. */
export function DeclinedBadge({
  d,
}: Readonly<{
  d: Pick<AnalyzedDealership, "review">;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  if (!isDeclined(d)) return null;
  return (
    <Badge variant="outline" className="shrink-0 font-normal">
      {t("dashboard.declinedBadge")}
    </Badge>
  );
}
