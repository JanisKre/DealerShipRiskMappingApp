import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchWithResilience: vi.fn(),
}));

vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: mocks.fetchWithResilience,
}));
// Pass-through cache: these tests cover the lookup, not persistence.
vi.mock("../core/cache.service", () => ({
  TTL: { waybackConfig: 1, waybackArchive: 1 },
  cached: (_key: string, _ttl: number, fetcher: () => Promise<unknown>) =>
    fetcher(),
}));

import {
  waybackSiteHistory,
  waybackTimeline,
  waybackVersionImage,
} from "./wayback.service";

const META = (r: string): string =>
  `https://metadata.maptiles.arcgis.com/arcgis/rest/services/World_Imagery_Metadata_${r}/MapServer`;

// Five versions; at the test point the image changed in 2026-09 (63116),
// 2025-03 (22869) and 2022-03 (10321). 26334 and 30000 reuse older images.
const CONFIG = {
  "63116": {
    itemTitle: "World Imagery (Wayback 2026-09-24)",
    metadataLayerUrl: META("2026_r09"),
  },
  "26334": {
    itemTitle: "World Imagery (Wayback 2026-08-05)",
    metadataLayerUrl: META("2026_r07"),
  },
  "22869": {
    itemTitle: "World Imagery (Wayback 2025-03-27)",
    metadataLayerUrl: META("2025_r03"),
  },
  "30000": {
    itemTitle: "World Imagery (Wayback 2023-01-11)",
    metadataLayerUrl: META("2023_r01"),
  },
  "10321": {
    itemTitle: "World Imagery (Wayback 2022-03-16)",
    metadataLayerUrl: META("2022_r03"),
  },
};

const HOLDER: Record<string, number> = {
  "63116": 63116,
  "26334": 22869,
  "22869": 22869,
  "30000": 10321,
  "10321": 10321,
};

const SCENES: Record<string, { date: string; res: string; name: string }> = {
  "2026_r09": { date: "20260319", res: "0.31", name: "Vivid Advanced" },
  "2025_r03": { date: "20240611", res: "0.31", name: "Vivid Advanced" },
  "2022_r03": { date: "20200701", res: "0.2", name: "Dresden2020" },
};

function json(body: unknown): Response {
  return Response.json(body);
}

interface Options {
  /** Zoom levels without imagery in any version. */
  emptyZooms?: number[];
  /** Releases (and older ones) without imagery at z20, e.g. before z20 existed. */
  noZ20From?: number;
  /** Metadata services that fail. */
  failingMeta?: string[];
  config?: unknown;
}

function route({
  noZ20From,
  emptyZooms = [],
  failingMeta = [],
  config = CONFIG,
}: Options = {}) {
  return async (input: string): Promise<unknown> => {
    const url = String(input);
    if (url.includes("waybackconfig.json")) return json(config);
    const tilemap = /\/tilemap\/(\d+)\/(\d+)\//.exec(url);
    if (tilemap) {
      const [, release, z] = tilemap;
      if (
        emptyZooms.includes(Number(z)) ||
        (noZ20From != null && Number(z) === 20 && Number(release) <= noZ20From)
      ) {
        return json({ data: [0], select: [Number(release)], valid: true });
      }
      return json({ data: [1], select: [HOLDER[release]], valid: true });
    }
    const meta =
      /World_Imagery_Metadata_(\w+)\/MapServer\/identify\?(.*)$/.exec(url);
    if (meta) {
      const [, key, query] = meta;
      if (failingMeta.includes(key)) return { ok: false, status: 500 };
      const layer = Number(
        new URLSearchParams(query).get("layers")?.split(":")[1],
      );
      const scene = SCENES[key];
      return json({
        results: [
          {
            layerId: layer,
            attributes: {
              SRC_DATE: scene.date,
              SRC_RES: scene.res,
              NICE_NAME: scene.name,
              NICE_DESC: "Vantor",
            },
          },
        ],
      });
    }
    throw new Error(`unexpected ${url}`);
  };
}

