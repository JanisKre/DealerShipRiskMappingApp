import { describe, expect, it } from "vitest";
import type {
  ImageryCandidate,
  ImagerySelection,
} from "@shared/imagery-sources";
import {
  countedImageAtView,
  imageTiles,
  isFallbackDifference,
  isOtherImage,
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
  { viewZoom = 18, noDots = false } = {},
): ReturnType<typeof countedImageAtView> =>
  countedImageAtView({ counted, view, viewZoom, noDots });

describe("imageTiles", () => {
  const route = "app://bundle/state-tile/";
  it("asks the main process for state tiles, with a near deeper level", () => {
    expect(imageTiles(bwDeep, 18)).toMatchObject({
      url: `${route}BW/alternate/0/0/20/{z}/{x}/{y}`,
      state: true,
    });
    // Three levels are 64 tiles for one: the map's own level instead.
    expect(imageTiles(bwDeep, 17)?.url).toBe(
      `${route}BW/alternate/0/0/0/{z}/{x}/{y}`,
    );
    expect(imageTiles(bw, 17)?.url).toBe(
      `${route}BW/primary/0/0/0/{z}/{x}/{y}`,
    );
  });

  it("keeps the last level of a service", () => {
    expect(
      imageTiles({ ...bw, id: "dop:BY", state: "BY" }, 19)?.maxNativeZoom,
    ).toBe(19);
  });

  it("draws a service on its own grid directly", () => {
    const tiles = imageTiles({ ...bw, id: "dop:SN", state: "SN" }, 18);
    expect(tiles?.url).toMatch(/^https:/);
    expect(tiles?.state).toBe(true);
  });

  it("has none for Esri's basemap and below the zoom of a service", () => {
    expect(imageTiles(esri, 18)).toBeNull();
    expect(imageTiles(bw, 14)).toBeNull();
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
    expect(tiles?.url).toContain("/BW/alternate/0/0/20/");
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
    expect(at(counted, null)).toEqual({
      image: nw,
      selection: counted,
      otherLevel: false,
    });
    expect(at(counted, selection(esri))?.image).toEqual(nw);
    expect(at(counted, null, { viewZoom: 14 })).toBeNull();
  });

  it("draws the level a count was made on, else says that it is another", () => {
    const counted = selection(
      { ...bw, endpoint: "alternate", zoom: 20 },
      { coverage: 1 },
    );
    for (const view of [selection(esri), selection(bw), selection(bwDeep)]) {
      const shown = at(counted, view);
      expect(shown?.image.drawZoom).toBe(20);
      expect(shown?.image.endpoint).toBe("alternate");
      expect(shown?.selection).toBe(counted);
      expect(shown?.otherLevel).toBe(false);
    }
    // Zoomed out: the service's own tiles, possibly of another flight.
    const native = selection({ ...bw, endpoint: "alternate", zoom: 17 });
    const shown = at(counted, native, { viewZoom: 17 });
    expect(imageTiles(shown!.image, 17)?.url).toContain("/alternate/0/0/0/");
    expect(shown?.otherLevel).toBe(true);
    expect(at(selection(bw), selection(bw))?.otherLevel).toBe(false);
  });

  it("draws Esri where the count fell back to it, not the state image", () => {
    const counted = selection(esri, { unavailable: [blankWms], coverage: 1 });
    expect(at(counted, selection(bwDeep))).toEqual({
      image: esri,
      selection: counted,
      otherLevel: false,
    });
    // The view shows Esri anyway, or a state image the count never tried.
    expect(at(counted, selection(esri))).toBeNull();
    expect(at(selection(esri), selection(bw))).toBeNull();
  });

  it("leaves a doubtful zero to the automatic choice", () => {
    expect(at(selection(nw), null, { noDots: true })).toBeNull();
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

describe("isFallbackDifference", () => {
  it("is one when either selection skipped the other's source", () => {
    const skipped = selection(esri, { unavailable: [blankWms] });
    expect(isFallbackDifference(skipped, selection(bw))).toBe(true);
    expect(isFallbackDifference(selection(bw), skipped)).toBe(true);
    // A newer source, or the second endpoint of the same one.
    expect(isFallbackDifference(selection(esri), selection(bw))).toBe(false);
    expect(
      isFallbackDifference(
        selection(bwDeep, { unavailable: [blankWms] }),
        selection(bw),
      ),
    ).toBe(false);
  });
});

describe("isOtherImage", () => {
  const wayback = (capturedAt: string | null): ImageryCandidate => ({
    ...esri,
    id: "wayback:123",
    kind: "esri-wayback",
    capturedAt,
    wayback: { release: 123, publishedAt: "2022-03-16" },
  });
  it("tells sources and capture dates apart", () => {
    expect(isOtherImage(esri, bw)).toBe(true);
    expect(isOtherImage({ ...esri, capturedAt: "2020-01-01" }, esri)).toBe(
      true,
    );
    expect(isOtherImage(bwDeep, bw)).toBe(false);
  });
  it("does not claim a difference it cannot know", () => {
    expect(
      isOtherImage({ ...esri, id: "esri:z19", capturedAt: null }, esri),
    ).toBe(false);
    expect(isOtherImage({ ...nw, capturedAt: null }, bw)).toBe(true);
    // The version that was asked for, dated at another point of the lot.
    expect(isOtherImage(wayback("2020-01-01"), wayback("2021-01-01"))).toBe(
      false,
    );
  });
});
