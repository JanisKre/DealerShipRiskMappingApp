import type {
  BoundaryCandidate,
  BoundaryResult,
  RiskParameters,
} from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { boundaryNeedsReview } from "@shared/boundary-review";
import type { ParcelFeature, ParcelLookup } from "../geodata/alkis.service";
import type { LonLat } from "./boundary-geometry";
import { osmEvidenceBy } from "./osm-evidence.service";
import { siteBuildingsBy } from "../imagery/detection/roof-mask.service";
import { countryProfileAt, noParcelSource } from "../parcels/profiles";
import { vegetationAt, type VegetationMask } from "./vegetation";
import { roofRings } from "../imagery/detection/roof-mask";
import { syntheticFallbackBoundary } from "./synthetic";
import {
  finalizeCascadeResult,
  runCascade,
  type CascadeStage,
} from "./cascade";

export { fetchOverpass } from "./overpass-client";

/**
 * Radius of the marker drawn at a point that is off the site (cascade v11):
 * visible on the map, but no area anyone would take for a lot.
 */
export const OFF_SITE_MARKER_RADIUS_M = 25;

/**
 * A wider image centred this far from the point or farther reads the
 * parcels around its centre as well (`BoundaryRunOptions.parcelCentre`).
 */
const PARCEL_SECOND_CENTRE_M = 50;

function metresBetween(a: LonLat, b: LonLat): number {
  const cosLat = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * 111_320 * cosLat, (a[1] - b[1]) * 111_320);
}

/** A parcel's identity across two lookups of the same service. */
function parcelKey(parcel: ParcelFeature): string {
  const [lon, lat] = parcel.ring[0];
  return `${lon.toFixed(7)},${lat.toFixed(7)},${parcel.ring.length},${Math.round(parcel.areaSqm)}`;
}

/** The parcels of both lookups, each once, the first lookup's first. */
export function mergeParcels(
  first: ParcelFeature[],
  second: ParcelFeature[],
): ParcelFeature[] {
  const seen = new Set(first.map(parcelKey));
  return [...first, ...second.filter((parcel) => !seen.has(parcelKey(parcel)))];
}

/**
 * The outlines without repeats: an alternative that comes to the same area
 * as the result or an earlier one says nothing new, whatever its name.
 */
function distinctOutlines(outlines: BoundaryResult[]): BoundaryResult[] {
  return outlines.filter(
    (outline, index) =>
      !outlines
        .slice(0, index)
        .some((earlier) => Math.abs(earlier.areaSqm - outline.areaSqm) < 1),
  );
}

export interface BoundaryRunOptions {
  /**
   * Epoch ms after which the cascade stops waiting for OpenStreetMap. The
   * analysis passes "now", so only cached OSM is used and the request fills
   * the cache in the background. Without a deadline it waits (benchmark).
   */
  osmDeadline?: number;
  /**
   * Epoch ms after which the boundary stops waiting for official building
   * footprints. They are requested when the analysis starts and are usually
   * cached by now; without a deadline it waits (benchmark, re-detection).
   */
  buildingsDeadline?: number;
  /**
   * Vegetation on the context image the vehicles were detected on
   * (boundary/vegetation.ts): a hedge or a verge on the line between two
   * parcels speaks against one site. Without it borders count as unseen.
   */
  vegetation?: VegetationMask | null;
  /**
   * [west, south, east, north] of the image the vehicles were detected on.
   * Parcels beyond it are "not seen", not "empty"; a site that reaches
   * beyond it is marked `possiblyIncomplete`, and the analysis then takes
   * the wider image.
   */
  imageBounds?: [number, number, number, number] | null;
  /**
   * Further addresses of the same site, confirmed by a user in the boundary
   * editor: parcels carrying one of them and bordering the site join it.
   */
  siteAddresses?: string[];
  /**
   * Vehicles on each archived image of the site's scanned image series
   * (cascade v17, `CascadeInput.archiveScenes`).
   */
  archiveScenes?: LonLat[][];
  /**
   * Centre of a wider image that is not centred on the point (cascade v17):
   * the parcels around it are read as well, so the site can grow to the
   * edge of that image.
   */
  parcelCentre?: LonLat;
  /** The point is only near the site (`CascadeInput.anchorImprecise`). */
  anchorImprecise?: boolean;
  /** Not one image tile loaded: no detection, whatever model is installed. */
  imageryMissing?: boolean;
}

/**
 * Lot boundary for one site: the source cascade (boundary/cascade.ts).
 *
 * `vehicles` are the georeferenced vehicle centres from the context image.
 * They decide how far the site reaches; without them the cascade can only
 * return a cached OSM dealer area, the parcel at the point or the circle.
 *
 * The cadastre and OSM are fetched once, in parallel, and both are cached.
 */
