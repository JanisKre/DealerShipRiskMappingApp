import { describe, expect, it } from "vitest";
import type { Pt } from "./geometry";
import { atEdge, cropAround, neighbours, tilesInCrop } from "./mosaic";

const site = new Set(
  [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => `BY-osm1__${r}_${c}`)),
);
const box = (x: number, y: number, w = 40, h = 20): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

describe("neighbours", () => {
  it("places the tile to the east on the right and the one to the south below", () => {
    const around = neighbours("BY-osm1__1_1", site);
    expect(around).toHaveLength(8);
    expect(around).toContainEqual({ stem: "BY-osm1__1_2", dx: 640, dy: 0 });
    expect(around).toContainEqual({ stem: "BY-osm1__2_1", dx: 0, dy: 640 });
  });

  it("names only tiles that exist, never another site's", () => {
    expect(
      neighbours("BY-osm1__0_0", site)
        .map((x) => x.stem)
        .sort(),
    ).toEqual(["BY-osm1__0_1", "BY-osm1__1_0", "BY-osm1__1_1"]);
    expect(neighbours("BY-osm2__0_0", site)).toEqual([]);
    expect(neighbours("no tile name", site)).toEqual([]);
  });
});

describe("cropAround", () => {
  it("centres the box and keeps at least 16 m in view", () => {
    expect(cropAround(box(300, 300))).toEqual({ x: 240, y: 230, size: 160 });
  });

  it("grows with a long vehicle", () => {
    expect(cropAround(box(100, 300, 180, 30)).size).toBe(360);
  });
});

describe("atEdge", () => {
  it("tells a cut vehicle from a whole one", () => {
    expect(atEdge(box(300, 300))).toBe(false);
    expect(atEdge(box(598, 300))).toBe(true);
    expect(atEdge(box(300, -2))).toBe(true);
  });
});

describe("tilesInCrop", () => {
  it("shows one tile for a box in the middle", () => {
    const crop = cropAround(box(300, 300));
    expect(tilesInCrop("BY-osm1__1_1", crop, site).map((x) => x.stem)).toEqual([
      "BY-osm1__1_1",
    ]);
  });

  it("adds the neighbours of a box cut at a corner", () => {
    const crop = cropAround(box(610, 625, 30, 15));
    expect(
      tilesInCrop("BY-osm1__1_1", crop, site)
        .map((x) => x.stem)
        .sort(),
    ).toEqual(["BY-osm1__1_1", "BY-osm1__1_2", "BY-osm1__2_1", "BY-osm1__2_2"]);
  });
});
