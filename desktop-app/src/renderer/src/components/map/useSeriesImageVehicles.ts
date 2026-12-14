import { useEffect } from "react";
import type { AnalyzedDealership } from "@shared/types";
import type { StockSeries, StockSeriesScene } from "@shared/stock-series";
import { outlinesOf, useStockSeries } from "@renderer/lib/useStockSeries";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { sceneOfImage } from "./seriesSteps";
import { thresholdPreviewKey, type RecountImage } from "./useMapImagery";

/** What the map knows about the vehicles of the series image in view. */
export interface SeriesImageVehicles {
  /**
   * Whether an image of the series is pinned for the selected site: the
   * site's own dots belong to another image then and are not drawn.
   */
  active: boolean;
  series: StockSeries | null;
  /** The series scene of the image in view, if it is in the series. */
  scene: StockSeriesScene | undefined;
  /** Its vehicles are stored (counted, not stale). */
  counted: boolean;
}

/**
 * The vehicles stored for the series image the map shows, drawn in place of
 * the selected site's own dots. Lives with the map, not with the layer
 * panel: an image picked in the detail dialog or the stepper shows its own
 * vehicles whether or not the panel is open. Reads the series only while
 * an archived image is pinned for the site.
 */
export function useSeriesImageVehicles(
  site: AnalyzedDealership | null,
  target: RecountImage | null,
): SeriesImageVehicles {
  const sessionId = useAppStore((s) => s.sessionId);
  const pinned = useMapStore((s) => s.pinnedWayback);
  const pinnedArchive = useMapStore((s) => s.pinnedArchive);
  const pinnedForSite = useMapStore((s) => s.pinnedForSite);
  const setPreview = useMapStore((s) => s.setThresholdPreview);
  const active =
    site != null &&
    (pinned != null || pinnedArchive != null) &&
    (pinnedForSite == null || pinnedForSite === site.id);
  const { series } = useStockSeries(active ? site : null);

  const scenes = series?.scenes ?? [];
  const scene = !active
    ? undefined
    : target
      ? sceneOfImage(scenes, target.candidate)
      : pinnedArchive
        ? sceneOfImage(scenes, pinnedArchive)
        : pinned
          ? scenes.find((s) => s.image.wayback?.release === pinned.release)
          : undefined;
  const counted = scene?.status === "done" && !scene.stale;
  const previewKey = target ? thresholdPreviewKey(target) : null;
  const boundary = site?.boundary;
  const siteId = site?.id;

  useEffect(() => {
    if (!active || !counted || !scene || !sessionId || !previewKey || !site)
      return;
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
  }, [
    active,
    counted,
    scene?.key,
    scene?.scannedAt,
    previewKey,
    boundary,
    sessionId,
    siteId,
  ]);

  return { active, series, scene, counted };
}
