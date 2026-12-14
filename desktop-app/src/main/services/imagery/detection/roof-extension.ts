import { METRES_PER_DEGREE } from "@shared/geo";
import type { LonLat } from "../../boundary/boundary-geometry";
import {
  footprintShape,
  prepareFootprint,
  shapeFootprints,
  shapeWithout,
  type Footprint,
} from "../../boundary/footprint-geometry";
import type { HeightGrid } from "../../geodata/object-heights.service";
import { fromUtm, toUtm } from "../../boundary/utm";
import { isRoofPart, OFFICIAL_PART_WIDTH_M } from "./roof-outlines";

/**
 * Canopies and roof overhangs from height data: the raised, flat surface
 * that continues a roof beyond its footprint.
 *
 * Footprints are the outer walls; a canopy over a showroom's forecourt or a
 * roof overhang is in neither the building tiles, the state's service nor
 * OSM. The aerial image does not tell a canopy from a paved walkway or a
 * shadow (tested on 969 walls of twelve sites, docs/official-buildings.md,
 * "Canopies from height data"); its height does. A roof's extension is
 * grown from the raised cells inside its footprint into neighbouring cells
 * that are
 *
 * - at least `MIN_HEIGHT_M` above ground (cars stand 1.5 m high, vans up to
 *   about 2.5 m),
 * - at most `MAX_REACH_M` from the footprint,
 * - flat: heights within `MAX_STEP_M` over their 3 × 3 neighbourhood, which
 *   lets a canopy through and stops at tree crowns,
 * - not higher than the roof itself (`MAX_ABOVE_ROOF_M` above the 90th
 *   percentile of its footprint's cells): a canopy hangs at or below the
 *   eaves, a tree beside a low building towers over it,
 * - not inside another building's footprint.
 *
 * A canopy stands clear of vans and hedges: a piece whose median height is
 * below `MIN_CANOPY_LEVEL_M` is dropped (on the stored sites such low
 * pieces were hedges, small trees and sheds; a high-roof van is about 3 m).
 * A canopy is level: a piece whose heights spread more than
 * `MAX_LEVEL_SPREAD_M` (10th to 90th percentile) climbs, like the ramp up
 * to a parking deck, and is dropped. A strip narrower than two cells is the edge of the surface model, which
 * draws a wall up to a cell outward; it is opened away, and what is left
 * must be at least `OFFICIAL_PART_WIDTH_M` wide and `MIN_PART_SQM` large.
 * Only halls and other large buildings (`MIN_ROOF_SQM`) are extended: on
 * houses the same rules find balconies, conservatories and garages, which
 * are not what a dealership's map needs. A footprint whose own cells are
 * mostly not raised (a building newer than
 * the survey flight, or one the model misses) is not extended.
 */

/** Raised: at least this high above ground, metres. */
export const MIN_HEIGHT_M = 2.5;
/** Farthest a canopy reaches beyond the wall, metres. */
export const MAX_REACH_M = 8;
/** Largest height spread over 3 × 3 cells of a canopy, metres. */
export const MAX_STEP_M = 1;
/** How far a canopy may rise above its roof's top (90th percentile), metres. */
export const MAX_ABOVE_ROOF_M = 0.5;
/** Smallest footprint that is extended, m² (cells). */
export const MIN_ROOF_SQM = 200;
/** Share of a footprint's cells that must be raised to trust the model there. */
export const MIN_RAISED_SHARE = 0.5;
/** Lowest median height of a canopy piece, metres. */
export const MIN_CANOPY_LEVEL_M = 3.5;
/** Largest spread (10th to 90th percentile) of one canopy's heights, metres. */
export const MAX_LEVEL_SPREAD_M = 1.5;
/** Vertices of the traced outline may move this far when it is simplified. */
const SIMPLIFY_M = 1.2;

type XY = [number, number];

function insideRings(rings: XY[][], x: number, y: number): boolean {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        hit = !hit;
    }
  }
  return hit;
}

/** Grid coordinates (column, row; cell corners at integers) of a point. */
function toGrid(grid: HeightGrid, [lon, lat]: LonLat): XY {
  const [e, n] = toUtm(lat, lon, grid.zone);
  return [e - grid.west, grid.north - n];
}

