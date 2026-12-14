import type {
  BoundaryCandidate,
  BoundaryResult,
  RiskParameters,
} from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { boundaryNeedsReview } from "@shared/boundary-review";
import type { LonLat } from "./boundary-geometry";
import { osmEvidenceBy } from "./boundary/osm-evidence.service";
import { officialBuildingsBy } from "./detection/roof-mask.service";
import { countryProfileAt, noParcelSource } from "./parcels/profiles";
import { vegetationAt, type VegetationMask } from "./boundary/vegetation";
import { roofRings } from "./detection/roof-mask";
import { syntheticFallbackBoundary } from "./boundary/synthetic";
import {
  finalizeCascadeResult,
  runCascade,
  type CascadeStage,
} from "./boundary/cascade";

export { fetchOverpass } from "./boundary/overpass-client";

/**
 * Radius of the marker drawn at a point that is off the site (cascade v11):
 * visible on the map, but no area anyone would take for a lot.
 */
export const OFF_SITE_MARKER_RADIUS_M = 25;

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
    officialBuildingsBy(lat, lon, options.buildingsDeadline ?? Infinity),
  ]);
  let parcels = parcelLookup?.parcels ?? [];
  for (const provider of gapFillers) {
    if (parcels.length > 0) break;
    // In Germany: Bayern publishes no parcel vectors; its open parcel map
    // is read back into parcels instead (bavaria-parcels.service.ts).
    parcels =
      (
        await beforeDeadline(
          provider.parcelsNear(lat, lon),
          options.buildingsDeadline ?? Infinity,
        )
      )?.parcels ?? [];
  }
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
  // Footprints from both sources; a building mapped twice only weighs once
  // where it matters (containment), and twice in the unbuilt area, which is
  // floored at a share of the parcel anyway.
  const buildings = [
    ...official.buildings.map((building) => building.ring),
    ...roofRings(osmLookup.evidence),
  ];

  const cascade = runCascade({
    anchor,
    name,
    address,
    vehicles,
    osm: osmLookup.evidence,
    parcels,
    parcelsTruncated: parcelLookup?.truncated ?? false,
    buildings,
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
  if (!vehicles) trace.push("no vehicle detection — re-analyse with a model");
  if (parcelLookup?.status === "transientFailure" || parcelLookup === null) {
    trace.push("cadastre service unreachable — re-analyse when online");
  } else if (
    parcelLookup.truncated &&
    (parcelLookup.completeRadiusM ?? 0) < (cadastre?.searchRadiusM ?? Infinity)
  ) {
    trace.push(
      parcelLookup.completeRadiusM
        ? `cadastre complete within ${parcelLookup.completeRadiusM} m of the point only`
        : "cadastre answer capped near the point",
    );
  }
  if (parcelLookup?.landUseSections === "failed") {
    trace.push(
      "land-use sections unavailable — parcels kept whole, open land not cut off",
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
      flags: cascade.flags,
      ...(isStreetAt ? { isStreetAt } : {}),
      ...(cascade.imageTooSmall ? { imageTooSmall: true } : {}),
    },
  );
  const reviewRequired = boundaryNeedsReview(result, parameters);
  const synthetic = result.source === "synthetic";
  return {
    ...result,
    candidates: [result, ...cascade.alternatives]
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
} from "./boundary/synthetic";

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
