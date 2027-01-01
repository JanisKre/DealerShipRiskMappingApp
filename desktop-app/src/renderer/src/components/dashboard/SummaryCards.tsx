import { useMemo } from "react";
import {
  AlertTriangle,
  Building2,
  Car,
  CloudHail,
  Coins,
  Layers,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { LucideIcon } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import {
  ELEVATED_HAIL_ZONE,
  dealershipHailZone,
  hailCalibration,
  summedExposureEur,
  summedVehicles,
  isAssumedLotEstimate,
  hasHailDefaults,
  summedEalEur,
} from "@shared/risk-math";
import { declinedCount, withoutDeclined } from "@shared/review-scope";
import { sharedLotTotals } from "@shared/shared-lots";
import { Card, CardContent } from "@renderer/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { eur, num, pct } from "@renderer/lib/format";
import { cn } from "@renderer/lib/utils";
import { useAppStore } from "@renderer/store/appStore";
import {
  ealCoverage,
  hasEalBasis,
  estimateReasons,
  estimatedExposure,
  hasDeclaredExposure,
} from "./estimates";
import { estimatedShareSuffix } from "./EstimateMark";
import { TileInfo } from "./TileInfo";
import { largestAccumulations } from "./AccumulationClusterTable";

type Stat = {
  label: string;
  value: string;
  /** Muted second line with context for the value. */
  hint?: string;
  icon: LucideIcon;
  info?: { topic: string; values?: Record<string, string | number> };
  /** Color accent for icon + value (semantic). */
  tone?: "default" | "warn";
};

const toneClasses: Record<
  NonNullable<Stat["tone"]>,
  { icon: string; value: string }
> = {
  default: { icon: "text-muted-foreground", value: "" },
  // Colour on the icon only; the figure stays readable.
  warn: { icon: "text-warning-foreground", value: "" },
};

/**
 * KPI row for the hail underwriting view: locations, vehicles (and how many
 * park in the open), exposure, hail EAL, the largest accumulation, and the
 * locations in elevated hail zones. The sums leave declined sites out
 * (shared/review-scope.ts) and the location count says how many. The
 * largest accumulation is computed over the whole `portfolio`, like the
 * export: an accumulation reaches beyond any filter (KR-6).
 */
export function SummaryCards({
  dealerships: shown,
  portfolio,
}: {
  dealerships: AnalyzedDealership[];
  /** The whole portfolio when `dealerships` is a filtered selection. */
  portfolio?: AnalyzedDealership[];
}): React.JSX.Element {
  const { t } = useTranslation();
  const parameters = useAppStore((s) => s.parameters);
  const declined = declinedCount(shown);
  const dealerships = useMemo(() => withoutDeclined(shown), [shown]);

  const totalVehicles = dealerships.reduce((a, d) => a + summedVehicles(d), 0);
  const totalExposure = dealerships.reduce(
    (a, d) => a + summedExposureEur(d),
    0,
  );
  // Sites without a count stand in the sum with their sum insured.
  const declaredExposure = dealerships
    .filter(hasDeclaredExposure)
    .reduce((a, d) => a + (d.risk?.exposureEur ?? 0), 0);
  const totalEal = dealerships.reduce((a, d) => a + summedEalEur(d), 0);
  // Without a vehicle count a site has no hail EAL (N = 0 by design), so the
  // sum covers only the counted sites — say how many.
  const coverage = ealCoverage(dealerships);
  const allFromHailModel =
    coverage.withBasis > 0 &&
    dealerships.every(
      (d) =>
        !hasEalBasis(d) ||
        d.risk?.ealBreakdown?.hailDetail?.frequencySource === "hailModel",
    );
  // Locations with a stock count over time contribute the EAL at their lowest
  // and highest archived count, the others their point EAL (docs/risk-model.md,
  // "Stock range"). This is NOT a range around the figure above: the figure
  // uses the current count, which may lie outside the archived counts. The
  // hint therefore names the quantity ("with the stock on archived images").
  const withRange = dealerships.filter(
    (d) =>
      !isAssumedLotEstimate(d) && d.risk?.ealBreakdown?.hailDetail?.stockRange,
  );
  const ealRange = withRange.length
    ? dealerships.reduce(
        (a, d) => {
          if (isAssumedLotEstimate(d)) return a;
          const r = d.risk?.ealBreakdown?.hailDetail?.stockRange;
          const eal = d.risk?.eal ?? 0;
          return [a[0] + (r?.ealLow ?? eal), a[1] + (r?.ealHigh ?? eal)];
        },
        [0, 0],
      )
    : null;

  const elevated = dealerships.filter(
    (d) => (dealershipHailZone(d)?.zone ?? 0) >= ELEVATED_HAIL_ZONE,
  );
  const elevatedExposure = elevated.reduce(
    (a, d) => a + summedExposureEur(d),
    0,
  );

  // While the analysis runs every sum is partial: say so on each figure
  // instead of showing e.g. "0 €" as if it were final.
  const analyzed = dealerships.filter((d) => d.risk).length;
  const provisional =
    analyzed < dealerships.length
      ? t("dashboard.kpi.provisional", {
          analyzed,
          total: dealerships.length,
        })
      : undefined;
  const estimated = dealerships.filter(
    (d) => estimateReasons(d).length > 0 && !isAssumedLotEstimate(d),
  ).length;
  const estimatedHint =
    estimated > 0
      ? t("dashboard.kpi.estimatedSites", { count: estimated })
      : undefined;
  const { share: exposureEstimatedShare, leftOut } =
    estimatedExposure(dealerships);
  // Neither a count nor a real lot: their assumed figures are in no sum.
  const leftOutHint =
    leftOut > 0 ? t("dashboard.kpi.assumedLots", { count: leftOut }) : "";
  // The same lot at several sites: its vehicles are in the sums twice.
  const shared = useMemo(() => sharedLotTotals(dealerships), [dealerships]);
  const sharedHint =
    shared.vehicles > 0
      ? t("dashboard.kpi.sharedLots", {
          sites: shared.sites,
          count: shared.vehicles,
        })
      : "";
  const withProvisional = (hint?: string): string | undefined =>
    provisional ? [provisional, hint].filter(Boolean).join(" · ") : hint;

  const whole = portfolio ?? shown;
  const largest = useMemo(
    () => largestAccumulations(whole, parameters, shown)[0],
    [whole, shown, parameters],
  );
  const largestEstimatedShare = useMemo(() => {
    if (!largest) return 0;
    const ids = new Set(largest.memberIds);
    return estimatedExposure(whole.filter((d) => ids.has(d.id))).share;
  }, [whole, largest]);
  // Members of the largest accumulation that the filter hides.
  const largestOutside = useMemo(() => {
    if (!largest) return 0;
    const shownIds = new Set(shown.map((d) => d.id));
    return largest.memberIds.filter((id) => !shownIds.has(id)).length;
  }, [shown, largest]);

  const stats: Stat[] = [
    {
      label: t("dashboard.locations"),
      value: num(shown.length),
      hint:
        declined > 0
          ? t("dashboard.kpi.declinedNotCounted", { count: declined })
          : undefined,
      icon: Building2,
      info: { topic: "locations" },
    },
    {
      label: t("common.vehicles"),
      value: num(totalVehicles),
      hint: withProvisional(
        [estimatedHint, leftOutHint, sharedHint].filter(Boolean).join(" · ") ||
          undefined,
      ),
      icon: Car,
      info: { topic: "vehicles" },
    },
    {
      label: t("dashboard.totalExposure"),
      value: `${exposureEstimatedShare > 0 ? "≈" : ""}${eur(totalExposure)}`,
      hint: withProvisional(
        [
          estimatedShareSuffix(t, exposureEstimatedShare),
          leftOutHint,
          sharedHint,
          declaredExposure > 0 && totalExposure > 0
            ? t("dashboard.kpi.declaredShare", {
                share: pct(declaredExposure / totalExposure),
              })
            : "",
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      ),
      icon: Coins,
      info: { topic: "exposure" },
    },
    {
      label: t("dashboard.kpi.hailEalPerYear"),
      value:
        coverage.analyzed > 0 && coverage.withBasis === 0 ? "–" : eur(totalEal),
      hint: withProvisional(
        [
          coverage.analyzed > 0
            ? t("dashboard.kpi.ealCoverage", {
                withBasis: coverage.withBasis,
                analyzed: coverage.analyzed,
              })
            : undefined,
          ealRange
            ? t("dashboard.kpi.ealStockRange", {
                low: eur(ealRange[0]),
                high: eur(ealRange[1]),
                count: withRange.length,
              })
            : undefined,
          // Calibration status of λ, p and S (hailCalibration); it does not
          // apply when the hail model gave them for every site in the sum.
          allFromHailModel
            ? t("dashboard.kpi.ealCalibration.hailModel")
            : hailCalibration(parameters).status === "calibrated"
              ? hasHailDefaults(hailCalibration(parameters).defaults)
                ? t("dashboard.kpi.ealCalibration.partial")
                : undefined
              : t(
                  `dashboard.kpi.ealCalibration.${hailCalibration(parameters).status}`,
                ),
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
      ),
      icon: CloudHail,
      // The ⓘ names the source of λ, p and S like the sub-line does.
      info: allFromHailModel
        ? { topic: "hailEalModel" }
        : {
            topic: "hailEal",
            values: {
              calibration: t(
                `dashboard.info.hailEal.calibration.${hailCalibration(parameters).status}`,
              ),
            },
          },
    },
    {
      label: t("dashboard.kpi.largestAccumulation"),
      value: largest
        ? `${largestEstimatedShare > 0 ? "≈" : ""}${eur(largest.totalExposureEur)}`
        : "–",
      hint: withProvisional(
        largest
          ? [
              t("dashboard.kpi.accumulationHint", {
                count: largest.count,
                radius: parameters.accumulationRadiusKm,
              }),
              largestOutside > 0
                ? t("dashboard.kpi.accumulationOutsideFilter", {
                    count: largestOutside,
                  })
                : "",
              estimatedShareSuffix(t, largestEstimatedShare),
            ]
              .filter(Boolean)
              .join(" · ")
          : t("dashboard.kpi.noAccumulation", {
              radius: parameters.accumulationRadiusKm,
            }),
      ),
      icon: Layers,
      info: {
        topic: "accumulations",
        // The same values as the accumulation table: its ⓘ is this text.
        values: {
          radius: parameters.accumulationRadiusKm,
          scenario: pct(parameters.scenarioDamageMedium),
          capacity: eur(parameters.accumulationReinsureThresholdEur),
        },
      },
    },
    {
      label: t("dashboard.kpi.elevatedZones", { zone: ELEVATED_HAIL_ZONE }),
      value: num(elevated.length),
      hint: withProvisional(
        totalExposure > 0
          ? t("dashboard.kpi.exposureShare", {
              share: pct(elevatedExposure / totalExposure),
            })
          : undefined,
      ),
      icon: AlertTriangle,
      info: {
        topic: "elevatedZones",
        values: { zone: ELEVATED_HAIL_ZONE },
      },
      tone: elevated.length > 0 ? "warn" : "default",
    },
  ];

  return (
    // Six columns only from 80rem of tile width: below that, euro values such
    // as "24.675.000 €" no longer fit a sixth of the row and were clipped.
    <div className="grid grid-cols-2 gap-4 @xl:grid-cols-3 @7xl:grid-cols-6">
      {stats.map((s) => {
        const tone = toneClasses[s.tone ?? "default"];
        const Icon = s.icon;
        return (
          <Card key={s.label} className="hover:shadow-md">
            <CardContent className="p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                  <Tooltip delayDuration={300}>
                    <TooltipTrigger asChild>
                      <span className="truncate">{s.label}</span>
                    </TooltipTrigger>
                    <TooltipContent>{s.label}</TooltipContent>
                  </Tooltip>
                  {s.info && (
                    <TileInfo
                      topic={s.info.topic}
                      values={s.info.values}
                      label={s.label}
                    />
                  )}
                </div>
                <Icon className={cn("size-4 shrink-0", tone.icon)} />
              </div>
              <Tooltip delayDuration={300}>
                <TooltipTrigger asChild>
                  <div
                    className={cn(
                      "mt-2 truncate text-xl font-semibold tabular-nums",
                      tone.value,
                    )}
                  >
                    {s.value}
                  </div>
                </TooltipTrigger>
                <TooltipContent>{s.value}</TooltipContent>
              </Tooltip>
              {s.hint && (
                // Full text, no truncation: the part that matters (how many
                // locations a figure covers) comes last. No native `title`:
                // Electron shows none.
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {s.hint}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
