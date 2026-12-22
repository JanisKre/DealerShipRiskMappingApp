import { captureDate, isoDate, num, pct } from "@renderer/lib/format";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { errorReason, notify } from "@renderer/lib/notify";
import {
  Car,
  ImageOff,
  Loader2,
  MapPin,
  RotateCcw,
  Square,
} from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { DETECTION_ZOOM } from "@shared/constants";
import type { ImageryCandidate } from "@shared/imagery-sources";
import {
  capturePrecision,
  sceneBandAt,
  sceneComparability,
  sceneCountAt,
  statedAccuracyM,
  sceneKey,
  seriesFigures,
  stockByYear,
  stockTrend,
  STOCK_SCAN_NEEDS_MODEL,
  STOCK_SCAN_NO_IMAGES,
  type Comparability,
  type StockSeriesScene,
} from "@shared/stock-series";
import { Badge } from "@renderer/components/ui/badge";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Button } from "@renderer/components/ui/button";
import { Progress } from "@renderer/components/ui/progress";
import { Skeleton } from "@renderer/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { formatMeters } from "@renderer/lib/imageryFormat";
import { useImageryTimeline } from "@renderer/lib/useImageryTimeline";
import {
  cancelStockScan,
  isScanning,
  startStockScan,
  useStockSeries,
} from "@renderer/lib/useStockSeries";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { Figure } from "./Figure";
import { BoundaryPeriodsEditor } from "./BoundaryPeriodsEditor";
import { SceneReviewForm } from "./SceneReviewForm";
import { StockSeriesChart } from "./StockSeriesChart";
import { ThresholdSlider } from "./StockControls";

/**
 * Why a scan was refused, in the UI language. The main process starts a
 * refusal with a code (stock-series.ts); anything else is told as one
 * sentence, the detail goes to the log.
 */
function scanFailureText(t: TFunction, error: unknown): string {
  const reason = errorReason(error);
  if (reason.includes(STOCK_SCAN_NEEDS_MODEL))
    return t("dashboard.detailDialog.stockSeries.needsModel");
  if (reason.includes(STOCK_SCAN_NO_IMAGES))
    return t("dashboard.detailDialog.stockSeries.noImages");
  return t("dashboard.detailDialog.stockSeries.scanFailedOther");
}

/**
 * Why a counted image is not comparable with the others: no roof mask, a
 * coarser capture than the image's own, part of the image blank, coarse
 * resolution, no date.
 */
function caveats(scene: StockSeriesScene, t: TFunction): string[] {
  const { image } = scene;
  return [
    !image.capturedAt
      ? t("dashboard.detailDialog.stockSeries.caveat.undated")
      : null,
    image.resolutionM != null && image.resolutionM > 0.25
      ? t("dashboard.detailDialog.stockSeries.caveat.coarse", {
          resolution: num(image.resolutionM, 2),
        })
      : null,
    scene.roofMask === null
      ? t("dashboard.detailDialog.imageryHistory.caveat.noRoofMask")
      : null,
    scene.captureZoom != null &&
    scene.captureZoom < Math.min(DETECTION_ZOOM, image.zoom)
      ? t("dashboard.detailDialog.imageryHistory.caveat.coarserZoom", {
          zoom: scene.captureZoom,
        })
      : null,
    scene.tileCoverage != null && scene.tileCoverage < 1
      ? t("dashboard.detailDialog.imageryHistory.caveat.incomplete", {
          share: Math.round(scene.tileCoverage * 100),
        })
      : null,
    capturePrecision(image) === "month" || capturePrecision(image) === "year"
      ? t("dashboard.detailDialog.stockSeries.caveat.nominalDate", {
          date: image.capturedAt,
        })
      : null,
    statedAccuracyM(image) != null && statedAccuracyM(image)! > 2
      ? t("dashboard.detailDialog.stockSeries.caveat.accuracy", {
          accuracy: num(statedAccuracyM(image), 1),
        })
      : null,
    scene.review?.excluded
      ? t("dashboard.detailDialog.stockSeries.caveat.excluded", {
          reason: t(
            `dashboard.detailDialog.stockSeries.review.reason.${scene.review.excluded}`,
          ),
        })
      : null,
    scene.duplicateOf
      ? scene.duplicateOf.includes("|survey:")
        ? t("dashboard.detailDialog.stockSeries.caveat.archiveCopy")
        : t("dashboard.detailDialog.stockSeries.caveat.duplicate")
      : null,
    scene.stale ? t("dashboard.detailDialog.stockSeries.stale") : null,
  ].filter((c): c is string => c != null);
}

