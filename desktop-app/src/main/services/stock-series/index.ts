import type {
  StockOutlines,
  StockScanProgress,
  StockSceneBoxes,
  StockSeries,
} from "@shared/stock-series";
import type { BoundaryResult, VehicleTimeline } from "@shared/types";
import { osmWaitDeadline } from "../boundary/overpass-client";
import {
  activeModelId,
  detectVehiclesSweepInContext,
} from "../detection.service";
import {
  OFFICIAL_BUILDINGS_WAIT_MS,
  roofFootprintsAt,
} from "../detection/roof-mask.service";
import { completeCapture, timelineRadiusM } from "../vehicle-timeline.service";
import { waybackSiteHistory } from "../wayback.service";
import type { SiteRef } from "../../db/stock-series.repo";
import { StockScanQueue, type ScanRequest } from "./scan.service";
import {
  readSceneBoxes,
  readSeries,
  stockRangeTimeline,
} from "./series.service";

/** The app's one scan queue, wired to the archive, the tiles and the detector. */
const queue = new StockScanQueue({
  discover: async (lat, lon) =>
    (await waybackSiteHistory(lat, lon, undefined, true)).candidates,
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
