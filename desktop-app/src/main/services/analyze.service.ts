import type { AnalyzedDealership, DealershipInput } from "@shared/types";
import { hailZoneToRiskTier } from "@shared/risk-math";
import { lookupHailZone } from "@shared/hail-zones";
import { detectBoundary } from "./boundary.service";
import { osmEvidenceBy } from "./boundary/osm-evidence.service";
import { hasCustomOverpass } from "./boundary/overpass-client";
import {
  attachImageryProvenance,
  detectVehicles,
  detectVehiclesInContext,
  detectVehiclesSweepInContext,
  filterDetectionToBoundary,
  isModelAvailable,
} from "./detection.service";
import {
  applyRoofMask,
  maskRoofDetections,
  OFFICIAL_BUILDINGS_WAIT_MS,
  prefetchRoofFootprints,
  roofFootprintsAt,
} from "./detection/roof-mask.service";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { boundaryNeedsReview } from "@shared/boundary-review";
import { imageryAgeYears } from "@shared/imagery-metadata";
import { bavariaStreetMask } from "./bavaria-landuse.service";
import { bavariaParcelsNear } from "./bavaria-parcels.service";
import { vegetationMask } from "./boundary/vegetation";
import { officialHouseCoordinate } from "./house-coordinates.service";
import {
  geocodeCandidates,
  isHouseLevel,
  isSitePoi,
  pickGeocodeHit,
} from "./geocoding.service";
import { websiteFromEvidence } from "./osmDetails.service";
import { scoreRisk } from "./risk.service";
import {
  aerialImageForContext,
  CONTEXT_CAPTURE_RADIUS_M,
  WIDE_CONTEXT_CAPTURE_RADIUS_M,
} from "./tiles.service";
import {
  onLotPerThreshold,
  timelineRadiusM,
  waybackContextCapture,
} from "./vehicle-timeline.service";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type { WaybackImage } from "@shared/imagery-wayback";
import type {
  BoundaryResult,
  BoundaryReviewFlag,
  DetectionBox,
  DetectionResult,
  RiskParameters,
  VehicleSweep,
} from "@shared/types";
import type { LonLat } from "./boundary-geometry";
import { resolveNatCat } from "./natcat.service";
import { cachedHailZoneAt } from "./hail-zone-overlay/overlay.service";
import { isPoBox } from "@shared/address-parts";

/** Rough bounding box of Germany (incl. a margin for border sites). */
const GERMANY_BBOX = { south: 47.2, north: 55.1, west: 5.8, east: 15.1 };

/**
 * Country names and codes that mark an address as not German. A five-digit
 * number in a French, Italian, Spanish or US address is a postcode of that
 * country and must not be looked up in the German hail zone table.
 */
const FOREIGN_COUNTRY =
  /\b(?:france|frankreich|italia|italien|italy|espa[ñn]a|spanien|spain|usa|united states|vereinigte staaten|finland|finnland|suomi|estonia|estland|croatia|kroatien|hrvatska|serbia|serbien|mexico|mexiko|turkey|türkei|türkiye|ukraine|ukraina|polska|polen|poland|czech|tschechien|česko|slovakia|slowakei|greece|griechenland|morocco|marokko|algeria|algerien|malaysia|indonesia|indonesien|thailand)\b/i;

/**
 * Extracts a German postal code from an address. Only for sites inside
 * Germany and addresses that name no other country; a five-digit number
 * followed by a place name ("80331 München") wins over one inside the
 * street; of several, the last one (the postcode follows the street).
 */
