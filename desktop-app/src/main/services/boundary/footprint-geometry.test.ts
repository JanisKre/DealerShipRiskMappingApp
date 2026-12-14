import { describe, expect, it } from "vitest";
import { unprojectPoint, type LonLat } from "./boundary-geometry";
import {
  boundsShape,
  footprintShape,
  hostWithin,
  prepareFootprint,
  prepareShape,
  shapeFootprints,
  shapeWithout,
  sharedSqm,
  unitedShape,
  type PreparedFootprint,
} from "./footprint-geometry";

const ORIGIN: LonLat = [8.51, 49.45];

/** A closed ring from corners in metres east/north of the origin. */
function ring(...corners: Array<[number, number]>): LonLat[] {
  const points = corners.map((p) => unprojectPoint(p, ORIGIN));
  return [...points, points[0]];
}
const rect = (w: number, s: number, e: number, n: number): LonLat[] =>
  ring([w, s], [e, s], [e, n], [w, n]);
/**
 * Areas are measured on the sphere, the fixtures laid out with the app's
 * flat metres per degree; the two differ by a quarter of a per cent.
 */
function expectSqm(actual: number | null | undefined, expected: number): void {
  expect(actual).toBeGreaterThan(expected * 0.99);
  expect(actual).toBeLessThan(expected * 1.01);
}
function prepared(outline: LonLat[], holes?: LonLat[][]): PreparedFootprint {
  const footprint = prepareFootprint({ ring: outline, holes });
  if (!footprint) throw new Error("not a footprint");
  return footprint;
}

describe("prepareFootprint", () => {
  it("measures a footprint, less its courtyards", () => {
    expectSqm(prepared(rect(0, 0, 40, 20)).sqm, 800);
    expectSqm(prepared(rect(0, 0, 40, 20), [rect(10, 5, 20, 15)]).sqm, 700);
  });

  it("refuses a ring that is not closed or has no area", () => {
    expect(
      prepareFootprint({ ring: rect(0, 0, 40, 20).slice(0, 3) }),
    ).toBeNull();
    expect(
      prepareFootprint({ ring: ring([0, 0], [10, 0], [20, 0]) }),
    ).toBeNull();
    expect(footprintShape({ ring: [] })).toBeNull();
  });
});

describe("sharedSqm", () => {
  const hall = prepared(rect(0, 0, 40, 20));

  it("is nothing for footprints apart or sharing only a wall", () => {
    expect(sharedSqm(hall, prepared(rect(100, 0, 120, 20)))).toBe(0);
    expect(sharedSqm(hall, prepared(rect(40, 0, 60, 20)))).toBe(0);
    // Drawn a hand's breadth into the neighbour, as two surveys do.
    expect(sharedSqm(hall, prepared(rect(39.9, 0, 60, 20)))).toBe(0);
  });

  it("is the smaller footprint when one lies in the other", () => {
    const part = prepared(rect(5, 5, 15, 15));
    expect(sharedSqm(hall, part)).toBe(part.sqm);
    expect(sharedSqm(part, hall)).toBe(part.sqm);
    // The same outline from a second source, a few centimetres off.
    const again = prepared(rect(0.1, -0.1, 40.1, 19.9));
    expect(sharedSqm(hall, again)).toBe(hall.sqm);
  });

  it("measures footprints that cut each other", () => {
    expectSqm(sharedSqm(hall, prepared(rect(30, 10, 60, 40))), 100);
    // A cross: no corner of either lies in the other.
    expectSqm(sharedSqm(hall, prepared(rect(15, -10, 25, 30))), 200);
  });

  it("does not count a courtyard as shared", () => {
    const block = prepared(rect(0, 0, 40, 40), [rect(10, 10, 30, 30)]);
    expect(sharedSqm(block, prepared(rect(15, 15, 25, 25)))).toBe(0);
    expectSqm(sharedSqm(block, prepared(rect(0, 0, 40, 5))), 200);
  });
});

describe("hostWithin", () => {
  const hall = prepared(rect(0, 0, 40, 20));
  const shed = prepared(rect(100, 0, 110, 10));

  it("finds the footprint a second outline of the same building lies in", () => {
    expect(hostWithin(prepared(rect(1, 1, 41, 21)), [shed, hall], 2)).toBe(1);
  });

  it("refuses an outline that reaches further than the margin", () => {
    expect(hostWithin(prepared(rect(0, 0, 46, 20)), [hall], 2)).toBe(-1);
    expect(hostWithin(prepared(rect(0, 0, 46, 20)), [hall], 6)).toBe(0);
  });

  it("refuses a lean-to that stands beside the footprint", () => {
    expect(hostWithin(prepared(rect(40, 0, 41.5, 20)), [hall], 2)).toBe(-1);
  });

  it("refuses a building standing in a courtyard", () => {
    const block = prepared(rect(0, 0, 40, 40), [rect(10, 10, 30, 30)]);
    expect(hostWithin(prepared(rect(12, 12, 28, 28)), [block], 2)).toBe(-1);
  });

  it("checks long walls along their length, not only at the corners", () => {
    // Two halls with a 10 m gap; the outline's corners all lie in a hall.
    const west = prepared(rect(0, 0, 20, 20));
    const east = prepared(rect(30, 0, 50, 20));
    expect(hostWithin(prepared(rect(1, 1, 49, 19)), [west, east], 2)).toBe(-1);
  });

  it("uses the middle of a corner for an L whose centre lies outside", () => {
    const angle = ring([0, 0], [40, 0], [40, 5], [5, 5], [5, 40], [0, 40]);
    expect(hostWithin(prepared(angle), [prepared(angle)], 2)).toBe(0);
  });
});

describe("union and difference", () => {
  const hall = prepared(rect(0, 0, 40, 20));

  it("unites an extension with its hall into one outline", () => {
    const united = unitedShape(hall.shape, prepared(rect(40, 0, 50, 10)).shape);
    const [whole, ...more] = united ? prepareShape(united) : [];
    expect(more).toHaveLength(0);
    expectSqm(whole.sqm, 900);
  });

  it("leaves what one footprint has beyond the other", () => {
    const rest = shapeWithout(prepared(rect(30, 0, 60, 20)).shape, hall.shape);
    expect(rest && shapeFootprints(rest)).toHaveLength(1);
    expectSqm(rest && prepareShape(rest)[0].sqm, 400);
    expect(
      shapeWithout(prepared(rect(5, 5, 15, 15)).shape, hall.shape),
    ).toBeNull();
  });

  it("has no rectangle for bounds without area", () => {
    expect(boundsShape([8.5, 49.4, 8.5, 49.5])).toBeNull();
    expect(boundsShape([8.5, 49.4, 8.6, 49.5])).not.toBeNull();
  });
});
