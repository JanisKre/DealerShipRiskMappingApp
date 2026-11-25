import { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RotateCcw } from "lucide-react";
import type { VehicleTimeline } from "@shared/types";
import {
  bucketVehicleCounts,
  hasThresholdSweep,
  type StockStatistic,
} from "@shared/vehicle-timeline";
import { Button } from "@renderer/components/ui/button";
import { ChartContainer } from "@renderer/components/ui/chart";
import { Label } from "@renderer/components/ui/label";
import { Slider } from "@renderer/components/ui/slider";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { num } from "@renderer/lib/format";
import { formatImageryDate } from "@renderer/lib/imageryFormat";

/** Calendar years per bucket; 0 draws every image on its own. */
const RASTERS = [0, 1, 2] as const;
type Raster = (typeof RASTERS)[number];
const STATISTICS: readonly StockStatistic[] = ["median", "mean"];

/** One mark of the chart: an image, a bucket, or (per image) both. */
interface TrendRow {
  at: number;
  /** Count on one image. */
  count?: number;
  capturedAt?: string;
  notComparable?: boolean;
  /** Median or mean of a bucket. */
  value?: number;
  fromYear?: number;
  toYear?: number;
  images?: number;
  min?: number;
  max?: number;
}

function Choice<T extends string>({
  value,
  options,
  label,
  ariaLabel,
  onChange,
}: Readonly<{
  value: T;
  options: readonly T[];
  label: (option: T) => string;
  ariaLabel: string;
  onChange: (option: T) => void;
}>): React.JSX.Element {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={value}
      aria-label={ariaLabel}
      // Radix sends "" when the active option is clicked again: keep it.
      onValueChange={(next) => next && onChange(next as T)}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option}
          value={option}
          className="h-7 flex-auto px-2 text-xs"
        >
          {label(option)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/**
 * The vehicle counts of the archived images over time, with a threshold
 * slider and a time raster. `view` is the timeline at the threshold shown
 * (`timelineAtThreshold`); moving the slider recounts from the counts each
 * image carries per threshold, without the detector. A view only: the risk
 * model keeps the counts at the standard threshold.
 */
export function StockTrendChart({
  stored,
  view,
  notComparable,
  onThresholdChange,
}: Readonly<{
  /** The timeline as counted, at the analysis's own threshold. */
  stored: VehicleTimeline;
  /** The same timeline at the threshold shown. */
  view: VehicleTimeline;
  /** Images whose count is not comparable with the others (candidate ids). */
  notComparable: ReadonlySet<string>;
  /** Null returns to the standard threshold. */
  onThresholdChange: (threshold: number | null) => void;
}>): React.JSX.Element | null {
  const { t, i18n } = useTranslation();
  const sliderId = useId();
  const [raster, setRaster] = useState<Raster>(1);
  const [statistic, setStatistic] = useState<StockStatistic>("median");
  const sweepable = hasThresholdSweep(stored);
  const thresholds = stored.thresholds ?? [];

  const rows = useMemo<TrendRow[]>(() => {
    const images: TrendRow[] = view.counts
      .filter((c) => c.capturedAt != null)
      .map((c) => ({
        at: Date.parse(`${c.capturedAt}T00:00:00Z`),
        count: c.vehicleCount,
        capturedAt: c.capturedAt!,
        notComparable: notComparable.has(c.candidateId),
      }))
      .filter((row) => Number.isFinite(row.at));
    // Per image the line runs through the images themselves.
    if (raster === 0) {
      return images
        .map((row) => ({ ...row, value: row.count }))
        .sort((a, b) => a.at - b.at);
    }
    const buckets: TrendRow[] = bucketVehicleCounts(
      view.counts,
      raster,
      statistic,
    ).map((b) => ({
      at: b.at,
      value: b.value,
      fromYear: b.fromYear,
      toYear: b.toYear,
      images: b.images,
      min: b.min,
      max: b.max,
    }));
    return [...images, ...buckets].sort((a, b) => a.at - b.at);
  }, [view, raster, statistic, notComparable]);

  const years = rows
    .filter((row) => row.capturedAt != null)
    .map((row) => new Date(row.at).getUTCFullYear());
  if (years.length === 0) return null;
  const [firstYear, lastYear] = [Math.min(...years), Math.max(...years)];
  // A tick per year; every second one once they would crowd the axis.
  const tickStep = lastYear - firstYear >= 10 ? 2 : 1;
  const ticks: number[] = [];
  for (let y = firstYear; y <= lastYear + 1; y += tickStep) {
    ticks.push(Date.UTC(y, 0, 1));
  }

  const rasterLabel = (r: Raster): string =>
    t(`dashboard.detailDialog.imageryHistory.trend.raster.${r}`);
  const statisticLabel = (s: StockStatistic): string =>
    t(`dashboard.detailDialog.imageryHistory.trend.statistic.${s}`);
  const lineLabel =
    raster === 0
      ? t("dashboard.detailDialog.imageryHistory.trend.legendCourse")
      : `${statisticLabel(statistic)} · ${rasterLabel(raster)}`;
  // Two decimals as on the slider; a third for a standard off its grid.
  const threshold = (value: number | undefined): string =>
    value == null
      ? "–"
      : new Intl.NumberFormat(i18n.language, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 3,
        }).format(value);
  const offStandard =
    sweepable && view.threshold != null && view.threshold !== stored.threshold;

  return (
    <div className="space-y-2 rounded-md border bg-background/60 p-2.5">
      {sweepable && (
        <div className="space-y-1">
          <div className="flex h-6 items-center justify-between gap-2">
            <Label htmlFor={sliderId} className="text-xs">
              {t("dashboard.detailDialog.imageryHistory.trend.threshold")}{" "}
              <span className="tabular-nums">{threshold(view.threshold)}</span>
            </Label>
            {offStandard && (
              <Button
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-[11px]"
                onClick={() => onThresholdChange(null)}
              >
                <RotateCcw className="size-3" />
                {t("dashboard.detailDialog.imageryHistory.trend.reset", {
                  value: threshold(stored.threshold),
                })}
              </Button>
            )}
          </div>
          <Slider
            id={sliderId}
            min={thresholds[0]}
            max={thresholds[thresholds.length - 1]}
            step={0.01}
            value={view.threshold}
            onValueChange={onThresholdChange}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Choice
          value={String(raster)}
          options={RASTERS.map(String)}
          label={(option) => rasterLabel(Number(option) as Raster)}
          ariaLabel={t(
            "dashboard.detailDialog.imageryHistory.trend.rasterLabel",
          )}
          onChange={(option) => setRaster(Number(option) as Raster)}
        />
        {raster !== 0 && (
          <Choice
            value={statistic}
            options={STATISTICS}
            label={statisticLabel}
            ariaLabel={t(
              "dashboard.detailDialog.imageryHistory.trend.statisticLabel",
            )}
            onChange={setStatistic}
          />
        )}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-muted-foreground" />
          {t("dashboard.detailDialog.imageryHistory.trend.legendImage")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 bg-primary" />
          {lineLabel}
        </span>
        {notComparable.size > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-amber-600" />
            {t("dashboard.detailDialog.imageryHistory.trend.legendCaveat")}
          </span>
        )}
      </div>

      <ChartContainer
        config={{ value: { label: lineLabel } }}
        className="aspect-auto h-44 w-full"
        role="img"
        aria-label={t("dashboard.detailDialog.imageryHistory.trend.chartLabel")}
      >
        <ComposedChart
          accessibilityLayer
          data={rows}
          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
        >
          <CartesianGrid vertical={false} strokeOpacity={0.15} />
          <XAxis
            dataKey="at"
            type="number"
            scale="time"
            domain={[Date.UTC(firstYear, 0, 1), Date.UTC(lastYear + 1, 0, 1)]}
            ticks={ticks}
            tickFormatter={(at: number) =>
              String(new Date(at).getUTCFullYear())
            }
            tickLine={false}
            axisLine={false}
            fontSize={11}
          />
          <YAxis
            width={36}
            domain={[0, "auto"]}
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            fontSize={11}
          />
          <Tooltip
            cursor={{ strokeOpacity: 0.2 }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as TrendRow | undefined;
              if (!active || !row) return null;
              return (
                <div className="rounded-lg border bg-background px-3 py-2 text-xs shadow-md">
                  {row.capturedAt != null ? (
                    <>
                      <div className="mb-1 font-medium">
                        {formatImageryDate(row.capturedAt, i18n.language)}
                      </div>
                      <div>
                        {t(
                          "dashboard.detailDialog.imageryHistory.trend.tooltipImage",
                          { count: row.count, vehicles: num(row.count) },
                        )}
                      </div>
                      {row.notComparable && (
                        <div className="text-amber-600">
                          {t(
                            "dashboard.detailDialog.imageryHistory.trend.legendCaveat",
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="mb-1 font-medium">
                        {row.fromYear === row.toYear
                          ? row.fromYear
                          : `${row.fromYear}–${row.toYear}`}
                      </div>
                      <div>
                        {statisticLabel(statistic)}: {num(row.value, 1)}
                      </div>
                      <div className="text-muted-foreground">
                        {t(
                          "dashboard.detailDialog.imageryHistory.trend.tooltipBucket",
                          {
                            count: row.images,
                            min: num(row.min),
                            max: num(row.max),
                          },
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            }}
          />
          <Line
            dataKey="value"
            type="linear"
            stroke="var(--primary)"
            strokeWidth={2}
            connectNulls
            isAnimationActive={false}
            // Per image the image dots below mark the points.
            dot={
              raster === 0
                ? false
                : { r: 3, fill: "var(--primary)", strokeWidth: 0 }
            }
            activeDot={false}
          />
          <Line
            dataKey="count"
            stroke="none"
            isAnimationActive={false}
            activeDot={false}
            dot={({ cx, cy, payload, index }) =>
              cx == null || cy == null || payload.count == null ? (
                <g key={index} />
              ) : (
                <circle
                  key={index}
                  cx={cx}
                  cy={cy}
                  r={4}
                  className={
                    payload.notComparable
                      ? "fill-amber-600 stroke-background"
                      : "fill-muted-foreground stroke-background"
                  }
                  strokeWidth={1.5}
                />
              )
            }
          />
        </ComposedChart>
      </ChartContainer>

      {offStandard && (
        <p className="text-[11px] leading-snug text-muted-foreground">
          {t("dashboard.detailDialog.imageryHistory.trend.viewOnly", {
            value: threshold(view.threshold),
            standard: threshold(stored.threshold),
          })}
        </p>
      )}
      {!sweepable && (
        <p className="text-[11px] leading-snug text-muted-foreground">
          {t("dashboard.detailDialog.imageryHistory.trend.needsRecount")}
        </p>
      )}
    </div>
  );
}
