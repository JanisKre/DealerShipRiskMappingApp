import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Images } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { hailVehicleBasis } from "@shared/risk-math";
import {
  declaredVehicles,
  highestAgainst,
  rankByRatio,
  SERIES_REFERENCES,
  seriesFigures,
  type SeriesFigures,
  type SeriesReference,
} from "@shared/stock-series";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Button } from "@renderer/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { isoDate, num, pct } from "@renderer/lib/format";
import { useScannedSites } from "@renderer/lib/useStockSeries";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { Choice } from "./StockControls";
import { SeriesValidation } from "./SeriesValidation";

interface RankRow {
  d: AnalyzedDealership;
  name: string;
  figures: SeriesFigures;
  reference: number | null;
  ratio: number | null;
}

/**
 * The scanned sites ranked by how far the highest count on their archived
 * images lies above the vehicle count the hail EAL uses, or above the
 * vehicles the declared portfolio value stands for. Only sites scanned by
 * hand appear; the ranking is a view and changes no figure of the risk
 * model.
 */
export function SeriesRankingPanel({
  dealerships,
  onSelect,
}: Readonly<{
  dealerships: AnalyzedDealership[];
  onSelect: (d: AnalyzedDealership) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const viewThreshold = useMapStore((s) => s.stockViewThreshold);
  const vehicleValue = useAppStore((s) => s.parameters.vehicleValueCarEur);
  const { sites, loading, failed } = useScannedSites(dealerships);
  const [reference, setReference] = useState<SeriesReference>("basis");

  const rows = useMemo(
    () =>
      rankByRatio(
        sites.map(({ d, scenes }): RankRow => {
          const figures = seriesFigures(scenes, viewThreshold);
          const ref =
            reference === "basis"
              ? hailVehicleBasis(d.detection).vehicles || null
              : declaredVehicles(d.assetValue, vehicleValue);
          return {
            d,
            name: d.name,
            figures,
            reference: ref,
            ratio: highestAgainst(figures.highest?.count ?? null, ref),
          };
        }),
      ),
    [sites, viewThreshold, reference, vehicleValue],
  );

  const k = "dashboard.seriesRanking";
  const grade = (g: SeriesFigures["grade"]): string =>
    t(`dashboard.detailDialog.stockSeries.grade.${g}`);
  const excess = (ratio: number | null): string =>
    ratio == null ? "–" : `${ratio > 1 ? "+" : ""}${pct(ratio - 1)}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t(`${k}.title`)}</CardTitle>
        <CardDescription>
          {t(`${k}.description`, {
            count: sites.length,
            total: dealerships.length,
          })}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {sites.length === 0 ? (
          <EmptyState
            compact
            icon={Images}
            title={t(
              failed ? `${k}.failed` : loading ? `${k}.loading` : `${k}.empty`,
            )}
            {...(failed || loading
              ? {}
              : { description: t("dashboard.stockTrend.scanPerSite") })}
          />
        ) : (
          <>
            <Choice
              value={reference}
              options={SERIES_REFERENCES}
              label={(r) => t(`${k}.reference.${r}`)}
              ariaLabel={t(`${k}.referenceLabel`)}
              onChange={setReference}
            />
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-full min-w-48 whitespace-normal">
                      {t("dashboard.locations")}
                    </TableHead>
                    <TableHead className="hidden @4xl:table-cell text-right">
                      {t(`${k}.images`)}
                    </TableHead>
                    <TableHead className="hidden @4xl:table-cell text-right">
                      {t("dashboard.detailDialog.stockSeries.typical")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("dashboard.detailDialog.stockSeries.highest")}
                    </TableHead>
                    <TableHead className="hidden @5xl:table-cell">
                      {t("dashboard.detailDialog.stockSeries.evidence")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t(`${k}.referenceColumn.${reference}`)}
                    </TableHead>
                    <TableHead className="text-right">
                      {t(`${k}.excess`)}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(({ d, figures, reference: ref, ratio }) => (
                    <TableRow key={d.id}>
                      <TableCell className="max-w-0">
                        <Button
                          variant="link"
                          size="inline"
                          className="font-medium whitespace-normal"
                          onClick={() => onSelect(d)}
                        >
                          {d.name}
                        </Button>
                      </TableCell>
                      <TableCell className="hidden @4xl:table-cell text-right tabular-nums">
                        {t(`${k}.imagesValue`, {
                          comparable: figures.comparable,
                          counted: figures.counted,
                        })}
                      </TableCell>
                      <TableCell className="hidden @4xl:table-cell text-right tabular-nums">
                        {num(figures.typical && Math.round(figures.typical))}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {figures.highest ? (
                          <>
                            <span className="font-medium">
                              {num(figures.highest.count)}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {isoDate(figures.highest.capturedAt)}
                              {figures.grade !== "insufficient" &&
                                ` · ${t(
                                  figures.peakConfirmed
                                    ? `${k}.confirmed`
                                    : `${k}.single`,
                                )}`}
                            </span>
                          </>
                        ) : (
                          "–"
                        )}
                      </TableCell>
                      <TableCell className="hidden @5xl:table-cell">
                        {grade(figures.grade)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {num(ref)}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {excess(ratio)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {reference === "declared" &&
              rows.every((row) => row.reference == null) && (
                <p className="text-xs text-muted-foreground">
                  {t(`${k}.noDeclared`)}
                </p>
              )}
            <p className="text-xs text-muted-foreground">{t(`${k}.note`)}</p>
            <SeriesValidation sites={sites} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
