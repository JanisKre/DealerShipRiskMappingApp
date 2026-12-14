import { METRES_PER_DEGREE } from "./geo";
import { z } from "zod";
// Named imports: in the main-process CJS bundle a default import compiles to
// the module object, not the function (see boundary-geometry-utils.ts).
import { area } from "@turf/area";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { difference } from "@turf/difference";
import { featureCollection, point, polygon } from "@turf/helpers";
import { intersect } from "@turf/intersect";
import { union } from "@turf/union";
import type { Feature, MultiPolygon as GeoMultiPolygon } from "geojson";
import type { Polygon as GeoPolygon } from "geojson";
import type { BoundaryGeometry, BoundaryResult } from "./types";
import {
  polygonParts,
  type LonLat,
  type Ring,
} from "./boundary-geometry-utils";

/**
 * Picking cadastral parcels while editing a lot boundary
 * (docs/boundary-editing.md): a tap on a parcel adds it to the outline or
 * takes it out, and an address adds the parcels that carry it.
 *
 * The parcels are the ones the boundary cascade reads (ALKIS vectors, or in
 * Bayern the parcels read back from the open parcel map), so a picked
 * outline lines up with the automatic one. They are a screening aid, not
 * the certified parcel record of the Kataster office.
 */

const RingSchema = z
  .array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]))
  .min(4)
  .max(5_000);

/** One parcel as the boundary editor needs it. */
export const PickerParcelSchema = z.object({
  ring: RingSchema,
  areaSqm: z.number().nonnegative(),
  /** Address text of the cadastre, where the state publishes it. */
  address: z.string().max(300).optional(),
  /** A road, path or rail parcel: adding it is allowed, but worth a warning. */
  street: z.boolean(),
});
export type PickerParcel = z.infer<typeof PickerParcelSchema>;

/**
 * Where the parcels come from. "cadastre": the state's ALKIS vectors;
 * "parcelMap": Bayern's open parcel map, traced into outlines (no numbers,
 * no addresses, good to about half a metre).
 */
export const PickerParcelOriginSchema = z.enum(["cadastre", "parcelMap"]);
export type PickerParcelOrigin = z.infer<typeof PickerParcelOriginSchema>;

export const ParcelsAroundSchema = z.object({
  /**
   * "success": parcels found; "partial": the service capped its answer, so
   * parcels further out may be missing; "empty": answered with none;
   * "unavailable": no service here, or it could not be reached.
   */
  status: z.enum(["success", "partial", "empty", "unavailable"]),
  origin: PickerParcelOriginSchema.optional(),
  parcels: z.array(PickerParcelSchema).max(1_500),
});
export type ParcelsAround = z.infer<typeof ParcelsAroundSchema>;

export const AddressParcelsSchema = z.object({
  /**
   * "found": parcels for the address; "invalid": no street and house number
   * in the text; "notFound": the address could not be located near the
   * site; "noParcels": located, but no parcel there (or only a road);
   * "unavailable": the cadastre could not be reached.
   */
  status: z.enum(["found", "invalid", "notFound", "noParcels", "unavailable"]),
  /** The address as it was looked up (completed with the site's town). */
  query: z.string().max(500).optional(),
  point: z
    .object({
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
    })
    .optional(),
  /** "houseCoordinate": the state's official house coordinate; "geocoder": a geocoder hit. */
  locatedBy: z.enum(["houseCoordinate", "geocoder"]).optional(),
  /** "address": parcels whose cadastre address matches; "point": the parcel at the point only. */
  matchedBy: z.enum(["address", "point"]).optional(),
  origin: PickerParcelOriginSchema.optional(),
  parcels: z.array(PickerParcelSchema).max(50),
});
export type AddressParcels = z.infer<typeof AddressParcelsSchema>;

/** Share of a parcel inside the outline from which a tap takes it out. */
export const PARCEL_INSIDE_SHARE = 0.5;

/**
 * Parts and holes smaller than this are dropped after a union or a
 * difference: neighbouring parcels share their lines, but the services
 * round coordinates differently, which leaves slivers of a few square
 * centimetres along them.
 */
const SLIVER_SQM = 1;

/**
 * Parts and holes narrower than this on average (2 × area / perimeter) are
 * dropped too. In Bayern the parcels are traced from a map image, so two
 * neighbours leave the width of the drawn line between them: their union
 * kept a seam of holes several square metres large but only centimetres
 * wide along the old line.
 */
const SLIVER_WIDTH_M = 1;

type AnyPolygon = Feature<GeoPolygon | GeoMultiPolygon>;

function toFeature(geometry: BoundaryGeometry): AnyPolygon {
  return { type: "Feature", properties: {}, geometry } as AnyPolygon;
}

function parcelFeature(
  parcel: Pick<PickerParcel, "ring">,
): Feature<GeoPolygon> {
  return polygon([parcel.ring]);
}

