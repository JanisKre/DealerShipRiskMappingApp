import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  CartesianGrid,
  ComposedChart,
  ErrorBar,
  Line,
  ReferenceArea,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  capturePrecision,
  sceneBandAt,
  sceneComparability,
  sceneCountAt,
  type Comparability,
  type SeriesFigures,
  type StockSeriesScene,
} from "@shared/stock-series";
import {
  CHART_GRID_OPACITY,
  CHART_TICK,
  ChartContainer,
  ChartTooltipBox,
} from "@renderer/components/ui/chart";
import { captureDate, num } from "@renderer/lib/format";
import { formatMeters } from "@renderer/lib/imageryFormat";

/** One counted image on the chart. */
interface Row {
  at: number;
  key: string;
  capturedAt: string;
  /** How the date reads: the day, or month or year for nominal dates. */
  dateLabel: string;
  count: number;
  /** Distance down and up to the uncertainty band (`sceneBandAt`). */
  band?: [number, number];
  low?: number;
  high?: number;
  /** Comparable images only: the faint line runs through these. */
  line?: number;
  comparability: Comparability;
  resolutionM: number | null;
  highest: boolean;
  analysed: boolean;
  stale: boolean;
}

/** Months of the Central European hail season (April to September). */
const SEASON = { from: 3, to: 9 } as const;

/**
 * The vehicle count on each counted image over time. Comparable images are
 * filled dots joined by a faint line; coarse ones hollow and amber,
 * images shown only small and grey: they never set the figures. The
 * dashed line is the typical stock (median of the comparable images), the
 * ringed dot the highest count among them; the analysed image is marked.
 * Hail seasons are shaded. A dot selects its image (`onSelect`).
 */
