import { area as turfArea } from "@turf/area";
import { difference } from "@turf/difference";
import { featureCollection, polygon as turfPolygon } from "@turf/helpers";
import { intersect } from "@turf/intersect";
import { union } from "@turf/union";
import type { Feature, MultiPolygon, Polygon as GeoPolygon } from "geojson";
import { projectPoint, type LonLat } from "./boundary-geometry";

/**
 * Area arithmetic on building footprints: how much two outlines share, and
 * their union and difference. Used where footprints of several tiles or
 * sources have to become one outline per building (the tile join in
 * bkg-buildings.service.ts, the roof mask's merge and its map overlay in
 * detection/roof-mask.ts). Every function answers "nothing" for a malformed
 * ring instead of throwing: footprints are remote data.
 */

/** A building outline, optionally with courtyards. */
export interface Footprint {
  ring: LonLat[];
  holes?: LonLat[][];
}

export type FootprintShape = Feature<GeoPolygon | MultiPolygon>;

/** [west, south, east, north] in degrees. */
export type FootprintBounds = [number, number, number, number];

export function footprintBounds(ring: LonLat[]): FootprintBounds {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of ring) {
    west = Math.min(west, lon);
    south = Math.min(south, lat);
    east = Math.max(east, lon);
    north = Math.max(north, lat);
  }
  return [west, south, east, north];
}

export function boundsOverlap(a: FootprintBounds, b: FootprintBounds): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** The footprint as a polygon, or null when its ring is not a closed ring. */
export function footprintShape(footprint: Footprint): FootprintShape | null {
  try {
    return turfPolygon([footprint.ring, ...(footprint.holes ?? [])]);
  } catch {
    return null;
  }
}

/** The rectangle `bounds` as a polygon, or null when it has no area. */
export function boundsShape(bounds: FootprintBounds): FootprintShape | null {
  const [west, south, east, north] = bounds;
  if (east <= west || north <= south) return null;
  return turfPolygon([
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ]);
}

export function shapeSqm(shape: FootprintShape | null): number {
  return shape ? turfArea(shape) : 0;
}

/** A footprint made ready for comparing: polygon, bounding box and area. */
export interface PreparedFootprint extends Footprint {
  shape: FootprintShape;
  bounds: FootprintBounds;
  sqm: number;
}

/** Null for a ring that is not closed or encloses no area. */
export function prepareFootprint(
  footprint: Footprint,
): PreparedFootprint | null {
  const shape = footprintShape(footprint);
  const sqm = shapeSqm(shape);
  if (!shape || !(sqm > 0)) return null;
  return {
    ring: footprint.ring,
    ...(footprint.holes?.length ? { holes: footprint.holes } : {}),
    shape,
    bounds: footprintBounds(footprint.ring),
    sqm,
  };
}

/** A prepared footprint for a shape that came out of a union or difference. */
export function prepareShape(shape: FootprintShape): PreparedFootprint[] {
  return shapeFootprints(shape).flatMap((f) => prepareFootprint(f) ?? []);
}

type XY = [number, number];

/**
 * Closer than this to an outline counts as on it. The building tiles round
 * every corner to their grid (0.19 m at zoom 15), so the same wall from the
 * tiles and from the state service lies up to that far apart.
 */
const ON_OUTLINE_M = 0.25;

function inside(ring: XY[], [x, y]: XY): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      hit = !hit;
  }
  return hit;
}

function distanceTo(ring: XY[], [x, y]: XY): number {
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [ax, ay] = ring[i];
    const dx = ring[i + 1][0] - ax;
    const dy = ring[i + 1][1] - ay;
    const length2 = dx * dx + dy * dy;
    const t =
      length2 === 0
        ? 0
        : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length2));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

/** Corners and edge midpoints of `ring`, as inside or outside `other`. */
function sides(ring: XY[], other: XY[]): { in: boolean; out: boolean } {
  const seen = { in: false, out: false };
  for (let i = 0; i < ring.length - 1; i += 1) {
    const corner = ring[i];
    const middle: XY = [
      (corner[0] + ring[i + 1][0]) / 2,
      (corner[1] + ring[i + 1][1]) / 2,
    ];
    for (const point of [corner, middle]) {
      if (distanceTo(other, point) <= ON_OUTLINE_M) continue;
      if (inside(other, point)) seen.in = true;
      else seen.out = true;
    }
    if (seen.in && seen.out) break;
  }
  return seen;
}

function turn(a: XY, b: XY, c: XY): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** An edge of `a` runs through an edge of `b` (touching does not count). */
function edgesCross(a: XY[], b: XY[]): boolean {
  for (let i = 0; i < a.length - 1; i += 1) {
    for (let j = 0; j < b.length - 1; j += 1) {
      const d1 = turn(b[j], b[j + 1], a[i]);
      const d2 = turn(b[j], b[j + 1], a[i + 1]);
      const d3 = turn(a[i], a[i + 1], b[j]);
      const d4 = turn(a[i], a[i + 1], b[j + 1]);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
    }
  }
  return false;
}

/** How two outlines lie to each other, told from corners and edges alone. */
type Lie = "apart" | "a-in-b" | "b-in-a" | "mixed";

