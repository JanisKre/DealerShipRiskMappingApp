import { METRES_PER_DEGREE } from "@shared/geo";
import { DomainError } from "@shared/domain-errors";
import type { ImageryCandidate } from "@shared/imagery-sources";
import {
  distinctScenes,
  sceneKey,
  STOCK_SCAN_BUSY,
  STOCK_SCAN_NEEDS_MODEL,
  STOCK_SCAN_NO_IMAGES,
  type StockOutlines,
  type StockScanProgress,
  type StockScene,
} from "@shared/stock-series";
import type {
  BoundaryResult,
  DetectionBox,
  RiskParameters,
} from "@shared/types";
import type { DetectionSweep } from "../detection.service";
import { blockSmoothingM } from "../detection/yolo";
import { roofAssignments, ROOF_INSET_M } from "../detection/roof-mask";
import {
  roofMaskFootprints,
  type RoofFootprintSources,
} from "../detection/roof-mask.service";
import type { AerialCapture } from "../tiles.service";
import {
  addFoundScenes,
  clearSeries,
  listScenes,
  readSeriesHeader,
  saveScannedScene,
  sessionExists,
  siteStored,
  type SiteRef,
  writeSeriesHeader,
} from "../../../db/stock-series.repo";
import { encodeVehicles, type StoredVehicle } from "./box-codec";

/**
 * Scans of the image series, one site at a time: every archived image of
 * the lot is captured, counted once at every sweep threshold, and stored
 * with all vehicles the detector found before the outline and the roof
 * mask (box-codec.ts). Each image is stored when it is done, so a cancel,
 * a failure or quitting the app keeps what was counted; the next scan of
 * the site counts only what is missing or stale. Scans are started by the
 * user, site by site; one runs at a time, others wait in line.
 */

/** What a scan needs from the rest of the app; replaced in tests. */
export interface ScanDeps {
  /** Every image of the site point, newest capture first. */
  discover(lat: number, lon: number): Promise<ImageryCandidate[]>;
  /** The detector in use (`activeModelId`); null without a model. */
  modelId(): string | null;
  footprints(lat: number, lon: number): Promise<RoofFootprintSources>;
  capture(
    image: ImageryCandidate,
    lat: number,
    lon: number,
    radiusM: number,
  ): Promise<AerialCapture>;
  sweep(
    image: AerialCapture,
    parameters?: RiskParameters,
  ): Promise<DetectionSweep>;
  /** Capture radius the outline needs (`timelineRadiusM`). */
  radiusFor(lat: number, lon: number, boundary?: BoundaryResult): number;
}

export interface ScanRequest extends SiteRef {
  lat: number;
  lon: number;
  outlines: StockOutlines;
  parameters?: RiskParameters;
  /** Only these images (a retry, "count this image"); default: all due. */
  keys?: string[];
  /**
   * Images to add to the series before counting (the one the map shows).
   * When every image in `keys` is then known, the archive is not looked up
   * again: one image is counted in seconds, not after a minute of lookups.
   */
  images?: ImageryCandidate[];
}

/**
 * Tells whether the site was deleted during a run: its stored row was seen
 * and is gone (the delete trigger has dropped its series then). A site never
 * stored as a row (not saved yet, or kept inline) counts as present. Call it
 * right before a write, in the same synchronous step: a save that deletes the
 * site cannot come in between.
 */
function deletionWatch(site: SiteRef): () => boolean {
  let seen = false;
  return () => {
    if (siteStored(site)) {
      seen = true;
      return false;
    }
    return seen;
  };
}

/** Site point moves beyond this (metres) make the stored images another lot's. */
const ANCHOR_MOVE_M = 5;

function siteId(site: SiteRef): string {
  return `${site.sessionId}\u0000${site.siteId}`;
}

