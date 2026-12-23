import { degreesAround } from "@shared/geo";
import { fetchWithResilience, readTextLimited } from "../core/http.service";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { point as turfPoint, polygon as turfPolygon } from "@turf/helpers";
import type { LonLat } from "../boundary/boundary-geometry";
import {
  parsePolygons,
  type ParcelFeature,
  type ParcelLandUse,
  type ParcelUse,
} from "./alkis-parse";

/**
 * Address and land use for parcels whose service publishes them apart from
 * the parcel: as address points and as land-use areas that follow their own
 * outlines (Baden-Württemberg, Berlin, Bremen, Saarland; land use only in
 * Schleswig-Holstein). The result has the same fields as the simplified
 * ALKIS product of the other states.
 */

/** An address with a house number at its place on the plot. */
export interface AddressPoint {
  point: LonLat;
  street: string;
  number: string;
}

/** An area of one actual land use; `holes` lie inside `ring` but outside it. */
export interface LandUseArea {
  ring: LonLat[];
  holes?: LonLat[][];
  use: ParcelUse;
}

/** "Hirschstraße 14, 16; Schulstraße 3", the form `addressKeys` reads. */
export function joinAddresses(points: AddressPoint[]): string | undefined {
  const byStreet = new Map<string, string[]>();
  for (const p of points) {
    const numbers = byStreet.get(p.street) ?? [];
    if (!numbers.includes(p.number)) numbers.push(p.number);
    byStreet.set(p.street, numbers);
  }
  const parts = [...byStreet].map(
    ([street, numbers]) =>
      `${street} ${numbers.sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b)).join(", ")}`,
  );
  return parts.length > 0 ? parts.join("; ") : undefined;
}

function bbox(ring: LonLat[]): [number, number, number, number] {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const [x, y] of ring) {
    w = Math.min(w, x);
    e = Math.max(e, x);
    s = Math.min(s, y);
    n = Math.max(n, y);
  }
  return [w, s, e, n];
}

const inBox = (b: number[], [x, y]: LonLat): boolean =>
  x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];

/** Grid points per axis when sampling land use over a parcel. */
const SAMPLES_PER_AXIS = 14;

/**
 * Land use shares of a parcel, sampled on a grid of up to 14 × 14 points
 * inside it. Points outside every land use polygon are left out.
 */
export function sampleLandUse(
  ring: LonLat[],
  uses: ReadonlyArray<LandUseArea & { box?: number[] }>,
  holes: LonLat[][] = [],
): ParcelLandUse | undefined {
  const [w, s, e, n] = bbox(ring);
  const parcel = turfPolygon([ring, ...holes]);
  const counts = new Map<ParcelUse, number>();
  let total = 0;
  const candidates = uses.filter((u) => {
    const b = u.box ?? bbox(u.ring);
    return !(b[2] < w || b[0] > e || b[3] < s || b[1] > n);
  });
  for (let i = 0; i < SAMPLES_PER_AXIS; i++) {
    for (let j = 0; j < SAMPLES_PER_AXIS; j++) {
      const p: LonLat = [
        w + ((i + 0.5) / SAMPLES_PER_AXIS) * (e - w),
        s + ((j + 0.5) / SAMPLES_PER_AXIS) * (n - s),
      ];
      const pt = turfPoint(p);
      if (!booleanPointInPolygon(pt, parcel)) continue;
      const hit = candidates.find(
        (u) =>
          inBox(u.box ?? bbox(u.ring), p) &&
          // A road network encloses whole blocks: its holes are not road.
          booleanPointInPolygon(pt, turfPolygon([u.ring, ...(u.holes ?? [])])),
      );
      if (!hit) continue;
      counts.set(hit.use, (counts.get(hit.use) ?? 0) + 1);
      total++;
    }
  }
  if (total === 0) return undefined;
  const shares: ParcelLandUse = {};
  for (const [use, count] of counts) shares[use] = count / total;
  return shares;
}

