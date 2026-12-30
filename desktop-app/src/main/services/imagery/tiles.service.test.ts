import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const sharpChain = {
    resize: vi.fn(),
    removeAlpha: vi.fn(),
    raw: vi.fn(),
    extract: vi.fn(),
    png: vi.fn(),
    jpeg: vi.fn(),
    composite: vi.fn(),
    toBuffer: vi.fn(),
  };
  for (const step of [
    sharpChain.resize,
    sharpChain.removeAlpha,
    sharpChain.raw,
    sharpChain.extract,
    sharpChain.png,
    sharpChain.jpeg,
    sharpChain.composite,
  ]) {
    step.mockReturnValue(sharpChain);
  }
  return {
    sharp: vi.fn(() => sharpChain),
    sharpChain,
    cacheGet: vi.fn(),
    cacheSet: vi.fn(),
    cacheDelete: vi.fn(),
    getSettings: vi.fn(),
    fetchWithResilience: vi.fn(),
    selectImageryForDetection: vi.fn(),
  };
});

vi.mock("sharp", () => ({ default: mocks.sharp }));
vi.mock("../core/cache.service", () => ({
  tileCacheGet: mocks.cacheGet,
  tileCacheSet: mocks.cacheSet,
  tileCacheDelete: mocks.cacheDelete,
  cacheKeyFragment: (v: string) => v.length.toString(16),
  cached: (_k: string, _t: number, fetcher: () => Promise<unknown>) =>
    fetcher(),
  TTL: { imageryMetadata: 1 },
}));
// Real tile-source routing, but the per-location choice is scripted.
vi.mock("./imagery-source.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./imagery-source.service")>()),
  selectImageryForDetection: mocks.selectImageryForDetection,
}));
vi.mock("../core/settings.service", () => ({ getSettings: mocks.getSettings }));
vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: mocks.fetchWithResilience,
}));

import { TILE_SIZE } from "@shared/constants";
import { forgetSourceFailures } from "./source-health";
import { forgetBlankTiles } from "./tile-load";
import type {
  ImageryCandidate,
  ImagerySelection,
} from "@shared/imagery-sources";
import {
  aerialImageForBbox,
  aerialImageForContext,
  aerialImageForContextFrom,
} from "./tiles.service";

function selectionOf(chosen: Partial<ImageryCandidate>): ImagerySelection {
  const full: ImageryCandidate = {
    id: "esri:z20",
    kind: "esri",
    label: "Esri World Imagery",
    capturedAt: "2025-06-18",
    dateSource: "esri-metadata",
    resolutionM: 0.3,
    zoom: 20,
    attribution: "© Esri World Imagery",
    ...chosen,
  };
  return {
    mode: "auto",
    chosen: full,
    reason: "newest",
    candidates: [full],
    toleranceDays: 183,
    resolvedAt: "2026-10-04T00:00:00.000Z",
  };
}

/** Starts like a JPEG; the pixels come from the mocked decoder. */
const tileResponse = (): Response =>
  new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));

