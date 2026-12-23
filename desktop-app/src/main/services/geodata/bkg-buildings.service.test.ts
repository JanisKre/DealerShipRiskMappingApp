import { beforeEach, describe, expect, it, vi } from "vitest";
import { gzipSync } from "node:zlib";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  cache: new Map<string, unknown>(),
}));
vi.mock("../core/http.service", () => ({ fetchWithResilience: mocks.fetch }));
vi.mock("../core/cache.service", () => ({
  cacheGet: (key: string) => mocks.cache.get(key) ?? null,
  cacheSet: (key: string, value: unknown) => mocks.cache.set(key, value),
  TTL: { cadastre: 1 },
}));

import {
  bkgAttribution,
  boxAround,
  fetchBkgAddresses,
  fetchBkgBuildings,
  joinTileBuildings,
  parseBkgTile,
  type BkgBuilding,
} from "./bkg-buildings.service";
import type { LonLat } from "../boundary/boundary-geometry";
import { tileAt, tilePointToLonLat } from "./mvt";
import { encodeMvt, type FixtureFeature } from "./mvt.fixture";

// The centre of a z15 tile in Mannheim: boxes around it stay in one tile.
const TILE = { z: 15, ...tileAt(49.44685, 8.50731, 15) };
const SITE: [number, number] = [2048, 2048];
const [LON, LAT] = tilePointToLonLat(SITE, TILE, 4096);

function rect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [number, number][] {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

function tile(features: FixtureFeature[]): Uint8Array {
  return encodeMvt([
    { name: "Verkehrsflaeche", features: [] },
    { name: "Gebaeudeflaeche", features },
  ]);
}

/** What the service reads of a response: status and the body's bytes. */
function answers(body: Uint8Array, status = 200): () => Promise<Response> {
  return async () =>
    ({
      status,
      ok: status >= 200 && status < 300,
      arrayBuffer: async () =>
        body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
    }) as unknown as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cache.clear();
});

describe("parseBkgTile", () => {
  it("reads the footprints with function, car parks and courtyards", () => {
    const hole: [number, number][] = [
      [120, 120],
      [120, 180],
      [180, 180],
      [180, 120],
    ];
    const { buildings } = parseBkgTile(
      tile([
        {
          properties: {
            klasse: "Betriebsgebäude",
            lage: "Auf der Erdoberfläche",
          },
          rings: [rect(100, 100, 200, 200), hole],
        },
        {
          properties: { klasse: "Parkhaus" },
          rings: [rect(300, 100, 400, 200)],
        },
        {
          properties: { klasse: "Garage", lage: "Unter der Erdoberfläche" },
          rings: [rect(500, 100, 600, 200)],
        },
        {
          properties: { klasse: "Nach Quellenlage nicht zu spezifizieren" },
          rings: [rect(700, 100, 800, 200)],
        },
      ]),
      TILE,
    );
    expect(
      buildings.map((b) => [b.label, b.parkingRoof, b.functionKnown]),
    ).toEqual([
      ["Betriebsgebäude", false, true],
      ["Parkhaus", true, true],
      // An underground garage: the ground above carries real vehicles.
      ["Garage", true, true],
      [undefined, false, false],
    ]);
    expect(buildings[0].holes).toHaveLength(1);
    expect(buildings[0].ring).toHaveLength(5);
    // Converted to WGS84 inside the tile.
    const [lon, lat] = buildings[0].ring[0];
    expect(Math.abs(lon - LON)).toBeLessThan(0.02);
    expect(Math.abs(lat - LAT)).toBeLessThan(0.02);
    expect(buildings.every((b) => !b.partial)).toBe(true);
  });

  it("marks a building that reaches into the tile's buffer as partial", () => {
    const {
      buildings: [building],
    } = parseBkgTile(
      tile([
        {
          properties: { klasse: "Halle" },
          rings: [rect(4000, 100, 4126, 200)],
        },
      ]),
      TILE,
    );
    expect(building.partial).toBe(true);
  });

  it("leaves out a polygon that lies in the buffer only", () => {
    // The rim of a building of the neighbouring tile, cut off at the
    // buffer's end. That tile has the building whole.
    const { buildings } = parseBkgTile(
      tile([
        {
          properties: { klasse: "Halle" },
          rings: [rect(4096, 100, 4126, 200)],
        },
        {
          properties: { klasse: "Halle" },
          rings: [rect(100, -30, 200, -5)],
        },
        { properties: { klasse: "Halle" }, rings: [rect(100, 100, 200, 200)] },
      ]),
      TILE,
    );
    expect(buildings).toHaveLength(1);
    expect(buildings[0].partial).toBeUndefined();
  });

  it("returns nothing for a tile without the building layer", () => {
    expect(
      parseBkgTile(
        encodeMvt([{ name: "Verkehrsflaeche", features: [] }]),
        TILE,
      ),
    ).toEqual({ buildings: [], addresses: [] });
  });
});

