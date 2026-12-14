import { describe, expect, it } from "vitest";
import { unprojectPoint, type LonLat } from "../../boundary/boundary-geometry";
import { prepareFootprint } from "../../boundary/footprint-geometry";
import {
  addsRoof,
  coveredShare,
  dissolveOutlines,
  footprintCover,
  OSM_PART_WIDTH_M,
} from "./roof-outlines";

const ORIGIN: LonLat = [8.51, 49.45];

function ring(...corners: Array<[number, number]>): LonLat[] {
  const points = corners.map((p) => unprojectPoint(p, ORIGIN));
  return [...points, points[0]];
}
const rect = (w: number, s: number, e: number, n: number): LonLat[] =>
  ring([w, s], [e, s], [e, n], [w, n]);
const sqm = (outline: { ring: LonLat[]; holes?: LonLat[][] }): number =>
  prepareFootprint(outline)?.sqm ?? 0;
/** Areas on the sphere against fixtures in flat metres: within 1 %. */
function expectSqm(actual: number, expected: number): void {
  expect(actual).toBeGreaterThan(expected * 0.99);
  expect(actual).toBeLessThan(expected * 1.01);
}
const cover = (...rings: LonLat[][]): ReturnType<typeof footprintCover> =>
  footprintCover(rings.map((r) => ({ ring: r })));

const hall = rect(0, 0, 40, 20);
// An L whose centre (20, 20) lies in the yard, not in the building.
const angle = ring([0, 0], [40, 0], [40, 8], [8, 8], [8, 40], [0, 40]);

describe("coveredShare", () => {
  it("is the share of a footprint that others hold", () => {
    const held = cover(rect(0, 0, 20, 20), rect(20, 0, 30, 20));
    expect(coveredShare({ ring: hall }, held)).toBeCloseTo(0.75, 2);
    expect(coveredShare({ ring: rect(100, 0, 110, 10) }, held)).toBe(0);
    expect(coveredShare({ ring: rect(2, 2, 18, 18) }, held)).toBe(1);
  });
});

describe("addsRoof", () => {
  const halls = cover(hall);

  it("is true for a building of its own and for one beside a wall", () => {
    expect(addsRoof({ ring: rect(100, 0, 120, 20) }, halls)).toBe(true);
    expect(addsRoof({ ring: rect(40, 0, 60, 20) }, halls)).toBe(true);
  });

  it("is false for a second outline of the same building", () => {
    expect(addsRoof({ ring: rect(0.3, -0.2, 40.2, 20.1) }, halls)).toBe(false);
    // A building part recorded on top of its building.
    expect(addsRoof({ ring: rect(5, 5, 20, 15) }, halls)).toBe(false);
  });

  it("is false for the second outline of an L-shaped building", () => {
    expect(addsRoof({ ring: angle }, cover(angle))).toBe(false);
  });

  it("is true for a building in another one's courtyard", () => {
    const block = { ring: rect(0, 0, 40, 40), holes: [rect(10, 10, 30, 30)] };
    expect(
      addsRoof({ ring: rect(14, 14, 26, 26) }, footprintCover([block])),
    ).toBe(true);
  });

  it("is true for an outline with an extension the cover lacks", () => {
    expect(addsRoof({ ring: rect(0, 0, 52, 20) }, halls)).toBe(true);
  });

  it("is false for a rim narrower than the source draws exactly", () => {
    // 1.5 m wider on one side: the same wall, drawn twice.
    expect(addsRoof({ ring: rect(0, 0, 41.5, 20) }, halls)).toBe(false);
    // 4 m: a canopy between official sources, a traced wall for OSM.
    expect(addsRoof({ ring: rect(0, 0, 44, 20) }, halls)).toBe(true);
    expect(
      addsRoof({ ring: rect(0, 0, 44, 20) }, halls, OSM_PART_WIDTH_M),
    ).toBe(false);
  });
});