function movedM(a: { lat: number; lon: number }, b: typeof a): number {
  const dy = (a.lat - b.lat) * METRES_PER_DEGREE;
  const dx =
    (a.lon - b.lon) * METRES_PER_DEGREE * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

/** The outline's capture radius as a stand-in boundary for `radiusFor`. */
function asBoundary(polygon: BoundaryResult["polygon"]): BoundaryResult {
  return { source: "manual", polygon, areaSqm: 0, confidence: 1 };
}

/**
 * Whether a counted image must be counted again: another detector,
 * another smoothing (coarse archive flights counted before there was one),
 * or a capture too small for the outlines it is now counted with.
 */
export function isStale(
  scene: Pick<
    StockScene,
    "status" | "image" | "model" | "radiusM" | "smoothingM"
  >,
  modelId: string | null,
  radiusM: number,
): boolean {
  if (scene.status !== "done") return false;
  if (modelId != null && scene.model !== modelId) return true;
  if ((scene.smoothingM ?? 0) !== blockSmoothingM(scene.image)) return true;
  return (scene.radiusM ?? 0) < radiusM;
}

/**
 * The vehicles of one sweep, once each, with the thresholds the detector
 * kept them at and the roof they stand on. Box objects are shared between
 * the thresholds' detections (`detectSweep`), so identity tells one
 * vehicle from another.
 */
export function storedVehiclesOf(
  sweep: DetectionSweep,
  footprints: RoofFootprintSources,
): { vehicles: StoredVehicle[]; roofs: number[] } {
  const words = Math.ceil(sweep.thresholds.length / 32);
  const kept = new Map<DetectionBox, number[]>();
  sweep.detections.forEach((detection, index) => {
    for (const box of detection.boxes ?? []) {
      if (box.lon == null || box.lat == null) continue;
      const mask = kept.get(box) ?? new Array<number>(words).fill(0);
      mask[index >> 5] = (mask[index >> 5] | (1 << (index & 31))) >>> 0;
      kept.set(box, mask);
    }
  });
  const boxes = [...kept.keys()];
  const { roofs } = roofMaskFootprints(footprints);
  const { roofByPoint, areas } = roofAssignments(
    boxes.map((b) => [b.lon!, b.lat!] as [number, number]),
    roofs,
    ROOF_INSET_M,
  );
  return {
    roofs: areas,
    vehicles: boxes.map((box, i) => ({
      lon: box.lon!,
      lat: box.lat!,
      score: box.score,
      kept: kept.get(box)!,
      roof: roofByPoint[i],
      ...(box.corners ? { corners: box.corners } : {}),
    })),
  };
}

type Listener = (progress: StockScanProgress) => void;

interface Job {
  request: ScanRequest;
  progress: StockScanProgress;
  controller: AbortController;
}

export class StockScanQueue {
  private readonly queue: Job[] = [];
  private running: Job | null = null;
  /** The last state of each site's scan in this app run. */
  private readonly last = new Map<string, StockScanProgress>();
  private listener: Listener = () => undefined;

  constructor(private readonly deps: ScanDeps) {}

  onProgress(listener: Listener): void {
    this.listener = listener;
  }

  /** The site's scan as it runs or last ended; null when none ran. */
  progress(site: SiteRef): StockScanProgress | null {
    return this.last.get(siteId(site)) ?? null;
  }

  /**
   * Queues a scan of the site. Refused without a model, for a portfolio
   * not saved yet, and while the site is already being scanned.
   */
  start(request: ScanRequest): StockScanProgress {
    if (this.deps.modelId() == null) {
      throw new Error(
        `${STOCK_SCAN_NEEDS_MODEL}: A vehicle detection model is required to count the images.`,
      );
    }
    if (!sessionExists(request.sessionId)) {
      throw new DomainError(
        "PORTFOLIO_NOT_SAVED",
        "The portfolio must be saved before its images are scanned.",
      );
    }
    const id = siteId(request);
    if (
      (this.running && siteId(this.running.request) === id) ||
      this.queue.some((job) => siteId(job.request) === id)
    ) {
      throw new Error(
        `${STOCK_SCAN_BUSY}: This site is already being scanned.`,
      );
    }
    const job: Job = {
      request,
      controller: new AbortController(),
      progress: {
        sessionId: request.sessionId,
        siteId: request.siteId,
        state: "discovering",
        done: 0,
        total: 0,
        failed: 0,
      },
    };
    this.queue.push(job);
    this.emit(job);
    void this.next();
    return job.progress;
  }

  /** Stops the site's scan after the image being counted. */
  cancel(site: SiteRef): void {
    const id = siteId(site);
    const waiting = this.queue.findIndex((job) => siteId(job.request) === id);
    if (waiting >= 0) {
      const [job] = this.queue.splice(waiting, 1);
      job.progress = { ...job.progress, state: "cancelled" };
      this.emit(job);
      return;
    }
    if (this.running && siteId(this.running.request) === id) {
      this.running.controller.abort();
    }
  }

  /**
   * Removes the site's series with its reviews. A scan under way still
   * stores the image it is counting, so it ends first.
   */
  async reset(site: SiteRef): Promise<void> {
    const id = siteId(site);
    this.cancel(site);
    while (this.running && siteId(this.running.request) === id) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    clearSeries(site, true);
    this.last.delete(id);
  }

  /** Resolves once no scan runs or waits (tests). */
  async idle(): Promise<void> {
    while (this.running || this.queue.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  }

  private emit(job: Job): void {
    this.last.set(siteId(job.request), job.progress);
    this.listener(job.progress);
  }

  private update(job: Job, change: Partial<StockScanProgress>): void {
    job.progress = { ...job.progress, ...change };
    this.emit(job);
  }

  private async next(): Promise<void> {
    if (this.running) return;
    const job = this.queue.shift();
    if (!job) return;
    this.running = job;
    try {
      await this.run(job);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("Image series scan failed:", error);
      this.update(job, { state: "failed", error: message.slice(0, 500) });
    } finally {
      this.running = null;
      void this.next();
    }
  }

  private async run(job: Job): Promise<void> {
    const { request } = job;
    const { lat, lon } = request;
    const site: SiteRef = request;
    // A site deleted during the scan ends it: nothing is written for it
    // after the trigger has removed its series (no orphan rows).
    const deleted = deletionWatch(site);
    const stopDeleted = (): boolean => {
      if (!deleted()) return false;
      this.update(job, { state: "cancelled", current: undefined });
      return true;
    };
    deleted();
    const header = readSeriesHeader(site);
    if (header && movedM(header, { lat, lon }) > ANCHOR_MOVE_M) {
      clearSeries(site);
    }
    // Footprints are asked for now, while the archive is walked.
    const footprintsReady = this.deps.footprints(lat, lon);
    footprintsReady.catch(() => undefined);

    if (request.images && request.images.length > 0) {
      if (stopDeleted()) return;
      // Known scenes keep their image: the series' copy is the sharpest.
      const known = new Set(listScenes(site).map((s) => s.key));
      addFoundScenes(
        site,
        distinctScenes(request.images)
          .filter((image) => !known.has(sceneKey(image)))
          .map((image) => ({ key: sceneKey(image), image, status: "queued" })),
      );
    }
    const knownKeys = new Set(listScenes(site).map((s) => s.key));
    const lookup =
      !request.keys || request.keys.some((key) => !knownKeys.has(key));
    if (lookup) {
      const found = distinctScenes(await this.deps.discover(lat, lon));
      if (stopDeleted()) return;
      addFoundScenes(
        site,
        found.map((image) => ({
          key: sceneKey(image),
          image,
          status: "queued",
        })),
      );
    }
    if (stopDeleted()) return;
    writeSeriesHeader(site, {
      lat,
      lon,
      discoveredAt: lookup
        ? new Date().toISOString()
        : (readSeriesHeader(site)?.discoveredAt ?? null),
    });
    const scenes = listScenes(site);
    if (scenes.length === 0) {
      throw new Error(
        `${STOCK_SCAN_NO_IMAGES}: The image archive holds no image of this location.`,
      );
    }

    const outlines = [
      request.outlines.current,
      ...request.outlines.periods.map((p) => p.polygon),
    ].filter((p): p is BoundaryResult["polygon"] => p != null);
    const radiusM = Math.max(
      this.deps.radiusFor(lat, lon),
      ...outlines.map((p) => this.deps.radiusFor(lat, lon, asBoundary(p))),
    );
    const modelId = this.deps.modelId();
    const wanted = request.keys ? new Set(request.keys) : null;
    const due = scenes
      .filter((s) =>
        wanted
          ? wanted.has(s.key)
          : s.status !== "done" || isStale(s, modelId, radiusM),
      )
      .sort((a, b) =>
        (b.image.capturedAt ?? "").localeCompare(a.image.capturedAt ?? ""),
      );
    this.update(job, { state: "scanning", total: due.length });
    if (due.length === 0) {
      this.update(job, { state: "done" });
      return;
    }

    const footprints = await footprintsReady;
    const masked = roofMaskFootprints(footprints).sources;
    for (const scene of due) {
      if (job.controller.signal.aborted) {
        this.update(job, { state: "cancelled", current: undefined });
        return;
      }
      this.update(job, { current: scene.key });
      try {
        const image = await this.deps.capture(scene.image, lat, lon, radiusM);
        // Nothing but missing or white tiles: "not seen", not a count of 0.
        if (image.validTileCount === 0)
          throw new Error(
            "The archive has no image of the lot in this version.",
          );
        const sweep = await this.deps.sweep(image, request.parameters);
        const stored = storedVehiclesOf(sweep, footprints);
        const smoothingM = blockSmoothingM(scene.image);
        if (stopDeleted()) return;
        saveScannedScene(
          site,
          {
            key: scene.key,
            image: scene.image,
            status: "done",
            scannedAt: new Date().toISOString(),
            ...(modelId ? { model: modelId } : {}),
            ...(smoothingM > 0 ? { smoothingM } : {}),
            radiusM,
            captureZoom: image.zoom,
            tileCoverage:
              image.tileCount > 0 ? image.validTileCount / image.tileCount : 1,
            roofMask: masked,
            candidates: stored.vehicles.length,
            thresholds: sweep.thresholds,
            standard: sweep.standard,
          },
          encodeVehicles(stored),
        );
        this.update(job, { done: job.progress.done + 1 });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Counting image ${scene.key} failed:`, error);
        if (stopDeleted()) return;
        // A recount that fails keeps the count it was to replace.
        if (scene.status !== "done")
          saveScannedScene(
            site,
            {
              key: scene.key,
              image: scene.image,
              status: "failed",
              error: message.slice(0, 500),
            },
            null,
          );
        this.update(job, {
          done: job.progress.done + 1,
          failed: job.progress.failed + 1,
        });
      }
    }
    this.update(job, { state: "done", current: undefined });
  }
}
