import { DETECTION_ZOOM } from "@shared/constants";
import {
  DETECTION_MAX_RESOLUTION_M,
  IMAGERY_TOLERANCE_DAYS,
  type ImageryCandidate,
} from "@shared/imagery-sources";
import {
  isSameImage,
  WAYBACK_ATTRIBUTION,
  waybackCandidateForVersion,
  type WaybackImage,
} from "@shared/imagery-wayback";
import type {
  BoundaryResult,
  DetectionResult,
  RiskParameters,
  VehicleTimeline,
  VehicleTimelineCount,
} from "@shared/types";
import {
  summarizeVehicleTimeline,
  VEHICLE_TIMELINE_MAX_DATES,
} from "@shared/vehicle-timeline";
import {
  detectVehicles,
  detectVehiclesSweepInContext,
  filterDetectionToBoundary,
  isModelAvailable,
} from "./detection.service";
import {
  applyRoofMask,
  OFFICIAL_BUILDINGS_WAIT_MS,
  roofFootprintsAt,
} from "./detection/roof-mask.service";
import { osmWaitDeadline } from "./boundary/overpass-client";
import {
  type AerialCapture,
  aerialImageForContextFrom,
  CONTEXT_CAPTURE_RADIUS_M,
  WIDE_CONTEXT_CAPTURE_RADIUS_M,
} from "./tiles.service";
import {
  waybackSiteHistory,
  waybackTimeline,
  waybackVersionImage,
} from "./wayback.service";

/**
 * Counts the vehicles on a lot on several archived Esri images (Wayback),
 * newest first. Only images sharp enough for the detector compete
 * (DETECTION_MAX_RESOLUTION_M, like the automatic selection). Each image is
 * captured and clipped exactly like the analysis does it (analyze.service:
 * fixed context capture around the point, then the boundary as a filter),
 * so the counts are comparable with the stored one. Runs are sequential:
 * each is a full CPU inference in the ONNX worker.
 *
 * That one inference per image yields the count at every sweep threshold
 * (`detectVehiclesSweepInContext`). Boundary filter and roof mask run per
 * threshold, not once on the lowest: the mask keeps a roof whose detections
 * are packed like a parking deck, and how many there are depends on the
 * threshold. `vehicleCount`, median and range are the counts at the
 * analysis's own threshold; the others let a view recount without the
 * detector.
 */
/**
 * Capture radius for the archived images: the wide capture when the lot
 * reaches beyond the normal one (any boundary vertex farther from the
 * point than its half width), as in the analysis.
 */
export function timelineRadiusM(
  lat: number,
  lon: number,
  boundary?: BoundaryResult,
): number {
  if (!boundary?.polygon?.coordinates) return CONTEXT_CAPTURE_RADIUS_M;
  const polygons =
    boundary.polygon.type === "Polygon"
      ? [boundary.polygon.coordinates]
      : boundary.polygon.coordinates;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const reach = Math.max(
    0,
    ...polygons.flatMap((rings) =>
      (rings[0] ?? []).map(([x, y]) =>
        Math.max(
          Math.abs(y - lat) * 111_320,
          Math.abs(x - lon) * 111_320 * cosLat,
        ),
      ),
    ),
  );
  return reach > CONTEXT_CAPTURE_RADIUS_M * 0.9
    ? WIDE_CONTEXT_CAPTURE_RADIUS_M
    : CONTEXT_CAPTURE_RADIUS_M;
}

/**
 * Codes that start the message of a refused run, so the renderer can say
 * in the UI language why nothing was counted ("CODE: English detail" for
 * the logs). The renderer matches the same strings
 * (ImageryHistorySection.tsx).
 */
export const VEHICLE_TIMELINE_NEEDS_MODEL = "VEHICLE_TIMELINE_NEEDS_MODEL";
export const VEHICLE_TIMELINE_NO_SHARP_IMAGE =
  "VEHICLE_TIMELINE_NO_SHARP_IMAGE";