describe("aerial tile mosaics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    forgetBlankTiles();
    forgetSourceFailures();
    mocks.getSettings.mockReturnValue({ satelliteProvider: "esri" });
    mocks.selectImageryForDetection.mockResolvedValue(selectionOf({}));
    mocks.cacheGet.mockReturnValue(null);
    mocks.fetchWithResilience.mockImplementation(async () => tileResponse());
    mocks.sharpChain.toBuffer.mockResolvedValue(
      Buffer.alloc(TILE_SIZE * TILE_SIZE * 3, 96),
    );
  });

  it("caps concurrent tile requests so a wide box cannot flood the provider", async () => {
    // The boundary evidence raster covers 400 m, which is hundreds of tiles.
    // Firing them all at once gets rate-limited rather than served faster.
    let inFlight = 0;
    let peak = 0;
    mocks.fetchWithResilience.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 0));
      inFlight -= 1;
      return tileResponse();
    });

    const capture = await aerialImageForBbox([7, 51, 7.004, 51.004], 18);

    expect(capture.tileCount).toBeGreaterThan(8);
    expect(peak).toBeLessThanOrEqual(8);
    // Every tile is still fetched and stitched; the cap only paces them.
    expect(capture.validTileCount).toBe(capture.tileCount);
    expect(mocks.fetchWithResilience).toHaveBeenCalledTimes(capture.tileCount);
  });

  it("loads, decodes and mosaics all tiles for a bbox", async () => {
    const capture = await aerialImageForBbox([7, 51, 7.0001, 51.0001], 18);

    expect(capture.tileCount).toBeGreaterThan(0);
    expect(capture.validTileCount).toBe(capture.tileCount);
    expect(capture.width % TILE_SIZE).toBe(0);
    expect(capture.height % TILE_SIZE).toBe(0);
    expect(capture.rgba).not.toBeNull();
    const rgba = capture.rgba!;
    expect(rgba).toHaveLength(capture.width * capture.height * 4);
    expect(rgba[0]).toBe(96);
    expect(rgba[3]).toBe(255);
    expect(mocks.fetchWithResilience).toHaveBeenCalled();
    expect(mocks.cacheSet).toHaveBeenCalled();
  });

  it("uses gray fallback tiles when imagery cannot be loaded", async () => {
    mocks.fetchWithResilience.mockRejectedValue(new Error("offline"));

    const capture = await aerialImageForBbox([7, 51, 7.0001, 51.0001], 18);

    expect(capture.validTileCount).toBe(0);
    expect(capture.tileCount).toBeGreaterThan(0);
    expect(capture.rgba).not.toBeNull();
    const rgba = capture.rgba!;
    expect(rgba[0]).toBe(128);
    expect(rgba[1]).toBe(128);
    expect(rgba[2]).toBe(128);
    expect(rgba[3]).toBe(255);
    // A service that does not answer has no lower zoom either: an outage
    // stays "no image" after a handful of requests.
    expect(capture.zoom).toBe(18);
    expect(capture.requestedZoom).toBeUndefined();
    expect(mocks.fetchWithResilience.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it("retries one zoom level down when a region has no imagery at the requested zoom", async () => {
    // Some orthophoto providers don't publish their sharpest imagery
    // everywhere; a region that's unavailable at zoom 20 but fully covered
    // at zoom 19 should transparently fall back instead of returning a
    // blank mosaic.
    mocks.fetchWithResilience.mockImplementation((url: string) =>
      url.includes("/20/")
        ? Promise.resolve({ ok: false, status: 404 })
        : Promise.resolve(tileResponse()),
    );

    const capture = await aerialImageForBbox([7, 51, 7.0001, 51.0001], 20);

    expect(capture.zoom).toBe(19);
    expect(capture.validTileCount).toBe(capture.tileCount);
    // The provenance names the zoom the image really has, and that it is
    // below the one chosen.
    expect(capture.requestedZoom).toBe(20);
    expect(capture.imagery?.chosen.zoom).toBe(19);
    expect(capture.imagery?.requestedZoom).toBe(20);
  });

  it("does not cache or count a status-200 answer that is not an image", async () => {
    // A WMS ServiceException, an HTML error page or an empty body with
    // status 200 used to be cached for up to 30 days, and its failed decode
    // failed the whole capture (and the site analysis with it).
    mocks.fetchWithResilience.mockImplementation(
      async () => new Response("<ServiceExceptionReport/>"),
    );
    mocks.sharpChain.toBuffer.mockRejectedValue(
      new Error("Input buffer contains unsupported image format"),
    );

    const capture = await aerialImageForBbox([7, 51, 7.0001, 51.0001], 18);

    expect(capture.validTileCount).toBe(0);
    expect(capture.rgba![0]).toBe(128);
    expect(mocks.cacheSet).not.toHaveBeenCalled();
  });

  it("drops a cached tile that does not decode and fills it grey", async () => {
    mocks.cacheGet.mockReturnValue(Buffer.from("<html>error</html>"));
    mocks.sharpChain.toBuffer.mockRejectedValue(
      new Error("Input buffer contains unsupported image format"),
    );

    const capture = await aerialImageForBbox([7, 51, 7.0001, 51.0001], 18);

    expect(capture.validTileCount).toBe(0);
    expect(capture.rgba![0]).toBe(128);
    // Each bad entry is dropped instead of being served again.
    expect(mocks.cacheSet).not.toHaveBeenCalled();
    expect(mocks.cacheDelete).toHaveBeenCalled();
    for (const [key] of mocks.cacheDelete.mock.calls)
      expect(String(key)).toMatch(/^tile:v2:esri:/);
  });

  it("asks Esri for a 404 instead of its 'Map data not yet available' placeholder", async () => {
    // Without blankTile=false Esri answers missing z20 tiles with a gray
    // placeholder JPEG and status 200, so the fallback above never fired
    // and the detector ran on placeholder images.
    await aerialImageForBbox([7, 51, 7.0001, 51.0001], 20);

    const urls = mocks.fetchWithResilience.mock.calls.map((c) => String(c[0]));
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((u) => u.endsWith("?blankTile=false"))).toBe(true);
    // Placeholders cached under the old key must not be served again.
    const keys = mocks.cacheGet.mock.calls.map((c) => String(c[0]));
    expect(keys.every((k) => k.startsWith("tile:v2:esri:"))).toBe(true);
  });

  it("captures from the state orthophoto when the selection picks it", async () => {
    mocks.selectImageryForDetection.mockResolvedValue(
      selectionOf({
        id: "dop:BY",
        kind: "state-dop",
        state: "BY",
        label: "DOP20 Bayern",
        resolutionM: 0.2,
      }),
    );

    const capture = await aerialImageForBbox(
      [11.575, 48.137, 11.5752, 48.1372],
      20,
    );

    const urls = mocks.fetchWithResilience.mock.calls.map((c) => String(c[0]));
    expect(
      urls.every((u) => u.startsWith("https://wmtsod1.bayernwolke.de/")),
    ).toBe(true);
    const keys = mocks.cacheGet.mock.calls.map((c) => String(c[0]));
    expect(keys.every((k) => k.startsWith("tile:v2:dop:BY:"))).toBe(true);
    expect(capture.imagery?.chosen.id).toBe("dop:BY");
  });

  it("draws Sachsen's tiles from its WMTS, each from the parts it overlaps", async () => {
    mocks.selectImageryForDetection.mockResolvedValue(
      selectionOf({
        id: "dop:SN",
        kind: "state-dop",
        state: "SN",
        label: "DOP20 Sachsen",
        resolutionM: 0.2,
      }),
    );
    // The composed tile is decoded like a downloaded one.
    const composed = Buffer.alloc(TILE_SIZE * TILE_SIZE * 3, 96);
    composed.set([0xff, 0xd8, 0xff]);
    mocks.sharpChain.toBuffer.mockResolvedValue(composed);

    const capture = await aerialImageForBbox(
      [13.7735, 51.0137, 13.7737, 51.0139],
      20,
    );

    const urls = mocks.fetchWithResilience.mock.calls.map((c) => String(c[0]));
    expect(urls.length).toBe(capture.tileCount * 4);
    expect(
      urls.every((u) =>
        u.startsWith(
          "https://geodienste.sachsen.de/wmts_geosn_dop-rgb/guest?SERVICE=WMTS&REQUEST=GetTile",
        ),
      ),
    ).toBe(true);
    // Every part is clipped to the tile and composed into one image.
    for (const [region] of mocks.sharpChain.extract.mock.calls) {
      const { left, top, width, height } = region as Record<string, number>;
      expect(left + width).toBeLessThanOrEqual(TILE_SIZE);
      expect(top + height).toBeLessThanOrEqual(TILE_SIZE);
    }
    expect(mocks.sharpChain.composite).toHaveBeenCalledTimes(capture.tileCount);
    const keys = mocks.cacheGet.mock.calls.map((c) => String(c[0]));
    expect(keys.every((k) => k.startsWith("tile:v2:dop:SN:"))).toBe(true);
    expect(capture.validTileCount).toBe(capture.tileCount);
  });

  it("caps the capture at the zoom of the chosen Esri scene", async () => {
    // Esri's z20 can be an older, different image than z19 at the same spot.
    mocks.selectImageryForDetection.mockResolvedValue(
      selectionOf({ id: "esri:z19", zoom: 19 }),
    );

    const capture = await aerialImageForBbox([7, 51, 7.0001, 51.0001], 20);

    expect(capture.zoom).toBe(19);
    expect(capture.imagery?.chosen.id).toBe("esri:z19");
  });

  it("still captures from Esri when source selection fails", async () => {
    mocks.selectImageryForDetection.mockRejectedValue(new Error("boom"));

    const capture = await aerialImageForBbox([7, 51, 7.0001, 51.0001], 18);

    expect(capture.validTileCount).toBe(capture.tileCount);
    expect(capture.imagery).toBeUndefined();
  });

  it("does not retry when the requested zoom already has good coverage", async () => {
    const capture = await aerialImageForBbox([7, 51, 7.0001, 51.0001], 20);

    expect(capture.zoom).toBe(20);
    expect(capture.validTileCount).toBe(capture.tileCount);
    expect(capture.requestedZoom).toBeUndefined();
    expect(capture.imagery?.requestedZoom).toBeUndefined();
  });
});

