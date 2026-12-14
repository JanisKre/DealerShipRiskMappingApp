import { METRES_PER_DEGREE } from "@shared/geo";
import {
  boundsOverlap,
  hostWithin,
  prepareFootprint,
  prepareShape,
  shapeWithout,
  sharedSqm,
  unitedShape,
  type Footprint,
  type FootprintShape,
  type PreparedFootprint,
} from "../../boundary/footprint-geometry";

/**
 * One outline per roof from the footprints of several sources.
 *
 * The roof mask takes footprints from the building tiles, the state's own
 * service and OSM. The same building therefore comes up to three times, with
 * outlines that differ by a metre or by a whole extension, and the cadastre
 * itself records building parts on top of their building. Compared by their
 * centre (the test before), an L-shaped building counted as two and was
 * drawn twice, while a building standing in another one's courtyard counted
 * as the same and was dropped. Here outlines are compared by the area they
 * share.
 */

/** Below this two outlines only share a wall (see bkg-buildings.service.ts). */
const MIN_SHARED_SQM = 1;
/**
 * Two outlines show one building when they share at least this much of the
 * smaller one. A neighbour or an annex drawn a little into the next
 * building shares far less; a building part lies in its building whole.
 */
const SAME_BUILDING_SHARE = 0.5;
/**
 * What a footprint adds beside the roofs already there counts as roof from
 * this size on, and from a width that depends on how exactly its source
 * draws a wall. Narrower rims are the same wall drawn twice.
 */
const MIN_PART_SQM = 10;
/**
 * Between official sources: the tile grid is 0.19 m, and the mask could not
 * remove a detection on a narrower strip anyway (it needs 2 m to the edge
 * on every side).
 */
export const OFFICIAL_PART_WIDTH_M = 2;
/**
 * For OSM, traced from imagery that can lie metres off the cadastre. Of
 * 1,126 buildings that OSM and the tiles both had at ten sites (outlines
 * sharing over 60 %), the centres of the two outlines lay
 * 0.3 m apart in the median, 2.4 m at the 95th percentile and under 6 m for
 * 99 %; at 2 m the overlay drew such shifted rims as roofs of their own.
 */
export const OSM_PART_WIDTH_M = 5;

/** Prepared footprints to test others against. */
export function footprintCover(
  footprints: readonly Footprint[],
): PreparedFootprint[] {
  return footprints.flatMap((f) => prepareFootprint(f) ?? []);
}

/**
 * Share of `footprint`'s area that `cover` holds, 0 to 1. The cover's
 * footprints are taken as not overlapping each other; where they do, the
 * share is capped at 1.
 */
export function coveredShare(
  footprint: Footprint,
  cover: readonly PreparedFootprint[],
): number {
  const own = prepareFootprint(footprint);
  if (!own) return 0;
  let shared = 0;
  for (const other of cover) {
    if (!boundsOverlap(own.bounds, other.bounds)) continue;
    shared += sharedSqm(own, other);
    if (shared >= own.sqm) return 1;
  }
  return Math.min(1, shared / own.sqm);
}

function ringLengthM(ring: readonly (readonly number[])[]): number {
  let length = 0;
  for (let i = 1; i < ring.length; i += 1) {
    const cosLat = Math.cos((ring[i][1] * Math.PI) / 180);
    length += Math.hypot(
      (ring[i][0] - ring[i - 1][0]) * METRES_PER_DEGREE * cosLat,
      (ring[i][1] - ring[i - 1][1]) * METRES_PER_DEGREE,
    );
  }
  return length;
}

/**
 * Large and wide enough to be a roof of its own, not a rim. The width is
 * that of the rectangle with the part's area and perimeter: the width of a
 * strip, whether straight or bent around a corner, and the side of a square.
 */
export function isRoofPart(part: PreparedFootprint, widthM: number): boolean {
  if (part.sqm < MIN_PART_SQM) return false;
  const quarter =
    (ringLengthM(part.ring) +
      (part.holes ?? []).reduce((sum, hole) => sum + ringLengthM(hole), 0)) /
    4;
  return quarter - Math.sqrt(Math.max(0, quarter ** 2 - part.sqm)) >= widthM;
}

/**
 * An outline is a shifted copy of the roofs it lies on, not an extension,
 * when those stick out of it by at least this share of what it adds. OSM
 * outlines are traced from imagery that can lie several metres off the
 * cadastre: the outline then adds a strip on one side and misses the same
 * strip on the other. An extension adds area and misses none.
 */
const SHIFT_SHARE = 0.5;

interface Touching {
  shape: PreparedFootprint;
  /** Area shared with the footprint under test, m². */
  shared: number;
}

/** The roofs among `near` that `own` shares more than a wall with. */
function touchingOf(
  own: PreparedFootprint,
  near: readonly PreparedFootprint[],
): Touching[] {
  return near
    .map((shape) => ({ shape, shared: sharedSqm(own, shape) }))
    .filter(({ shared }) => shared >= MIN_SHARED_SQM);
}