function lie(a: PreparedFootprint, b: PreparedFootprint): Lie {
  // Courtyards need the exact arithmetic.
  if (a.holes?.length || b.holes?.length) return "mixed";
  const origin = a.ring[0];
  const ra = a.ring.map((p) => projectPoint(p, origin));
  const rb = b.ring.map((p) => projectPoint(p, origin));
  const ab = sides(ra, rb);
  const ba = sides(rb, ra);
  if (!ab.out && !ba.in) return "a-in-b";
  if (!ba.out && !ab.in) return "b-in-a";
  if (!ab.in && !ba.in && !edgesCross(ra, rb)) return "apart";
  return "mixed";
}

/** Distance between the points an outline is checked at (`hostWithin`). */
const SAMPLE_STEP_M = 4;

function interiorOf(ring: XY[]): XY {
  const n = ring.length - 1;
  const centre: XY = [0, 0];
  for (let i = 0; i < n; i += 1) {
    centre[0] += ring[i][0] / n;
    centre[1] += ring[i][1] / n;
  }
  if (inside(ring, centre)) return centre;
  // The centre of an L or U lies outside it; the middle of a corner does not.
  for (let i = 0; i + 2 < ring.length; i += 1) {
    const corner: XY = [
      (ring[i][0] + ring[i + 1][0] + ring[i + 2][0]) / 3,
      (ring[i][1] + ring[i + 1][1] + ring[i + 2][1]) / 3,
    ];
    if (inside(ring, corner)) return corner;
  }
  return centre;
}

/**
 * The one of `others` that `a` lies in, when `a` nowhere reaches more than
 * `marginM` beyond them: a point inside `a` lies in that footprint, and the
 * outline of `a`, checked every few metres, lies inside the others or within
 * `marginM` of their outlines. -1 otherwise. Told from points alone, so it
 * settles the common case (one building, drawn by two sources a little
 * differently) without intersecting anything.
 */
export function hostWithin(
  a: PreparedFootprint,
  others: readonly PreparedFootprint[],
  marginM: number,
): number {
  const origin = a.ring[0];
  const project = (ring: LonLat[]): XY[] =>
    ring.map((p) => projectPoint(p, origin));
  const ra = project(a.ring);
  const rings = others.map((o) => ({
    outer: project(o.ring),
    holes: (o.holes ?? []).map(project),
  }));
  const holds = (o: (typeof rings)[number], p: XY): boolean =>
    inside(o.outer, p) && !o.holes.some((hole) => inside(hole, p));
  const near = (o: (typeof rings)[number], p: XY): boolean =>
    distanceTo(o.outer, p) <= marginM ||
    o.holes.some((hole) => distanceTo(hole, p) <= marginM);

  const probe = interiorOf(ra);
  const host = rings.findIndex((o) => holds(o, probe));
  if (host < 0) return -1;
  for (let i = 0; i < ra.length - 1; i += 1) {
    const [ax, ay] = ra[i];
    const dx = ra[i + 1][0] - ax;
    const dy = ra[i + 1][1] - ay;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / SAMPLE_STEP_M));
    for (let k = 0; k < steps; k += 1) {
      const p: XY = [ax + (dx * k) / steps, ay + (dy * k) / steps];
      if (!rings.some((o) => holds(o, p) || near(o, p))) return -1;
    }
  }
  return host;
}

/** The area both shapes cover, or null when they share none. */
export function sharedShape(
  a: FootprintShape,
  b: FootprintShape,
): FootprintShape | null {
  try {
    return intersect(featureCollection([a, b]));
  } catch {
    return null;
  }
}

/**
 * The area two footprints share, in m². Most pairs are neighbours that only
 * touch, or the same outline from two sources; both are told from corners
 * and edges, and only outlines that really cut each other are intersected
 * (about a millisecond each, which a dense block has thousands of).
 */
export function sharedSqm(a: PreparedFootprint, b: PreparedFootprint): number {
  if (!boundsOverlap(a.bounds, b.bounds)) return 0;
  switch (lie(a, b)) {
    case "apart":
      return 0;
    case "a-in-b":
      return a.sqm;
    case "b-in-a":
      return b.sqm;
    default:
      return shapeSqm(sharedShape(a.shape, b.shape));
  }
}

/** Both shapes as one, or null when they cannot be united. */
export function unitedShape(
  a: FootprintShape,
  b: FootprintShape,
): FootprintShape | null {
  try {
    return union(featureCollection([a, b]));
  } catch {
    return null;
  }
}

/** `a` without the area of `b`; null when nothing is left. */
export function shapeWithout(
  a: FootprintShape,
  b: FootprintShape,
): FootprintShape | null {
  try {
    return difference(featureCollection([a, b]));
  } catch {
    return a;
  }
}

/** The single polygons of a shape, each as outer ring and courtyards. */
export function shapeFootprints(shape: FootprintShape): Footprint[] {
  const polygons =
    shape.geometry.type === "Polygon"
      ? [shape.geometry.coordinates]
      : shape.geometry.coordinates;
  return polygons
    .filter(([ring]) => ring != null && ring.length >= 4)
    .map(([ring, ...holes]) => ({
      ring: ring as LonLat[],
      ...(holes.length > 0 ? { holes: holes as LonLat[][] } : {}),
    }));
}
