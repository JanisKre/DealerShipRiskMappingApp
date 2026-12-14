import { METRES_PER_DEGREE } from "@shared/geo";
import { DETECTION_MAX_RESOLUTION_M } from "@shared/imagery-sources";
import {
  edgeMarginM,
  nearestIndex,
  surveyCopyOf,
  USED_AREA_CELL_M,
  usedAreaScene,
  type UsedArea,
  outlineFor,
  type StockOutlines,
  type StockSceneBoxes,
  type StockScanProgress,
  type StockSeries,
  type StockSeriesScene,
  type StockScene,
  sceneComparability,
} from "@shared/stock-series";
import type {
  BoundaryResult,
  VehicleTimeline,
  VehicleTimelineCount,
} from "@shared/types";
import {
  summarizeVehicleTimeline,
  VEHICLE_TIMELINE_MAX_DATES,
} from "@shared/vehicle-timeline";
import {
  allSceneVehicles,
  listSceneReviews,
  listScenes,
  readSeriesHeader,
  sceneVehicles,
  type SiteRef,
} from "../../../db/stock-series.repo";
import { decodeVehicles, type StoredVehicles } from "./box-codec";
import {
  has,
  deriveEdgeBand,
  deriveOnLot,
  type DerivedLot,
  type FilterOrder,
} from "./derive";
import { isStale } from "./scan.service";

/**
 * Reading the image series: each counted image's vehicles on the lot,
 * derived from the stored detections for the outline of its period
 * (derive.ts). Nothing here runs the detector.
 */

/** Decoded stores, by site, scene and scan time: decoding is the slow part. */
const decoded = new Map<string, StoredVehicles>();
const DECODED_MAX = 200;

function storeOf(
  site: SiteRef,
  scene: StockScene,
  blob: Buffer,
): StoredVehicles | null {
  const key = `${site.sessionId}\u0000${site.siteId}\u0000${scene.key}\u0000${scene.scannedAt}`;
  const held = decoded.get(key);
  if (held) return held;
  try {
    const stored = decodeVehicles(blob);
    if (decoded.size >= DECODED_MAX) {
      decoded.delete(decoded.keys().next().value!);
    }
    decoded.set(key, stored);
    return stored;
  } catch (error) {
    console.error(`Stored vehicles of ${scene.key} unreadable:`, error);
    return null;
  }
}

function derived(
  stored: StoredVehicles,
  scene: StockScene,
  polygon: BoundaryResult["polygon"] | null,
  order: FilterOrder = "mask-first",
): DerivedLot | null {
  const n = scene.thresholds?.length ?? 0;
  return n > 0 ? deriveOnLot(stored, n, polygon, order) : null;
}

/** Newest capture first; undated images by their version date. */
function byCapture(a: StockScene, b: StockScene): number {
  const at = (s: StockScene): string =>
    s.image.capturedAt ?? s.image.wayback?.publishedAt ?? "";
  return at(b).localeCompare(at(a));
}

/** The site's series with each image's counts inside its period's outline. */
export function readSeries(
  site: SiteRef,
  outlines: StockOutlines,
  job: StockScanProgress | null,
  context: { modelId: string | null; radiusM: number },
): StockSeries {
  const header = readSeriesHeader(site);
  const blobs = allSceneVehicles(site);
  const reviews = listSceneReviews(site);
  const scenes: StockSeriesScene[] = listScenes(site)
    .sort(byCapture)
    .map((scene) => {
      const { polygon, outline } = outlineFor(
        scene.image.capturedAt,
        outlines.current,
        outlines.periods,
      );
      const blob = blobs.get(scene.key);
      const stored =
        blob && scene.status === "done" ? storeOf(site, scene, blob) : null;
      const lot = stored ? derived(stored, scene, polygon) : null;
      const edgeM = edgeMarginM(scene.image);
      const edge =
        stored && lot && polygon
          ? deriveEdgeBand(stored, lot.counts.length, polygon, edgeM)
          : null;
      return {
        ...scene,
        outline,
        ...(lot ? { counts: lot.counts } : {}),
        ...(edge ? { edgeLow: edge.low, edgeHigh: edge.high, edgeM } : {}),
        ...(isStale(scene, context.modelId, context.radiusM)
          ? { stale: true }
          : {}),
        ...(reviews.has(scene.key) ? { review: reviews.get(scene.key)! } : {}),
      };
    });
  return {
    scenes: markDuplicates(scenes),
    discoveredAt: header?.discoveredAt ?? null,
    job,
  };
}

/** Fewest detections for two images to be called the same picture. */
const DUPLICATE_MIN_CANDIDATES = 5;

