import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AnalyzedDealership } from "@shared/types";
import {
  dealershipHailZone,
  summedExposureEur,
  summedEalEur,
} from "@shared/risk-math";
import { zoneCapacities } from "@shared/capacity";
import { declinedCount } from "@shared/review-scope";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import {
  CHART_CURSOR,
  CHART_FONT_SIZE,
  CHART_GRID_OPACITY,
  CHART_TICK,
  ChartContainer,
  ChartTooltipBox,
} from "@renderer/components/ui/chart";
import { Progress } from "@renderer/components/ui/progress";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { eur, eurCompact, num, pct } from "@renderer/lib/format";
import { hailZoneColor } from "@renderer/lib/riskColor";
import { useAppStore } from "@renderer/store/appStore";
import { TileInfo } from "./TileInfo";

type Metric = "count" | "exposure";

interface ZoneRow {
  zone: number;
  label: string;
  count: number;
  exposure: number;
  eal: number;
  estimated: number;
}

/**
 * How the portfolio spreads across hail zones 1–6, by number of locations or
 * by exposure. All six zones are always shown so portfolios stay comparable.
 */
export function HailZoneDistribution({
  dealerships,
}: Readonly<{ dealerships: AnalyzedDealership[] }>): React.JSX.Element {
  const { t } = useTranslation();
  const [metric, setMetric] = useState<Metric>("count");
  const parameters = useAppStore((s) => s.parameters);
  // Only zones with a capacity set; without any the tile stays as it was.
  const capacities = useMemo(
    () => zoneCapacities(dealerships, parameters).filter((row) => row.use),
    [dealerships, parameters],
  );

  const { rows, totalExposure, unknown } = useMemo(() => {
    const rows: ZoneRow[] = [1, 2, 3, 4, 5, 6].map((zone) => ({
      zone,
      // Ticks show the number only; "Zone 1Zone 2…" ran together on a
      // narrow tile. The axis title and the tooltip name the zone.
      label: String(zone),
      count: 0,
      exposure: 0,
      eal: 0,
      estimated: 0,
    }));
    let unknown = 0;
    for (const d of dealerships) {
      const hz = dealershipHailZone(d);
      if (!hz) {
        unknown += 1;
        continue;
      }
      const row = rows[hz.zone - 1];
      row.count += 1;
      row.exposure += summedExposureEur(d);
      row.eal += summedEalEur(d);
      if (hz.source === "estimated") row.estimated += 1;
    }
    const totalExposure = rows.reduce((a, r) => a + r.exposure, 0);
    return { rows, totalExposure, unknown };
  }, [dealerships]);

  // Bar labels in short form ("338 Mio. €"): six full euro amounts over
  // narrow bars overlapped and were clipped. The tooltip keeps the full value.
  const format = (value: number): string =>
    metric === "count" ? num(value) : eurCompact(value);

  return (
    // Same height as its row neighbours; the chart grows with the card but
    // stays between 14 and 20 rem, so its x-axis stays in view.
    <Card className="h-full">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="flex items-center gap-1.5 text-base">
            {t("dashboard.zones.title")}
            <TileInfo topic="zones" label={t("dashboard.zones.title")} />
          </CardTitle>
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={metric}
            onValueChange={(value) => value && setMetric(value as Metric)}
          >
            <ToggleGroupItem value="count">
              {t("dashboard.locations")}
            </ToggleGroupItem>
            <ToggleGroupItem value="exposure">
              {t("dashboard.zones.byExposure")}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <CardDescription>{t("dashboard.zones.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <ChartContainer
          config={{
            [metric]: {
              label:
                metric === "count"
                  ? t("dashboard.locations")
                  : t("dashboard.zones.byExposure"),
            },
          }}
          className="aspect-auto max-h-80 min-h-56 w-full flex-1"
        >
          <BarChart
            accessibilityLayer
            data={rows}
            margin={{ top: 20, right: 16, left: 16 }}
          >
            <CartesianGrid
              vertical={false}
              strokeOpacity={CHART_GRID_OPACITY}
            />
            {/* Every zone keeps its label at every width: the six zones are
                the point of the chart (recharts would skip every other). */}
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              interval={0}
              tick={CHART_TICK}
              height={40}
              label={{
                value: t("dashboard.hailZone"),
                position: "insideBottom",
                fontSize: CHART_FONT_SIZE,
                className: "fill-muted-foreground",
              }}
            />
            <YAxis hide />
            <Tooltip
              cursor={CHART_CURSOR}
              content={({ active, payload }) => {
                const row = payload?.[0]?.payload as ZoneRow | undefined;
                if (!active || !row) return null;
                return (
                  <ChartTooltipBox
                    title={t("dashboard.hailZoneLabel", { zone: row.zone })}
                  >
                    <div>
                      {t("dashboard.zones.tooltipCount", { count: row.count })}
                    </div>
                    <div>
                      {t("dashboard.totalExposure")}: {eur(row.exposure)}
                      {totalExposure > 0 &&
                        ` (${pct(row.exposure / totalExposure)})`}
                    </div>
                    <div>
                      {t("dashboard.hailEal")}: {eur(row.eal)}
                    </div>
                    {row.estimated > 0 && (
                      <div className="text-muted-foreground">
                        {t("dashboard.zones.tooltipEstimated", {
                          count: row.estimated,
                        })}
                      </div>
                    )}
                  </ChartTooltipBox>
                );
              }}
            />
            <Bar dataKey={metric} radius={[4, 4, 0, 0]} maxBarSize={48}>
              {rows.map((row) => (
                <Cell key={row.zone} fill={hailZoneColor(row.zone)} />
              ))}
              <LabelList
                dataKey={metric}
                position="top"
                className="fill-foreground"
                fontSize={CHART_FONT_SIZE}
                formatter={(value) =>
                  typeof value === "number" && value > 0 ? format(value) : ""
                }
              />
            </Bar>
          </BarChart>
        </ChartContainer>
        {unknown > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {t("dashboard.zones.unknown", { count: unknown })}
          </p>
        )}
        {capacities.length > 0 && (
          <div className="mt-3 space-y-2 border-t pt-3">
            <div className="text-xs font-medium">
              {t("dashboard.zones.capacityTitle")}
              {/* Declined sites use no capacity (shared/capacity.ts). */}
              {declinedCount(dealerships) > 0 && (
                <span className="font-normal text-muted-foreground">
                  {" · "}
                  {t("dashboard.kpi.declinedNotCounted", {
                    count: declinedCount(dealerships),
                  })}
                </span>
              )}
            </div>
            <ul className="space-y-2">
              {capacities.map(({ zone, use }) => {
                if (!use) return null;
                const over = use.status === "exhausted";
                return (
                  <li key={zone} className="space-y-1 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span>
                        {t("dashboard.hailZoneLabel", { zone })}
                        <span className="text-muted-foreground">
                          {" · "}
                          {t("dashboard.zones.capacityRow", {
                            used: eurCompact(use.usedEur),
                            capacity: eurCompact(use.capacityEur),
                          })}
                        </span>
                      </span>
                      <span
                        className={`font-medium tabular-nums ${over ? "text-destructive" : ""}`}
                      >
                        {pct(use.utilisation)}
                      </span>
                    </div>
                    <Progress
                      value={Math.min(100, use.utilisation * 100)}
                      aria-label={t("dashboard.zones.capacityUsed", {
                        zone,
                        share: pct(use.utilisation),
                      })}
                      className={
                        over
                          ? "[&>[data-slot=progress-indicator]]:bg-destructive"
                          : undefined
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
