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
  detectVehiclesInContext,
  filterDetectionToBoundary,
  isModelAvailable,
} from "./detection.service";
import { maskRoofDetections } from "./detection/roof-mask.service";
import {
  type AerialCapture,
  aerialImageForContextFrom,
  CONTEXT_CAPTURE_RADIUS_M,
  WIDE_CONTEXT_CAPTURE_RADIUS_M,
} from "./tiles.service";
import { waybackTimeline } from "./wayback.service";

/**
 * Counts the vehicles on a lot on several archived Esri images (Wayback),
 * newest first. Only images sharp enough for the detector compete
 * (DETECTION_MAX_RESOLUTION_M, like the automatic selection). Each image is
 * captured and clipped exactly like the analysis does it (analyze.service:
 * fixed context capture around the point, then the boundary as a filter),
 * so the counts are comparable with the stored one. Runs are sequential:
 * each is a full CPU inference in the ONNX worker.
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
      "A vehicle detection model is required to compare image dates.",
    );
  }
  const timeline = await waybackTimeline(lat, lon, DETECTION_ZOOM);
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
      `No archived image of this location is sharp enough (≤ ${DETECTION_MAX_RESOLUTION_M} m) to count vehicles.`,
    );
  }

  // The same capture size the analysis used: a large lot that needed the
  // wide capture was cut off at 125 m on every archived image before.
  const radiusM = timelineRadiusM(lat, lon, boundary);
  const counts: VehicleTimelineCount[] = [];
  for (const candidate of eligible) {
    const image = await aerialImageForContextFrom(candidate, lat, lon, radiusM);
    const raw = await detectVehiclesInContext(image, parameters);
    const detection = await maskRoofDetections(
      boundary
        ? (filterDetectionToBoundary(raw, boundary) ??
            (await detectVehicles(image, boundary, parameters)))
        : raw,
      lat,
      lon,
    );
    counts.push({
      candidateId: candidate.id,
      capturedAt: candidate.capturedAt,
      resolutionM: candidate.resolutionM,
      publishedAt: candidate.wayback?.publishedAt,
      vehicleCount: detection.vehicleCount,
    });
  }
  // `eligible` is non-empty, so a summary always exists.
  return summarizeVehicleTimeline(counts)!;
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
  const seen = waybackCandidateForVersion(
    (await waybackTimeline(lat, lon, viewZoom)).candidates,
    version,
  );
  if (!seen) return null;
  for (let z = DETECTION_ZOOM; z > viewZoom; z--) {
    const finer = waybackCandidateForVersion(
      (await waybackTimeline(lat, lon, z)).candidates,
      version,
    );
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