/** The count's uncertainty band in words, for the count's tooltip. */
function bandText(
  scene: StockSeriesScene,
  threshold: number | null,
  t: TFunction,
): string {
  if (scene.review?.correctedCount != null) {
    const detected = sceneCountAt({ ...scene, review: undefined }, threshold);
    return t("dashboard.detailDialog.stockSeries.review.manualTooltip", {
      count: detected != null ? num(detected) : "–",
    });
  }
  const band = sceneBandAt(scene, threshold);
  if (!band) return "";
  if (scene.edgeM != null && statedAccuracyM(scene.image) == null)
    return t("dashboard.detailDialog.stockSeries.bandAssumed", {
      low: num(band.low),
      high: num(band.high),
      edge: num(scene.edgeM, 1),
    });
  return scene.edgeM != null
    ? t("dashboard.detailDialog.stockSeries.band", {
        low: num(band.low),
        high: num(band.high),
        edge: num(scene.edgeM, 1),
      })
    : t("dashboard.detailDialog.stockSeries.bandNoOutline", {
        low: num(band.low),
        high: num(band.high),
      });
}

/**
 * A table value with its explanation on hover (native `title` tooltips do
 * not show in Electron).
 */
function Hint({
  text,
  children,
  className,
}: Readonly<{
  text: string;
  children: React.ReactNode;
  className?: string;
}>): React.JSX.Element {
  if (!text) return <span className={className}>{children}</span>;
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <span className={className}>
          {children}
          {/* The same text for screen readers, which skip tooltips. */}
          <span className="sr-only"> {text}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">{text}</TooltipContent>
    </Tooltip>
  );
}

const CLASS_BADGE: Record<Comparability, "secondary" | "outline"> = {
  comparable: "secondary",
  coarse: "outline",
  display: "outline",
};

/** Source line of an image: collection and vendor. */
function sourceOf(image: ImageryCandidate): string {
  return (
    [image.esri?.collection, image.esri?.source].filter(Boolean).join(" · ") ||
    image.label
  );
}

/**
 * The site's image series: every archived image of the lot, counted once
 * by the detector and kept with its vehicles. A scan runs in the
 * background (progress here, on the map and in any view), can be stopped
 * and resumed, and counts only what is missing. The chart and the figures
 * use comparable images only; the risk model keeps its own count.
 */