/**
 * Parcels with the addresses of the points inside them and the land use
 * sampled over them. A parcel that already carries a field keeps it.
 */
export function attachParcelAttributes(
  parcels: ParcelFeature[],
  addresses: AddressPoint[],
  uses: LandUseArea[],
): ParcelFeature[] {
  const boxed = uses.map((u) => ({ ...u, box: bbox(u.ring) }));
  return parcels.map((parcel) => {
    const box = bbox(parcel.ring);
    const polygon = turfPolygon([parcel.ring, ...(parcel.holes ?? [])]);
    const inside = addresses.filter(
      (a) =>
        inBox(box, a.point) &&
        booleanPointInPolygon(turfPoint(a.point), polygon),
    );
    const address = parcel.address ?? joinAddresses(inside);
    const landUse =
      parcel.landUse ??
      (boxed.length > 0
        ? sampleLandUse(parcel.ring, boxed, parcel.holes)
        : undefined);
    return {
      ...parcel,
      ...(address ? { address } : {}),
      ...(landUse ? { landUse } : {}),
    };
  });
}

/** The layers of one state; each answers null when its service failed. */
export interface AttributeLayers {
  addresses: (
    lat: number,
    lon: number,
    radiusM: number,
  ) => Promise<AddressPoint[] | null>;
  landUse: (
    lat: number,
    lon: number,
    radiusM: number,
  ) => Promise<LandUseArea[] | null>;
}

/**
 * Parcels with the state's address and land-use layers, and whether a layer
 * failed (the answer is then incomplete). The parcels are never lost.
 */
export async function withAttributeLayers(
  layers: AttributeLayers,
  parcels: ParcelFeature[],
  lat: number,
  lon: number,
  radiusM: number,
): Promise<{ parcels: ParcelFeature[]; layerFailed: boolean }> {
  if (parcels.length === 0) return { parcels, layerFailed: false };
  const [addresses, landUse] = await Promise.all([
    layers.addresses(lat, lon, radiusM),
    layers.landUse(lat, lon, radiusM),
  ]);
  const layerFailed = addresses == null || landUse == null;
  if (!addresses?.length && !landUse?.length) return { parcels, layerFailed };
  return {
    parcels: attachParcelAttributes(parcels, addresses ?? [], landUse ?? []),
    layerFailed,
  };
}

/** Features asked for per layer request. */
export const LAYER_LIMIT = 2_000;

/** One WFS answer as text; null when the service fails or refuses. */
export async function readWfs(
  url: string,
  init: RequestInit = {},
): Promise<string | null> {
  try {
    const res = await fetchWithResilience(url, init, { retryTimeouts: false });
    if (!res.ok) return null;
    const text = await readTextLimited(res);
    return text.includes("ExceptionReport") ? null : text;
  } catch {
    return null;
  }
}

/** GetFeature URL for a layer in the box of `radiusM` around the point. */
export function layerUrl(
  service: string,
  typeName: string,
  crs: 4258 | 4326,
  lat: number,
  lon: number,
  radiusM: number,
): string {
  const { dLat, dLon } = degreesAround(lat, radiusM);
  const urn = `urn:ogc:def:crs:EPSG::${crs}`;
  const box = `${lat - dLat},${lon - dLon},${lat + dLat},${lon + dLon},${urn}`;
  return (
    `${service}?service=WFS&version=2.0.0&request=GetFeature` +
    `&typeNames=${encodeURIComponent(typeName)}&count=${LAYER_LIMIT}` +
    `&srsName=${encodeURIComponent(urn)}&bbox=${encodeURIComponent(box)}`
  );
}

/** The polygons of one feature as land-use areas of one class. */
export function landUseAreasOf(xml: string, use: ParcelUse): LandUseArea[] {
  return parsePolygons(xml).map(({ exterior, interiors }) => ({
    ring: exterior,
    ...(interiors.length > 0 ? { holes: interiors } : {}),
    use,
  }));
}
