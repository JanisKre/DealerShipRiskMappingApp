import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  stockByYear,
  type SeriesFigures,
  type StockSeriesScene,
} from "@shared/stock-series";
import {
  CHART_CURSOR,
  CHART_FONT_SIZE,
  CHART_TICK,
  ChartContainer,
  ChartTooltipBox,
} from "@renderer/components/ui/chart";
import { num } from "@renderer/lib/format";

/** One year on the chart. */
interface Row {
  year: number;
  /**
   * Height of the bar: the year's highest comparable count, else the
   * highest of its other images (drawn pale); null without an image.
   */
  value: number | null;
  /** Whether the bar stands on comparable images. */
  comparable: boolean;
  /** The image a click selects: the one of the bar's height. */
  key: string | null;
  /** All counted images of the year. */
  keys: string[];
  images: number;
  low: number | null;
  high: number | null;
  /** Less sharp images, not in the figures. */
  others: number;
}

/**
 * How the stock developed, year by year: one bar per year up to the
 * highest count of its sharp, complete images, labelled with the number.
 * The year of the highest count is drawn full, the others lighter; a year
 * with only less sharp images gets a pale bar, a year without an image an
 * empty slot, so gaps in the archive stay visible. The dashed line is the
 * typical stock. A bar selects its image (`onSelect`). The uncertainty of
 * each count is in the image list, not here.
 */
export function StockSeriesChart({
  scenes,
  threshold,
  figures,
  selectedKey,
  onSelect,
}: Readonly<{
  scenes: readonly StockSeriesScene[];
  /** The threshold shown; null: each image's standard. */
  threshold: number | null;
  figures: SeriesFigures;
  selectedKey: string | null;
  onSelect: (key: string) => void;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const rows = useMemo<Row[]>(
    () =>
      stockByYear(scenes, threshold).map((year) => {
        const counts = year.comparable.map((p) => p.count);
        const bestOther = year.other.reduce<(typeof year.other)[number] | null>(
          (best, p) => (best == null || p.count > best.count ? p : best),
          null,
        );
        const bar = year.highest ?? bestOther;
        return {
          year: year.year,
          value: bar?.count ?? null,
          comparable: year.highest != null,
          key: bar?.key ?? null,
          keys: [...year.comparable, ...year.other].map((p) => p.key),
          images: year.comparable.length,
          low: counts.length > 0 ? Math.min(...counts) : null,
          high: counts.length > 0 ? Math.max(...counts) : null,
          others: year.other.length,
        };
      }),
    [scenes, threshold],
  );
  if (rows.every((row) => row.value == null)) return null;

  const peakYear = figures.highest
    ? rows.find((row) => row.keys.includes(figures.highest!.key))?.year
    : undefined;
  const selectedYear = selectedKey
    ? rows.find((row) => row.keys.includes(selectedKey))?.year
    : undefined;
  const label = (key: string, options: Record<string, unknown> = {}): string =>
    t(`dashboard.detailDialog.stockSeries.${key}`, options);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-2 rounded-t-sm bg-primary" />
          {label("yearBarLegend")}
        </span>
        {rows.some((row) => row.value != null && !row.comparable) && (
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-2 rounded-t-sm bg-muted-foreground/30" />
            {label("yearOtherLegend")}
          </span>
        )}
        {figures.typical != null && (
          <span className="flex items-center gap-1.5">
            <span className="w-3 border-t-2 border-dashed border-foreground/50" />
            {label("typicalLegend", {
              count: num(Math.round(figures.typical)),
            })}
          </span>
        )}
      </div>
      <ChartContainer
        config={{ value: { label: label("vehicles") } }}
        className="aspect-auto h-48 w-full"
        role="img"
        aria-label={label("chartLabel")}
      >
        <BarChart
          accessibilityLayer
          data={rows}
          margin={{ top: 18, right: 4, left: 4, bottom: 0 }}
          barCategoryGap="18%"
        >
          <XAxis
            dataKey="year"
            tickLine={false}
            axisLine={false}
            tick={CHART_TICK}
            minTickGap={4}
          />
          <YAxis hide domain={[0, "auto"]} />
          <Tooltip
            cursor={CHART_CURSOR}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as Row | undefined;
              if (!active || !row) return null;
              return (
                <ChartTooltipBox title={String(row.year)}>
                  {row.value == null ? (
                    <div className="text-muted-foreground">
                      {label("yearEmpty")}
                    </div>
                  ) : (
                    <>
                      {row.high != null && (
                        <div>
                          {row.low != null && row.low !== row.high
                            ? label("yearRange", {
                                low: num(row.low),
                                high: num(row.high),
                              })
                            : label("tooltipCount", {
                                count: row.high,
                                vehicles: num(row.high),
                              })}
                        </div>
                      )}
                      {row.images > 0 && (
                        <div className="text-muted-foreground">
                          {label("yearImages", { count: row.images })}
                        </div>
                      )}
                      {row.others > 0 && (
                        <div className="text-muted-foreground">
                          {label("yearOthers", { count: row.others })}
                          {!row.comparable &&
                            ` · ${label("tooltipCount", {
                              count: row.value,
                              vehicles: num(row.value),
                            })}`}
                        </div>
                      )}
                      {row.year === peakYear && <div>{label("highest")}</div>}
                    </>
                  )}
                </ChartTooltipBox>
              );
            }}
          />
          {figures.typical != null && (
            <ReferenceLine
              y={figures.typical}
              stroke="var(--foreground)"
              strokeOpacity={0.45}
              strokeDasharray="4 3"
              ifOverflow="extendDomain"
            />
          )}
          <Bar
            dataKey="value"
            radius={[4, 4, 0, 0]}
            maxBarSize={44}
            isAnimationActive={false}
            className="cursor-pointer"
            onClick={(_, index) => {
              const key = rows[index]?.key;
              if (key) onSelect(key);
            }}
          >
            {rows.map((row) => {
              const strong =
                row.year === selectedYear ||
                (selectedYear == null && row.year === peakYear);
              return (
                <Cell
                  key={row.year}
                  fill={
                    row.comparable
                      ? "var(--primary)"
                      : "var(--muted-foreground)"
                  }
                  fillOpacity={row.comparable ? (strong ? 1 : 0.45) : 0.25}
                  stroke={
                    row.year === selectedYear ? "var(--foreground)" : undefined
                  }
                  strokeWidth={row.year === selectedYear ? 1.5 : 0}
                />
              );
            })}
            <LabelList
              dataKey="value"
              position="top"
              className="fill-foreground"
              fontSize={CHART_FONT_SIZE}
              formatter={(value) =>
                typeof value === "number" ? num(value) : ""
              }
            />
          </Bar>
        </BarChart>
      </ChartContainer>
    </div>
  );
}