describe("waybackTimeline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists only versions whose image changed, dated via their metadata", async () => {
    mocks.fetchWithResilience.mockImplementation(route());

    const timeline = await waybackTimeline(51.0504, 13.7373, 19);

    expect(timeline.zoom).toBe(19);
    expect(timeline.truncated).toBe(false);
    expect(
      timeline.candidates.map((c) => [c.wayback?.release, c.capturedAt]),
    ).toEqual([
      [63116, "2026-03-19"],
      [22869, "2024-06-11"],
      [10321, "2020-07-01"],
    ]);
    expect(timeline.candidates[2]).toMatchObject({
      id: "wayback:10321:z19",
      kind: "esri-wayback",
      dateSource: "esri-wayback-metadata",
      resolutionM: 0.2,
      label: "Esri Wayback 2022-03-16 (Dresden2020)",
      wayback: { release: 10321, publishedAt: "2022-03-16" },
    });
    // One tilemap step per change, not one per release: after each holder
    // the walk continues with the version just below it.
    const tilemapReleases = mocks.fetchWithResilience.mock.calls
      .map((c) => String(c[0]))
      .filter((u) => u.includes("/tilemap/"))
      .map((u) => u.split("/tilemap/")[1].split("/")[0]);
    expect(tilemapReleases).toEqual(["63116", "26334", "30000"]);
    // Metadata is queried on the Wayback layer for z19 (30 cm = layer 4).
    const identify = mocks.fetchWithResilience.mock.calls
      .map((c) => String(c[0]))
      .find((u) => u.includes("/identify?"));
    expect(identify).toContain("layers=all%3A4");
  });

  it("drops one zoom level where the newest version has no imagery", async () => {
    mocks.fetchWithResilience.mockImplementation(route({ emptyZooms: [20] }));

    const timeline = await waybackTimeline(51.0504, 13.7373, 20);

    expect(timeline.zoom).toBe(19);
    expect(timeline.candidates).toHaveLength(3);
    expect(timeline.candidates[0].id).toBe("wayback:63116:z19");
  });

  it("continues at z19 where older versions have no z20 imagery", async () => {
    // 63116 has z20; 26334 and older were published before z20.
    mocks.fetchWithResilience.mockImplementation(route({ noZ20From: 26334 }));

    const timeline = await waybackTimeline(51.0504, 13.7373, 20);

    expect(timeline.zoom).toBe(20);
    expect(timeline.candidates[0].id).toBe("wayback:63116:z20");
    // The older versions are still in the timeline, at z19.
    expect(timeline.candidates.slice(1).map((c) => c.zoom)).not.toHaveLength(0);
    expect(timeline.candidates.slice(1).every((c) => c.zoom === 19)).toBe(true);
  });

  it("returns an empty timeline where no version has imagery", async () => {
    mocks.fetchWithResilience.mockImplementation(
      route({ emptyZooms: [19, 20] }),
    );

    await expect(waybackTimeline(51.0504, 13.7373, 20)).resolves.toEqual({
      candidates: [],
      zoom: 19,
      truncated: false,
    });
  });

  it("stops at the limit and reports older versions as truncated", async () => {
    mocks.fetchWithResilience.mockImplementation(route());

    const timeline = await waybackTimeline(51.0504, 13.7373, 19, 2);

    expect(timeline.candidates.map((c) => c.wayback?.release)).toEqual([
      63116, 22869,
    ]);
    expect(timeline.truncated).toBe(true);
  });

  it("keeps undated versions when their metadata lookup fails", async () => {
    mocks.fetchWithResilience.mockImplementation(
      route({ failingMeta: ["2025_r03"] }),
    );

    const timeline = await waybackTimeline(51.0504, 13.7373, 19);

    expect(timeline.candidates[1]).toMatchObject({
      capturedAt: null,
      dateSource: "none",
      wayback: { release: 22869 },
    });
  });

  it("returns the versions before slow metadata and shares the lookup", async () => {
    const answer = route();
    let release: () => void = () => {};
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    mocks.fetchWithResilience.mockImplementation(async (input: string) => {
      if (input.includes("Metadata_2025_r03")) await slow;
      return answer(input);
    });

    const quick = await waybackTimeline(51.0504, 13.7373, 19, undefined, 10);

    // All three versions are listed; the slow one without its date for now.
    expect(quick.candidates.map((c) => c.capturedAt)).toEqual([
      "2026-03-19",
      null,
      "2020-07-01",
    ]);
    expect(quick.pendingIds).toEqual([quick.candidates[1].id]);

    const full = waybackTimeline(51.0504, 13.7373, 19);
    // Once the full lookup waits for the metadata as well (the cache of
    // these tests keeps nothing, so a finished lookup would be sent again).
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    const timeline = await full;

    expect(timeline.pendingIds).toBeUndefined();
    expect(timeline.candidates.map((c) => c.capturedAt)).toEqual([
      "2026-03-19",
      "2024-06-11",
      "2020-07-01",
    ]);
    const slowRequests = mocks.fetchWithResilience.mock.calls.filter(([url]) =>
      String(url).includes("Metadata_2025_r03"),
    );
    expect(slowRequests).toHaveLength(1);
  });

  it("reports nothing pending when the metadata is there in time", async () => {
    mocks.fetchWithResilience.mockImplementation(route());

    const timeline = await waybackTimeline(
      51.0504,
      13.7373,
      19,
      undefined,
      1_000,
    );

    expect(timeline.pendingIds).toBeUndefined();
    expect(timeline.candidates.every((c) => c.capturedAt != null)).toBe(true);
  });

  it("de-duplicates versions that show the same scene", async () => {
    SCENES["2025_r03_dup"] = SCENES["2026_r09"];
    mocks.fetchWithResilience.mockImplementation(
      route({
        config: {
          ...CONFIG,
          "22869": {
            itemTitle: "World Imagery (Wayback 2025-03-27)",
            metadataLayerUrl: META("2025_r03_dup"),
          },
        },
      }),
    );

    const timeline = await waybackTimeline(51.0504, 13.7373, 19);

    expect(timeline.candidates.map((c) => c.wayback?.release)).toEqual([
      63116, 10321,
    ]);
  });

  it("propagates a config outage so the renderer can show no timeline", async () => {
    mocks.fetchWithResilience.mockResolvedValue({ ok: false, status: 503 });
    await expect(waybackTimeline(51, 13, 19)).rejects.toThrow(/503/);
  });
});