describe("joinTileBuildings", () => {
  const east = { ...TILE, x: TILE.x + 1 };
  const half = (
    t: typeof TILE,
    ring: [number, number][],
    label = "Halle",
  ): BkgBuilding => ({
    ring: [...ring, ring[0]].map((p) => tilePointToLonLat(p, t, 4096)),
    label,
    parkingRoof: false,
    functionKnown: true,
    partial: true,
  });

  it("unites the two halves of a building cut at the tile edge", () => {
    // 4096 of the left tile is 0 of the right one; both carry a 30-unit buffer.
    const left = half(TILE, rect(3900, 100, 4126, 300));
    const right = half(east, rect(-30, 100, 200, 300));
    const whole: BkgBuilding = {
      ring: [],
      parkingRoof: false,
      functionKnown: true,
    };
    const joined = joinTileBuildings([[left], [right, whole]]);
    expect(joined).toHaveLength(2);
    const merged = joined.find((b) => b.label === "Halle");
    expect(merged?.partial).toBeUndefined();
    const lons = merged!.ring.map((p) => p[0]);
    // Spans from the left half's west edge to the right half's east edge.
    expect(Math.min(...lons)).toBeCloseTo(left.ring[0][0], 9);
    expect(Math.max(...lons)).toBeCloseTo(right.ring[1][0], 9);
  });

  it("keeps halves of different functions and halves that do not touch apart", () => {
    const left = half(TILE, rect(3900, 100, 4126, 300));
    const other = half(east, rect(-30, 100, 200, 300), "Garage");
    const far = half(east, rect(-30, 2000, 200, 2200));
    expect(joinTileBuildings([[left], [other, far]])).toHaveLength(3);
  });

  it("keeps neighbours apart that share a wall across the tile edge", () => {
    // A row of garages along the edge: each tile shows its own garage and,
    // in its buffer, the wall of the next. A corner on the neighbour's wall
    // used to join them into one roof.
    const garage = half(TILE, rect(4000, 100, 4096, 300));
    const next = half(east, rect(0, 100, 100, 300));
    // The tiles round every corner to their grid: one unit of overlap.
    const sloppy = half(east, rect(-1, 400, 100, 600));
    const beside = half(TILE, rect(4000, 400, 4096, 600));
    expect(
      joinTileBuildings([
        [garage, beside],
        [next, sloppy],
      ]),
    ).toHaveLength(4);
  });

  it("unites the halves of a building with a courtyard, keeping the yard", () => {
    const yard = (t: typeof TILE, x0: number, x1: number): LonLat[] =>
      [...rect(x0, 150, x1, 250), [x0, 150] as [number, number]]
        .map((p) => tilePointToLonLat(p, t, 4096))
        .reverse();
    const left: BkgBuilding = {
      ...half(TILE, rect(3900, 100, 4126, 300)),
      holes: [yard(TILE, 3950, 4000)],
    };
    const right = half(east, rect(-30, 100, 200, 300));
    const joined = joinTileBuildings([[left], [right]]);
    expect(joined).toHaveLength(1);
    expect(joined[0].holes).toHaveLength(1);
    expect(joined[0].partial).toBeUndefined();
  });

  it("joins the three pieces of a building around a tile corner", () => {
    const south = { ...TILE, y: TILE.y + 1 };
    const pieces = [
      [half(TILE, rect(3900, 3900, 4126, 4126))],
      [half(east, rect(-30, 3900, 200, 4126))],
      [half(south, rect(3900, -30, 4126, 200))],
    ];
    const joined = joinTileBuildings(pieces);
    expect(joined).toHaveLength(1);
    const lons = joined[0].ring.map((p) => p[0]);
    expect(Math.min(...lons)).toBeCloseTo(pieces[0][0].ring[0][0], 9);
    expect(Math.max(...lons)).toBeCloseTo(pieces[1][0].ring[1][0], 9);
  });

  it("leaves a single tile's buildings as they are", () => {
    const left = half(TILE, rect(3900, 100, 4126, 300));
    expect(joinTileBuildings([[left]])).toEqual([left]);
  });
});

