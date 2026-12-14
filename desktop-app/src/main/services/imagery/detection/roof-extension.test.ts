import { describe, expect, it } from "vitest";
import type { Footprint } from "../../boundary/footprint-geometry";
import { prepareFootprint, sharedSqm } from "../../boundary/footprint-geometry";
import type { HeightGrid } from "../../geodata/object-heights.service";
import { fromUtm } from "../../boundary/utm";
import { roofExtensions, simplifyRing, traceRegion } from "./roof-extension";

// A local frame on a UTM 33 grid: x east, y south, metres from the corner.
const ZONE = 33;
const WEST = 400_000;
const NORTH = 5_800_000;
const SIZE = 80;
const at = (x: number, y: number): [number, number] =>
  fromUtm(WEST + x, NORTH - y, ZONE);
const rect = (x0: number, y0: number, x1: number, y1: number): Footprint => ({
  ring: [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)],
});

/** Heights by cell (column, row). */
function grid(height: (c: number, r: number) => number): HeightGrid {
  const heights = new Float32Array(SIZE * SIZE);
  for (let r = 0; r < SIZE; r += 1) {
    for (let c = 0; c < SIZE; c += 1) heights[r * SIZE + c] = height(c, r);
  }
  return {
    zone: ZONE,
    west: WEST,
    north: NORTH,
    width: SIZE,
    height: SIZE,
    heights,
  };
}

// A 30 × 20 m hall.
const hall = rect(20, 20, 50, 40);
const inHall = (c: number, r: number): boolean =>
  c >= 20 && c < 50 && r >= 20 && r < 40;
/** The strip east of the hall, `width` metres out. */
const eastStrip = (c: number, r: number, width = 5): boolean =>
  c >= 50 && c < 50 + width && r >= 20 && r < 40;

function sqm(footprints: Footprint[]): number {
  return footprints.reduce((s, f) => s + (prepareFootprint(f)?.sqm ?? 0), 0);
}

describe("roofExtensions", () => {
  it("adds a canopy at roof height beside the wall, outside the footprint", () => {
    const heights = grid((c, r) => (inHall(c, r) || eastStrip(c, r) ? 6 : 0));
    const canopies = roofExtensions(heights, [hall]).get(0) ?? [];
    expect(canopies).toHaveLength(1);
    // 5 × 20 m, give or take the traced corners.
    expect(sqm(canopies)).toBeGreaterThan(85);
    expect(sqm(canopies)).toBeLessThan(115);
    const shared = sharedSqm(
      prepareFootprint(canopies[0])!,
      prepareFootprint(hall)!,
    );
    expect(shared).toBeLessThan(1);
  });

  it("keeps a canopy fixed lower down the wall", () => {
    // Hall 8 m; the model draws the wall a cell outward at roof height.
    const heights = grid((c, r) =>
      inHall(c, r) || (c === 50 && r >= 20 && r < 40)
        ? 8
        : eastStrip(c, r)
          ? 4
          : 0,
    );
    expect(sqm(roofExtensions(heights, [hall]).get(0) ?? [])).toBeGreaterThan(
      80,
    );
  });

  it("ignores the one-cell rim the surface model draws around a wall", () => {
    const heights = grid((c, r) =>
      c >= 19 && c < 51 && r >= 19 && r < 41 ? 6 : 0,
    );
    expect(roofExtensions(heights, [hall]).size).toBe(0);
  });

  it("does not grow into tree crowns, a ramp or anything above the roof", () => {
    const tree = grid((c, r) =>
      inHall(c, r) ? 6 : eastStrip(c, r) ? 3 + ((c * 7 + r * 3) % 5) : 0,
    );
    expect(roofExtensions(tree, [hall]).size).toBe(0);
    const ramp = grid((c, r) =>
      inHall(c, r) ? 6 : eastStrip(c, r) ? 2.5 + (r - 20) * 0.2 : 0,
    );
    expect(roofExtensions(ramp, [hall]).size).toBe(0);
    const above = grid((c, r) => (inHall(c, r) ? 6 : eastStrip(c, r) ? 9 : 0));
    expect(roofExtensions(above, [hall]).size).toBe(0);
    // A hedge, or vans parked along the wall during the survey flight.
    const low = grid((c, r) => (inHall(c, r) ? 6 : eastStrip(c, r) ? 3 : 0));
    expect(roofExtensions(low, [hall]).size).toBe(0);
  });

  it("does not reach past its limit or into another building", () => {
    const wide = grid((c, r) => (inHall(c, r) || eastStrip(c, r, 20) ? 6 : 0));
    const reach = sqm(roofExtensions(wide, [hall]).get(0) ?? []);
    expect(reach).toBeLessThan(8 * 20 + 25);
    const neighbour = rect(50, 18, 60, 42);
    expect(roofExtensions(wide, [hall], [neighbour]).size).toBe(0);
  });

  it("leaves houses alone: balconies and garages are not canopies", () => {
    // A 12 × 10 m house with a 3 m deep balcony along it.
    const house = rect(20, 20, 32, 30);
    const heights = grid((c, r) =>
      c >= 20 && c < 32 && r >= 20 && r < 33 ? 7 : 0,
    );
    expect(roofExtensions(heights, [house]).size).toBe(0);
  });

  it("leaves a building alone that the model does not show", () => {
    // Built after the survey flight: its own cells are ground.
    const heights = grid((c, r) => (eastStrip(c, r) ? 6 : 0));
    expect(roofExtensions(heights, [hall]).size).toBe(0);
  });

  it("returns nothing for roofs off the grid or cells without data", () => {
    const empty = grid(() => NaN);
    expect(roofExtensions(empty, [hall]).size).toBe(0);
    expect(
      roofExtensions(
        grid(() => 6),
        [rect(200, 200, 230, 220)],
      ).size,
    ).toBe(0);
  });
});

describe("traceRegion", () => {
  it("traces a block with a hole as an outer ring and a hole", () => {
    const rings = traceRegion(
      5,
      5,
      (c, r) => c >= 1 && c <= 3 && r >= 1 && r <= 3 && !(c === 2 && r === 2),
    );
    expect(rings).toHaveLength(2);
    const lengths = rings.map((r) => r.length - 1).sort();
    expect(lengths).toEqual([4, 4]);
  });

  it("keeps cells that touch at a corner apart", () => {
    const rings = traceRegion(
      2,
      2,
      (c, r) => (c === 0 && r === 0) || (c === 1 && r === 1),
    );
    expect(rings).toHaveLength(2);
  });
});

describe("simplifyRing", () => {
  it("straightens a staircase within the tolerance", () => {
    const stairs: [number, number][] = [[0, 0]];
    for (let i = 1; i <= 10; i += 1) {
      stairs.push([i, i - 1], [i, i]);
    }
    stairs.push([0, 10], [0, 0]);
    const simple = simplifyRing(stairs, 1.2);
    expect(simple.length).toBeLessThan(stairs.length / 3);
    expect(simple[0]).toEqual(simple[simple.length - 1]);
  });
});