describe("aerialImageForContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    forgetBlankTiles();
    forgetSourceFailures();
    mocks.getSettings.mockReturnValue({ satelliteProvider: "esri" });
    mocks.selectImageryForDetection.mockResolvedValue(selectionOf({}));
    mocks.cacheGet.mockReturnValue(null);
    mocks.fetchWithResilience.mockImplementation(async () => tileResponse());
    mocks.sharpChain.toBuffer.mockResolvedValue(
      Buffer.alloc(TILE_SIZE * TILE_SIZE * 3, 96),
    );
  });

  it("captures a fixed, modest radius independent of any boundary", async () => {
    const capture = await aerialImageForContext(52.5, 13.4);
    const [west, south, east, north] = capture.bbox;
    const widthM = (east - west) * 111_320 * Math.cos((52.5 * Math.PI) / 180);
    const heightM = (north - south) * 111_320;
    // 125 m radius on every side (250 m across) — modest on purpose: this
    // capture runs on every analysis, unlike the occasional wide refinement
    // captures elsewhere, so it must not blow up tile/inference cost.
    expect(widthM).toBeGreaterThan(240);
    expect(widthM).toBeLessThan(400);
    expect(heightM).toBeGreaterThan(240);
  });

  it("names the image it was asked for, which the detector prepares by", async () => {
    const candidate = {
      id: "dop-archive:BY:2004",
      kind: "state-dop",
      label: "Historische DOP Bayern 2004",
      capturedAt: "2004-06-17",
      dateSource: "state-flight-index",
      resolutionM: 0.4,
      zoom: 20,
      attribution: "test",
      state: "BY",
      vintage: 2004,
      archive: true,
    } satisfies ImageryCandidate;
    const capture = await aerialImageForContextFrom(candidate, 48.1, 11.6);
    expect(capture.candidate).toEqual(candidate);
    expect(capture.imagery).toBeUndefined();
  });

  it("does not vary with the coordinates given (no hidden scaling)", async () => {
    const a = await aerialImageForContext(52.5, 13.4);
    const b = await aerialImageForContext(48.1, 11.6);
    const spanM = (capture: typeof a, lat: number): number =>
      (capture.bbox[2] - capture.bbox[0]) *
      111_320 *
      Math.cos((lat * Math.PI) / 180);
    expect(spanM(a, 52.5)).toBeCloseTo(spanM(b, 48.1), 0);
  });
});