describe("dissolveOutlines", () => {
  it("draws separate buildings as they are", () => {
    const outlines = dissolveOutlines([
      { ring: hall, data: "hall" },
      { ring: rect(40, 0, 60, 20), data: "neighbour" },
      { ring: rect(100, 0, 110, 10), holes: [rect(102, 2, 108, 8)], data: "c" },
    ]);
    expect(outlines.map((o) => o.data)).toEqual(["hall", "neighbour", "c"]);
    expect(outlines[0].ring).toBe(hall);
    expect(outlines[2].holes).toHaveLength(1);
    expect(outlines.every((o) => o.absorbed.length === 0)).toBe(true);
  });

  it("draws one building from two sources once, with the first outline", () => {
    const outlines = dissolveOutlines([
      { ring: hall, data: "cadastre" },
      { ring: rect(1, 0.5, 41, 20.5), data: "osm", widthM: OSM_PART_WIDTH_M },
    ]);
    expect(outlines).toHaveLength(1);
    expect(outlines[0].ring).toBe(hall);
    expect(outlines[0].absorbed).toEqual(["osm"]);
  });

  it("draws an L-shaped building from two sources once", () => {
    const outlines = dissolveOutlines([
      { ring: angle, data: "tiles" },
      { ring: angle.map(([lon, lat]): LonLat => [lon, lat]), data: "state" },
    ]);
    expect(outlines).toHaveLength(1);
  });

  it("widens an outline by the extension another source shows", () => {
    const outlines = dissolveOutlines([
      { ring: hall, data: "cadastre" },
      { ring: rect(0, 0, 55, 20), data: "osm", widthM: OSM_PART_WIDTH_M },
    ]);
    expect(outlines).toHaveLength(1);
    expect(outlines[0].data).toBe("cadastre");
    expect(outlines[0].absorbed).toEqual(["osm"]);
    expectSqm(sqm(outlines[0]), 55 * 20);
  });

  it("does not take a shifted copy for an extension", () => {
    // Traced 4 m to the east: it adds a strip there and misses one in the west.
    const outlines = dissolveOutlines([
      { ring: hall, data: "cadastre" },
      { ring: rect(4, 0, 44, 20), data: "osm" },
    ]);
    expect(outlines).toHaveLength(1);
    expectSqm(sqm(outlines[0]), 800);
  });

  it("keeps the units of a terrace apart under one block outline", () => {
    const units = [0, 10, 20, 30].map((x) => ({
      ring: rect(x, 0, x + 10, 12),
      data: `unit ${x}`,
    }));
    const outlines = dissolveOutlines([
      ...units,
      { ring: rect(0, 0, 40, 12), data: "block", widthM: OSM_PART_WIDTH_M },
    ]);
    expect(outlines).toHaveLength(4);
    expect(outlines.flatMap((o) => o.absorbed)).toEqual(["block"]);
  });

  it("draws what a block outline adds beside the units as a roof of its own", () => {
    const outlines = dissolveOutlines([
      { ring: rect(0, 0, 10, 12), data: "unit a" },
      { ring: rect(10, 0, 20, 12), data: "unit b" },
      { ring: rect(0, 0, 32, 12), data: "block", widthM: OSM_PART_WIDTH_M },
    ]);
    expect(outlines).toHaveLength(3);
    expect(outlines[2].data).toBe("block");
    expectSqm(sqm(outlines[2]), 12 * 12);
  });

  it("keeps a neighbour that cuts a little into the next building", () => {
    const outlines = dissolveOutlines([
      { ring: hall, data: "hall" },
      { ring: rect(39.5, 0, 46, 8), data: "shed", widthM: OSM_PART_WIDTH_M },
    ]);
    expect(outlines.map((o) => o.data)).toEqual(["hall", "shed"]);
    // Drawn up to the hall's wall, not into it.
    expectSqm(sqm(outlines[1]), 6 * 8);
    expectSqm(sqm(outlines[0]), 800);
  });

  it("leaves out a ring that is no footprint", () => {
    expect(dissolveOutlines([{ ring: hall.slice(0, 2), data: 1 }])).toEqual([]);
  });
});