function toLonLat(grid: HeightGrid, [x, y]: XY): LonLat {
  return fromUtm(grid.west + x, grid.north - y, grid.zone);
}

/** Marks the cells whose centre lies in the footprint with `id`. */
function rasterise(
  grid: HeightGrid,
  footprint: Footprint,
  owner: Int32Array,
  id: number,
): number {
  const rings = [footprint.ring, ...(footprint.holes ?? [])].map((r) =>
    r.map((p) => toGrid(grid, p)),
  );
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of rings[0]) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const c0 = Math.max(0, Math.floor(x0));
  const c1 = Math.min(grid.width - 1, Math.ceil(x1));
  const r0 = Math.max(0, Math.floor(y0));
  const r1 = Math.min(grid.height - 1, Math.ceil(y1));
  let cells = 0;
  for (let r = r0; r <= r1; r += 1) {
    for (let c = c0; c <= c1; c += 1) {
      const i = r * grid.width + c;
      if (owner[i] !== -1 || !insideRings(rings, c + 0.5, r + 0.5)) continue;
      owner[i] = id;
      cells += 1;
    }
  }
  return cells;
}

const NEIGHBOURS4: XY[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Closed rings (cell corners) around the cells of `inRegion`, holes
 * included. Edges run with the region on their right (y pointing down);
 * at a corner where two cells touch diagonally the ring turns right, so
 * such cells stay separate rings.
 */
export function traceRegion(
  width: number,
  height: number,
  inRegion: (c: number, r: number) => boolean,
): XY[][] {
  const at = (c: number, r: number): boolean =>
    c >= 0 && r >= 0 && c < width && r < height && inRegion(c, r);
  const out = new Map<string, XY[]>();
  const key = (x: number, y: number): string => `${x},${y}`;
  const add = (from: XY, to: XY): void => {
    const k = key(from[0], from[1]);
    const list = out.get(k);
    if (list) list.push(to);
    else out.set(k, [to]);
  };
  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      if (!at(c, r)) continue;
      if (!at(c, r - 1)) add([c, r], [c + 1, r]);
      if (!at(c + 1, r)) add([c + 1, r], [c + 1, r + 1]);
      if (!at(c, r + 1)) add([c + 1, r + 1], [c, r + 1]);
      if (!at(c - 1, r)) add([c, r + 1], [c, r]);
    }
  }
  const rings: XY[][] = [];
  for (const [startKey, targets] of out) {
    while (targets.length > 0) {
      const [sx, sy] = startKey.split(",").map(Number);
      const ring: XY[] = [[sx, sy]];
      let prev: XY = [sx, sy];
      let next = targets.pop() as XY;
      for (let guard = 0; guard < 4 * width * height + 4; guard += 1) {
        ring.push(next);
        if (next[0] === sx && next[1] === sy) break;
        const options = out.get(key(next[0], next[1]));
        if (!options || options.length === 0) break;
        const dx = next[0] - prev[0];
        const dy = next[1] - prev[1];
        // Right turn first, then straight on, then left.
        const order: XY[] = [
          [-dy, dx],
          [dx, dy],
          [dy, -dx],
        ];
        let pick = options.length - 1;
        for (const [ox, oy] of order) {
          const k = options.findIndex(
            ([tx, ty]) => tx - next[0] === ox && ty - next[1] === oy,
          );
          if (k >= 0) {
            pick = k;
            break;
          }
        }
        prev = next;
        next = options.splice(pick, 1)[0];
      }
      if (ring.length >= 4) rings.push(withoutCollinear(ring));
    }
  }
  return rings.filter((r) => r.length >= 4);
}

function withoutCollinear(ring: XY[]): XY[] {
  const open = ring.slice(0, -1);
  const kept = open.filter((p, i) => {
    const a = open[(i - 1 + open.length) % open.length];
    const b = open[(i + 1) % open.length];
    return (p[0] - a[0]) * (b[1] - p[1]) !== (p[1] - a[1]) * (b[0] - p[0]);
  });
  return [...kept, kept[0]];
}