function ringArea(ring: Ring): number {
  return Math.abs(area(polygon([ring])));
}

/** Ring length in metres (equirectangular; enough for a sliver test). */
function ringPerimeter(ring: Ring): number {
  let total = 0;
  for (let i = 1; i < ring.length; i += 1) {
    const [lon0, lat0] = ring[i - 1];
    const [lon1, lat1] = ring[i];
    const dx =
      (lon1 - lon0) *
      METRES_PER_DEGREE *
      Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180);
    const dy = (lat1 - lat0) * 110_540;
    total += Math.hypot(dx, dy);
  }
  return total;
}

/**
 * Large and wide enough to be a real part or hole, not a sliver. A narrow
 * ring is still real when it is (mostly) one of the parcels just picked: a
 * strip parcel half a metre wide, tapped on its own, is a part of the
 * outline (or, taken out, a hole in it), not an artefact of the operation.
 * Without this the tap reported "added" and changed nothing.
 */
function substantial(
  ring: Ring | undefined,
  picked: readonly Pick<PickerParcel, "ring">[],
): boolean {
  if (!ring) return false;
  const sqm = ringArea(ring);
  if (sqm < SLIVER_SQM) return false;
  const perimeter = ringPerimeter(ring);
  if (perimeter <= 0 || (2 * sqm) / perimeter >= SLIVER_WIDTH_M) return true;
  return picked.some((parcel) => {
    const overlap = intersect(
      featureCollection([polygon([ring]), parcelFeature(parcel)]),
    );
    return overlap != null && area(overlap) >= sqm * PICKED_SHARE;
  });
}

/** Share of a narrow ring inside a picked parcel from which it is that parcel. */
const PICKED_SHARE = 0.5;

/**
 * The geometry without slivers, as a Polygon when one part is left, or
 * null when nothing is. `picked` are the parcels of the operation that
 * produced it: rings that are those parcels are kept however narrow.
 */
export function withoutSlivers(
  geometry: GeoPolygon | GeoMultiPolygon | null | undefined,
  picked: readonly Pick<PickerParcel, "ring">[] = [],
): BoundaryGeometry | null {
  if (!geometry) return null;
  const parts = polygonParts(geometry as BoundaryGeometry)
    .filter((rings) => substantial(rings[0], picked))
    .map((rings) => [
      rings[0],
      ...rings.slice(1).filter((hole) => substantial(hole, picked)),
    ]);
  if (parts.length === 0) return null;
  return parts.length === 1
    ? { type: "Polygon", coordinates: parts[0] }
    : { type: "MultiPolygon", coordinates: parts };
}

/** The smallest loaded parcel under a point (nested parcels: the inner one). */
export function parcelAtPoint<P extends Pick<PickerParcel, "ring" | "areaSqm">>(
  parcels: readonly P[],
  at: LonLat,
): P | null {
  const pt = point(at);
  let best: P | null = null;
  for (const parcel of parcels) {
    if (best && parcel.areaSqm >= best.areaSqm) continue;
    if (booleanPointInPolygon(pt, parcelFeature(parcel))) best = parcel;
  }
  return best;
}

/** Share of the parcel's area that lies inside the outline (0–1). */
export function coveredShare(
  parcel: Pick<PickerParcel, "ring">,
  geometry: BoundaryGeometry,
): number {
  const own = ringArea(parcel.ring);
  if (own <= 0) return 0;
  const overlap = intersect(
    featureCollection([parcelFeature(parcel), toFeature(geometry)]),
  );
  return overlap ? Math.min(1, area(overlap) / own) : 0;
}

/** The outline with the parcels added; unchanged when none are given. */
export function addParcels(
  geometry: BoundaryGeometry,
  parcels: readonly Pick<PickerParcel, "ring">[],
): BoundaryGeometry {
  if (parcels.length === 0) return geometry;
  const merged = union(
    featureCollection([toFeature(geometry), ...parcels.map(parcelFeature)]),
  );
  return withoutSlivers(merged?.geometry, parcels) ?? geometry;
}

/** The outline without the parcel, or null when nothing would be left. */
export function removeParcel(
  geometry: BoundaryGeometry,
  parcel: Pick<PickerParcel, "ring">,
): BoundaryGeometry | null {
  const rest = difference(
    featureCollection([toFeature(geometry), parcelFeature(parcel)]),
  );
  return withoutSlivers(rest?.geometry, [parcel]);
}

/**
 * True when a tap on `parcel` should step back the tap before it: the same
 * parcel was the last one added or taken out at this site, and the outline
 * is still the one that tap produced (same object, so nothing else changed
 * it since). Toggling again is not the same: subtracting an added parcel
 * also takes away the part of it the outline covered before, and adding a
 * removed one back does not restore what the removal cut off with it.
 */