export function extractPostalCode(
  address: string | undefined,
  lat?: number,
  lon?: number,
): string | null {
  if (!address) return null;
  if (
    lat != null &&
    lon != null &&
    (lat < GERMANY_BBOX.south ||
      lat > GERMANY_BBOX.north ||
      lon < GERMANY_BBOX.west ||
      lon > GERMANY_BBOX.east)
  )
    return null;
  if (FOREIGN_COUNTRY.test(address)) return null;
  // The postcode follows the street in German addresses: take the last
  // five-digit number that is followed by a place name.
  const beforePlace = [
    ...address.matchAll(/(?:^|[\s,]|D-)(\d{5})\s+\p{L}/gu),
  ].at(-1);
  if (beforePlace) return beforePlace[1];
  const any = address.match(/\b(\d{5})\b/);
  return any ? any[1] : null;
}

/**
 * How long one analysis waits for OpenStreetMap. With only the public
 * Overpass servers: not at all — they are mostly at capacity, and the
 * boundary does not depend on OSM; cached OSM is used and the request fills
 * the cache in the background. With an own server (settings), which answers
 * in well under a second, the analysis waits briefly so roof mask, website
 * and the cached-OSM stage get fresh data.
 */
export const OSM_WAIT_MS = 0;
export const OSM_WAIT_OWN_SERVER_MS = 3_000;

/** Step durations of one analysis, logged so slow sites can be diagnosed. */
class StepTimer {
  private readonly started = Date.now();
  private readonly steps: string[] = [];

  async time<T>(label: string, work: Promise<T>): Promise<T> {
    const start = Date.now();
    try {
      return await work;
    } finally {
      this.steps.push(`${label} ${Date.now() - start} ms`);
    }
  }

  log(name: string): void {
    console.info(
      `Analysis '${name}': ${Date.now() - this.started} ms (${this.steps.join(", ")})`,
    );
  }
}

/**
 * Website for a location without one, from the OSM evidence the boundary
 * already waits for. Best effort: no OSM answer means no website.
 */
async function detectWebsite(
  lat: number,
  lon: number,
  input: DealershipInput,
  osmDeadline: number,
): Promise<string | undefined> {
  if (input.website) return undefined;
  const { evidence } = await osmEvidenceBy(lat, lon, osmDeadline);
  return evidence
    ? websiteFromEvidence(evidence, lat, lon, input.name, input.address)
    : undefined;
}

/**
 * Anchor for a record that has only an address. The name query often finds
 * the dealership POI where the address query only finds the street; both are
 * scored together (`pickGeocodeHit`), address hits first so ties keep the old
 * behaviour. The name query is best effort and only sent when the address
 * found no building or house number: it halves the Nominatim requests of an
 * import and keeps the dealership's name to itself where it is not needed.
 *
 * Where the state publishes house coordinates, an exact match of street,
 * number and postcode near the pick replaces it: Nominatim often lands on
 * the street or interpolates the number. The dealership's own POI is kept,
 * since it marks the lot rather than the address building.
 */
async function geocodeDealership(
  address: string,
  name?: string,
): Promise<{ lat: number; lon: number; ambiguity?: string; source?: string }> {
  if (isPoBox(address)) {
    throw new Error(
      `Address is a post-office box and names no site: ${address}`,
    );
  }
  const byAddress = await geocodeCandidates(address);
  const byName =
    name && !byAddress.some(isHouseLevel)
      ? await geocodeCandidates(`${name}, ${address}`).catch(() => [])
      : [];
  const pick = pickGeocodeHit([...byAddress, ...byName], { name, address });
  if (!pick) throw new Error(`Address could not be resolved: ${address}`);
  if (!isSitePoi(pick.hit, name)) {
    const official = await officialHouseCoordinate(address, pick.hit);
    if (official) {
      return {
        lat: official.lat,
        lon: official.lon,
        ambiguity: pick.ambiguity,
        source: `official house coordinate (ALKIS ${official.state})`,
      };
    }
  }
  return { lat: pick.hit.lat, lon: pick.hit.lon, ambiguity: pick.ambiguity };
}

/** Notes on the boundary's provenance where the anchor came from. */
function withAnchorSource(
  boundary: BoundaryResult,
  source: string | undefined,
): BoundaryResult {
  if (!source || !boundary.evidence) return boundary;
  return {
    ...boundary,
    evidence: {
      ...boundary.evidence,
      method: `${boundary.evidence.method}; anchor: ${source}`,
    },
  };
}

