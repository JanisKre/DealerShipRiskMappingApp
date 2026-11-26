import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Car, Loader2 } from "lucide-react";
import type { AnalyzedDealership, VehicleTimeline } from "@shared/types";
import {
  hasThresholdSweep,
  portfolioStockTrend,
  SWEEP_MAX_THRESHOLD,
  SWEEP_MIN_THRESHOLD,
  type PortfolioStockBucket,
  type StockStatistic,
} from "@shared/vehicle-timeline";
import { Button } from "@renderer/components/ui/button";
import { EmptyState } from "@renderer/components/common/EmptyState";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import {
  CHART_FONT_SIZE,
  CHART_GRID_OPACITY,
  CHART_TICK,
  ChartContainer,
  ChartTooltipBox,
} from "@renderer/components/ui/chart";
import { num, pct } from "@renderer/lib/format";
import { useMapStore } from "@renderer/store/mapStore";
import { Choice, formatThreshold, ThresholdSlider } from "./StockControls";
import { TileInfo } from "./TileInfo";
import { useStockCount } from "./useStockCount";

const RASTERS = ["1", "2"] as const;
type Raster = (typeof RASTERS)[number];
const STATISTICS: readonly StockStatistic[] = ["median", "mean"];

/** The threshold most counts were made at; null without any. */
function commonThreshold(timelines: readonly VehicleTimeline[]): number | null {
  const tally = new Map<number, number>();
  for (const t of timelines) {
    if (t.threshold != null)
      tally.set(t.threshold, (tally.get(t.threshold) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [threshold, n] of tally) {
    if (best == null || n > (tally.get(best) ?? 0)) best = threshold;
  }
  return best;
}

/**
 * The portfolio's stock over time: for each year (or two), how full the
 * lots imaged then were against their own typical stock
 * (`portfolioStockTrend`). Uses the counts across image dates; the
 * threshold slider is the shared stock view threshold.
 */
export function PortfolioStockTrendPanel({
  dealerships,
}: Readonly<{ dealerships: AnalyzedDealership[] }>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const viewThreshold = useMapStore((s) => s.stockViewThreshold);
  const setViewThreshold = useMapStore((s) => s.setStockViewThreshold);
  const [raster, setRaster] = useState<Raster>("1");
  const [statistic, setStatistic] = useState<StockStatistic>("median");
  const stockCount = useStockCount();

  const timelines = useMemo(
    () =>
      dealerships
        .map((d) => d.detection?.timeline)
        .filter((tl): tl is VehicleTimeline => tl != null),
    [dealerships],
  );
  const standard = useMemo(() => commonThreshold(timelines), [timelines]);
  const sweepable = timelines.some(hasThresholdSweep);
  const trend = useMemo(
    () =>
      portfolioStockTrend(timelines, viewThreshold, Number(raster), statistic),
    [timelines, viewThreshold, raster, statistic],
  );
  const rows = trend.buckets.map((b) => ({ ...b, percent: b.index * 100 }));

  const title = t("dashboard.stockTrend.title");
  const statisticLabel = (s: StockStatistic): string =>
    t(`dashboard.detailDialog.imageryHistory.trend.statistic.${s}`);
  const rasterLabel = (r: Raster): string =>
    t(`dashboard.detailDialog.imageryHistory.trend.raster.${r}`);

  const years = trend.buckets.flatMap((b) => [b.fromYear, b.toYear]);
  const [firstYear, lastYear] =
    years.length > 0 ? [Math.min(...years), Math.max(...years)] : [0, 0];
  const tickStep = lastYear - firstYear >= 10 ? 2 : 1;
  const ticks: number[] = [];
  for (let y = firstYear; y <= lastYear + 1; y += tickStep) {
    ticks.push(Date.UTC(y, 0, 1));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          {title}
          <TileInfo topic="stockTrend" label={title} />
        </CardTitle>
        <CardDescription>
          {timelines.length === 0
            ? null
            : t("dashboard.stockTrend.description", {
                count: trend.sites,
                total: dealerships.length,
              })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {timelines.length === 0 && (
          <EmptyState
            compact
            icon={Car}
            title={t("dashboard.stockTrend.empty")}
          />
        )}
        {timelines.length > 0 && (
          <>
            {sweepable && (
              <div className="max-w-md">
                <ThresholdSlider
                  value={viewThreshold ?? standard ?? SWEEP_MIN_THRESHOLD}
                  standard={standard}
                  min={SWEEP_MIN_THRESHOLD}
                  max={SWEEP_MAX_THRESHOLD}
                  onChange={setViewThreshold}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Choice
                value={raster}
                options={RASTERS}
                label={rasterLabel}
                ariaLabel={t(
                  "dashboard.detailDialog.imageryHistory.trend.rasterLabel",
                )}
                onChange={setRaster}
              />
              <Choice
                value={statistic}
                options={STATISTICS}
                label={statisticLabel}
                ariaLabel={t(
                  "dashboard.detailDialog.imageryHistory.trend.statisticLabel",
                )}
                onChange={setStatistic}
              />
            </div>
            {rows.length > 0 ? (
              <ChartContainer
                config={{ percent: { label: title } }}
                className="aspect-auto h-52 w-full"
                role="img"
                aria-label={t("dashboard.stockTrend.chartLabel")}
              >
                <ComposedChart
                  accessibilityLayer
                  data={rows}
                  margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                >
                  <CartesianGrid
                    vertical={false}
                    strokeOpacity={CHART_GRID_OPACITY}
                  />
                  <XAxis
                    dataKey="at"
                    type="number"
                    scale="time"
                    domain={[
                      Date.UTC(firstYear, 0, 1),
                      Date.UTC(lastYear + 1, 0, 1),
                    ]}
                    ticks={ticks}
                    tickFormatter={(at: number) =>
                      String(new Date(at).getUTCFullYear())
                    }
                    tickLine={false}
                    axisLine={false}
                    tick={CHART_TICK}
                  />
                  <YAxis
                    width={52}
                    domain={[0, (max: number) => Math.max(120, max)]}
                    tickFormatter={(v: number) => pct(v / 100)}
                    tickLine={false}
                    axisLine={false}
                    tick={CHART_TICK}
                  />
                  <ReferenceLine
                    y={100}
                    strokeDasharray="4 4"
                    strokeOpacity={0.5}
                    label={{
                      value: t("dashboard.stockTrend.typical"),
                      position: "insideTopRight",
                      fontSize: CHART_FONT_SIZE,
                      className: "fill-muted-foreground",
                    }}
                  />
                  <Tooltip
                    cursor={{ strokeOpacity: 0.2 }}
                    content={({ active, payload }) => {
                      const row = payload?.[0]?.payload as
                        PortfolioStockBucket | undefined;
                      if (!active || !row) return null;
                      return (
                        <ChartTooltipBox
                          title={
                            row.fromYear === row.toYear
                              ? row.fromYear
                              : `${row.fromYear}–${row.toYear}`
                          }
                        >
                          <div>
                            {t("dashboard.stockTrend.tooltipIndex", {
                              statistic: statisticLabel(statistic),
                              value: pct(row.index),
                            })}
                          </div>
                          <div className="text-muted-foreground">
                            {t("dashboard.stockTrend.tooltipSites", {
                              count: row.sites,
                              images: row.images,
                              min: pct(row.minIndex),
                              max: pct(row.maxIndex),
                            })}
                          </div>
                          <div className="text-muted-foreground">
                            {t("dashboard.stockTrend.tooltipVehicles", {
                              vehicles: num(row.vehicles),
                            })}
                          </div>
                        </ChartTooltipBox>
                      );
                    }}
                  />
                  <Line
                    dataKey="percent"
                    type="linear"
                    stroke="var(--primary)"
                    strokeWidth={2}
                    isAnimationActive={false}
                    dot={({ cx, cy, payload, index }) =>
                      cx == null || cy == null ? (
                        <g key={index} />
                      ) : (
                        <circle
                          key={index}
                          cx={cx}
                          cy={cy}
                          // A point of one or two sites says little: small.
                          r={payload.sites >= 3 ? 4 : 2.5}
                          className="fill-primary stroke-background"
                          strokeWidth={1.5}
                        />
                      )
                    }
                    activeDot={false}
                  />
                </ComposedChart>
              </ChartContainer>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("dashboard.stockTrend.noBuckets")}
              </p>
            )}
            {trend.withoutSweep > 0 && (
              <p className="text-xs leading-snug text-muted-foreground">
                {t("dashboard.stockTrend.withoutSweep", {
                  count: trend.withoutSweep,
                  value: formatThreshold(viewThreshold, i18n.language),
                })}
              </p>
            )}
            <p className="text-xs leading-snug text-muted-foreground">
              {t("dashboard.stockTrend.hint")}
            </p>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={stockCount.running || stockCount.available === false}
            onClick={stockCount.start}
          >
            {stockCount.running ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Car />
            )}
            {timelines.length === 0
              ? t("dashboard.stockTrend.countFirst")
              : t("dashboard.stockTrend.countMore")}
          </Button>
          <span className="text-xs text-muted-foreground">
            {stockCount.available === false
              ? t("dashboard.stockCount.needsModel")
              : t("dashboard.stockCount.hint")}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
