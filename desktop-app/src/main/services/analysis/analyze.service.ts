import { archiveVehicles } from "../imagery/stock-series/series.service";
import type { AnalyzedDealership, DealershipInput } from "@shared/types";
import { hailZoneToRiskTier } from "@shared/risk-math";
import { DomainError } from "@shared/domain-errors";
import { lookupHailZone } from "@shared/hail-zones";
import { detectBoundary } from "../boundary/boundary.service";
import { osmEvidenceBy } from "../boundary/osm-evidence.service";
import {
  OSM_WAIT_MS,
  OSM_WAIT_OWN_SERVER_MS,
  osmWaitDeadline,
} from "../boundary/overpass-client";
import {
  attachImageryProvenance,
  detectVehicles,
  detectVehiclesInContext,
  detectVehiclesSweepInContext,
  filterDetectionToBoundary,
  hasNoImagery,
  isUnseenZero,
  isModelAvailable,
} from "../imagery/detection.service";
import {
  applyRoofMask,
  maskRoofDetections,
  OFFICIAL_BUILDINGS_WAIT_MS,
  prefetchRoofFootprints,
  roofFootprintsAt,
} from "../imagery/detection/roof-mask.service";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { outerRings } from "@shared/boundary-geometry-utils";
import { boundaryNeedsReview } from "@shared/boundary-review";
import { imageryAgeYears } from "@shared/imagery-metadata";
import { resolutionYield } from "@shared/imagery-sources";
import {
  GERMANY,
  prefetchParcelSources,
  profileCovers,
} from "../parcels/profiles";
import { vegetationMask } from "../boundary/vegetation";
import { cadastreAddressPoint } from "../search/cadastre-address.service";
import { officialHouseCoordinate } from "../search/house-coordinates.service";
import {
  geocodeCandidates,
  isHouseLevel,
  isSitePoi,
  marksTheSite,
  pickGeocodeHit,
} from "../search/geocoding.service";
import { websiteFromEvidence } from "../search/osmDetails.service";
import { mainScoreDeps } from "./recompute.service";
import { scoreSite } from "@shared/recompute-site";
import {
  aerialImageForContext,
  CONTEXT_CAPTURE_RADIUS_M,
  WIDE_CONTEXT_CAPTURE_RADIUS_M,
  type AerialCapture,
} from "../imagery/tiles.service";
import {
  onLotPerThreshold,
  timelineRadiusM,
  waybackContextCapture,
} from "../imagery/vehicle-timeline.service";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type { WaybackImage } from "@shared/imagery-wayback";
import type {
  BoundaryResult,
  BoundaryReviewFlag,
  CaptureFrame,
  DetectionBox,
  DetectionResult,
  RiskParameters,
  VehicleSweep,
} from "@shared/types";
import type { LonLat } from "../boundary/boundary-geometry";
import { resolveNatCatSource } from "./natcat.service";
import { withNatCatFailure } from "./risk/evidence";
import { cachedHailZoneAt } from "../hail/hail-zone-overlay/overlay.service";
import { isPoBox, withFirstHouseNumber } from "@shared/address-parts";
import { withAbortSignal } from "./job-signal";

/**
 * Extracts a German postal code from an address, for the hail zone table,
 * which is keyed by German postcodes. Only for sites inside Germany's box
 * and addresses that name no other country; the reading rules are the
 * German profile's (parcels/germany.ts).
 */
export function extractPostalCode(
  address: string | undefined,
  lat?: number,
  lon?: number,
): string | null {
  if (!address) return null;
  if (lat != null && lon != null && !profileCovers(GERMANY, lat, lon))
    return null;
  return GERMANY.postalCode(address);
}

// Re-exported for the tests and callers that read the analysis's OSM wait.
export { OSM_WAIT_MS, OSM_WAIT_OWN_SERVER_MS };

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