export function StockSeriesChart({
  scenes,
  threshold,
  figures,
  analysedKey,
  selectedKey,
  onSelect,
}: Readonly<{
  scenes: readonly StockSeriesScene[];
  /** The threshold shown; null: each image's standard. */
  threshold: number | null;
  figures: SeriesFigures;
  /** Scene the site's own count was made on, if it is in the series. */
  analysedKey: string | null;
  selectedKey: string | null;
  onSelect: (key: string) => void;
}>): React.JSX.Element | null {
  const { t, i18n } = useTranslation();
  const rows = useMemo<Row[]>(
    () =>
      scenes
        .flatMap((scene): Row[] => {
          const comparability = sceneComparability(scene);
          const count = sceneCountAt(scene, threshold);
          const capturedAt = scene.image.capturedAt;
          if (comparability == null || count == null || !capturedAt) return [];
          const at = Date.parse(`${capturedAt.slice(0, 10)}T00:00:00Z`);
          if (!Number.isFinite(at)) return [];
          const counts = comparability === "comparable" && !scene.stale;
          const band = sceneBandAt(scene, threshold);
          return [
            {
              at,
              key: scene.key,
              capturedAt,
              dateLabel: captureDate(capturedAt, capturePrecision(scene.image)),
              count,
              ...(band && (band.low < count || band.high > count)
                ? {
                    band: [count - band.low, band.high - count] as [
                      number,
                      number,
                    ],
                    low: band.low,
                    high: band.high,
                  }
                : {}),
              ...(counts ? { line: count } : {}),
              comparability,
              resolutionM: scene.image.resolutionM,
              highest: figures.highest?.key === scene.key,
              analysed: scene.key === analysedKey,
              stale: scene.stale === true,
            },
          ];
        })
        .sort((a, b) => a.at - b.at),
    [scenes, threshold, figures.highest, analysedKey],
  );
  if (rows.length === 0) return null;

  const years = rows.map((row) => new Date(row.at).getUTCFullYear());
  const [firstYear, lastYear] = [Math.min(...years), Math.max(...years)];
  const tickStep = lastYear - firstYear >= 10 ? 2 : 1;
  const ticks: number[] = [];
  for (let y = firstYear; y <= lastYear + 1; y += tickStep) {
    ticks.push(Date.UTC(y, 0, 1));
  }
  const seasons: [number, number][] = [];
  for (let y = firstYear; y <= lastYear; y++) {
    seasons.push([Date.UTC(y, SEASON.from, 1), Date.UTC(y, SEASON.to, 1)]);
  }
  const classLabel = (c: Comparability): string =>
    t(`dashboard.detailDialog.stockSeries.class.${c}`);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-primary" />
          {classLabel("comparable")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full border-2 border-warning" />
          {classLabel("coarse")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-muted-foreground/60" />
          {classLabel("display")}
        </span>
        {figures.typical != null && (
          <span className="flex items-center gap-1.5">
            <span className="w-3 border-t-2 border-dashed border-primary" />
            {t("dashboard.detailDialog.stockSeries.typical")}
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="h-3 border-l-[1.5px] border-muted-foreground/50" />
          {t("dashboard.detailDialog.stockSeries.bandLegend")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm bg-chart-3/20" />
          {t("dashboard.detailDialog.stockSeries.season")}
        </span>
      </div>
      <ChartContainer
        config={{
          count: { label: t("dashboard.detailDialog.stockSeries.vehicles") },
        }}
        className="aspect-auto h-48 w-full"
        role="img"
        aria-label={t("dashboard.detailDialog.stockSeries.chartLabel")}
      >
        <ComposedChart
          accessibilityLayer
          data={rows}
          margin={{ top: 14, right: 12, left: 0, bottom: 0 }}
        >
          <CartesianGrid vertical={false} strokeOpacity={CHART_GRID_OPACITY} />
          {seasons.map(([from, to]) => (
            <ReferenceArea
              key={from}
              x1={from}
              x2={to}
              fill="var(--chart-3)"
              fillOpacity={0.08}
              strokeOpacity={0}
              ifOverflow="hidden"
            />
          ))}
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
            tick={CHART_TICK}
          />
          <YAxis
            width={36}
            domain={[0, "auto"]}
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            tick={CHART_TICK}
          />
          {figures.typical != null && (
            <ReferenceLine
              y={figures.typical}
              stroke="var(--primary)"
              strokeDasharray="4 3"
              strokeOpacity={0.7}
            />
          )}
          <Tooltip
            cursor={{ strokeOpacity: 0.2 }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as Row | undefined;
              if (!active || !row) return null;
              return (
                <ChartTooltipBox title={row.dateLabel}>
                  <div>
                    {t("dashboard.detailDialog.stockSeries.tooltipCount", {
                      count: row.count,
                      vehicles: num(row.count),
                    })}
                  </div>
                  {row.low != null && row.high != null && (
                    <div className="text-muted-foreground">
                      {t("dashboard.detailDialog.stockSeries.tooltipBand", {
                        low: num(row.low),
                        high: num(row.high),
                      })}
                    </div>
                  )}
                  <div className="text-muted-foreground">
                    {classLabel(row.comparability)}
                    {row.resolutionM != null &&
                      ` · ${formatMeters(row.resolutionM, i18n.language)}`}
                  </div>
                  {row.highest && (
                    <div>{t("dashboard.detailDialog.stockSeries.highest")}</div>
                  )}
                  {row.analysed && (
                    <div>
                      {t("dashboard.detailDialog.stockSeries.analysed")}
                    </div>
                  )}
                  {row.stale && (
                    <div className="text-warning-foreground">
                      {t("dashboard.detailDialog.stockSeries.stale")}
                    </div>
                  )}
                </ChartTooltipBox>
              );
            }}
          />
          <Line
            dataKey="line"
            type="linear"
            stroke="var(--primary)"
            strokeOpacity={0.35}
            strokeWidth={1.5}
            connectNulls
            dot={false}
            activeDot={false}
            isAnimationActive={false}
          />
          <Line
            dataKey="count"
            stroke="none"
            isAnimationActive={false}
            activeDot={false}
            dot={({ cx, cy, payload, index }) => {
              const row = payload as Row;
              if (cx == null || cy == null) return <g key={index} />;
              const selected = row.key === selectedKey;
              const r = row.comparability === "display" ? 2.5 : 4;
              return (
                <g
                  key={index}
                  className="cursor-pointer"
                  onClick={() => onSelect(row.key)}
                >
                  {(row.highest || selected || row.analysed) && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r + 3.5}
                      fill="none"
                      strokeWidth={1.5}
                      strokeDasharray={
                        row.analysed && !row.highest ? "2 2" : undefined
                      }
                      className={
                        selected ? "stroke-foreground" : "stroke-primary"
                      }
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={r}
                    strokeWidth={row.comparability === "coarse" ? 2 : 1.5}
                    className={
                      row.comparability === "comparable" && !row.stale
                        ? "fill-primary stroke-background"
                        : row.comparability === "coarse" || row.stale
                          ? "fill-background stroke-warning"
                          : "fill-muted-foreground/60 stroke-background"
                    }
                  />
                  {row.highest && (
                    <text
                      x={cx}
                      y={cy - r - 6}
                      textAnchor="middle"
                      className="fill-foreground text-[10px] font-medium"
                    >
                      {num(row.count)}
                    </text>
                  )}
                </g>
              );
            }}
          >
            {/* The band through each dot: borderline detections and the
                lot edge (threshold ±0.10, outline ± the stated accuracy). */}
            <ErrorBar
              dataKey="band"
              direction="y"
              width={0}
              strokeWidth={1.5}
              stroke="var(--muted-foreground)"
              strokeOpacity={0.45}
            />
          </Line>
        </ComposedChart>
      </ChartContainer>
    </div>
  );
}