describe("waybackVersionImage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("describes the image a version shows, from the release that holds its tile", async () => {
    mocks.fetchWithResilience.mockImplementation(route());

    // 26334 re-publishes the image 22869 brought.
    const image = await waybackVersionImage(
      { release: 26334, publishedAt: "2026-08-05" },
      51.0504,
      13.7373,
      19,
    );

    expect(image).toMatchObject({
      kind: "esri-wayback",
      capturedAt: "2024-06-11",
      resolutionM: 0.31,
      zoom: 19,
      // The pinned version itself, so the map's choice finds it again.
      wayback: { release: 26334, publishedAt: "2026-08-05" },
    });
    const identify = mocks.fetchWithResilience.mock.calls
      .map((c) => String(c[0]))
      .find((u) => u.includes("/identify?"));
    expect(identify).toContain("Metadata_2025_r03");
  });

  it("is null for an unknown version or a zoom without imagery", async () => {
    mocks.fetchWithResilience.mockImplementation(route({ emptyZooms: [20] }));

    await expect(
      waybackVersionImage(
        { release: 99999, publishedAt: "2030-01-01" },
        51.0504,
        13.7373,
        19,
      ),
    ).resolves.toBeNull();
    await expect(
      waybackVersionImage(
        { release: 63116, publishedAt: "2026-09-24" },
        51.0504,
        13.7373,
        20,
      ),
    ).resolves.toBeNull();
  });
});

describe("waybackSiteHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("merges the detection zoom and the one below, each image once", async () => {
    mocks.fetchWithResilience.mockImplementation(route());

    const history = await waybackSiteHistory(51.0504, 13.7373);

    expect(history.zoom).toBe(20);
    expect(history.candidates.map((c) => [c.capturedAt, c.zoom])).toEqual([
      ["2026-03-19", 20],
      ["2024-06-11", 20],
      ["2020-07-01", 20],
    ]);
  });
});
