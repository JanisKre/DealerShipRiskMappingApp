import { isoDate, num } from "@renderer/lib/format";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { errorReason, notify } from "@renderer/lib/notify";
import { Car, ImageOff, Loader2, MapPin } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { DETECTION_ZOOM } from "@shared/constants";
import {
  DETECTION_MAX_RESOLUTION_M,
  type ImageryCandidate,
} from "@shared/imagery-sources";
import type { VehicleTimelineCount } from "@shared/types";
import {
  timelineAtThreshold,
  VEHICLE_TIMELINE_MAX_DATES,
} from "@shared/vehicle-timeline";
import { Badge } from "@renderer/components/ui/badge";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Button } from "@renderer/components/ui/button";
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
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { StockTrendChart } from "./StockTrendChart";

/** Same image as the one the vehicle count was made on (Esri-based counts only). */
function isCountBasis(
  c: ImageryCandidate,
  basis: ImageryCandidate | undefined,
): boolean {
  if (!basis || (basis.kind !== "esri" && basis.kind !== "esri-wayback")) {
    return false;
  }
  return (
    c.capturedAt != null &&
    c.capturedAt === basis.capturedAt &&
    c.resolutionM === basis.resolutionM
  );
}

/**
 * Whether the run over the image versions can count on an image: dated and
 * sharp enough for the detector. The same rule as the main process
 * (vehicle-timeline.service.ts), so the button is only offered where the
 * run has something to count.
 */
function countableVersion(c: ImageryCandidate): boolean {
  return (
    c.capturedAt != null &&
    c.resolutionM != null &&
    c.resolutionM <= DETECTION_MAX_RESOLUTION_M
  );
}

/**
 * Why a run over the image versions counted nothing, in the UI language.
 * The main process starts a refusal with a code
 * (vehicle-timeline.service.ts); anything else (archive unreachable, a
 * failed inference) is told as one sentence, the detail goes to the log.
 */
function countFailureText(t: TFunction, error: unknown): string {
  const reason = errorReason(error);
  if (reason.startsWith("VEHICLE_TIMELINE_NO_SHARP_IMAGE"))
    return t("dashboard.detailDialog.imageryHistory.noneQualifies", {
      limit: num(DETECTION_MAX_RESOLUTION_M, 2),
    });
  if (reason.startsWith("VEHICLE_TIMELINE_NEEDS_MODEL"))
    return t("dashboard.detailDialog.imageryHistory.countNeedsModel");
  return t("dashboard.detailDialog.imageryHistory.countFailedOther");
}

/**
 * Why a count is not comparable with the others: no roof mask, a coarser
 * capture than the image is listed at, or part of the image blank.
 */