export async function countVehiclesOverTime(
  lat: number,
  lon: number,
  boundary?: BoundaryResult,
  parameters?: RiskParameters,
  maxDates = VEHICLE_TIMELINE_MAX_DATES,
): Promise<VehicleTimeline> {
  // The area heuristic used without a model would just repeat one estimate.
  if (!isModelAvailable()) {
    throw new Error(
      `${VEHICLE_TIMELINE_NEEDS_MODEL}: A vehicle detection model is required to compare image dates.`,
    );
  }
  // The building footprints once for the run: every image is masked with
  // the same answer, not with whichever arrived in time for it (an OSM
  // answer landing mid-run left the first images unmasked). With the
  // analysis's deadlines: OSM only where cached (public Overpass is mostly
  // at capacity), the official footprints for a few seconds. Waiting for
  // Overpass without a deadline cost about a minute per site. Asked now,
  // so the official services answer while the history is looked up.
  const footprintsReady = roofFootprintsAt(
    lat,
    lon,
    osmWaitDeadline(),
    Date.now() + OFFICIAL_BUILDINGS_WAIT_MS,
  );
  // Awaited below; a run that ends before (no sharp image) must not leave
  // a failed footprint request unhandled.
  footprintsReady.catch(() => undefined);
  // The same images the image history lists, newest capture first: the
  // detection zoom alone misses satellite scenes that end one zoom below.
  const timeline = await waybackSiteHistory(lat, lon);
  const eligible = timeline.candidates
    .filter(
      (c) =>
        c.capturedAt != null &&
        c.resolutionM != null &&
        c.resolutionM <= DETECTION_MAX_RESOLUTION_M,
    )
    .slice(0, maxDates);
  if (eligible.length === 0) {
    throw new Error(
      `${VEHICLE_TIMELINE_NO_SHARP_IMAGE}: No archived image of this location is sharp enough (≤ ${DETECTION_MAX_RESOLUTION_M} m) to count vehicles.`,
    );
  }

  const footprints = await footprintsReady;

  // The same capture size the analysis used: a large lot that needed the
  // wide capture was cut off at 125 m on every archived image before.
  const radiusM = timelineRadiusM(lat, lon, boundary);
  const counts: VehicleTimelineCount[] = [];
  let thresholds: number[] = [];
  let standard: number | undefined;
  for (const candidate of eligible) {
    const image = await completeCapture(candidate, lat, lon, radiusM);
    const sweep = await detectVehiclesSweepInContext(image, parameters);
    ({ thresholds, standard } = sweep);
    const onLot = async (raw: DetectionResult): Promise<DetectionResult> =>
      applyRoofMask(
        boundary
          ? (filterDetectionToBoundary(raw, boundary) ??
              (await detectVehicles(image, boundary, parameters)))
          : raw,
        footprints,
      );
    const perThreshold = await onLotPerThreshold(sweep.detections, onLot);
    const detection = perThreshold[Math.max(0, thresholds.indexOf(standard))];
    counts.push({
      candidateId: candidate.id,
      capturedAt: candidate.capturedAt,
      resolutionM: candidate.resolutionM,
      publishedAt: candidate.wayback?.publishedAt,
      vehicleCount: detection.vehicleCount,
      roofMask: detection.roofMask != null,
      tileCoverage:
        image.tileCount > 0 ? image.validTileCount / image.tileCount : 1,
      zoom: image.zoom,
      ...(thresholds.length > 1
        ? { thresholdCounts: perThreshold.map((d) => d.vehicleCount) }
        : {}),
    });
  }
  return {
    // `eligible` is non-empty, so a summary always exists.
    ...summarizeVehicleTimeline(counts)!,
    ...(thresholds.length > 1 ? { thresholds, threshold: standard } : {}),
  };
}

/**
 * The detections of a sweep on the lot (`onLot`: boundary filter and roof
 * mask). Neighbouring thresholds mostly keep the same vehicles, so each
 * distinct set is filtered and masked once.
 */
export async function onLotPerThreshold(
  detections: DetectionResult[],
  onLot: (raw: DetectionResult) => Promise<DetectionResult>,
): Promise<DetectionResult[]> {
  const perThreshold: DetectionResult[] = [];
  for (const [i, raw] of detections.entries()) {
    const previous = i > 0 ? detections[i - 1] : undefined;
    perThreshold.push(
      previous && sameBoxes(previous, raw)
        ? perThreshold[i - 1]
        : await onLot(raw),
    );
  }
  return perThreshold;
}