/** Where an analysis starts, and how far that place can be trusted. */
interface SiteAnchor {
  lat: number;
  lon: number;
  ambiguity?: string;
  source?: string;
  /** Only the street or the town was found, not the house. */
  imprecise?: boolean;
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
 *
 * A hit that marks neither the house number nor the dealership (the middle
 * of a street) is looked up in the cadastre next; when that does not know
 * the address either, the anchor is `imprecise` and the boundary goes to
 * review (cascade v18). A list or range of numbers ("195;197") is asked for
 * by its first number when the full text finds no house.
 */
async function geocodeDealership(
  address: string,
  name?: string,
): Promise<SiteAnchor> {
  if (isPoBox(address)) {
    throw new DomainError(
      "ADDRESS_PO_BOX",
      `Address is a post-office box and names no site: ${address}`,
      { address },
    );
  }
  let byAddress = await geocodeCandidates(address);
  const oneNumber = withFirstHouseNumber(address);
  if (oneNumber && !byAddress.some(isHouseLevel)) {
    const simpler = await geocodeCandidates(oneNumber).catch(() => []);
    byAddress = [...simpler, ...byAddress];
  }
  const byName =
    name && !byAddress.some(isHouseLevel)
      ? await geocodeCandidates(`${name}, ${address}`).catch(() => [])
      : [];
  const pick = pickGeocodeHit([...byAddress, ...byName], { name, address });
  if (!pick)
    throw new DomainError(
      "GEOCODE_NOT_FOUND",
      `Address could not be resolved: ${address}`,
      { address },
    );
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
  if (!marksTheSite(pick.hit, { name, address })) {
    const parcel = await cadastreAddressPoint(address, pick.hit);
    if (parcel) {
      return {
        lat: parcel.lat,
        lon: parcel.lon,
        ambiguity: pick.ambiguity,
        source: `parcel with the address (ALKIS ${parcel.state})`,
      };
    }
    return {
      lat: pick.hit.lat,
      lon: pick.hit.lon,
      ambiguity: pick.ambiguity,
      imprecise: true,
    };
  }
  return { lat: pick.hit.lat, lon: pick.hit.lon, ambiguity: pick.ambiguity };
}

/**
 * Fewest vehicles inside the outline the roof mask must have removed, and
 * their share of all found there, for the count to go to review: a building
 * demolished since the cadastre was drawn, a canopy or a roof car park.
 */
const ROOF_VEHICLES_MIN = 5;
const ROOF_VEHICLES_SHARE = 0.25;

/** Sends a boundary to review when the roof mask took many of its vehicles. */
function withRoofVehicles(
  boundary: BoundaryResult,
  unmasked: DetectionResult,
  masked: DetectionResult,
): BoundaryResult {
  if (!boundary.quality || boundary.source === "synthetic") return boundary;
  const inside = (detection: DetectionResult): number =>
    (vehicleCentres(detection) ?? []).filter((centre) =>
      booleanPointInPolygon(centre, boundary.polygon),
    ).length;
  const found = inside(unmasked);
  const removed = found - inside(masked);
  if (removed < ROOF_VEHICLES_MIN || removed < ROOF_VEHICLES_SHARE * found) {
    return boundary;
  }
  return {
    ...boundary,
    reviewRequired: true,
    quality: {
      ...boundary.quality,
      reviewFlags: [...(boundary.quality.reviewFlags ?? []), "roofVehicles"],
      reasons: [
        ...boundary.quality.reasons,
        `${removed} of ${found} vehicles inside the outline stand on a building footprint and are not counted`,
      ],
    },
  };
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
            // The flag keeps the review alive when parameters change, and
            // gives the reviewer the reason.
            reviewFlags: [
              ...(boundary.quality.reviewFlags ?? []),
              "addressAmbiguous",
            ],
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
  /**
   * Ends the analysis when its batch is cancelled: every request it makes
   * (`fetchWithResilience`) and every detector window stop, and the steps
   * below do not start (job-signal.ts).
   */
  signal?: AbortSignal,
  /**
   * The portfolio the site belongs to: its scanned image series, if any,
   * is read for the boundary (cascade v17, "Archive images").
   */
  sessionId?: string,
): Promise<AnalyzedDealership> {
  return withAbortSignal(signal, () =>
    analyzeSite(input, parameters, signal, sessionId),
  );
}

/**
 * The vehicles on the archived images of a site's scanned series; empty
 * without a portfolio, without a series or when it cannot be read: the
 * archive is optional evidence and never stops an analysis.
 */
function archiveScenesOf(
  sessionId: string | undefined,
  siteId: string,
): LonLat[][] {
  if (!sessionId) return [];
  try {
    return archiveVehicles({ sessionId, siteId });
  } catch (error) {
    console.error(`Archived images of ${siteId} unreadable:`, error);
    return [];
  }
}

async function analyzeSite(
  input: DealershipInput,
  parameters: RiskParameters,
  signal: AbortSignal | undefined,
  sessionId?: string,
): Promise<AnalyzedDealership> {
  const timer = new StepTimer();
  let { lat, lon } = input;
  let anchorAmbiguity: string | undefined;
  let anchorSource: string | undefined;
  let imprecise = input.positionImprecise === true;

  // A position that was only near the address is looked up again: the
  // geocoder or the cadastre may know the house by now.
  const known = lat != null && lon != null;
  if ((!known || imprecise) && input.address) {
    const anchor = await timer.time(
      "geocode",
      geocodeDealership(input.address, input.name).catch((error: unknown) => {
        if (known) return null;
        throw error;
      }),
    );
    if (anchor) {
      lat = anchor.lat;
      lon = anchor.lon;
      anchorAmbiguity = anchor.ambiguity;
      anchorSource = anchor.source;
      imprecise = anchor.imprecise === true;
    }
  }
  if (lat == null || lon == null) {
    throw new DomainError(
      "NO_LOCATION",
      `No location for '${input.name}' (neither coordinates nor address)`,
      { name: input.name },
    );
  }
  const siteLat = lat;
  const siteLon = lon;
  signal?.throwIfAborted();

  // Postal code from the address, else from the cached postcode outlines at
  // the coordinates (sites imported with coordinates only).
  const postalCode = extractPostalCode(input.address, siteLat, siteLon);
  const tableZone = postalCode ? lookupHailZone(postalCode) : null;
  const cachedArea =
    tableZone == null
      ? await cachedHailZoneAt(siteLat, siteLon).catch(() => null)
      : null;
  const hailZone = tableZone ?? cachedArea?.zone ?? null;
  // The key of the hail loss table; the address's own postcode comes first.
  const hailPostalCode = postalCode ?? cachedArea?.postcode;

  const osmDeadline = osmWaitDeadline();
  // Started now so the official footprints are usually in by the time the
  // roof mask runs after imagery and detection; the mask joins this request.
  prefetchRoofFootprints(siteLat, siteLon);
  // Parcel sources that are slow to read (in Germany: Bayern's parcel and
  // land-use maps), started now so they are in by the boundary step.
  prefetchParcelSources(siteLat, siteLon);

  // Detection uses the whole context image, independently of the boundary
  // (P5): the vehicles are what the boundary is built from, so a boundary
  // must never decide which vehicles the model gets to see. Roofs are masked
  // first so a car park on a roof deck cannot pull the lot onto a building.
  // The scanned series shows the old place when the site has moved.
  const archiveScenes =
    input.lat === siteLat && input.lon === siteLon
      ? archiveScenesOf(sessionId, input.id)
      : [];
  const runContext = async (
    radiusM: number,
    centre: LonLat = [siteLon, siteLat],
    /** Capture this one replaces: it must not be on a worse image. */
    replaces?: AerialCapture,
  ): Promise<{
    image: Awaited<ReturnType<typeof aerialImageForContext>>;
    /** The vehicles found, before the roof mask. */
    detected: DetectionResult;
    detection: DetectionResult;
    boundary: BoundaryResult;
    capture: CaptureFrame;
  }> => {
    const image = await timer.time(
      "imagery",
      aerialImageForContext(centre[1], centre[0], undefined, radiusM),
    );
    signal?.throwIfAborted();
    if (replaces && isWorseImage(image, replaces))
      throw new Error("The wider image is worse than the first.");
    const detected = await timer.time(
      "detection",
      detectVehiclesInContext(image, parameters, signal),
    );
    signal?.throwIfAborted();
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
          ...(hasNoImagery(image) ? { imageryMissing: true } : {}),
          // Beyond the image "no vehicles" means "not seen".
          imageBounds: image.bbox,
          // A wider image centred on the site: parcels around its centre too.
          ...(centre[0] !== siteLon || centre[1] !== siteLat
            ? { parcelCentre: centre }
            : {}),
          // The site's scanned image series, when there is one.
          ...(archiveScenes.length > 0 ? { archiveScenes } : {}),
          // Further addresses of the site a user added in the editor.
          ...(input.siteAddresses?.length
            ? { siteAddresses: input.siteAddresses }
            : {}),
          ...(imprecise ? { anchorImprecise: true } : {}),
        },
      ),
    );
    return {
      image,
      detected,
      detection,
      boundary,
      capture: { lat: centre[1], lon: centre[0], radiusM },
    };
  };
  // A site that reaches beyond the image (a parcel of it, or one in doubt at
  // its edge, lies partly outside), or a lot whose vehicles stand at the
  // image edge, may continue: capture once more, wider, and decide again on
  // the vehicles that image shows. Where only a coarser source covers the
  // wider frame, the first image stays: it shows more of the vehicles.
  const siteTask = (async () => {
    const normal = await runContext(CONTEXT_CAPTURE_RADIUS_M);
    if (
      !normal.boundary.quality?.possiblyIncomplete &&
      !lotReachesImageEdge(normal.boundary, normal.detection, normal.image)
    ) {
      return normal;
    }
    // Centred on the site found so far, not on the point: a site whose
    // point lies at one end continues away from it.
    const frame = wideCaptureFrame(normal.boundary, [siteLon, siteLat]);
    const wide = await runContext(
      frame.radiusM,
      frame.centre,
      normal.image,
    ).catch(() => null);
    return wide ?? normal;
  })();
  // Resolved on every analysis, so a changed hail source (or a reset to
  // screening) takes effect and stale API values are never re-used. A failed
  // source falls back to screening, and the risk records that it did.
  const [site, website, natCatSource] = await Promise.all([
    siteTask,
    detectWebsite(siteLat, siteLon, input, osmDeadline),
    timer.time("natcat", resolveNatCatSource(siteLat, siteLon)),
  ]);
  const natCat = natCatSource.natCat;
  const context = site;
  const contextImage = site.image;
  const boundary = withCandidateCounts(
    withImageryFlags(
      withAnchorSource(
        withAnchorAmbiguity(
          withRoofVehicles(site.boundary, site.detected, site.detection),
          anchorAmbiguity,
        ),
        anchorSource,
      ),
      contextImage.imagery?.chosen.capturedAt ?? null,
      parameters,
    ),
    site.detection,
  );

  // The boundary is applied only as a spatial filter, reusing the same
  // detection rather than re-running it.
  const detection: DetectionResult = {
    ...attachImageryProvenance(
      filterDetectionToBoundary(context.detection, boundary) ??
        (await maskRoofDetections(
          await detectVehicles(contextImage, boundary, parameters, signal),
          siteLat,
          siteLon,
          osmDeadline,
        )),
      contextImage.imagery,
      contextImage,
    ),
    capture: site.capture,
  };
  signal?.throwIfAborted();

  // Boundary → count → risk (shared/recompute-site.ts); the site's own
  // vehicle value replaces the portfolio's there.
  const risk = withNatCatFailure(
    await scoreSite(
      {
        ...input,
        lat: siteLat,
        lon: siteLon,
        detection,
        boundary,
        natCat,
        hailZone: hailZone ?? undefined,
        hailPostalCode,
      },
      parameters,
      mainScoreDeps,
    ),
    natCatSource.failure,
  );
  timer.log(input.name);

  const hailRiskTier = hailZone ? hailZoneToRiskTier(hailZone) : undefined;

  return {
    ...input,
    lat: siteLat,
    lon: siteLon,
    // Explicit, also when undefined: the address may be found by now.
    // Two places that match equally well are asked about again, too.
    positionImprecise: imprecise || anchorAmbiguity != null || undefined,
    boundary,
    detection,
    risk,
    // Explicit, also when undefined: overrides a stale `natCat` from `input`.
    natCat,
    hailPostalCode,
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

/**
 * The vehicles each suggestion holds on the image of this analysis, so the
 * reviewer sees what choosing it would change (v19).
 */
export function withCandidateCounts(
  boundary: BoundaryResult,
  detection: DetectionResult,
): BoundaryResult {
  if (!detection.boxes || !boundary.candidates) return boundary;
  return {
    ...boundary,
    candidates: boundary.candidates.map((candidate) => {
      const inside = filterDetectionToBoundary(detection, candidate);
      return inside
        ? { ...candidate, vehicleCount: inside.vehicleCount }
        : candidate;
    }),
  };
}

/**
 * Whether a wider capture shows less of the vehicles than the one it would
 * replace: it has no image, or it had to come from another, coarser source.
 */
export function isWorseImage(
  wide: AerialCapture,
  normal: AerialCapture,
): boolean {
  if (hasNoImagery(wide)) return !hasNoImagery(normal);
  const [before, after] = [normal.imagery?.chosen, wide.imagery?.chosen];
  return (
    before != null &&
    after != null &&
    before.id !== after.id &&
    resolutionYield(after.resolutionM) < resolutionYield(before.resolutionM)
  );
}

/**
 * Centre of the wider capture (cascade v17): the middle of the box around
 * the site so far, its doubtful neighbours and the point. Until v16 it was
 * the point, so a site whose point lay at one end was cut at the far edge.
 * The radius stays `WIDE_CONTEXT_CAPTURE_RADIUS_M`: on the reference lots a
 * frame grown to the site plus a margin covered 1 % more of one lot and
 * cost up to 1.6× the tiles on 10 of 23 wide runs (docs/boundary-model.md,
 * "Cascade v17").
 */
export function wideCaptureFrame(
  boundary: Pick<BoundaryResult, "polygon" | "candidates">,
  point: LonLat,
): { centre: LonLat; radiusM: number } {
  const geometries = [
    boundary.polygon,
    ...(boundary.candidates ?? [])
      .filter((candidate) => candidate.provider === "alkis-site-extended")
      .map((candidate) => candidate.polygon),
  ];
  let [west, south, east, north] = [point[0], point[1], point[0], point[1]];
  for (const geometry of geometries) {
    for (const ring of outerRings(geometry)) {
      for (const [lon, lat] of ring) {
        west = Math.min(west, lon);
        east = Math.max(east, lon);
        south = Math.min(south, lat);
        north = Math.max(north, lat);
      }
    }
  }
  return {
    centre: [(west + east) / 2, (south + north) / 2],
    radiusM: WIDE_CONTEXT_CAPTURE_RADIUS_M,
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

/** How far the outline reaches beyond a frame, in metres (0: inside it). */
function overflowM(
  boundary: BoundaryResult | undefined,
  frame: CaptureFrame,
): number {
  if (!boundary?.polygon) return 0;
  const cosLat = Math.cos((frame.lat * Math.PI) / 180);
  let reach = 0;
  for (const ring of outerRings(boundary.polygon)) {
    for (const [lon, lat] of ring) {
      reach = Math.max(
        reach,
        Math.abs(lat - frame.lat) * 111_320,
        Math.abs(lon - frame.lon) * 111_320 * cosLat,
      );
    }
  }
  return Math.max(0, reach - frame.radiusM);
}

/**
 * The capture a recount is made on: the one of the stored count, so the
 * same outline gives the same number. The analysis centres its wide capture
 * on the site, not on the point (`wideCaptureFrame`); a recount around the
 * point cut the detector's windows elsewhere and gave 594 vehicles where
 * the analysis had 590. A capture around the point is taken when there is
 * no stored one, or when it holds more of the (redrawn) outline.
 */
export function recountFrame(
  lat: number,
  lon: number,
  boundary: BoundaryResult | undefined,
  stored: CaptureFrame | undefined,
): CaptureFrame {
  const around = { lat, lon, radiusM: timelineRadiusM(lat, lon, boundary) };
  return stored && overflowM(boundary, stored) <= overflowM(boundary, around)
    ? stored
    : around;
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
 *
 * `capture` is the frame of the stored count (`recountFrame`).
 */
export async function recountVehicles(
  lat: number,
  lon: number,
  boundary?: BoundaryResult,
  parameters?: RiskParameters,
  wayback?: WaybackImage,
  capture?: CaptureFrame,
): Promise<DetectionResult> {
  if (wayback && !isModelAvailable()) {
    throw new DomainError(
      "DETECTOR_MISSING",
      "A vehicle detection model is required to count on a chosen image.",
    );
  }
  const osmDeadline = osmWaitDeadline();
  prefetchRoofFootprints(lat, lon);
  const frame = recountFrame(lat, lon, boundary, capture);
  const image = wayback
    ? await waybackContextCapture(wayback, frame.lat, frame.lon, frame.radiusM)
    : await aerialImageForContext(
        frame.lat,
        frame.lon,
        undefined,
        frame.radiusM,
      );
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
  return {
    ...attachImageryProvenance(counted, image.imagery, image),
    capture: frame,
  };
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
  capture?: CaptureFrame,
): Promise<VehicleSweep> {
  if (!isModelAvailable()) {
    throw new DomainError(
      "DETECTOR_MISSING",
      "A vehicle detection model is required to compare thresholds.",
    );
  }
  const osmDeadline = osmWaitDeadline();
  prefetchRoofFootprints(lat, lon);
  const frame = recountFrame(lat, lon, boundary, capture);
  const image = wayback
    ? await waybackContextCapture(wayback, frame.lat, frame.lon, frame.radiusM)
    : await aerialImageForContext(
        frame.lat,
        frame.lon,
        undefined,
        frame.radiusM,
      );
  // A preview of zeros would read as "no vehicles" where nothing was seen.
  if (image.validTileCount === 0)
    throw new Error("No aerial image is available for this location.");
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
      if (!clipped)
        throw new DomainError(
          "NO_VEHICLE_POSITIONS",
          "The detection has no vehicle positions.",
        );
      return clipped;
    },
  );
  if (
    perThreshold.every((d) => isUnseenZero(d.vehicleCount, image)) &&
    perThreshold.length > 0
  )
    throw new Error("No aerial image is available for this location.");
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