/** Records an ambiguous anchor on the boundary and sends it to review. */
function withAnchorAmbiguity(
  boundary: BoundaryResult,
  ambiguity: string | undefined,
): BoundaryResult {
  if (!ambiguity) return boundary;
  return {
    ...boundary,
    reviewRequired: true,
    ...(boundary.quality
      ? {
          quality: {
            ...boundary.quality,
            reasons: [...boundary.quality.reasons, ambiguity],
          },
        }
      : {}),
  };
}

/**
 * Core workflow for one record:
 *   (geocoding if needed) → aerial image → vehicle detection → boundary
 *   (the vehicles decide how far the lot reaches) → vehicles clipped to the
 *   boundary → risk. Website and NatCat run alongside.
 *
 * OSM is used only when cached (`OSM_WAIT_MS`), so a slow Overpass never
 * delays an analysis.
 */
export async function analyzeDealership(
  input: DealershipInput,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): Promise<AnalyzedDealership> {
  const timer = new StepTimer();
  let { lat, lon } = input;
  let anchorAmbiguity: string | undefined;
  let anchorSource: string | undefined;

  if ((lat == null || lon == null) && input.address) {
    const anchor = await timer.time(
      "geocode",
      geocodeDealership(input.address, input.name),
    );
    lat = anchor.lat;
    lon = anchor.lon;
    anchorAmbiguity = anchor.ambiguity;
    anchorSource = anchor.source;
  }
  if (lat == null || lon == null) {
    throw new Error(
      `No location for '${input.name}' (neither coordinates nor address)`,
    );
  }
  const siteLat = lat;
  const siteLon = lon;

  // Postal code from the address, else from the cached postcode outlines at
  // the coordinates (sites imported with coordinates only).
  const postalCode = extractPostalCode(input.address, siteLat, siteLon);
  const hailZone =
    (postalCode ? lookupHailZone(postalCode) : null) ??
    (await cachedHailZoneAt(siteLat, siteLon).catch(() => null))?.zone ??
    null;

  const osmDeadline =
    Date.now() + (hasCustomOverpass() ? OSM_WAIT_OWN_SERVER_MS : OSM_WAIT_MS);
  // Started now so the official footprints are usually in by the time the
  // roof mask runs after imagery and detection; the mask joins this request.
  prefetchRoofFootprints(siteLat, siteLon);
  // Bayern only: traffic areas for the outline, which has no street parcels
  // there. A no-op elsewhere; started now so it is in by the boundary step.
  void bavariaStreetMask(siteLat, siteLon);
  void bavariaParcelsNear(siteLat, siteLon);

  // Detection uses the whole context image, independently of the boundary
  // (P5): the vehicles are what the boundary is built from, so a boundary
  // must never decide which vehicles the model gets to see. Roofs are masked
  // first so a car park on a roof deck cannot pull the lot onto a building.
  const runContext = async (
    radiusM: number,
  ): Promise<{
    image: Awaited<ReturnType<typeof aerialImageForContext>>;
    detection: DetectionResult;
    boundary: BoundaryResult;
  }> => {
    const image = await timer.time(
      "imagery",
      aerialImageForContext(siteLat, siteLon, undefined, radiusM),
    );
    const detected = await timer.time(
      "detection",
      detectVehiclesInContext(image, parameters),
    );
    // The footprints were requested when the analysis started; give a slow
    // state service a bounded moment instead of silently skipping it.
    const buildingsDeadline = Date.now() + OFFICIAL_BUILDINGS_WAIT_MS;
    const detection = await timer.time(
      "roof mask",
      maskRoofDetections(
        detected,
        siteLat,
        siteLon,
        osmDeadline,
        buildingsDeadline,
      ),
    );
    const boundary = await timer.time(
      "boundary",
      detectBoundary(
        siteLat,
        siteLon,
        input.name,
        input.address,
        parameters,
        vehicleCentres(detection),
        {
          osmDeadline,
          buildingsDeadline,
          // Grass and trees on the image the vehicles were detected on.
          vegetation: vegetationMask(image),
          // Beyond the image "no vehicles" means "not seen".
          imageBounds: image.bbox,
        },
      ),
    );
    return { image, detection, boundary };
  };
  // A site that reaches beyond the image (a parcel of it, or one in doubt at
  // its edge, lies partly outside), or a lot whose vehicles stand at the
  // image edge, may continue: capture once more, wider, and decide again on
  // the vehicles that image shows.
  const siteTask = (async () => {
    const normal = await runContext(CONTEXT_CAPTURE_RADIUS_M);
    if (
      !normal.boundary.quality?.possiblyIncomplete &&
      !lotReachesImageEdge(normal.boundary, normal.detection, normal.image)
    ) {
      return normal;
    }
    const wide = await runContext(WIDE_CONTEXT_CAPTURE_RADIUS_M).catch(
      () => null,
    );
    return wide ?? normal;
  })();
  // Resolved on every analysis, so a changed hail source (or a reset to
  // screening) takes effect and stale API values are never re-used. A failed
  // source falls back to screening.
  const [site, website, natCat] = await Promise.all([
    siteTask,
    detectWebsite(siteLat, siteLon, input, osmDeadline),
    timer.time("natcat", resolveNatCat(siteLat, siteLon)),
  ]);
  const context = site;
  const contextImage = site.image;
  const boundary = withImageryFlags(
    withAnchorSource(
      withAnchorAmbiguity(site.boundary, anchorAmbiguity),
      anchorSource,
    ),
    contextImage.imagery?.chosen.capturedAt ?? null,
    parameters,
  );

  // The boundary is applied only as a spatial filter, reusing the same
  // detection rather than re-running it.
  const detection = attachImageryProvenance(
    filterDetectionToBoundary(context.detection, boundary) ??
      (await maskRoofDetections(
        await detectVehicles(contextImage, boundary, parameters),
        siteLat,
        siteLon,
        osmDeadline,
      )),
    contextImage.imagery,
  );

  const risk = await scoreRisk(
    siteLat,
    siteLon,
    input.assetValue,
    detection,
    boundary,
    hailZone ?? undefined,
    parameters,
    natCat,
  );
  timer.log(input.name);

  const hailRiskTier = hailZone ? hailZoneToRiskTier(hailZone) : undefined;

  return {
    ...input,
    lat: siteLat,
    lon: siteLon,
    boundary,
    detection,
    risk,
    // Explicit, also when undefined: overrides a stale `natCat` from `input`.
    natCat,
    ...(website ? { website, websiteSource: "osm" as const } : {}),
    ...(hailZone != null ? { hailZone, hailRiskTier } : {}),
  };
}

