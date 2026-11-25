import { describe, expect, it } from "vitest";
import { area } from "@turf/area";
import type { BoundaryResult, Polygon } from "./types";
import {
  addParcels,
  addressesOf,
  coveredShare,
  manualBoundary,
  MANUAL_PARCELS_PROVIDER,
  mergeParcels,
  parcelAtPoint,
  parcelKey,
  removeParcel,
  tapUndoesLastTap,
  toggleParcel,
  withoutSlivers,
  type PickerParcel,
} from "./parcel-picker";

/** A rectangle of `w` × `h` grid steps (1e-4°, about 7 × 11 m at 50° N). */
function rect(x: number, y: number, w = 1, h = 1): [number, number][] {
  const s = 1e-4;
  const lon = 8 + x * s;
  const lat = 50 + y * s;
  return [
    [lon, lat],
    [lon + w * s, lat],
    [lon + w * s, lat + h * s],
    [lon, lat + h * s],
    [lon, lat],
  ];
}

function parcel(x: number, y: number, w = 1, h = 1): PickerParcel {
  const ring = rect(x, y, w, h);
  return {
    ring,
    areaSqm: Math.abs(area({ type: "Polygon", coordinates: [ring] })),
    street: false,
  };
}

const lot: Polygon = { type: "Polygon", coordinates: [rect(0, 0, 2, 1)] };

function areaOf(geometry: { type: string }): number {
  return Math.abs(area(geometry as never));
}

describe("parcelAtPoint", () => {
  it("returns the parcel under the point, the smaller one when nested", () => {
    const big = parcel(0, 0, 4, 4);
    const small = parcel(1, 1);
    expect(parcelAtPoint([big, small], [8 + 1.5e-4, 50 + 1.5e-4])).toBe(small);
    expect(parcelAtPoint([big, small], [8 + 3.5e-4, 50 + 3.5e-4])).toBe(big);
    expect(parcelAtPoint([big, small], [9, 51])).toBeNull();
  });
});

describe("toggleParcel", () => {
  it("adds a neighbouring parcel as one outline without a seam", () => {
    const result = toggleParcel(lot, parcel(2, 0));
    expect(result.action).toBe("added");
    if (result.action !== "added") return;
    expect(result.geometry.type).toBe("Polygon");
    expect(areaOf(result.geometry)).toBeCloseTo(areaOf(lot) * 1.5, 0);
  });

  it("adds a parcel across the street as a second part", () => {
    const result = toggleParcel(lot, parcel(0, 3));
    expect(result.action).toBe("added");
    if (result.action === "added") {
      expect(result.geometry.type).toBe("MultiPolygon");
    }
  });

  it("takes a parcel that lies inside out again", () => {
    const result = toggleParcel(lot, parcel(1, 0));
    expect(result.action).toBe("removed");
    if (result.action !== "removed") return;
    expect(areaOf(result.geometry)).toBeCloseTo(areaOf(lot) / 2, 0);
  });

  it("undoes an add with a second tap", () => {
    const neighbour = parcel(2, 0);
    const added = toggleParcel(lot, neighbour);
    if (added.action !== "added") throw new Error("not added");
    const removed = toggleParcel(added.geometry, neighbour);
    expect(removed.action).toBe("removed");
    if (removed.action === "removed") {
      expect(areaOf(removed.geometry)).toBeCloseTo(areaOf(lot), 0);
    }
  });

  it("refuses to take out the last parcel", () => {
    const only = parcel(0, 0, 2, 1);
    expect(toggleParcel(lot, only)).toEqual({ action: "lastParcel" });
  });

  it("adds a parcel that is less than half inside", () => {
    // Three steps wide, one of them inside the lot.
    const result = toggleParcel(lot, parcel(1, 0, 3, 1));
    expect(result.action).toBe("added");
  });
});

describe("coveredShare", () => {
  it("is the share of the parcel inside the outline", () => {
    expect(coveredShare(parcel(1, 0, 2, 1), lot)).toBeCloseTo(0.5, 2);
    expect(coveredShare(parcel(5, 5), lot)).toBe(0);
  });
});

