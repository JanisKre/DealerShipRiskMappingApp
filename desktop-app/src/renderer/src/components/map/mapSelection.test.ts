import { describe, expect, it } from "vitest";
import type { AnalyzedDealership, BoundaryResult } from "@shared/types";
import {
  allRowsSelected,
  frozenOrder,
  boundaryReviewQueue,
  geometryBounds,
  siteInView,
  withSelected,
} from "./mapSelection";

function site(id: string, reviewRequired = false): AnalyzedDealership {
  return {
    id,
    name: `Autohaus ${id}`,
    lat: 51,
    lon: 7,
    ...(reviewRequired
      ? { boundary: { reviewRequired: true } as BoundaryResult }
      : {}),
  } as AnalyzedDealership;
}

describe("withSelected", () => {
  const all = [site("a"), site("b"), site("c")];

  it("adds the selected site when a filter hides it", () => {
    expect(withSelected([all[0]], all, "c").map((d) => d.id)).toEqual([
      "a",
      "c",
    ]);
  });

  it("keeps the visible list as it is otherwise", () => {
    const visible = [all[0], all[2]];
    expect(withSelected(visible, all, "c")).toBe(visible);
    expect(withSelected(visible, all, null)).toBe(visible);
    expect(withSelected(visible, all, "gone")).toBe(visible);
  });
});

describe("boundaryReviewQueue", () => {
  it("lists only the visible sites that need a check, in order", () => {
    const visible = [site("a", true), site("b"), site("c", true)];
    expect(boundaryReviewQueue(visible)).toEqual(["a", "c"]);
  });

  it("does not ask about sites the filter hides", () => {
    // "h" needs a check but is filtered out, so it is not in `visible`.
    expect(boundaryReviewQueue([site("a")])).toEqual([]);
  });
});

describe("geometryBounds", () => {
  it("spans every ring of a multipolygon as [[south, west], [north, east]]", () => {
    expect(
      geometryBounds({
        type: "MultiPolygon",
        coordinates: [
          [
            [
              [7, 51],
              [7.2, 51],
              [7.2, 51.1],
              [7, 51],
            ],
          ],
          [
            [
              [6.9, 50.9],
              [7, 50.9],
              [7, 51],
              [6.9, 50.9],
            ],
          ],
        ],
      }),
    ).toEqual([
      [50.9, 6.9],
      [51.1, 7.2],
    ]);
  });

  it("returns null for an empty geometry", () => {
    expect(geometryBounds({ type: "Polygon", coordinates: [] })).toBeNull();
  });
});

describe("siteInView", () => {
  /** A site with a square outline of 0.002° around its point. */
  function lot(id: string, lat: number, lon: number): AnalyzedDealership {
    const d = 0.001;
    return {
      id,
      name: `Autohaus ${id}`,
      lat,
      lon,
      boundary: {
        polygon: {
          type: "Polygon",
          coordinates: [
            [
              [lon - d, lat - d],
              [lon + d, lat - d],
              [lon + d, lat + d],
              [lon - d, lat + d],
              [lon - d, lat - d],
            ],
          ],
        },
      } as BoundaryResult,
    } as AnalyzedDealership;
  }
  const view = { south: 51.02, north: 51.04, west: 13.77, east: 13.8 };

  it("takes the only location whose outline is in view", () => {
    expect(
      siteInView([lot("far", 52.5, 13.4), lot("a", 51.03, 13.78)], view),
    ).toBe("a");
  });

  it("takes the one nearest to the centre of the view when there are several", () => {
    const sites = [lot("edge", 51.021, 13.771), lot("centre", 51.031, 13.786)];
    expect(siteInView(sites, view)).toBe("centre");
  });

  it("counts an outline that reaches into the view although its point lies outside", () => {
    expect(siteInView([lot("a", 51.0195, 13.78)], view)).toBe("a");
  });

  it("finds none when no outline is in view, the view is unknown, or a site has no outline", () => {
    expect(siteInView([lot("far", 52.5, 13.4)], view)).toBeNull();
    expect(siteInView([lot("a", 51.03, 13.78)], null)).toBeNull();
    const bare = { ...lot("a", 51.03, 13.78), boundary: undefined };
    expect(siteInView([bare as AnalyzedDealership], view)).toBeNull();
  });
});

describe("allRowsSelected", () => {
  it("compares with the rows the list shows, not the whole portfolio", () => {
    // Search shows two of ten sites, both ticked: "Deselect all" applies.
    expect(allRowsSelected(new Set(["a", "b"]), ["a", "b"])).toBe(true);
    expect(allRowsSelected(new Set(["a"]), ["a", "b"])).toBe(false);
  });

  it("is false for an empty list", () => {
    expect(allRowsSelected(new Set(), [])).toBe(false);
  });
});

describe("frozenOrder", () => {
  it("keeps shown rows in place and appends new ones", () => {
    expect(frozenOrder(["b", "a", "c"], ["a", "d", "b", "c"])).toEqual([
      "b",
      "a",
      "c",
      "d",
    ]);
    expect(frozenOrder(["b", "x"], ["a", "b"])).toEqual(["b", "a"]);
    expect(frozenOrder(null, ["a", "b"])).toEqual(["a", "b"]);
  });
});