/** Douglas-Peucker on a closed ring, split at its two farthest vertices. */
export function simplifyRing(ring: XY[], tolerance: number): XY[] {
  const open = ring.slice(0, -1);
  if (open.length < 4) return ring;
  let far = 0;
  let best = -1;
  for (let i = 1; i < open.length; i += 1) {
    const d = Math.hypot(open[i][0] - open[0][0], open[i][1] - open[0][1]);
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const dp = (points: XY[]): XY[] => {
    if (points.length <= 2) return points;
    const [a, b] = [points[0], points[points.length - 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let worst = 0;
    let at = 0;
    for (let i = 1; i < points.length - 1; i += 1) {
      const p = points[i];
      const d =
        len === 0
          ? Math.hypot(p[0] - a[0], p[1] - a[1])
          : Math.abs(
              (b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1]),
            ) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst <= tolerance) return [a, b];
    return [
      ...dp(points.slice(0, at + 1)).slice(0, -1),
      ...dp(points.slice(at)),
    ];
  };
  const first = dp(open.slice(0, far + 1));
  const second = dp([...open.slice(far), open[0]]);
  const simple = [...first.slice(0, -1), ...second];
  return simple.length >= 4 ? simple : ring;
}

/** A vertex this close to the line through its neighbours is dropped. */
const SPIKE_M = 0.1;

/**
 * The ring without vertices on the line through their neighbours. Taking
 * a footprint out of a region that shares its wall can leave the wall in
 * the result as a spike out and back, which adds no area but doubles its
 * length in the perimeter (and would be drawn).
 */
export function withoutSpikes(ring: LonLat[]): LonLat[] {
  const cosLat = Math.cos((ring[0][1] * Math.PI) / 180);
  const xy = (p: LonLat): XY => [
    (p[0] - ring[0][0]) * METRES_PER_DEGREE * cosLat,
    (p[1] - ring[0][1]) * METRES_PER_DEGREE,
  ];
  let open = ring.slice(0, -1);
  for (let changed = true; changed && open.length > 3;) {
    changed = false;
    for (let i = 0; i < open.length && open.length > 3; i += 1) {
      const a = xy(open[(i - 1 + open.length) % open.length]);
      const p = xy(open[i]);
      const b = xy(open[(i + 1) % open.length]);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const off =
        len === 0
          ? Math.hypot(p[0] - a[0], p[1] - a[1])
          : Math.abs(
              (b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1]),
            ) / len;
      if (off < SPIKE_M) {
        open = [...open.slice(0, i), ...open.slice(i + 1)];
        changed = true;
        i -= 1;
      }
    }
  }
  return [...open, open[0]];
}

/** Twice the signed area; positive for rings with the region on their right (y down). */
function signedArea2(ring: XY[]): number {
  let sum = 0;
  for (let i = 1; i < ring.length; i += 1) {
    sum += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  }
  return sum;
}

/**
 * The canopies of each roof, by index into `roofs`: polygons of raised,
 * flat surface outside its footprint and joined to it. `others` are
 * footprints that are not extended but nothing may grow into (car parks).
 * Roofs off the grid get none.
 */
export function roofExtensions(
  grid: HeightGrid,
  roofs: readonly Footprint[],
  others: readonly Footprint[] = [],
): Map<number, Footprint[]> {
  const { width, height, heights } = grid;
  const owner = new Int32Array(width * height).fill(-1);
  const cells = roofs.map((roof, i) => rasterise(grid, roof, owner, i));
  others.forEach((o) => rasterise(grid, o, owner, roofs.length));

  const raised = (i: number): boolean => heights[i] >= MIN_HEIGHT_M;
  // Roofs the model shows: most of their cells raised.
  const raisedCells = new Array<number>(roofs.length).fill(0);
  for (let i = 0; i < owner.length; i += 1) {
    const o = owner[i];
    if (o >= 0 && o < roofs.length && raised(i)) raisedCells[o] += 1;
  }
  const trusted = cells.map(
    (n, i) => n >= MIN_ROOF_SQM && raisedCells[i] / n >= MIN_RAISED_SHARE,
  );
  // The top of each trusted roof: the 90th percentile of its cells.
  const roofHeights: number[][] = roofs.map(() => []);
  for (let i = 0; i < owner.length; i += 1) {
    const o = owner[i];
    if (o >= 0 && o < roofs.length && trusted[o] && raised(i)) {
      roofHeights[o].push(heights[i]);
    }
  }
  const roofTop = roofHeights.map((list) => {
    if (list.length === 0) return -Infinity;
    list.sort((a, b) => a - b);
    return list[Math.floor(0.9 * (list.length - 1))];
  });

  // Steps from the nearest footprint cell (4-neighbour, one step = 1 m).
  const reach = new Float32Array(width * height).fill(Infinity);
  const queue: number[] = [];
  for (let i = 0; i < owner.length; i += 1) {
    if (owner[i] >= 0) {
      reach[i] = 0;
      queue.push(i);
    }
  }
  for (let h = 0; h < queue.length; h += 1) {
    const i = queue[h];
    if (reach[i] >= MAX_REACH_M) continue;
    const r = Math.floor(i / width);
    const c = i % width;
    for (const [dc, dr] of NEIGHBOURS4) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= height || cc >= width) continue;
      const j = rr * width + cc;
      if (reach[j] > reach[i] + 1) {
        reach[j] = reach[i] + 1;
        queue.push(j);
      }
    }
  }

  // Flat: judged on the open ground around a cell, from the second cell out.
  // The model draws a wall up to a cell outward at roof height, so the
  // first cell may stand higher than a canopy fixed lower down the wall.
  const flat = (i: number): boolean => {
    if (reach[i] <= 1) return true;
    const r = Math.floor(i / width);
    const c = i % width;
    let lo = Infinity;
    let hi = -Infinity;
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= height || cc >= width) continue;
        const k = rr * width + cc;
        if (owner[k] !== -1 || reach[k] < 2 || !raised(k)) continue;
        lo = Math.min(lo, heights[k]);
        hi = Math.max(hi, heights[k]);
      }
    }
    return hi - lo <= MAX_STEP_M;
  };

  // Grow every trusted roof from its raised cells at once.
  const grown = new Int32Array(width * height).fill(-1);
  const front: number[] = [];
  for (let i = 0; i < owner.length; i += 1) {
    const o = owner[i];
    if (o >= 0 && o < roofs.length && trusted[o] && raised(i)) {
      grown[i] = o;
      front.push(i);
    }
  }
  for (let h = 0; h < front.length; h += 1) {
    const i = front[h];
    const r = Math.floor(i / width);
    const c = i % width;
    for (const [dc, dr] of NEIGHBOURS4) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= height || cc >= width) continue;
      const j = rr * width + cc;
      if (grown[j] !== -1 || owner[j] !== -1) continue;
      if (!raised(j) || reach[j] > MAX_REACH_M || !flat(j)) continue;
      if (heights[j] > roofTop[grown[i]] + MAX_ABOVE_ROOF_M) continue;
      grown[j] = grown[i];
      front.push(j);
    }
  }

  // Opening: a cell stays if its 3 × 3 neighbourhood is all footprint or
  // extension of the same roof, then the survivors grow back by one cell.
  const mine = (j: number, o: number): boolean =>
    owner[j] === o || (owner[j] === -1 && grown[j] === o);
  const core = new Uint8Array(width * height);
  for (let i = 0; i < owner.length; i += 1) {
    const o = grown[i];
    if (o < 0 || owner[i] !== -1) continue;
    const r = Math.floor(i / width);
    const c = i % width;
    let whole = true;
    for (let dr = -1; dr <= 1 && whole; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        const rr = r + dr;
        const cc = c + dc;
        if (
          rr < 0 ||
          cc < 0 ||
          rr >= height ||
          cc >= width ||
          !mine(rr * width + cc, o)
        ) {
          whole = false;
          break;
        }
      }
    }
    if (whole) core[i] = 1;
  }
  const kept = new Int32Array(width * height).fill(-1);
  for (let i = 0; i < owner.length; i += 1) {
    const o = grown[i];
    if (o < 0 || owner[i] !== -1) continue;
    const r = Math.floor(i / width);
    const c = i % width;
    let near = false;
    for (let dr = -1; dr <= 1 && !near; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= height || cc >= width) continue;
        const j = rr * width + cc;
        if (core[j] && grown[j] === o) {
          near = true;
          break;
        }
      }
    }
    if (near) kept[i] = o;
  }

  // Level pieces only: a ramp or a slope climbs across its piece.
  const seen = new Uint8Array(width * height);
  for (let start = 0; start < kept.length; start += 1) {
    const o = kept[start];
    if (o < 0 || seen[start]) continue;
    const piece = [start];
    seen[start] = 1;
    for (let h = 0; h < piece.length; h += 1) {
      const i = piece[h];
      const r = Math.floor(i / width);
      const c = i % width;
      for (const [dc, dr] of NEIGHBOURS4) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= height || cc >= width) continue;
        const j = rr * width + cc;
        if (seen[j] || kept[j] !== o) continue;
        seen[j] = 1;
        piece.push(j);
      }
    }
    // Judged beyond the first cell, which may carry the wall's height.
    const outer = piece.filter((i) => reach[i] >= 2);
    const levels = (outer.length > 0 ? outer : piece)
      .map((i) => heights[i])
      .sort((a, b) => a - b);
    const spread =
      levels[Math.floor(0.9 * (levels.length - 1))] -
      levels[Math.floor(0.1 * (levels.length - 1))];
    const median = levels[Math.floor(0.5 * (levels.length - 1))];
    if (spread > MAX_LEVEL_SPREAD_M || median < MIN_CANOPY_LEVEL_M) {
      for (const i of piece) kept[i] = -1;
    }
  }

  // The window of each extended roof: its footprint and its extension.
  const windows = new Map<number, [number, number, number, number]>();
  const widen = (o: number, c: number, r: number): void => {
    const w = windows.get(o);
    if (!w) windows.set(o, [c, r, c, r]);
    else {
      w[0] = Math.min(w[0], c);
      w[1] = Math.min(w[1], r);
      w[2] = Math.max(w[2], c);
      w[3] = Math.max(w[3], r);
    }
  };
  for (let i = 0; i < kept.length; i += 1) {
    if (kept[i] >= 0) widen(kept[i], i % width, Math.floor(i / width));
  }
  for (let i = 0; i < owner.length; i += 1) {
    if (windows.has(owner[i]))
      widen(owner[i], i % width, Math.floor(i / width));
  }
  const result = new Map<number, Footprint[]>();
  for (const [o, window] of windows) {
    const canopies = outlineCanopies(grid, roofs[o], owner, kept, o, window);
    if (canopies.length > 0) result.set(o, canopies);
  }
  return result;
}

