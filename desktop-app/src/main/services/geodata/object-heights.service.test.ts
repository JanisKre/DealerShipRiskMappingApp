import { beforeEach, describe, expect, it, vi } from "vitest";
import { floatTiff } from "./float-tiff.fixture";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  cache: new Map<string, Buffer>(),
}));

vi.mock("../core/http.service", () => ({
  fetchWithResilience: mocks.fetch,
  readBodyLimited: async (res: Response) =>
    Buffer.from(await res.arrayBuffer()),
}));
vi.mock("../core/cache.service", () => ({
  tileCacheGet: (key: string) => mocks.cache.get(key) ?? null,
  tileCacheSet: (key: string, data: Buffer) => mocks.cache.set(key, data),
}));

import {
  fetchObjectHeights,
  heightSourcesAt,
  objectHeightsDm,
} from "./object-heights.service";

const BLOCK = 400;

/** A coverage answer of one block, every cell `value` (or by cell). */
function coverage(
  value: number | ((i: number) => number),
  noData?: string,
): Response {
  const values = Array.from({ length: BLOCK * BLOCK }, (_, i) =>
    typeof value === "number" ? value : value(i),
  );
  return new Response(
    Buffer.from(
      floatTiff({
        width: BLOCK,
        height: BLOCK,
        values,
        rowsPerStrip: 16,
        ...(noData ? { noData } : {}),
      }),
    ),
    { status: 200, headers: { "content-type": "image/tiff" } },
  );
}

/** Surface 66 m, terrain 60 m everywhere: objects 6 m high. */
function answerBuilding(url: string): Response {
  return coverage(url.includes("dom") ? 66 : 60);
}

// Cologne (NRW), Frankfurt (Hessen), Berlin, Munich (no service).
const COLOGNE = { lat: 50.94, lon: 6.96 };

describe("heightSourcesAt", () => {
  it("picks the state's service and none where a state publishes no WCS", () => {
    expect(heightSourcesAt(COLOGNE.lat, COLOGNE.lon).map((s) => s.id)).toEqual([
      "nrw",
    ]);
    expect(heightSourcesAt(50.11, 8.68).map((s) => s.id)).toContain("hessen");
    expect(heightSourcesAt(52.52, 13.4).map((s) => s.id)).toEqual([
      "berlin-brandenburg",
    ]);
    expect(heightSourcesAt(48.14, 11.58)).toEqual([]);
  });
});

describe("objectHeightsDm", () => {
  it("subtracts terrain from surface and marks fill values", () => {
    const out = objectHeightsDm(
      Float32Array.from([66, -9999, 0, NaN, 60.04]),
      Float32Array.from([60, 50, 0, 50, 60]),
    );
    expect(Array.from(out)).toEqual([60, -32768, -32768, -32768, 0]);
  });
});

describe("fetchObjectHeights", () => {
  beforeEach(() => {
    mocks.fetch.mockReset();
    mocks.cache.clear();
  });

  it("needs no service where the state has none", async () => {
    const lookup = await fetchObjectHeights(48.14, 11.58);
    expect(lookup).toEqual({ grid: null, source: null, status: "answered" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("stitches the blocks around a site and caches them", async () => {
    mocks.fetch.mockImplementation(async (url: string) => answerBuilding(url));
    const lookup = await fetchObjectHeights(COLOGNE.lat, COLOGNE.lon, 150);
    expect(lookup.status).toBe("answered");
    expect(lookup.source?.id).toBe("nrw");
    const grid = lookup.grid!;
    expect(grid.zone).toBe(32);
    expect(grid.width % BLOCK).toBe(0);
    expect(grid.west % BLOCK).toBe(0);
    expect(grid.heights[0]).toBeCloseTo(6, 5);
    // Surface and terrain per block, uncompressed, snapped to the block grid.
    const urls = mocks.fetch.mock.calls.map(([u]) => String(u));
    expect(urls.length).toBe((grid.width / BLOCK) * (grid.height / BLOCK) * 2);
    expect(urls.every((u) => u.includes("GEOTIFF:COMPRESSION=None"))).toBe(
      true,
    );
    expect(urls[0]).toMatch(/SUBSET=x\(\d+00,\d+00\)&SUBSET=y\(\d+00,\d+00\)/);
    mocks.fetch.mockClear();
    const again = await fetchObjectHeights(COLOGNE.lat, COLOGNE.lon, 150);
    expect(again.grid?.heights[0]).toBeCloseTo(6, 5);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("keeps the blocks that answered when one fails", async () => {
    let n = 0;
    mocks.fetch.mockImplementation(async (url: string) => {
      n += 1;
      return n <= 2 ? answerBuilding(url) : new Response("", { status: 500 });
    });
    const lookup = await fetchObjectHeights(COLOGNE.lat, COLOGNE.lon, 150);
    expect(lookup.status).toBe("answered");
    const heights = Array.from(lookup.grid!.heights);
    expect(heights.some((h) => Number.isNaN(h))).toBe(true);
    expect(heights.some((h) => h > 5)).toBe(true);
  });

  it("reports a service that does not answer as missing", async () => {
    mocks.fetch.mockRejectedValue(new Error("offline"));
    const lookup = await fetchObjectHeights(COLOGNE.lat, COLOGNE.lon);
    expect(lookup).toEqual({ grid: null, source: null, status: "missing" });
    // Nothing cached: the next lookup asks again.
    expect(mocks.cache.size).toBe(0);
  });

  it("treats a box beyond the coverage, or fill values only, as no data", async () => {
    mocks.fetch.mockImplementation(
      async () => new Response("<ows:ExceptionReport/>", { status: 404 }),
    );
    expect(await fetchObjectHeights(COLOGNE.lat, COLOGNE.lon)).toEqual({
      grid: null,
      source: null,
      status: "answered",
    });
    mocks.cache.clear();
    mocks.fetch.mockImplementation(async () => coverage(-9999, "-9999"));
    expect((await fetchObjectHeights(COLOGNE.lat, COLOGNE.lon)).grid).toBe(
      null,
    );
  });

  it("refuses an answer that is not a float coverage", async () => {
    mocks.fetch.mockImplementation(
      async () => new Response("<html>maintenance</html>", { status: 200 }),
    );
    expect((await fetchObjectHeights(COLOGNE.lat, COLOGNE.lon)).status).toBe(
      "missing",
    );
  });
});