/**
 * Marks an image that repeats another: Esri's nominal-dated copy of a
 * state flight the series has from the state archive (`surveyCopyOf`), or
 * the same number of detections
 * in the capture and the same count on the lot at every threshold. Esri
 * publishes one picture under two dates now and then (docs/imagery-
 * sources.md, "Limitations"); counting it twice would weight it double.
 * Scenes are newest first, so the older listing is the one marked.
 */
export function markDuplicates(scenes: StockSeriesScene[]): StockSeriesScene[] {
  const seen = new Map<string, string>();
  // Only a counted archive flight stands in for Esri's copy of it.
  const archive = scenes.filter(
    (s) => s.image.archive === true && s.status === "done",
  );
  return scenes.map((scene) => {
    // Esri's copy of a state flight the series has from the archive.
    const copied = surveyCopyOf(
      scene.image,
      archive.map((s) => s.image),
    );
    if (copied) {
      const original = archive.find((s) => s.image === copied);
      if (original) return { ...scene, duplicateOf: original.key };
    }
    if (
      scene.status !== "done" ||
      !scene.counts ||
      (scene.candidates ?? 0) < DUPLICATE_MIN_CANDIDATES
    ) {
      return scene;
    }
    const signature = `${scene.candidates}|${scene.thresholds?.join(",")}|${scene.counts.join(",")}`;
    const first = seen.get(signature);
    if (first) return { ...scene, duplicateOf: first };
    seen.set(signature, scene.key);
    return scene;
  });
}

/** Metres per degree of latitude (and of longitude at the equator). */
const M_PER_DEG = METRES_PER_DEGREE;

/**
 * The used-area grid of a site (`UsedArea`): for every comparable
 * orthophoto of the series (`usedAreaScene`), the 5 m cells that held a
 * vehicle on the lot at `threshold` (each image's standard without one),
 * counted once per image.
 */
export function readUsedArea(
  site: SiteRef,
  lat: number,
  lon: number,
  outlines: StockOutlines,
  threshold: number | null,
  context: { modelId: string | null; radiusM: number },
): UsedArea {
  const series = readSeries(site, outlines, null, context);
  const blobs = allSceneVehicles(site);
  const mPerLon = M_PER_DEG * Math.cos((lat * Math.PI) / 180);
  const hits = new Map<string, { i: number; j: number; hits: number }>();
  let images = 0;
  for (const scene of series.scenes) {
    if (!usedAreaScene(scene) || !scene.thresholds) continue;
    const blob = blobs.get(scene.key);
    const stored = blob ? storeOf(site, scene, blob) : null;
    const wanted = threshold ?? scene.standard;
    if (!stored || wanted == null) continue;
    const { polygon } = outlineFor(
      scene.image.capturedAt,
      outlines.current,
      outlines.periods,
    );
    const lot = derived(stored, scene, polygon);
    if (!lot) continue;
    images++;
    const index = nearestIndex(scene.thresholds, wanted);
    const cells = new Set<string>();
    stored.vehicles.forEach((v, n) => {
      const kept = lot.kept[n];
      if (!kept || !has(kept, index)) return;
      const i = Math.floor(((v.lon - lon) * mPerLon) / USED_AREA_CELL_M);
      const j = Math.floor(((v.lat - lat) * M_PER_DEG) / USED_AREA_CELL_M);
      cells.add(`${i}|${j}`);
    });
    for (const key of cells) {
      const cell = hits.get(key);
      if (cell) cell.hits++;
      else {
        const [i, j] = key.split("|").map(Number);
        hits.set(key, { i, j, hits: 1 });
      }
    }
  }
  return {
    cellM: USED_AREA_CELL_M,
    originLat: lat,
    originLon: lon,
    images,
    cells: [...hits.values()],
  };
}

/** One image's vehicles on the lot at every threshold, for the map. */
export function readSceneBoxes(
  site: SiteRef,
  key: string,
  outlines: StockOutlines,
): StockSceneBoxes | null {
  const scene = listScenes(site).find((s) => s.key === key);
  const blob = scene?.status === "done" ? sceneVehicles(site, key) : null;
  if (!scene || !blob || !scene.thresholds || scene.standard == null) {
    return null;
  }
  const stored = storeOf(site, scene, blob);
  if (!stored) return null;
  const { polygon } = outlineFor(
    scene.image.capturedAt,
    outlines.current,
    outlines.periods,
  );
  const lot = derived(stored, scene, polygon);
  if (!lot) return null;
  return {
    key,
    thresholds: scene.thresholds,
    threshold: scene.standard,
    counts: lot.counts,
    image: scene.image,
    boxes: stored.vehicles.flatMap((v, i) => {
      const kept = lot.kept[i];
      return kept
        ? [
            {
              x: 0,
              y: 0,
              w: 0,
              h: 0,
              score: v.score,
              lon: v.lon,
              lat: v.lat,
              ...(v.corners?.length === 4
                ? {
                    corners:
                      v.corners as StockSceneBoxes["boxes"][number]["corners"],
                  }
                : {}),
              kept,
            },
          ]
        : [];
    }),
  };
}

