import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Car,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Repeat,
  X,
} from "lucide-react";
import type { ImageryCandidate } from "@shared/imagery-sources";
import {
  sceneComparability,
  sceneCountAt,
  sceneKey,
  type StockScanProgress,
  type StockSeries,
} from "@shared/stock-series";
import type { AnalyzedDealership } from "@shared/types";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { isoDate, num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import {
  isScanning,
  outlinesOf,
  startStockScan,
} from "@renderer/lib/useStockSeries";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { PANEL_ACTION_CLASS, PANEL_HINT_CLASS } from "./panelStyles";
import { thresholdPreviewKey, type RecountImage } from "./useMapImagery";
import { sceneOfImage, stepImages } from "./seriesSteps";

/** How long each image shows while two are compared (ms). */
const BLINK_MS = 1_000;

/** A stepper button with its name on hover (native titles do not show). */
function StepButton({
  label,
  disabled,
  onClick,
  children,
}: Readonly<{
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          size="icon-xs"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Signed difference, "+3" / "−2" / "±0". */
function signed(value: number): string {
  if (value === 0) return "±0";
  return `${value > 0 ? "+" : "−"}${num(Math.abs(value))}`;
}

/**
 * The selected site's image series on the map: steps through its archived
 * images, draws the vehicles stored for the image in view at once (no
 * detector run), says how its count compares with the next older image
 * and the count basis, counts an image that is not in the series yet, and
 * blinks between two images. A view: the site's count and risk stay as
 * they are.
 */
export function SeriesImageControl({
  site,
  target,
  series,
  progress,
  archive,
}: Readonly<{
  site: AnalyzedDealership;
  /**
   * The image the map shows, as the preview target; null while a pinned
   * version is still looked up (the stepper stays meanwhile).
   */
  target: RecountImage | null;
  series: StockSeries | null;
  progress: StockScanProgress | undefined;
  /** The archive list at the map centre (newest capture first). */
  archive: readonly ImageryCandidate[];
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const sessionId = useAppStore((s) => s.sessionId);
  const pinned = useMapStore((s) => s.pinnedWayback);
  const pinnedArchive = useMapStore((s) => s.pinnedArchive);
  const setPinned = useMapStore((s) => s.setPinnedWayback);
  const setPinnedArchive = useMapStore((s) => s.setPinnedArchive);
  const setPreview = useMapStore((s) => s.setThresholdPreview);
  const setLayers = useMapStore((s) => s.setLayers);
  const viewThreshold = useMapStore((s) => s.stockViewThreshold);
  const [blink, setBlink] = useState<{
    a: ImageryCandidate;
    b: ImageryCandidate;
    /** Capture date of the other image, for the hint. */
    date: string | null;
  } | null>(null);
  const anyPinned = pinned != null || pinnedArchive != null;

  /** Draws an image of the series: an Esri version or an archive flight. */
  function pin(image: ImageryCandidate | null): void {
    if (image?.archive) setPinnedArchive(image, site.id);
    else setPinned(image?.wayback ?? null, site.id);
  }

  const scenes = series?.scenes ?? [];
  const scene = target
    ? sceneOfImage(scenes, target.candidate)
    : pinnedArchive
      ? sceneOfImage(scenes, pinnedArchive)
      : pinned
        ? scenes.find((s) => s.image.wayback?.release === pinned.release)
        : undefined;
  const counted = scene?.status === "done" && !scene.stale;
  const previewKey = target ? thresholdPreviewKey(target) : null;
  const boundary = site.boundary;

  // The stored vehicles of the image in view, drawn in place of the site's
  // own dots: from the series, without the detector.
  useEffect(() => {
    if (!counted || !scene || !sessionId || !previewKey) return;
    let cancelled = false;
    window.api
      .stockSceneBoxes({
        sessionId,
        siteId: site.id,
        key: scene.key,
        outlines: outlinesOf(site),
      })
      .then((boxes) => {
        if (cancelled || !boxes) return;
        setPreview({
          siteId: site.id,
          imageKey: previewKey,
          boundary,
          sweep: {
            thresholds: boxes.thresholds,
            threshold: boxes.threshold,
            boxes: boxes.boxes,
            counts: boxes.counts,
          },
        });
      })
      .catch((error: unknown) =>
        console.error("Reading the stored vehicles failed:", error),
      );
    return () => {
      cancelled = true;
    };
    // Read again when the image, its scan or the outline changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counted, scene?.key, scene?.scannedAt, previewKey, boundary, sessionId]);

  // Blinking: the map switches between the two images.
  useEffect(() => {
    if (!blink) return;
    let showA = false;
    const timer = window.setInterval(() => {
      pin(showA ? blink.a : blink.b);
      showA = !showA;
    }, BLINK_MS);
    return () => {
      window.clearInterval(timer);
      pin(blink.a);
    };
    // `pin` only reads the store's setters and the site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blink, site.id]);

  const steps = stepImages(scenes, archive);
  const index = steps.findIndex((image) =>
    pinnedArchive
      ? image.id === pinnedArchive.id
      : pinned
        ? image.wayback?.release === pinned.release
        : target != null && sceneKey(image) === sceneKey(target.candidate),
  );
  const older = index < 0 ? steps[0] : steps[index + 1];
  const newer = index > 0 ? steps[index - 1] : undefined;

  function show(image: ImageryCandidate | null): void {
    setBlink(null);
    pin(image);
    // Stepping is for looking at the vehicles of each image.
    setLayers({ detections: true });
  }

  // The next older counted and dated image, and the image of the site's
  // count.
  const position = scene ? scenes.indexOf(scene) : -1;
  const previous = scenes
    .slice(position + 1)
    .find((s) => s.status === "done" && !s.stale && s.image.capturedAt);
  const chosen = site.detection?.imagery?.chosen;
  const basis = chosen ? sceneOfImage(scenes, chosen) : undefined;
  const count = counted ? sceneCountAt(scene, viewThreshold) : null;
  const previousCount = previous ? sceneCountAt(previous, viewThreshold) : null;
  const basisCount =
    basis && basis !== scene && basis.status === "done"
      ? sceneCountAt(basis, viewThreshold)
      : null;
  const comparability = scene ? sceneComparability(scene) : null;
  const scanning = isScanning(progress);
  const countingThis = scanning && progress?.current === scene?.key;
  const partner = previous?.image ?? older ?? null;
  const shownStep = anyPinned && index >= 0 ? steps[index] : null;
  const drawable = (image: ImageryCandidate | null): boolean =>
    image?.wayback != null || image?.archive === true;
  const canBlink =
    shownStep != null &&
    drawable(partner) &&
    partner != null &&
    sceneKey(partner) !== sceneKey(shownStep);

  async function countThis(): Promise<void> {
    if (!target) return;
    try {
      await startStockScan(
        site,
        [sceneKey(target.candidate)],
        [target.candidate],
      );
    } catch (error) {
      notify.error(t("map.layerPanel.series.countFailed"), { cause: error });
    }
  }

  return (
    <div className="space-y-1.5 rounded-md border p-2.5">
      <div className="flex items-center gap-1">
        <StepButton
          label={t("map.layerPanel.series.older")}
          disabled={!older}
          onClick={() => show(older ?? null)}
        >
          <ChevronLeft />
        </StepButton>
        <StepButton
          label={t("map.layerPanel.series.newer")}
          disabled={index < 0 && !anyPinned}
          onClick={() => show(newer ?? null)}
        >
          <ChevronRight />
        </StepButton>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {steps.length > 0 && index >= 0
            ? t("map.layerPanel.series.position", {
                index: index + 1,
                total: steps.length,
              })
            : t("map.layerPanel.series.steps", { count: steps.length })}
        </span>
      </div>

      {counted && count != null ? (
        <div className="space-y-1 text-xs">
          <p className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium tabular-nums">
              {t("map.layerPanel.series.stored", {
                count,
                vehicles: num(count),
              })}
            </span>
            {comparability && (
              <Badge variant="outline" className="font-normal">
                {t(`dashboard.detailDialog.stockSeries.class.${comparability}`)}
              </Badge>
            )}
          </p>
          {(previousCount != null || basisCount != null) && (
            <p className="text-muted-foreground tabular-nums">
              {[
                previous && previousCount != null
                  ? t("map.layerPanel.series.vsOlder", {
                      delta: signed(count - previousCount),
                      date: isoDate(previous.image.capturedAt!),
                    })
                  : null,
                basisCount != null
                  ? t("map.layerPanel.series.vsBasis", {
                      delta: signed(count - basisCount),
                    })
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <p className={PANEL_HINT_CLASS}>
            {t("map.layerPanel.series.fromSeries")}
          </p>
        </div>
      ) : target && drawable(target.candidate) ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            className={PANEL_ACTION_CLASS}
            disabled={target.modelMissing || scanning}
            onClick={() => void countThis()}
          >
            {countingThis || scanning ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Car />
            )}
            {countingThis
              ? t("map.layerPanel.series.counting")
              : scene?.stale
                ? t("map.layerPanel.series.countAgain")
                : t("map.layerPanel.series.countThis")}
          </Button>
          <p className={PANEL_HINT_CLASS}>
            {target.modelMissing
              ? t("dashboard.detailDialog.imageryHistory.countNeedsModel")
              : t("map.layerPanel.series.countThisHint")}
          </p>
        </div>
      ) : null}

      {(blink || canBlink) && (
        <div>
          <Button
            variant="ghost"
            size="xs"
            onClick={() =>
              setBlink(
                blink || !shownStep || !partner
                  ? null
                  : { a: shownStep, b: partner, date: partner.capturedAt },
              )
            }
          >
            {blink ? <X /> : <Repeat />}
            {blink
              ? t("map.layerPanel.series.compareStop")
              : t("map.layerPanel.series.compare")}
          </Button>
          {blink && (
            <p className={PANEL_HINT_CLASS}>
              {t("map.layerPanel.series.compareHint", {
                date: blink.date
                  ? isoDate(blink.date)
                  : t("map.legend.imageryUnknown"),
              })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