describe("addParcels / removeParcel", () => {
  it("adds several parcels at once", () => {
    const geometry = addParcels(lot, [parcel(2, 0), parcel(3, 0)]);
    expect(areaOf(geometry)).toBeCloseTo(areaOf(lot) * 2, 0);
  });

  it("leaves a hole for a parcel taken out of the middle", () => {
    const block: Polygon = {
      type: "Polygon",
      coordinates: [rect(0, 0, 3, 3)],
    };
    const rest = removeParcel(block, parcel(1, 1));
    expect(rest?.type).toBe("Polygon");
    if (rest?.type === "Polygon") expect(rest.coordinates).toHaveLength(2);
  });

  it("drops a seam of thin holes between traced neighbours", () => {
    // A 3 × 1 step outline with a hole 2 steps long and 0.3 m high.
    const outer = rect(0, 0, 3, 1);
    const seam: [number, number][] = [
      [8 + 0.5e-4, 50 + 0.5e-4],
      [8 + 0.5e-4, 50 + 0.5e-4 + 2.7e-6],
      [8 + 2.5e-4, 50 + 0.5e-4 + 2.7e-6],
      [8 + 2.5e-4, 50 + 0.5e-4],
      [8 + 0.5e-4, 50 + 0.5e-4],
    ];
    const cleaned = withoutSlivers({
      type: "Polygon",
      coordinates: [outer, seam],
    });
    expect(cleaned?.type).toBe("Polygon");
    if (cleaned?.type === "Polygon")
      expect(cleaned.coordinates).toHaveLength(1);
  });

  it("adds a narrow strip parcel tapped on its own", () => {
    // Two steps long, 0.05 steps (about half a metre) wide, apart from the
    // lot: it used to be dropped as a sliver, so the tap changed nothing.
    const strip = parcel(0, 3, 2, 0.05);
    const result = toggleParcel(lot, strip);
    expect(result.action).toBe("added");
    if (result.action !== "added") return;
    expect(result.geometry.type).toBe("MultiPolygon");
    expect(areaOf(result.geometry)).toBeCloseTo(areaOf(lot) + strip.areaSqm, 0);
  });

  it("takes a narrow strip parcel out of the middle as a hole", () => {
    const block: Polygon = {
      type: "Polygon",
      coordinates: [rect(0, 0, 3, 3)],
    };
    const strip = parcel(1, 1.5, 1, 0.05);
    const result = toggleParcel(block, strip);
    expect(result.action).toBe("removed");
    if (result.action !== "removed") return;
    expect(areaOf(result.geometry)).toBeCloseTo(
      areaOf(block) - strip.areaSqm,
      0,
    );
  });

  it("drops the sliver a slightly shifted shared line leaves", () => {
    const shifted = parcel(0, 0, 2, 1);
    shifted.ring = shifted.ring.map(([lon, lat]) => [lon + 1e-9, lat]);
    expect(removeParcel(lot, shifted)).toBeNull();
  });
});

describe("mergeParcels", () => {
  it("keeps known parcels and appends only new rings", () => {
    const a = parcel(0, 0);
    const b = parcel(1, 0);
    expect(mergeParcels([a], [{ ...a }, b])).toEqual([a, b]);
  });
});

describe("manualBoundary", () => {
  const prev: BoundaryResult = {
    source: "alkis",
    provider: "alkis-site-core",
    label: "ALKIS parcel + 2 adjacent",
    polygon: lot,
    areaSqm: 1,
    confidence: 0.6,
    reviewRequired: true,
  };

  it("marks picked parcels as a manual outline with cadastre evidence", () => {
    const next = manualBoundary(prev, lot, {
      origin: "cadastre",
      addresses: ["Kirchstraße 4, 12345 Musterstadt"],
    });
    expect(next.source).toBe("manual");
    expect(next.provider).toBe(MANUAL_PARCELS_PROVIDER);
    expect(next.reviewRequired).toBe(false);
    expect(next.confidence).toBe(1);
    expect(next.label).toBeUndefined();
    expect(next.areaSqm).toBeCloseTo(areaOf(lot), 0);
    expect(next.evidence?.source).toMatch(/ALKIS/);
    expect(next.evidence?.limitations.join(" ")).toMatch(/screening aid/);
    expect(addressesOf(next)).toEqual(["Kirchstraße 4, 12345 Musterstadt"]);
  });

  it("keeps earlier addresses when more parcels are picked", () => {
    const first = manualBoundary(prev, lot, { addresses: ["Kirchstraße 4"] });
    const second = manualBoundary(first, lot, { addresses: ["Kirchstraße 5"] });
    expect(addressesOf(second)).toEqual(["Kirchstraße 4", "Kirchstraße 5"]);
  });

  it("names the traced parcel map in Bayern", () => {
    const next = manualBoundary(prev, lot, { origin: "parcelMap" });
    expect(next.evidence?.limitations.join(" ")).toMatch(/half a metre/);
  });

  it("stays a drawing once a corner was dragged", () => {
    const drawn = manualBoundary(prev, lot);
    expect(drawn.provider).toBe("manual");
    expect(drawn.evidence).toBeUndefined();
    const picked = manualBoundary(drawn, lot, { origin: "cadastre" });
    expect(picked.provider).toBe("manual");
  });
});

describe("tapUndoesLastTap", () => {
  const neighbour = parcel(2, 0);
  const added = toggleParcel(lot, neighbour);
  if (added.action !== "added") throw new Error("not added");
  const last = {
    siteId: "a",
    parcelKey: parcelKey(neighbour),
    geometry: added.geometry,
  };

  it("steps back when the same parcel is tapped on the outline it made", () => {
    expect(tapUndoesLastTap(last, "a", neighbour, added.geometry)).toBe(true);
  });

  it("toggles as usual once anything else changed", () => {
    expect(tapUndoesLastTap(last, "b", neighbour, added.geometry)).toBe(false);
    expect(tapUndoesLastTap(last, "a", parcel(3, 0), added.geometry)).toBe(
      false,
    );
    // Another edit (a dragged corner, an undo) made a new outline.
    expect(
      tapUndoesLastTap(last, "a", neighbour, structuredClone(added.geometry)),
    ).toBe(false);
    expect(tapUndoesLastTap(null, "a", neighbour, added.geometry)).toBe(false);
  });

  it("is needed where the outline already covered part of the parcel", () => {
    // A third of the parcel lies inside the lot: adding and then
    // subtracting it would lose that third.
    const overlapping = parcel(1, 0, 3, 1);
    const once = toggleParcel(lot, overlapping);
    if (once.action !== "added") throw new Error("not added");
    const twice = toggleParcel(once.geometry, overlapping);
    if (twice.action !== "removed") throw new Error("not removed");
    expect(areaOf(twice.geometry)).toBeLessThan(areaOf(lot) * 0.9);
  });
});