/**
 * The counts the hail EAL's stock range reads (`detection.timeline`), by
 * the rules it was always made with (the former `countVehiclesOverTime`): the newest
 * dated images sharp enough for the detector, up to
 * `VEHICLE_TIMELINE_MAX_DATES`, counted inside today's outline with the
 * roof mask applied to what is inside. The series only saves the detector
 * runs; what the risk model reads is defined as before. Null when no such
 * image is counted.
 */
export function stockRangeTimeline(
  site: SiteRef,
  boundary: BoundaryResult | undefined,
): VehicleTimeline | null {
  const blobs = allSceneVehicles(site);
  const eligible = listScenes(site)
    .filter(
      (s) =>
        s.status === "done" &&
        // The state archives are a series source only (stage 4): the
        // stock range reads the Esri images it always read.
        s.image.archive !== true &&
        s.image.capturedAt != null &&
        s.image.resolutionM != null &&
        s.image.resolutionM <= DETECTION_MAX_RESOLUTION_M &&
        s.thresholds != null &&
        s.standard != null &&
        blobs.has(s.key),
    )
    .sort(byCapture);
  // Counts per threshold line up only when the images share the sweep.
  const thresholds = eligible[0]?.thresholds;
  const standard = eligible[0]?.standard;
  if (!thresholds || standard == null) return null;
  const same = eligible
    .filter(
      (s) =>
        s.standard === standard &&
        s.thresholds!.length === thresholds.length &&
        s.thresholds!.every((t, i) => t === thresholds[i]),
    )
    .slice(0, VEHICLE_TIMELINE_MAX_DATES);
  const standardIndex = Math.max(0, thresholds.indexOf(standard));
  const counts: VehicleTimelineCount[] = [];
  for (const scene of same) {
    const stored = storeOf(site, scene, blobs.get(scene.key)!);
    if (!stored) continue;
    const lot = derived(
      stored,
      scene,
      boundary?.polygon ?? null,
      "outline-first",
    );
    if (!lot) continue;
    counts.push({
      candidateId: scene.image.id,
      capturedAt: scene.image.capturedAt,
      resolutionM: scene.image.resolutionM,
      ...(scene.image.wayback
        ? { publishedAt: scene.image.wayback.publishedAt }
        : {}),
      vehicleCount: lot.counts[standardIndex],
      roofMask: scene.roofMask != null,
      ...(scene.tileCoverage != null
        ? { tileCoverage: scene.tileCoverage }
        : {}),
      ...(scene.captureZoom != null ? { zoom: scene.captureZoom } : {}),
      ...(thresholds.length > 1 ? { thresholdCounts: lot.counts } : {}),
    });
  }
  const summary = summarizeVehicleTimeline(counts);
  if (!summary) return null;
  return {
    ...summary,
    ...(thresholds.length > 1 ? { thresholds, threshold: standard } : {}),
  };
}

/**
 * The vehicles of every archived image of a site that the boundary engine
 * may read (cascade v17, docs/boundary-model.md, "Archive images"): dated,
 * at most `COARSE_MAX_RESOLUTION_M`, every tile loaded, not a repeat of
 * another image and not excluded by a reviewer. Per image, the vehicles
 * of the whole capture at its standard threshold, roofs masked as in the
 * analysis; newest first. Empty when the site has no counted image.
 */
export function archiveVehicles(site: SiteRef): Array<[number, number][]> {
  const blobs = allSceneVehicles(site);
  const reviews = listSceneReviews(site);
  const read = listScenes(site)
    .sort(byCapture)
    .flatMap((scene) => {
      const blob = blobs.get(scene.key);
      if (scene.status !== "done" || !blob || scene.standard == null) {
        return [];
      }
      const stored = storeOf(site, scene, blob);
      const lot = stored ? derived(stored, scene, null) : null;
      if (!stored || !lot) return [];
      return [{ scene: { ...scene, counts: lot.counts }, stored, lot }];
    });
  const marked = markDuplicates(read.map((r) => r.scene));
  return read.flatMap(({ scene, stored, lot }, i) => {
    const comparability = sceneComparability({
      ...marked[i],
      ...(reviews.has(scene.key) ? { review: reviews.get(scene.key)! } : {}),
    });
    if (comparability !== "comparable" && comparability !== "coarse") {
      return [];
    }
    const standard = Math.max(0, scene.thresholds!.indexOf(scene.standard!));
    return [
      stored.vehicles.flatMap((vehicle, v): [number, number][] => {
        const kept = lot.kept[v];
        return kept && has(kept, standard) ? [[vehicle.lon, vehicle.lat]] : [];
      }),
    ];
  });
}
