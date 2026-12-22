import {
  exportedSeries,
  type ExportedSeries,
  type StockOutlines,
  type StockScanProgress,
  type StockSceneBoxes,
  type StockSceneReview,
  type StockSeries,
  type UsedArea,
} from "@shared/stock-series";
import type {
  AnalyzedDealership,
  BoundaryResult,
  VehicleTimeline,
} from "@shared/types";
import { osmWaitDeadline } from "../../boundary/overpass-client";
import {
  activeModelId,
  detectVehiclesSweepInContext,
} from "../detection.service";
import {
  OFFICIAL_BUILDINGS_WAIT_MS,
  roofFootprintsAt,
} from "../detection/roof-mask.service";
import { stateArchiveCandidates } from "../imagery-source.service";
import { completeCapture, timelineRadiusM } from "../vehicle-timeline.service";
import { waybackSiteHistory } from "../wayback.service";
import {
  listScannedSites,
  writeSceneReview,
  type SiteRef,
} from "../../../db/stock-series.repo";
import { StockScanQueue, type ScanRequest } from "./scan.service";
import {
  readSceneBoxes,
  readSeries,
  readUsedArea,
  stockRangeTimeline,
} from "./series.service";

/** The app's one scan queue, wired to the archive, the tiles and the detector. */
const queue = new StockScanQueue({
  // Esri's archive and, in NRW and Bayern, the state's own archive of
  // flights (docs/stock-over-time.md, "State archives").
  discover: async (lat, lon) => {
    const [state, wayback] = await Promise.all([
      stateArchiveCandidates(lat, lon),
      waybackSiteHistory(lat, lon, undefined, true),
    ]);
    return [...wayback.candidates, ...state];
  },
  modelId: activeModelId,
  // The analysis's deadlines: OSM only where cached, the official
  // footprints for a few seconds (vehicle-timeline.service.ts).
  footprints: (lat, lon) =>
    roofFootprintsAt(
      lat,
      lon,
      osmWaitDeadline(),
      Date.now() + OFFICIAL_BUILDINGS_WAIT_MS,
    ),
  capture: completeCapture,
  sweep: detectVehiclesSweepInContext,
  radiusFor: timelineRadiusM,
});

/** Where scan progress goes (the main window); set by the IPC layer. */
export function onStockScanProgress(
  listener: (progress: StockScanProgress) => void,
): void {
  queue.onProgress(listener);
}

export function startStockScan(request: ScanRequest): StockScanProgress {
  return queue.start(request);
}

export function cancelStockScan(site: SiteRef): void {
  queue.cancel(site);
}

/** Ends a scan of the site and removes its series: it moved elsewhere. */
export function resetStockSeries(site: SiteRef): Promise<void> {
  return queue.reset(site);
}

/** The capture radius the outlines need (`timelineRadiusM`). */
function radiusFor(lat: number, lon: number, outlines: StockOutlines): number {
  const polygons = [
    outlines.current,
    ...outlines.periods.map((p) => p.polygon),
  ].filter((p): p is BoundaryResult["polygon"] => p != null);
  return Math.max(
    timelineRadiusM(lat, lon),
    ...polygons.map((polygon) =>
      timelineRadiusM(lat, lon, {
        source: "manual",
        polygon,
        areaSqm: 0,
        confidence: 1,
      }),
    ),
  );
}

export function stockSeries(
  site: SiteRef,
  lat: number,
  lon: number,
  outlines: StockOutlines,
): StockSeries {
  return readSeries(site, outlines, queue.progress(site), {
    modelId: activeModelId(),
    radiusM: radiusFor(lat, lon, outlines),
  });
}

/**
 * Stores the user's review of one image (excluded, or counted by hand);
 * null or an empty review removes it. The stock range does not read it.
 */
export function reviewStockScene(
  site: SiteRef,
  key: string,
  review: StockSceneReview | null,
): void {
  writeSceneReview(site, key, review);
}

/** The used-area grid of a site's comparable orthophotos (`readUsedArea`). */
export function stockUsedArea(
  site: SiteRef,
  lat: number,
  lon: number,
  outlines: StockOutlines,
  threshold: number | null,
): UsedArea {
  return readUsedArea(site, lat, lon, outlines, threshold, {
    modelId: activeModelId(),
    radiusM: radiusFor(lat, lon, outlines),
  });
}

/**
 * The state flights of a site's series for its report (`exportedSeries`);
 * null without one or when the series cannot be read: the report is
 * written without the section rather than not at all.
 */
export function reportStockSeries(
  sessionId: string,
  d: Pick<
    AnalyzedDealership,
    "id" | "lat" | "lon" | "boundary" | "boundaryPeriods"
  >,
): ExportedSeries | null {
  try {
    const outlines = {
      current: d.boundary?.polygon ?? null,
      periods: d.boundaryPeriods ?? [],
    };
    return exportedSeries(
      stockSeries({ sessionId, siteId: d.id }, d.lat, d.lon, outlines).scenes,
    );
  } catch (err) {
    console.warn("Location report: image series not readable:", err);
    return null;
  }
}

/** Sites of the portfolio with at least one counted image (ranking). */
export function scannedStockSites(sessionId: string): string[] {
  return listScannedSites(sessionId);
}

export function stockSceneBoxes(
  site: SiteRef,
  key: string,
  outlines: StockOutlines,
): StockSceneBoxes | null {
  return readSceneBoxes(site, key, outlines);
}

export function stockRange(
  site: SiteRef,
  boundary?: BoundaryResult,
): VehicleTimeline | null {
  return stockRangeTimeline(site, boundary);
}