/** Those of `touching` that show the same building as `own`. */
function twinsOf(own: PreparedFootprint, touching: Touching[]): Touching[] {
  return touching.filter(
    ({ shape, shared }) =>
      shared >= SAME_BUILDING_SHARE * Math.min(own.sqm, shape.sqm),
  );
}

/**
 * The parts of `own` outside the roofs it touches that are roof of their
 * own: large and wide enough, and not the rim of a shifted copy. `widthM`
 * applies where `own` is a second outline of a roof already there; a
 * building of its own that merely cuts into a neighbour is as exact as any.
 */
function newParts(
  own: PreparedFootprint,
  touching: Touching[],
  widthM: number,
): PreparedFootprint[] {
  const added = own.sqm - touching.reduce((sum, t) => sum + t.shared, 0);
  if (added < MIN_PART_SQM) return [];
  const twins = twinsOf(own, touching);
  const missed = twins.reduce((sum, t) => sum + (t.shape.sqm - t.shared), 0);
  if (missed >= SHIFT_SHARE * added) return [];
  const width = twins.length > 0 ? widthM : OFFICIAL_PART_WIDTH_M;
  let rest: FootprintShape | null = own.shape;
  for (const { shape } of touching)
    rest = rest && shapeWithout(rest, shape.shape);
  return rest
    ? prepareShape(rest).filter((part) => isRoofPart(part, width))
    : [];
}

/**
 * Whether `footprint` shows roof that `cover` does not: a building of its
 * own, or a part of one that is large and wide enough (an extension, a
 * canopy, a building in a courtyard). A second outline of a building the
 * cover already has adds nothing. `widthM` is the narrowest part that
 * counts, by the footprint's source.
 */
export function addsRoof(
  footprint: Footprint,
  cover: readonly PreparedFootprint[],
  widthM: number = OFFICIAL_PART_WIDTH_M,
): boolean {
  const own = prepareFootprint(footprint);
  if (!own) return false;
  const near = cover.filter((c) => boundsOverlap(own.bounds, c.bounds));
  if (near.length === 0) return true;
  if (hostWithin(own, near, widthM) >= 0) return false;
  const touching = touchingOf(own, near);
  return touching.length === 0 || newParts(own, touching, widthM).length > 0;
}

/** A footprint to draw, with what it stands for. */
export interface OutlineSource<T> extends Footprint {
  data: T;
  /** Narrowest part of it that counts as roof beside others (by source). */
  widthM?: number;
}

/** A roof outline with what it stands for. */
export interface RoofOutline<T> extends Footprint {
  /** The first footprint drawn as this outline. */
  data: T;
  /** Footprints this outline also stands for: covered by it or united with it. */
  absorbed: T[];
}

/**
 * Outlines that do not overlap, from footprints given in order of
 * preference (the first source to show a building keeps its outline):
 *
 * - A footprint sharing less than a wall with the outlines so far is drawn
 *   as it is.
 * - One that adds no roof to them (`addsRoof`) is not drawn.
 * - One that shows the same building as exactly one outline and adds a part
 *   to it (an extension the other source lacks) widens that outline.
 * - Otherwise each part it adds is drawn as a roof of its own.
 */
export function dissolveOutlines<T>(
  footprints: readonly OutlineSource<T>[],
): RoofOutline<T>[] {
  type Drawn = { shape: PreparedFootprint; data: T; absorbed: T[] };
  const drawn: Drawn[] = [];
  for (const {
    data,
    widthM = OFFICIAL_PART_WIDTH_M,
    ...footprint
  } of footprints) {
    const own = prepareFootprint(footprint);
    if (!own) continue;
    const near = drawn.filter((d) => boundsOverlap(own.bounds, d.shape.bounds));
    const shapes = near.map((d) => d.shape);
    const within = hostWithin(own, shapes, widthM);
    if (within >= 0) {
      near[within].absorbed.push(data);
      continue;
    }
    const touching = touchingOf(own, shapes);
    if (touching.length === 0) {
      drawn.push({ shape: own, data, absorbed: [] });
      continue;
    }
    const roofOf = (t: Touching): Drawn => near[shapes.indexOf(t.shape)];
    roofOf(
      touching.reduce((a, b) => (b.shared > a.shared ? b : a)),
    ).absorbed.push(data);
    const twins = twinsOf(own, touching);
    const twin = twins.length === 1 ? roofOf(twins[0]) : null;
    for (const part of newParts(own, touching, widthM)) {
      const grown = twin && unitedShape(twin.shape.shape, part.shape);
      const [whole, ...more] = grown ? prepareShape(grown) : [];
      if (twin && whole && more.length === 0) twin.shape = whole;
      else drawn.push({ shape: part, data, absorbed: [] });
    }
  }
  return drawn.map(({ shape, data, absorbed }) => ({
    ring: shape.ring,
    ...(shape.holes?.length ? { holes: shape.holes } : {}),
    data,
    absorbed,
  }));
}