/** Whether two detections of one sweep hold the very same boxes. */
function sameBoxes(a: DetectionResult, b: DetectionResult): boolean {
  const [x, y] = [a.boxes, b.boxes];
  if (!x || !y || x.length !== y.length) return false;
  return x.every((box, i) => box === y[i]);
}

/**
 * An archived image with every tile, where the archive allows: tiles that
 * failed (rate limit, timeout) are asked once more, so one run does not count
 * on a lot with blank patches where the next one sees cars.
 */
async function completeCapture(
  candidate: ImageryCandidate,
  lat: number,
  lon: number,
  radiusM: number,
): Promise<AerialCapture> {
  // With too many tiles missing the capture drops a zoom level (a coarser
  // image of the same lot); asked again, the tiles that did load come from
  // the cache and the rest get a second chance.
  const zoom = Math.min(DETECTION_ZOOM, candidate.zoom);
  const complete = (image: AerialCapture): boolean =>
    image.zoom >= zoom && image.validTileCount >= image.tileCount;
  const image = await aerialImageForContextFrom(candidate, lat, lon, radiusM);
  if (complete(image)) return image;
  const again = await aerialImageForContextFrom(candidate, lat, lon, radiusM);
  const better =
    again.zoom > image.zoom ||
    (again.zoom === image.zoom && again.validTileCount > image.validTileCount);
  return better ? again : image;
}

/**
 * The image an archived version shows at a point, at the finest zoom (up to
 * the detection zoom) that shows the same image as the zoom it is seen at.
 * One version shows different images per zoom: in Dresden the 2026 version
 * still serves the 2020 city aerial at z20, while its 2026 satellite scene
 * ends at z19. Esri files the same scene under different releases per zoom,
 * so images are matched by capture date and resolution (`isSameImage`).
 */
export async function waybackImageAt(
  version: WaybackImage,
  lat: number,
  lon: number,
): Promise<ImageryCandidate | null> {
  const viewZoom = Math.min(
    DETECTION_ZOOM,
    Math.max(0, Math.round(version.zoom ?? DETECTION_ZOOM)),
  );
  // The timeline is cut after a few versions; a version beyond it (picked in
  // the image history) is looked up on its own.
  const imageAt = async (z: number): Promise<ImageryCandidate | null> =>
    waybackCandidateForVersion(
      (await waybackTimeline(lat, lon, z)).candidates,
      version,
    ) ?? (await waybackVersionImage(version, lat, lon, z));
  const seen = await imageAt(viewZoom);
  if (!seen) return null;
  for (let z = DETECTION_ZOOM; z > viewZoom; z--) {
    const finer = await imageAt(z);
    if (finer && isSameImage(finer, seen)) return finer;
  }
  return seen;
}

/**
 * The context capture of one archived Esri version, chosen by the user (the
 * image the map shows with that version pinned), with its provenance: the
 * count says which image it was made on and that it was chosen by hand.
 *
 * Only the version and the zoom it is seen at come from the renderer; the
 * tiles are Esri's Wayback tiles. Where the version list does not reach
 * back to it, the version is counted all the same at the zoom it is seen
 * at, without a capture date.
 */
export async function waybackContextCapture(
  version: WaybackImage,
  lat: number,
  lon: number,
  radiusM: number = CONTEXT_CAPTURE_RADIUS_M,
): Promise<AerialCapture> {
  const candidate: ImageryCandidate = (await waybackImageAt(
    version,
    lat,
    lon,
  )) ?? {
    id: `wayback:${version.release}`,
    kind: "esri-wayback",
    label: `Esri Wayback ${version.publishedAt.slice(0, 10)}`,
    capturedAt: null,
    dateSource: "none",
    resolutionM: null,
    zoom: Math.min(DETECTION_ZOOM, version.zoom ?? DETECTION_ZOOM),
    attribution: WAYBACK_ATTRIBUTION,
    wayback: { release: version.release, publishedAt: version.publishedAt },
  };
  const image = await aerialImageForContextFrom(candidate, lat, lon, radiusM);
  return {
    ...image,
    imagery: {
      mode: "auto",
      chosen: candidate,
      reason: "pinned-version",
      candidates: [candidate],
      toleranceDays: IMAGERY_TOLERANCE_DAYS,
      resolvedAt: new Date().toISOString(),
    },
  };
}