/**
 * The roof's footprint cells and its extension traced as one region,
 * simplified, and the footprint taken out again: the canopies then meet
 * the wall exactly where the footprint draws it.
 */
function outlineCanopies(
  grid: HeightGrid,
  roof: Footprint,
  owner: Int32Array,
  kept: Int32Array,
  o: number,
  [c0, r0, c1, r1]: [number, number, number, number],
): Footprint[] {
  const { width } = grid;
  const rings = traceRegion(c1 - c0 + 1, r1 - r0 + 1, (c, r) => {
    const i = (r + r0) * width + c + c0;
    return owner[i] === o || kept[i] === o;
  }).map((ring) =>
    simplifyRing(ring, SIMPLIFY_M).map(([x, y]): XY => [x + c0, y + r0]),
  );
  const outers = rings.filter((r) => signedArea2(r) > 0);
  const holes = rings.filter((r) => signedArea2(r) < 0);
  const roofShape = footprintShape(roof);
  if (!roofShape) return [];
  const canopies: Footprint[] = [];
  for (const outer of outers) {
    const mineHoles = holes.filter((h) =>
      insideRings([outer], h[0][0], h[0][1]),
    );
    // Geographic rings run counter-clockwise; flipping y turns the
    // traced orientation around, so the outer ring is reversed.
    const region = footprintShape({
      ring: [...outer].reverse().map((p) => toLonLat(grid, p)),
      holes: mineHoles.map((h) =>
        [...h].reverse().map((p) => toLonLat(grid, p)),
      ),
    });
    if (!region) continue;
    const rest = shapeWithout(region, roofShape);
    if (!rest) continue;
    for (const piece of shapeFootprints(rest)) {
      const part = prepareFootprint({
        ring: withoutSpikes(piece.ring),
        ...(piece.holes?.length
          ? { holes: piece.holes.map((h) => withoutSpikes(h)) }
          : {}),
      });
      if (part && isRoofPart(part, OFFICIAL_PART_WIDTH_M)) {
        canopies.push({
          ring: part.ring,
          ...(part.holes?.length ? { holes: part.holes } : {}),
        });
      }
    }
  }
  return canopies;
}
