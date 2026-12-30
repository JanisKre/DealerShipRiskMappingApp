import { METRES_PER_DEGREE } from "@shared/geo";
import { DETECTION_ZOOM } from "@shared/constants";
import {
  IMAGERY_TOLERANCE_DAYS,
  type ImageryCandidate,
} from "@shared/imagery-sources";
import {
  isSameImage,
  WAYBACK_ATTRIBUTION,
  waybackCandidateForVersion,
  type WaybackImage,
} from "@shared/imagery-wayback";
import type { BoundaryResult, DetectionResult } from "@shared/types";
import {
  type AerialCapture,
  aerialImageForContextFrom,
  CONTEXT_CAPTURE_RADIUS_M,
  WIDE_CONTEXT_CAPTURE_RADIUS_M,
} from "./tiles.service";
import { waybackTimeline, waybackVersionImage } from "./wayback.service";

/**
 * Capturing archived Esri images (Wayback) of a lot the way the analysis
 * captures the current one: a fixed context capture around the site point.
 * The image series (stock-series/) counts on these captures.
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
          Math.abs(y - lat) * METRES_PER_DEGREE,
          Math.abs(x - lon) * METRES_PER_DEGREE * cosLat,
        ),
      ),
    ),
  );
  return reach > CONTEXT_CAPTURE_RADIUS_M * 0.9
    ? WIDE_CONTEXT_CAPTURE_RADIUS_M
    : CONTEXT_CAPTURE_RADIUS_M;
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
export async function completeCapture(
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
  // An outage at the second try leaves an empty capture at the full zoom.
  if (again.validTileCount === 0) return image;
  const better =
    image.validTileCount === 0 ||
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
  // A capture that stepped down a zoom level names the zoom it used.
  const stepped = image.requestedZoom != null;
  return {
    ...image,
    imagery: {
      mode: "auto",
      chosen: stepped ? { ...candidate, zoom: image.zoom } : candidate,
      ...(stepped ? { requestedZoom: image.requestedZoom } : {}),
      ...(image.coverage != null
        ? { coverage: Math.round(image.coverage * 1000) / 1000 }
        : {}),
      reason: "pinned-version",
      candidates: [candidate],
      toleranceDays: IMAGERY_TOLERANCE_DAYS,
      resolvedAt: new Date().toISOString(),
    },
  };
}