export function tapUndoesLastTap(
  last: {
    siteId: string;
    parcelKey: string;
    geometry: BoundaryGeometry;
  } | null,
  siteId: string,
  parcel: Pick<PickerParcel, "ring">,
  current: BoundaryGeometry,
): boolean {
  return (
    last != null &&
    last.siteId === siteId &&
    last.geometry === current &&
    last.parcelKey === parcelKey(parcel)
  );
}

export type ParcelToggle =
  | { action: "added" | "removed"; geometry: BoundaryGeometry }
  /** Taking the parcel out would leave no outline at all. */
  | { action: "lastParcel" };

/**
 * What a tap on a parcel does: a parcel mostly inside the outline is taken
 * out, any other is added. Half covered counts as inside, so a second tap
 * undoes the first even where the lines of outline and parcel differ a
 * little.
 */
export function toggleParcel(
  geometry: BoundaryGeometry,
  parcel: Pick<PickerParcel, "ring">,
): ParcelToggle {
  if (coveredShare(parcel, geometry) >= PARCEL_INSIDE_SHARE) {
    const rest = removeParcel(geometry, parcel);
    return rest
      ? { action: "removed", geometry: rest }
      : { action: "lastParcel" };
  }
  return { action: "added", geometry: addParcels(geometry, [parcel]) };
}

/** Identity of a parcel: its ring, to about a centimetre. */
export function parcelKey(parcel: Pick<PickerParcel, "ring">): string {
  return parcel.ring
    .map(([lon, lat]) => `${lon.toFixed(7)},${lat.toFixed(7)}`)
    .join(";");
}

/** Parcels of `incoming` not yet in `known` (same ring), appended to it. */
export function mergeParcels<P extends Pick<PickerParcel, "ring">>(
  known: readonly P[],
  incoming: readonly P[],
): P[] {
  const key = parcelKey;
  const seen = new Set(known.map(key));
  const merged = [...known];
  for (const parcel of incoming) {
    const k = key(parcel);
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(parcel);
  }
  return merged;
}

/** `provider` of an outline assembled from whole parcels by hand. */
export const MANUAL_PARCELS_PROVIDER = "manual-parcels";

const ORIGIN_SOURCE: Record<PickerParcelOrigin, string> = {
  cadastre: "ALKIS (state cadastre)",
  parcelMap: "ALKIS-Parzellarkarte Bayern (traced)",
};

/**
 * A hand-edited boundary: source "manual" with full confidence, like a
 * dragged outline. Picked parcels keep the provider `manual-parcels` and
 * evidence that names the cadastre and every address added; once a corner
 * has been dragged (provider "manual") the outline stays a drawing.
 */
export function manualBoundary(
  prev: BoundaryResult,
  geometry: BoundaryGeometry,
  pick?: { origin?: PickerParcelOrigin; addresses?: readonly string[] },
): BoundaryResult {
  let areaSqm = prev.areaSqm;
  try {
    areaSqm = area(toFeature(geometry));
  } catch {
    // Area stays unchanged on error.
  }
  const drawn =
    !pick || (prev.source === "manual" && prev.provider === "manual");
  const addresses = [
    ...(prev.provider === MANUAL_PARCELS_PROVIDER ? addressesOf(prev) : []),
    ...(pick?.addresses ?? []),
  ].filter((value, index, all) => all.indexOf(value) === index);
  return {
    ...prev,
    source: "manual",
    role: "operationalLot",
    provider: drawn ? "manual" : MANUAL_PARCELS_PROVIDER,
    // The outline is the user's now: the label ("parcel at the point + 4
    // neighbouring parcels") and the evidence of the automatic result
    // described another shape with a confidence of its own.
    label: undefined,
    evidence: drawn
      ? undefined
      : {
          source: ORIGIN_SOURCE[pick?.origin ?? "cadastre"],
          retrievedAt: new Date().toISOString(),
          method:
            "Parcels selected by hand in the boundary editor" +
            (addresses.length > 0
              ? `; addresses added: ${addresses.join("; ")}`
              : ""),
          confidence: 1,
          fallbackUsed: false,
          limitations: [
            "Parcels of the open cadastre services, a screening aid, not the certified record of the Kataster office.",
            ...(pick?.origin === "parcelMap"
              ? [
                  "Bayern: parcels traced from the parcel map, good to about half a metre.",
                ]
              : []),
          ],
        },
    polygon: geometry,
    areaSqm,
    confidence: 1,
    reviewRequired: false,
    quality: {
      geometryValid: true,
      pointRelation: "unknown",
      sourceAgreement: 1,
      areaPlausibility: 1,
      boundaryFit: 1,
      reasons: [],
    },
  };
}

const ADDRESSES_ADDED = /; addresses added: (.*)$/;

/** Addresses added by hand to a picked outline, from its evidence. */
export function addressesOf(boundary: BoundaryResult): string[] {
  const match = boundary.evidence?.method.match(ADDRESSES_ADDED);
  return match ? match[1].split("; ").filter(Boolean) : [];
}