export async function detectBoundary(
  lat: number,
  lon: number,
  name?: string,
  address?: string,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  vehicles: LonLat[] | null = null,
  options: BoundaryRunOptions = {},
): Promise<BoundaryResult> {
  const anchor: LonLat = [lon, lat];
  // The country's parcel sources (parcels/profiles.ts): the first is the
  // cadastre of record, the later ones only fill a gap.
  const profile = countryProfileAt(lat, lon);
  const [cadastre, ...gapFillers] = profile?.parcelProviders ?? [];
  const [osmLookup, parcelLookup, official] = await Promise.all([
    osmEvidenceBy(lat, lon, options.osmDeadline),
    cadastre
      ? cadastre.parcelsNear(lat, lon).catch(() => null)
      : Promise.resolve(noParcelSource()),
    siteBuildingsBy(lat, lon, options.buildingsDeadline ?? Infinity),
  ]);
  let parcels = parcelLookup?.parcels ?? [];
  // The lookup the parcels come from, when it is a gap filler's.
  let gapLookup: ParcelLookup | null = null;
  // A gap is no parcel at the point, not only no parcel at all: near a
  // state border a neighbouring state's service answers with its own
  // parcels across the line (Hessen's at Alzenau, in Bayern), and the
  // point's own source must still be asked. An answer that holds the point
  // wins; else the first one with parcels stays.
  let holdsPoint = parcelLookup?.containsAnchor ?? false;
  for (const provider of gapFillers) {
    if (holdsPoint) break;
    // In Germany: Bayern publishes no parcel vectors; its open parcel map
    // is read back into parcels instead (bavaria-parcels.service.ts).
    const filled = await beforeDeadline(
      provider.parcelsNear(lat, lon),
      options.buildingsDeadline ?? Infinity,
    );
    if (!filled || filled.parcels.length === 0) continue;
    if (filled.containsAnchor || parcels.length === 0) {
      parcels = filled.parcels;
      gapLookup = filled;
      holdsPoint = filled.containsAnchor;
    }
  }
  // A wider image centred on the site, away from the point: the parcels
  // around its centre too, from the same cadastre (cascade v17).
  if (
    cadastre &&
    !gapLookup &&
    options.parcelCentre &&
    parcels.length > 0 &&
    metresBetween(anchor, options.parcelCentre) > PARCEL_SECOND_CENTRE_M
  ) {
    const [centreLon, centreLat] = options.parcelCentre;
    const more = await cadastre
      .parcelsNear(centreLat, centreLon)
      .catch(() => null);
    parcels = mergeParcels(parcels, more?.parcels ?? []);
  }
  // What the trace and the flags report on: the lookup whose parcels are
  // used, not a neighbour's answer that was set aside.
  const usedLookup = gapLookup ?? parcelLookup;
  // Without parcels there are no street parcels to cut the outline back at;
  // a land-use map can supply the traffic areas instead (in Germany:
  // Bayern's).
  const isStreetAt =
    (parcels.length === 0 && profile?.streetAt
      ? await beforeDeadline(
          profile.streetAt(lat, lon),
          options.buildingsDeadline ?? Infinity,
        )
      : null) ?? undefined;
  const vegetation = options.vegetation ?? null;
  const isVegetationAt = vegetation
    ? (point: LonLat): boolean | null => vegetationAt(vegetation, point)
    : undefined;
  // OSM's buildings only where there are no official ones: beside them they
  // moved the outline as soon as they were cached, in part by counting a
  // building twice (cascade v20).
  const buildings =
    official.rings.length > 0 ? official.rings : roofRings(osmLookup.evidence);

  const cascade = runCascade({
    anchor,
    name,
    address,
    ...(options.archiveScenes?.length
      ? { archiveScenes: options.archiveScenes }
      : {}),
    ...(options.siteAddresses?.length
      ? { siteAddresses: options.siteAddresses }
      : {}),
    vehicles,
    osm: osmLookup.evidence,
    parcels,
    parcelsTruncated: usedLookup?.truncated ?? false,
    buildings,
    // Asked for and not answered; a country without such a source is not
    // missing one.
    sourcesMissing:
      profile != null &&
      parcels.length > 0 &&
      ((official.source == null && buildings.length === 0) ||
        usedLookup?.attributesMissing === true),
    ...(options.anchorImprecise ? { anchorImprecise: true } : {}),
    ...(isStreetAt ? { isStreetAt } : {}),
    ...(isVegetationAt ? { vegetationAt: isVegetationAt } : {}),
    ...(options.imageBounds ? { imageBounds: options.imageBounds } : {}),
    parameters,
  });
  const trace = [...cascade.trace];
  let chosen: { result: BoundaryResult; stage: CascadeStage } | null =
    cascade.result && cascade.stage
      ? { result: cascade.result, stage: cascade.stage }
      : null;
  if (!chosen) {
    // A point in a wood or a field gets a small marker: the full circle
    // would only draw a lot into the trees.
    const radiusM = cascade.pointOffSite
      ? Math.min(OFF_SITE_MARKER_RADIUS_M, parameters.syntheticBoundaryRadiusM)
      : parameters.syntheticBoundaryRadiusM;
    trace.push(
      cascade.pointOffSite
        ? `stage 5: ${Math.round(radiusM)} m marker at the point (off the site)`
        : "stage 5: synthetic circle around the point",
    );
    chosen = {
      result: syntheticFallbackBoundary(lat, lon, radiusM),
      stage: 5,
    };
  }
  if (!vehicles) {
    trace.push(
      options.imageryMissing
        ? "aerial image did not load — re-analyse later"
        : "no vehicle detection — re-analyse with a model",
    );
  }
  // A failed cadastre of record matters unless a gap filler supplied the
  // parcel at the point.
  const cadastreFailed =
    parcelLookup?.status === "transientFailure" || parcelLookup === null;
  const cadastreUnavailable = cadastreFailed && !(gapLookup && holdsPoint);
  if (cadastreUnavailable) {
    trace.push("cadastre service unreachable — re-analyse when online");
  } else if (
    usedLookup &&
    !gapLookup &&
    usedLookup.truncated &&
    (usedLookup.completeRadiusM ?? 0) < (cadastre?.searchRadiusM ?? Infinity)
  ) {
    trace.push(
      usedLookup.completeRadiusM
        ? `cadastre complete within ${usedLookup.completeRadiusM} m of the point only`
        : "cadastre answer capped near the point",
    );
  }
  if (usedLookup?.landUseSections === "failed") {
    trace.push(
      "land-use sections unavailable — parcels kept whole, open land not cut off",
    );
  }

  // The two places where OSM still decides: the buildings of a site without
  // official ones, and the dealer area (stage 3) where parcels and vehicles
  // gave no lot. Without its answer the next analysis may draw another
  // outline, so the user is told. A point in a wood has no lot either way.
  const osmMissing =
    osmLookup.status !== "answered" &&
    !cascade.pointOffSite &&
    (official.rings.length === 0 || chosen.stage >= 4);
  if (osmMissing) {
    trace.push(
      "OpenStreetMap had not answered — re-analysing may change the boundary",
    );
  }

  const result = finalizeCascadeResult(
    chosen.result,
    chosen.stage,
    // The parcel with the dealership's address, when the point is not on it.
    cascade.anchor ?? anchor,
    cascade.alternatives,
    trace,
    parameters,
    vehicles,
    {
      parcels,
      lotVehicles: cascade.lotVehicles,
      flags: [
        ...cascade.flags,
        ...(cadastreUnavailable ? (["cadastreUnavailable"] as const) : []),
        ...(osmMissing ? (["osmMissing"] as const) : []),
      ],
      ...(isStreetAt ? { isStreetAt } : {}),
      ...(cascade.imageTooSmall ? { imageTooSmall: true } : {}),
    },
  );
  const reviewRequired = boundaryNeedsReview(result, parameters);
  const synthetic = result.source === "synthetic";
  return {
    ...result,
    candidates: distinctOutlines([result, ...cascade.alternatives])
      .slice(0, 10)
      .map(toBoundaryCandidate),
    reviewRequired,
    evidence: {
      ...(result.evidence ?? {
        source: result.source.toUpperCase(),
        retrievedAt: new Date().toISOString(),
        method: synthetic
          ? "synthetic radius fallback"
          : "geospatial boundary lookup",
        confidence: result.confidence,
        fallbackUsed: synthetic,
        limitations: [],
      }),
      fallbackUsed: synthetic || chosen.stage >= 4,
      limitations: [
        ...(result.evidence?.limitations ?? []),
        ...(reviewRequired
          ? [
              "Automatic boundary candidate; verify coverage before underwriting",
            ]
          : []),
      ],
    },
  };
}

function toBoundaryCandidate(result: BoundaryResult): BoundaryCandidate {
  return {
    source: result.source,
    role: result.role,
    provider: result.provider,
    polygon: result.polygon,
    areaSqm: result.areaSqm,
    confidence: result.confidence,
    quality: result.quality,
    ...(result.label ? { label: result.label } : {}),
    ...(result.evidence ? { evidence: result.evidence } : {}),
  };
}

export {
  SYNTHETIC_BOUNDARY_RADIUS_M,
  syntheticFallbackBoundary,
} from "./synthetic";

/** The value, or null when it has not arrived by `deadline` (epoch ms). */
async function beforeDeadline<T>(
  work: Promise<T | null>,
  deadline: number,
): Promise<T | null> {
  if (!Number.isFinite(deadline)) return work;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}