describe("fetchBkgBuildings", () => {
  const [sx, sy] = SITE;
  const near = rect(sx - 20, sy - 20, sx + 20, sy + 20);
  const far = rect(sx + 2500, sy - 20, sx + 2540, sy + 20);

  it("returns the buildings touching the box and caches the tile", async () => {
    mocks.fetch.mockImplementation(
      answers(
        tile([
          { properties: { klasse: "Autohaus" }, rings: [near] },
          { properties: { klasse: "Wohnhaus" }, rings: [far] },
        ]),
      ),
    );
    const box = boxAround(LAT, LON, 60);
    const first = await fetchBkgBuildings(box);
    expect(first.answered).toBe(true);
    expect(first.complete).toBe(true);
    expect(first.buildings.map((b) => b.label)).toEqual(["Autohaus"]);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(String(mocks.fetch.mock.calls[0][0])).toBe(
      `https://sgx.geodatenzentrum.de/gdz_basemapde_vektor/tiles/v2/bm_web_de_3857/15/${TILE.x}/${TILE.y}.pbf`,
    );

    // A neighbouring site in the same tile needs no request.
    const again = await fetchBkgBuildings(boxAround(LAT, LON, 40));
    expect(again.buildings).toHaveLength(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("reads a gzip-compressed tile", async () => {
    mocks.fetch.mockImplementation(
      answers(
        new Uint8Array(
          gzipSync(tile([{ properties: { klasse: "Halle" }, rings: [near] }])),
        ),
      ),
    );
    const lookup = await fetchBkgBuildings(boxAround(LAT, LON, 60));
    expect(lookup.buildings.map((b) => b.label)).toEqual(["Halle"]);
  });

  it("treats a missing tile as an empty answer", async () => {
    mocks.fetch.mockImplementation(answers(new Uint8Array(), 404));
    const lookup = await fetchBkgBuildings(boxAround(LAT, LON, 60));
    expect(lookup).toEqual({ buildings: [], answered: true, complete: true });
  });

  it("reports an unreachable service and does not cache the failure", async () => {
    mocks.fetch.mockRejectedValue(new Error("offline"));
    const down = await fetchBkgBuildings(boxAround(LAT, LON, 60));
    expect(down).toEqual({ buildings: [], answered: false, complete: false });
    expect(mocks.cache.size).toBe(0);

    mocks.fetch.mockImplementation(answers(new Uint8Array(), 503));
    expect((await fetchBkgBuildings(boxAround(LAT, LON, 60))).answered).toBe(
      false,
    );
    expect(mocks.cache.size).toBe(0);
  });

  it("does not cache a damaged tile", async () => {
    mocks.fetch.mockImplementation(
      answers(new TextEncoder().encode("<ServiceException/>")),
    );
    const lookup = await fetchBkgBuildings(boxAround(LAT, LON, 60));
    expect(lookup.answered).toBe(false);
    expect(mocks.cache.size).toBe(0);
  });

  it("asks nothing outside Germany", async () => {
    const lookup = await fetchBkgBuildings(boxAround(40.4168, -3.7038, 100));
    expect(lookup).toEqual({ buildings: [], answered: true, complete: true });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("says when only some tiles of the box answered", async () => {
    // A box across the tile's east edge needs two tiles; the second fails.
    const [eastEdge] = tilePointToLonLat([4096, sy], TILE, 4096);
    mocks.fetch
      .mockImplementationOnce(
        answers(tile([{ properties: { klasse: "Halle" }, rings: [near] }])),
      )
      .mockRejectedValue(new Error("offline"));
    const lookup = await fetchBkgBuildings({
      west: LON - 0.0005,
      east: eastEdge + 0.0005,
      south: LAT - 0.0005,
      north: LAT + 0.0005,
    });
    expect(lookup.answered).toBe(true);
    expect(lookup.complete).toBe(false);
  });
});

describe("bkgAttribution", () => {
  it("is the source note the licence terms ask for", () => {
    expect(bkgAttribution(2026)).toBe("© GeoBasis-DE / BKG (2026) CC BY 4.0");
  });
});

describe("fetchBkgAddresses", () => {
  const withAddresses = encodeMvt([
    {
      name: "Adresse",
      features: [
        {
          properties: { strasse: "Musterweg", hausnummer: "5 a" },
          rings: [[SITE]],
          type: 1,
        },
        { properties: { strasse: "Musterweg" }, rings: [[SITE]], type: 1 },
        // Far outside the box asked for.
        {
          properties: { strasse: "Fernweg", hausnummer: "1" },
          rings: [[[10, 10]]],
          type: 1,
        },
      ],
    },
  ]);

  it("gives the house numbers inside the box", async () => {
    mocks.fetch.mockImplementation(answers(withAddresses));
    const found = await fetchBkgAddresses(boxAround(LAT, LON, 100));
    expect(found).toHaveLength(1);
    expect(found![0]).toMatchObject({ street: "Musterweg", number: "5 a" });
    expect(found![0].point[0]).toBeCloseTo(LON, 5);
    expect(found![0].point[1]).toBeCloseTo(LAT, 5);
  });

  it("says it could not ask when a tile failed", async () => {
    mocks.fetch.mockImplementation(answers(new Uint8Array(), 503));
    expect(await fetchBkgAddresses(boxAround(LAT, LON, 100))).toBeNull();
  });
});