/** Months whose imagery is flagged: long shadows hide parked vehicles. */
const WINTER_MONTHS = new Set([11, 12, 1, 2]);

/**
 * Imagery at least this old sends the boundary to review: a site may have
 * been built, extended or vacated since. Official orthophotos are flown
 * every two to three years, so four years means a fallback image (the
 * November audit found Esri 2020 imagery in Sachsen-Anhalt). The detail
 * view's softer age note starts at `IMAGERY_STALE_AFTER_YEARS`.
 */
export const STALE_IMAGERY_REVIEW_YEARS = 4;

/** Sends a boundary built on winter or stale imagery to review, with the reason. */
function withImageryFlags(
  boundary: BoundaryResult,
  capturedAt: string | null,
  parameters: RiskParameters,
  now: Date = new Date(),
): BoundaryResult {
  if (!capturedAt || !boundary.quality || boundary.source === "synthetic") {
    return boundary;
  }
  const added: Array<{ flag: BoundaryReviewFlag; reason: string }> = [];
  if (WINTER_MONTHS.has(Number(capturedAt.slice(5, 7)))) {
    added.push({
      flag: "winterImagery",
      reason: `imagery taken in winter (${capturedAt}); vehicles in shadow may be missing`,
    });
  }
  const age = imageryAgeYears(capturedAt, now);
  if (age >= STALE_IMAGERY_REVIEW_YEARS) {
    added.push({
      flag: "staleImagery",
      reason: `imagery is ${age} years old (${capturedAt}); the site may have changed`,
    });
  }
  const flags = boundary.quality.reviewFlags ?? [];
  const fresh = added.filter(({ flag }) => !flags.includes(flag));
  if (fresh.length === 0) return boundary;
  const next: BoundaryResult = {
    ...boundary,
    quality: {
      ...boundary.quality,
      reviewFlags: [...flags, ...fresh.map(({ flag }) => flag)],
      reasons: [
        ...boundary.quality.reasons,
        ...fresh.map(({ reason }) => reason),
      ],
    },
  };
  return {
    ...next,
    reviewRequired:
      boundary.reviewRequired === true || boundaryNeedsReview(next, parameters),
  };
}