export function ImageryHistorySection({
  d,
  onClose,
}: Readonly<{
  d: AnalyzedDealership;
  onClose: () => void;
}>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const select = useAppStore((s) => s.select);
  const setBasemap = useMapStore((s) => s.setBasemap);
  const setPinnedWayback = useMapStore((s) => s.setPinnedWayback);
  const setPinnedArchive = useMapStore((s) => s.setPinnedArchive);
  const setLayers = useMapStore((s) => s.setLayers);
  const viewThreshold = useMapStore((s) => s.stockViewThreshold);
  const setViewThreshold = useMapStore((s) => s.setStockViewThreshold);
  const { series, loading, progress } = useStockSeries(d);
  const scenes = useMemo(() => series?.scenes ?? [], [series]);
  const scanning = isScanning(progress);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Before the first scan, the quick lookup lists the images.
  const point = useMemo(
    () => ({ lat: d.lat, lon: d.lon, zoom: DETECTION_ZOOM }),
    [d.lat, d.lon],
  );
  const neverScanned = series != null && scenes.length === 0;
  const { timeline, loading: timelineLoading } = useImageryTimeline(
    point,
    neverScanned,
    true,
    true,
  );

  const figures = useMemo(
    () => seriesFigures(scenes, viewThreshold),
    [scenes, viewThreshold],
  );
  // Two years of a thin series say little: the comparison waits for the
  // evidence a peak needs as well.
  const trend = useMemo(
    () =>
      figures.grade === "insufficient"
        ? null
        : stockTrend(stockByYear(scenes, viewThreshold)),
    [scenes, viewThreshold, figures.grade],
  );
  const chosen = d.detection?.imagery?.chosen;
  const analysedKey =
    chosen && (chosen.kind === "esri" || chosen.kind === "esri-wayback")
      ? sceneKey(chosen)
      : null;
  const thresholds = scenes.find((s) => s.thresholds)?.thresholds ?? [];
  const standard = scenes.find((s) => s.standard != null)?.standard ?? null;
  const stale = scenes.filter((s) => s.stale).length;
  const due = scenes.filter((s) => s.status !== "done" || s.stale).length;
  const canCount =
    d.detection != null && d.detection.model !== "stub-area-heuristic";

  useEffect(() => {
    if (!selectedKey) return;
    listRef.current
      ?.querySelector(`[data-scene="${CSS.escape(selectedKey)}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedKey]);

  async function scan(keys?: string[]): Promise<void> {
    try {
      await startStockScan(d, keys);
    } catch (error) {
      console.error(`Scanning the image series failed (${d.id}):`, error);
      notify.error(t("dashboard.detailDialog.stockSeries.scanFailed"), {
        description: scanFailureText(t, error),
      });
    }
  }

  function showOnMap(image: ImageryCandidate): void {
    if (image.archive) setPinnedArchive(image, d.id);
    else if (image.wayback) setPinnedWayback(image.wayback, d.id);
    else return;
    setBasemap("satellite");
    // The image is opened to look at its vehicles.
    setLayers({ detections: true });
    // Close first: the dashboard clears the selection when its dialog
    // closes, and the map would then draw no site's vehicles for the image.
    onClose();
    select(d.id);
    navigate("/");
  }

  const header = (
    <div className="flex flex-wrap items-center gap-2">
      {scenes.length > 0 && (
        <Badge variant="outline" className="font-normal tabular-nums">
          {t("dashboard.detailDialog.stockSeries.summary", {
            images: scenes.length,
            counted: figures.counted,
            comparable: figures.comparable,
          })}
          {stale > 0 &&
            ` · ${t("dashboard.detailDialog.stockSeries.staleCount", { count: stale })}`}
        </Badge>
      )}
      {scanning ? (
        <div className="flex min-w-56 flex-1 items-center gap-2">
          <Progress
            value={
              progress && progress.total > 0
                ? (progress.done / progress.total) * 100
                : null
            }
            className="h-1.5 flex-1"
            aria-label={t("dashboard.detailDialog.stockSeries.scanning")}
          />
          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            {progress?.state === "discovering"
              ? t("dashboard.detailDialog.stockSeries.discovering")
              : t("dashboard.detailDialog.stockSeries.progress", {
                  done: progress?.done ?? 0,
                  total: progress?.total ?? 0,
                })}
          </span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => void cancelStockScan(d.id)}
          >
            <Square />
            {t("dashboard.detailDialog.stockSeries.cancel")}
          </Button>
        </div>
      ) : scenes.length > 0 && due === 0 ? (
        // Done is a state, not a disabled button.
        <span className="text-xs text-muted-foreground" role="status">
          {t("dashboard.detailDialog.stockSeries.allCounted")}
        </span>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={!canCount}
          onClick={() => void scan()}
        >
          <Car />
          {scenes.length === 0
            ? t("dashboard.detailDialog.stockSeries.scanAll")
            : t("dashboard.detailDialog.stockSeries.scanDue", { count: due })}
        </Button>
      )}
      {!canCount && (
        <span className="text-xs text-muted-foreground">
          {t("dashboard.detailDialog.stockSeries.needsModel")}
        </span>
      )}
    </div>
  );

  if (!series && loading) {
    return (
      <div className="space-y-1.5">
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-2/3" />
      </div>
    );
  }

  if (scenes.length === 0) {
    // Not scanned yet: the archive's images, and the button to count them.
    const candidates = timeline?.candidates ?? [];
    return (
      <div className="space-y-2 text-sm">
        {header}
        {timelineLoading && !timeline ? (
          <div className="space-y-1.5">
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-2/3" />
          </div>
        ) : candidates.length === 0 ? (
          <EmptyState
            compact
            icon={ImageOff}
            title={t("dashboard.detailDialog.imageryHistory.empty")}
          />
        ) : (
          <p className="text-xs leading-snug text-muted-foreground">
            {t("dashboard.detailDialog.stockSeries.notScanned", {
              count: candidates.length,
            })}
          </p>
        )}
        <p className="text-xs leading-snug text-muted-foreground">
          {t("dashboard.detailDialog.stockSeries.hint")}
        </p>
      </div>
    );
  }

  const highest = figures.highest;
  const selectedScene = selectedKey
    ? scenes.find((s) => s.key === selectedKey)
    : undefined;
  return (
    <div ref={listRef} className="space-y-3 text-sm">
      {header}

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Figure
          label={t("dashboard.detailDialog.stockSeries.typical")}
          value={
            figures.typical != null ? num(Math.round(figures.typical)) : "–"
          }
          hint={[
            t("dashboard.detailDialog.stockSeries.typicalHint", {
              count: figures.comparable,
            }),
            figures.lowest && highest && figures.lowest.count !== highest.count
              ? t("dashboard.detailDialog.stockSeries.rangeHint", {
                  low: num(figures.lowest.count),
                  high: num(highest.count),
                })
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
        <Figure
          label={t("dashboard.detailDialog.stockSeries.highest")}
          value={highest ? num(highest.count) : "–"}
          hint={
            highest
              ? `${t("dashboard.detailDialog.stockSeries.highestHint", {
                  date: highest.capturedAt ? isoDate(highest.capturedAt) : "–",
                  count: figures.comparable,
                })} · ${t(
                  figures.grade === "insufficient"
                    ? "dashboard.detailDialog.stockSeries.peakInsufficient"
                    : figures.peakConfirmed
                      ? "dashboard.detailDialog.stockSeries.peakConfirmed"
                      : "dashboard.detailDialog.stockSeries.peakSingle",
                )}`
              : t("dashboard.detailDialog.stockSeries.noComparable")
          }
          {...(highest ? { onClick: () => setSelectedKey(highest.key) } : {})}
        />
        <Figure
          label={t("dashboard.detailDialog.stockSeries.trend")}
          value={
            !trend
              ? "–"
              : trend.direction === "steady"
                ? t("dashboard.detailDialog.stockSeries.trendSteady")
                : trend.change == null
                  ? t("dashboard.detailDialog.stockSeries.trendFromZero")
                  : `${trend.change > 0 ? "+" : "−"}${pct(Math.abs(trend.change))}`
          }
          hint={
            trend
              ? t("dashboard.detailDialog.stockSeries.trendHint", {
                  from: num(trend.from.count),
                  fromYear: trend.from.year,
                  to: num(trend.to.count),
                  toYear: trend.to.year,
                })
              : t("dashboard.detailDialog.stockSeries.trendNone")
          }
        />
        <Figure
          label={t("dashboard.detailDialog.stockSeries.evidence")}
          value={t(`dashboard.detailDialog.stockSeries.grade.${figures.grade}`)}
          hint={
            figures.comparable === 0
              ? t("dashboard.detailDialog.stockSeries.evidenceHintNone")
              : figures.spanYears
                ? t("dashboard.detailDialog.stockSeries.evidenceHint", {
                    count: figures.comparable,
                    years: num(figures.spanYears, 1),
                  })
                : t("dashboard.detailDialog.stockSeries.evidenceHintNoSpan", {
                    count: figures.comparable,
                  })
          }
        />
      </dl>

      <StockSeriesChart
        scenes={scenes}
        threshold={viewThreshold}
        figures={figures}
        selectedKey={selectedKey}
        onSelect={setSelectedKey}
      />

      {selectedScene && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="font-medium">
            {selectedScene.image.capturedAt
              ? captureDate(
                  selectedScene.image.capturedAt,
                  capturePrecision(selectedScene.image),
                )
              : t("map.legend.imageryUnknown")}
          </span>
          {selectedScene.status === "done" &&
            sceneCountAt(selectedScene, viewThreshold) != null && (
              <span className="tabular-nums text-muted-foreground">
                {t("dashboard.detailDialog.stockSeries.tooltipCount", {
                  count: sceneCountAt(selectedScene, viewThreshold)!,
                  vehicles: num(sceneCountAt(selectedScene, viewThreshold)),
                })}
              </span>
            )}
          {(selectedScene.image.wayback || selectedScene.image.archive) && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => showOnMap(selectedScene.image)}
            >
              <MapPin />
              {t("dashboard.detailDialog.stockSeries.showOnMap")}
            </Button>
          )}
        </div>
      )}

      <Disclosure
        title={t("dashboard.detailDialog.stockSeries.listTitle")}
        summary={t("dashboard.detailDialog.stockSeries.listSummary", {
          count: scenes.length,
        })}
        // Open while an image needs a retry.
        defaultOpen={figures.failed > 0}
        contentClassName="space-y-3"
      >
        {thresholds.length > 1 && standard != null && (
          <ThresholdSlider
            value={viewThreshold ?? standard}
            standard={standard}
            min={thresholds[0]}
            max={thresholds[thresholds.length - 1]}
            onChange={setViewThreshold}
          />
        )}

        <Table className="text-xs">
          <TableHeader>
            <TableRow>
              <TableHead>
                {t("dashboard.detailDialog.imageryHistory.captured")}
              </TableHead>
              <TableHead>
                {t("dashboard.detailDialog.imageryHistory.resolution")}
              </TableHead>
              <TableHead>
                {t("dashboard.detailDialog.imageryHistory.source")}
              </TableHead>
              <TableHead>
                {t("dashboard.detailDialog.stockSeries.quality")}
              </TableHead>
              <TableHead className="text-right">
                {t("dashboard.detailDialog.imageryHistory.vehicles")}
              </TableHead>
              <TableHead className="w-0" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {scenes.map((scene) => {
              const comparability = sceneComparability(scene);
              const count = sceneCountAt(scene, viewThreshold);
              const notes = caveats(scene, t).join(" ");
              const current = progress?.current === scene.key && scanning;
              return (
                <TableRow
                  key={scene.key}
                  data-scene={scene.key}
                  data-state={
                    scene.key === selectedKey ? "selected" : undefined
                  }
                  className="cursor-pointer"
                  onClick={() => setSelectedKey(scene.key)}
                >
                  <TableCell className="font-medium">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="whitespace-nowrap">
                        {scene.image.capturedAt
                          ? captureDate(
                              scene.image.capturedAt,
                              capturePrecision(scene.image),
                            )
                          : t("map.legend.imageryUnknown")}
                      </span>
                      {scene.key === analysedKey && (
                        <Badge variant="outline" className="whitespace-nowrap">
                          {t(
                            "dashboard.detailDialog.imageryHistory.countBasis",
                          )}
                        </Badge>
                      )}
                      {scene.review?.excluded && (
                        <Badge variant="outline" className="whitespace-nowrap">
                          {t(
                            "dashboard.detailDialog.stockSeries.review.excludedBadge",
                          )}
                        </Badge>
                      )}
                      {scene.review?.correctedCount != null && (
                        <Badge variant="outline" className="whitespace-nowrap">
                          {t(
                            "dashboard.detailDialog.stockSeries.review.manualBadge",
                          )}
                        </Badge>
                      )}
                      {scene.key === highest?.key && (
                        <Badge
                          variant="secondary"
                          className="whitespace-nowrap"
                        >
                          {t("dashboard.detailDialog.stockSeries.highestBadge")}
                        </Badge>
                      )}
                      {scene.outline?.kind === "period" && (
                        <Hint
                          text={t(
                            "dashboard.detailDialog.stockSeries.periodOutline",
                            {
                              until: isoDate(scene.outline.until!),
                            },
                          )}
                        >
                          <Badge
                            variant="outline"
                            className="whitespace-nowrap font-normal"
                          >
                            {t(
                              "dashboard.detailDialog.stockSeries.periodBadge",
                            )}
                          </Badge>
                        </Hint>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {scene.image.resolutionM != null
                      ? formatMeters(scene.image.resolutionM, i18n.language)
                      : "–"}
                  </TableCell>
                  {/* Wraps instead of cutting "Vivid Advanced · Van…": the
                    date column had room to spare. */}
                  <TableCell className="min-w-32 whitespace-normal break-words">
                    {sourceOf(scene.image)}
                  </TableCell>
                  <TableCell>
                    {comparability ? (
                      <Hint text={notes}>
                        <Badge
                          variant={CLASS_BADGE[comparability]}
                          className="whitespace-nowrap font-normal"
                        >
                          {t(
                            `dashboard.detailDialog.stockSeries.class.${comparability}`,
                          )}
                        </Badge>
                      </Hint>
                    ) : null}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-mono">
                    {current ? (
                      <Loader2
                        className="ml-auto size-3.5 animate-spin"
                        aria-label={t(
                          "dashboard.detailDialog.stockSeries.scanning",
                        )}
                      />
                    ) : scene.status === "done" && count != null ? (
                      <Hint
                        text={bandText(scene, viewThreshold, t)}
                        className={
                          scene.stale || scene.duplicateOf
                            ? "cursor-help text-muted-foreground"
                            : "cursor-help"
                        }
                      >
                        {num(count)}
                      </Hint>
                    ) : scene.status === "failed" ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={scanning || !canCount}
                        onClick={(event) => {
                          event.stopPropagation();
                          void scan([scene.key]);
                        }}
                      >
                        <RotateCcw />
                        {t("dashboard.detailDialog.stockSeries.retry")}
                      </Button>
                    ) : (
                      <Hint
                        text={t("dashboard.detailDialog.stockSeries.queued")}
                        className="cursor-help text-muted-foreground"
                      >
                        –
                      </Hint>
                    )}
                  </TableCell>
                  <TableCell>
                    {(scene.image.wayback || scene.image.archive) && (
                      <Tooltip delayDuration={150}>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t(
                              "dashboard.detailDialog.stockSeries.showOnMap",
                            )}
                            onClick={(event) => {
                              event.stopPropagation();
                              showOnMap(scene.image);
                            }}
                          >
                            <MapPin />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {t("dashboard.detailDialog.stockSeries.showOnMap")}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        <p className="text-xs leading-snug text-muted-foreground">
          {t("dashboard.detailDialog.stockSeries.figuresHint")}
        </p>
      </Disclosure>

      {selectedScene?.status === "done" && (
        <SceneReviewForm
          siteId={d.id}
          scene={selectedScene}
          threshold={viewThreshold}
        />
      )}

      <BoundaryPeriodsEditor d={d} />
    </div>
  );
}
