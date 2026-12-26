import { describe, expect, it } from "vitest";
import type {
  ImageryCandidate,
  ImagerySelection,
} from "@shared/imagery-sources";
import {
  countedImageAtView,
  imageTiles,
  stateTileLevels,
} from "./countedImage";

const bw: ImageryCandidate = {
  id: "dop:BW",
  kind: "state-dop",
  label: "DOP20 Baden-Württemberg",
  capturedAt: "2024-06-01",
  dateSource: "bkg-flight-index",
  resolutionM: 0.2,
  zoom: 18,
  attribution: "© LGL-BW",
  state: "BW",
};
const bwDeep: ImageryCandidate = { ...bw, endpoint: "alternate", drawZoom: 20 };
const nw: ImageryCandidate = { ...bw, id: "dop:NW", state: "NW" };
const esri: ImageryCandidate = {
  ...bw,
  id: "esri:z18",
  kind: "esri",
  label: "Esri World Imagery",
  state: undefined,
};
const selection = (
  chosen: ImageryCandidate,
  more: Partial<ImagerySelection> = {},
): ImagerySelection => ({
  mode: "auto",
  chosen,
  reason: "newest",
  candidates: [chosen],
  toleranceDays: 183,
  resolvedAt: "2026-12-29T00:00:00Z",
  ...more,
});
const blankWms = { id: "dop:BW", label: bw.label, gap: "blank" as const };

const at = (
  counted: ImagerySelection,
  view: ImagerySelection | null,
  { viewZoom = 18, unverifiedZero = false } = {},
): ReturnType<typeof countedImageAtView> =>
  countedImageAtView({ counted, view, viewZoom, unverifiedZero });

describe("stateTileLevels", () => {
  it("loads deeper tiles at most two levels down", () => {
    const deep = { minNativeZoom: 20, maxNativeZoom: 20 };
    expect(stateTileLevels(bwDeep, 19)).toEqual(deep);
    expect(stateTileLevels(bwDeep, 18)).toEqual(deep);
    expect(stateTileLevels(bwDeep, 17)).toBeNull();
  });

  it("uses the map's own zoom otherwise, up to the service's last level", () => {
    expect(stateTileLevels(bw, 17)?.minNativeZoom).toBeUndefined();
    expect(
      stateTileLevels({ ...bw, id: "dop:BY", state: "BY" }, 19)?.maxNativeZoom,
    ).toBe(19);
  });

  it("draws no state orthophoto below its zoom", () => {
    expect(stateTileLevels(bw, 14)).toBeNull();
  });

  it("keeps the level found by the last lookup after a zoom step", () => {
    // Zoom 17 had the image; whether 18 has it is not known yet.
    const at17: ImageryCandidate = { ...bw, endpoint: "alternate", zoom: 17 };
    expect(stateTileLevels(at17, 17)?.minNativeZoom).toBeUndefined();
    expect(stateTileLevels(at17, 18)).toEqual({
      minNativeZoom: 17,
      maxNativeZoom: 17,
    });
  });
});

describe("countedImageAtView", () => {
  it("does not draw the counted source where it is blank", () => {
    const view = selection(esri, {
      unavailable: [blankWms, { ...blankWms, endpoint: "alternate" }],
    });
    expect(at(selection(bw), view)).toBeNull();
  });

  it("draws it through the endpoint and level the view found", () => {
    const view = selection(bwDeep, { unavailable: [blankWms] });
    const shown = at(selection(bw), view);
    expect(shown?.image).toMatchObject({ endpoint: "alternate", drawZoom: 20 });
    // The legend describes what the view found, with the blank endpoint.
    expect(shown?.selection).toBe(view);
    const tiles = imageTiles(shown!.image, 18);
    expect(tiles?.url).toContain("WMTS_LGL-BW");
    expect(tiles?.minNativeZoom).toBe(20);
  });

  it("waits for the lookup where a service is known to have gaps", () => {
    expect(at(selection(bw), null)).toBeNull();
    // The lookup chose another source without trying this one.
    expect(at(selection(bw), selection(esri))).toBeNull();
    // A count that told blank tiles apart saw a real image.
    expect(at(selection(bw, { coverage: 1 }), null)?.image).toEqual(bw);
  });

  it("draws other states' orthophotos right away, as before", () => {
    const counted = selection(nw);
    expect(at(counted, null)).toEqual({ image: nw, selection: counted });
    expect(at(counted, selection(esri))?.image).toEqual(nw);
    expect(at(counted, null, { viewZoom: 14 })).toBeNull();
  });

  it("draws a new count's own level when the view shows another source", () => {
    const counted = selection(
      { ...bw, endpoint: "alternate", zoom: 20 },
      { coverage: 1 },
    );
    const shown = at(counted, selection(esri));
    expect(imageTiles(shown!.image, 18)?.minNativeZoom).toBe(20);
    expect(at(counted, selection(esri), { viewZoom: 17 })).toBeNull();
  });

  it("leaves an unverified zero to the automatic choice", () => {
    expect(at(selection(nw), null, { unverifiedZero: true })).toBeNull();
  });

  it("keeps an archived image", () => {
    const wayback: ImageryCandidate = {
      ...esri,
      kind: "esri-wayback",
      wayback: { release: 123, publishedAt: "2022-03-16" },
    };
    expect(at(selection(wayback), null)?.image).toBe(wayback);
  });
});