/** Distance from the image edge within which lot vehicles count as touching it. */
const IMAGE_EDGE_MARGIN_M = 15;
/** Lot vehicles that must touch the edge before a wider capture is taken. */
const IMAGE_EDGE_MIN_VEHICLES = 3;

/**
 * True when at least `IMAGE_EDGE_MIN_VEHICLES` vehicles inside a lot from
 * stage 1 or 2 stand within `IMAGE_EDGE_MARGIN_M` of the image edge: the lot
 * probably continues outside the picture the boundary was built from.
 */
export function lotReachesImageEdge(
  boundary: BoundaryResult,
  detection: DetectionResult,
  image: { bbox: [number, number, number, number] },
): boolean {
  const stage = boundary.quality?.cascadeStage;
  if ((stage !== 1 && stage !== 2) || !image.bbox) return false;
  const [west, south, east, north] = image.bbox;
  const midLat = (south + north) / 2;
  const marginLat = IMAGE_EDGE_MARGIN_M / 111_320;
  const marginLon =
    IMAGE_EDGE_MARGIN_M / (111_320 * Math.cos((midLat * Math.PI) / 180));
  let touching = 0;
  for (const [lon, lat] of vehicleCentres(detection) ?? []) {
    const nearEdge =
      lon - west < marginLon ||
      east - lon < marginLon ||
      lat - south < marginLat ||
      north - lat < marginLat;
    if (!nearEdge) continue;
    if (booleanPointInPolygon([lon, lat], boundary.polygon)) touching += 1;
    if (touching >= IMAGE_EDGE_MIN_VEHICLES) return true;
  }
  return false;
}

/**
 * Georeferenced vehicle centres for the boundary. Null when the detector
 * produced no boxes (no model, no image) — the area-based fallback estimate
 * says nothing about where the vehicles stand.
 */
function vehicleCentres(detection: DetectionResult): LonLat[] | null {
  if (!detection.boxes) return null;
  return detection.boxes.flatMap((box) =>
    box.lon == null || box.lat == null ? [] : [[box.lon, box.lat] as LonLat],
  );
}

/**
 * Counts the vehicles inside a boundary the way the analysis does: one
 * detection on the context image around the site, roofs masked, then the
 * boundary as a spatial filter. Used when a boundary is saved or replaced.
 *
 * A count on a capture of the boundary's own bounding box (another tiling
 * of the same image) differed from the analysed one for the very same
 * outline; and like the analysis it never waits for public Overpass, which
 * made every save take a minute when the servers did not answer.
 *
 * With `wayback`, the count is made on that archived Esri version (the
 * image the user picked on the map) instead of the automatic choice; this
 * needs the detection model, since the area estimate cannot tell images
 * apart.
 */