function countCaveats(
  count: VehicleTimelineCount,
  /** The zoom the image is listed at (counted there when all went well). */
  imageZoom: number,
  t: TFunction,
): string[] {
  return [
    count.roofMask === false
      ? t("dashboard.detailDialog.imageryHistory.caveat.noRoofMask")
      : null,
    count.zoom != null && count.zoom < Math.min(DETECTION_ZOOM, imageZoom)
      ? t("dashboard.detailDialog.imageryHistory.caveat.coarserZoom", {
          zoom: count.zoom,
        })
      : null,
    count.tileCoverage != null && count.tileCoverage < 1
      ? t("dashboard.detailDialog.imageryHistory.caveat.incomplete", {
          share: Math.round(count.tileCoverage * 100),
        })
      : null,
  ].filter((caveat): caveat is string => caveat != null);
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

/**
 * One image's vehicle count in the history table: the number, with a mark
 * when the count is not comparable (no roof mask, part of the image blank),
 * or "–" with the reason the image was not counted.
 */
function VehicleCountCell({
  count,
  imageZoom,
  notCounted,
}: Readonly<{
  count: VehicleTimelineCount | undefined;
  /** The zoom the image is listed at (counted there when all went well). */
  imageZoom: number;
  notCounted: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  if (!count) {
    return (
      <Hint text={notCounted} className="cursor-help text-muted-foreground">
        –
      </Hint>
    );
  }
  const caveats = countCaveats(count, imageZoom, t).join(" ");
  return (
    <Hint text={caveats} className={caveats ? "cursor-help" : undefined}>
      {num(count.vehicleCount)}
      {caveats && (
        <span className="ml-0.5 text-warning-foreground" aria-hidden>
          *
        </span>
      )}
    </Hint>
  );
}

/**
 * Dated versions of the Esri satellite image at a location (Esri World
 * Imagery Wayback), with a jump to the map showing that version.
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
  const point = useMemo(
    () => ({ lat: d.lat, lon: d.lon, zoom: DETECTION_ZOOM }),
    [d.lat, d.lon],
  );
  // The versions first; their capture dates can take a while (Esri). Every
  // image of the site: the detection zoom and one below, where Esri's
  // satellite scenes end (the map lists the same images).
  const { timeline, loading } = useImageryTimeline(point, true, true, true);
  const waiting = new Set(timeline?.pendingIds);
  const basis = d.detection?.imagery?.chosen;
  const countVehicleTimeline = useAppStore((s) => s.countVehicleTimeline);
  const [counting, setCounting] = useState(false);
  const storedTimeline = d.detection?.timeline;
  // The threshold the counts are shown at; null is the analysis's own. A
  // view on the stored counts per threshold: nothing is saved or rescored.
  // Shared with the map's threshold preview and the dashboard.
  const viewThreshold = useMapStore((s) => s.stockViewThreshold);
  const setViewThreshold = useMapStore((s) => s.setStockViewThreshold);
  const vehicleTimeline = useMemo(
    () =>
      storedTimeline && viewThreshold != null
        ? timelineAtThreshold(storedTimeline, viewThreshold)
        : storedTimeline,
    [storedTimeline, viewThreshold],
  );
  const countByCandidate = new Map(
    (vehicleTimeline?.counts ?? []).map((c) => [c.candidateId, c]),
  );
  const notComparable = useMemo(() => {
    const zoomById = new Map(
      (timeline?.candidates ?? []).map((c) => [c.id, c.zoom]),
    );
    return new Set(
      (storedTimeline?.counts ?? [])
        .filter(
          (c) =>
            countCaveats(c, zoomById.get(c.candidateId) ?? DETECTION_ZOOM, t)
              .length > 0,
        )
        .map((c) => c.candidateId),
    );
  }, [storedTimeline, timeline, t]);
  // Why an image has no count: the run counts the newest few images sharp
  // enough for the detector.
  const counted = vehicleTimeline != null;
  const notCountedReason = (c: ImageryCandidate): string => {
    if (!c.capturedAt)
      return t("dashboard.detailDialog.imageryHistory.notCounted.undated");
    if (c.resolutionM == null || c.resolutionM > DETECTION_MAX_RESOLUTION_M)
      return t("dashboard.detailDialog.imageryHistory.notCounted.coarse", {
        limit: num(DETECTION_MAX_RESOLUTION_M, 2),
      });
    return t("dashboard.detailDialog.imageryHistory.notCounted.older", {
      max: VEHICLE_TIMELINE_MAX_DATES,
    });
  };
  // The area heuristic used without a model cannot tell images apart.
  const canCount =
    d.detection != null && d.detection.model !== "stub-area-heuristic";
  // The run only counts dated images sharp enough for the detector; while
  // dates are still arriving it is not known yet whether one qualifies.
  const countable = (timeline?.candidates ?? []).filter(
    (c) => !waiting.has(c.id) && countableVersion(c),
  ).length;
  const checkingVersions = countable === 0 && waiting.size > 0;

  async function countOverTime(): Promise<void> {
    setCounting(true);
    try {
      await countVehicleTimeline(d.id);
    } catch (error) {
      console.error(`Counting across image versions failed (${d.id}):`, error);
      notify.error(t("dashboard.detailDialog.imageryHistory.countFailed"), {
        description: countFailureText(t, error),
      });
    } finally {
      setCounting(false);
    }
  }

  function showOnMap(c: ImageryCandidate): void {
    if (!c.wayback) return;
    setPinnedWayback(c.wayback, d.id);
    setBasemap("satellite");
    select(d.id);
    onClose();
    navigate("/");
  }

  return (
    <div className="space-y-2 text-sm">
      {loading && !timeline ? (
        <div className="space-y-1.5">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-2/3" />
        </div>
      ) : !timeline || timeline.candidates.length === 0 ? (
        <EmptyState
          compact
          icon={ImageOff}
          title={t("dashboard.detailDialog.imageryHistory.empty")}
        />
      ) : (
        <>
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
                  {t("dashboard.detailDialog.imageryHistory.version")}
                </TableHead>
                {vehicleTimeline && (
                  <TableHead className="text-right">
                    {t("dashboard.detailDialog.imageryHistory.vehicles")}
                  </TableHead>
                )}
                <TableHead className="w-0" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {timeline.candidates.map((c) => (
                <TableRow key={c.id}>
                  {waiting.has(c.id) ? (
                    // Date, resolution and source arrive together.
                    <TableCell colSpan={3}>
                      <Skeleton className="h-4 w-full max-w-64" />
                    </TableCell>
                  ) : (
                    <>
                      <TableCell className="whitespace-nowrap font-medium">
                        {/* Date and badge side by side, never glued. */}
                        <span className="inline-flex items-center gap-1.5">
                          {c.capturedAt
                            ? isoDate(c.capturedAt)
                            : t("map.legend.imageryUnknown")}
                          {isCountBasis(c, basis) && (
                            <Badge variant="outline">
                              {t(
                                "dashboard.detailDialog.imageryHistory.countBasis",
                              )}
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {c.resolutionM != null
                          ? formatMeters(c.resolutionM, i18n.language)
                          : "–"}
                      </TableCell>
                      <TableCell className="max-w-40">
                        {/* The full name where the column cuts it. */}
                        <Hint
                          text={[c.esri?.collection, c.esri?.source]
                            .filter(Boolean)
                            .join(" · ")}
                          className="block truncate"
                        >
                          {[c.esri?.collection, c.esri?.source]
                            .filter(Boolean)
                            .join(" · ") || "–"}
                        </Hint>
                      </TableCell>
                    </>
                  )}
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {c.wayback ? isoDate(c.wayback.publishedAt) : "–"}
                  </TableCell>
                  {vehicleTimeline && (
                    <TableCell className="whitespace-nowrap text-right font-mono">
                      <VehicleCountCell
                        count={countByCandidate.get(c.id)}
                        imageZoom={c.zoom}
                        notCounted={counted ? notCountedReason(c) : ""}
                      />
                    </TableCell>
                  )}
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => showOnMap(c)}
                    >
                      <MapPin className="size-3.5" />
                      {t("dashboard.detailDialog.imageryHistory.showOnMap")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {storedTimeline && vehicleTimeline && (
            <StockTrendChart
              stored={storedTimeline}
              view={vehicleTimeline}
              notComparable={notComparable}
              onThresholdChange={setViewThreshold}
            />
          )}
          {vehicleTimeline && (
            <p className="text-xs">
              {t("dashboard.detailDialog.imageryHistory.countSummary", {
                count: vehicleTimeline.counts.length,
                median: num(vehicleTimeline.median, 1),
                min: num(vehicleTimeline.min),
                max: num(vehicleTimeline.max),
              })}
            </p>
          )}
          {countable > 0 || checkingVersions ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!canCount || counting || countable === 0}
                onClick={() => void countOverTime()}
              >
                {counting ? <Loader2 className="animate-spin" /> : <Car />}
                {counting
                  ? t("dashboard.detailDialog.imageryHistory.counting")
                  : t("dashboard.detailDialog.imageryHistory.countButton")}
              </Button>
              {/* A disabled button says what it waits for. */}
              {!canCount ? (
                <span className="text-xs text-muted-foreground">
                  {t("dashboard.detailDialog.imageryHistory.countNeedsModel")}
                </span>
              ) : checkingVersions ? (
                <span className="text-xs text-muted-foreground">
                  {t("dashboard.detailDialog.imageryHistory.checkingVersions")}
                </span>
              ) : null}
            </div>
          ) : (
            // Nothing the run could count: no button that can only fail.
            <p className="text-xs text-muted-foreground">
              {t("dashboard.detailDialog.imageryHistory.noneQualifies", {
                limit: num(DETECTION_MAX_RESOLUTION_M, 2),
              })}
            </p>
          )}
          {vehicleTimeline && (
            <p className="text-xs leading-snug text-muted-foreground">
              {t("dashboard.detailDialog.imageryHistory.countsHint", {
                max: VEHICLE_TIMELINE_MAX_DATES,
                limit: num(DETECTION_MAX_RESOLUTION_M, 2),
              })}
            </p>
          )}
          <p className="text-xs leading-snug text-muted-foreground">
            {t("dashboard.detailDialog.imageryHistory.hint", {
              zoom: timeline.zoom,
              coarser: timeline.zoom - 1,
            })}
            {timeline.truncated &&
              ` ${t("dashboard.detailDialog.imageryHistory.truncated")}`}
          </p>
        </>
      )}
    </div>
  );
}