export async function recountVehicles(
  lat: number,
  lon: number,
  boundary?: BoundaryResult,
  parameters?: RiskParameters,
  wayback?: WaybackImage,
): Promise<DetectionResult> {
  if (wayback && !isModelAvailable()) {
    throw new Error(
      "A vehicle detection model is required to count on a chosen image.",
    );
  }
  const osmDeadline =
    Date.now() + (hasCustomOverpass() ? OSM_WAIT_OWN_SERVER_MS : OSM_WAIT_MS);
  prefetchRoofFootprints(lat, lon);
  const radiusM = timelineRadiusM(lat, lon, boundary);
  const image = wayback
    ? await waybackContextCapture(wayback, lat, lon, radiusM)
    : await aerialImageForContext(lat, lon, undefined, radiusM);
  const detected = await detectVehiclesInContext(image, parameters);
  const masked = await maskRoofDetections(
    detected,
    lat,
    lon,
    osmDeadline,
    Date.now() + OFFICIAL_BUILDINGS_WAIT_MS,
  );
  const counted = boundary
    ? (filterDetectionToBoundary(masked, boundary) ??
      (await maskRoofDetections(
        await detectVehicles(image, boundary, parameters),
        lat,
        lon,
        osmDeadline,
      )))
    : masked;
  return attachImageryProvenance(counted, image.imagery);
}

/**
 * The vehicles of an image at every sweep threshold, for the map's
 * threshold preview: the image and the steps of `recountVehicles` (the same
 * capture, roof mask, then the boundary), from one detector run. At the
 * analysis's own threshold the count equals what `recountVehicles` stores
 * for that image. Nothing is stored; the renderer draws the boxes kept at
 * the threshold its slider shows.
 */
export async function sweepVehiclesOnImage(
  lat: number,
  lon: number,
  boundary?: BoundaryResult,
  parameters?: RiskParameters,
  wayback?: WaybackImage,
): Promise<VehicleSweep> {
  if (!isModelAvailable()) {
    throw new Error(
      "A vehicle detection model is required to compare thresholds.",
    );
  }
  const osmDeadline =
    Date.now() + (hasCustomOverpass() ? OSM_WAIT_OWN_SERVER_MS : OSM_WAIT_MS);
  prefetchRoofFootprints(lat, lon);
  const radiusM = timelineRadiusM(lat, lon, boundary);
  const image = wayback
    ? await waybackContextCapture(wayback, lat, lon, radiusM)
    : await aerialImageForContext(lat, lon, undefined, radiusM);
  const sweep = await detectVehiclesSweepInContext(image, parameters);
  const footprints = await roofFootprintsAt(
    lat,
    lon,
    osmDeadline,
    Date.now() + OFFICIAL_BUILDINGS_WAIT_MS,
  );
  const perThreshold = await onLotPerThreshold(
    sweep.detections,
    async (raw) => {
      const masked = applyRoofMask(raw, footprints);
      if (!boundary) return masked;
      const clipped = filterDetectionToBoundary(masked, boundary);
      if (!clipped) throw new Error("The detection has no vehicle positions.");
      return clipped;
    },
  );
  // Box objects are shared between the thresholds' detections, so a box is
  // one entry with the bit of every threshold it is counted at.
  const kept = new Map<DetectionBox, number[]>();
  const words = Math.ceil(sweep.thresholds.length / 32);
  perThreshold.forEach((detection, index) => {
    for (const box of detection.boxes ?? []) {
      const mask = kept.get(box) ?? new Array<number>(words).fill(0);
      mask[index >> 5] = (mask[index >> 5] | (1 << (index & 31))) >>> 0;
      kept.set(box, mask);
    }
  });
  return {
    thresholds: sweep.thresholds,
    threshold: sweep.standard,
    boxes: [...kept].map(([box, mask]) => ({ ...box, kept: mask })),
    counts: perThreshold.map((d) => d.vehicleCount),
    ...(image.imagery ? { imagery: image.imagery } : {}),
  };
}
