import type BetterSqlite3 from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { StockScanProgress, StockSeriesScene } from "@shared/stock-series";
import type { BoundaryResult, DetectionResult } from "@shared/types";

/** The repository runs against a real, migrated in-memory database. */
let memoryDb: BetterSqlite3.Database | null = null;
vi.mock("../../../db/database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../db/database")>()),
  getDb: () => memoryDb,
}));

const { default: Database } = await import("better-sqlite3");
const { migrateDatabase } = await import("../../../db/database");
const { StockScanQueue } = await import("./scan.service");
const {
  archiveVehicles,
  readSeries,
  readSceneBoxes,
  readUsedArea,
  stockRangeTimeline,
} = await import("./series.service");
const { listScenes, writeSceneReview: reviewStockScene } =
  await import("../../../db/stock-series.repo");

const LAT = 51;
const LON = 7;
const site = { sessionId: "s1", siteId: "a" };
const THRESHOLDS = [0.1, 0.3, 0.5];

function image(
  date: string | null,
  resolutionM: number,
  release: number,
  collection = "Vivid",
): ImageryCandidate {
  return {
    id: `wayback:${release}:z20`,
    kind: "esri-wayback",
    label: `v${release}`,
    capturedAt: date,
    dateSource: date ? "esri-wayback-metadata" : "none",
    resolutionM,
    zoom: 20,
    attribution: "test",
    esri: {
      provider: "esri",
      zoom: 20,
      available: true,
      capturedAt: date,
      source: "Vantor",
      collection,
      description: null,
      resolutionM,
      mosaicResolutionM: null,
      accuracyM: null,
      minZoom: null,
      maxZoom: null,
      release: null,
    },
    wayback: { release, publishedAt: `${release}-01-01` },
  };
}

/** `n` vehicles in a row east of the point, scores spread over the sweep. */
function sweepWith(n: number): {
  thresholds: number[];
  standard: number;
  detections: DetectionResult[];
} {
  const boxes = Array.from({ length: n }, (_, i) => ({
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    score: 0.2 + (i % 3) * 0.2,
    lon: LON + (i * 3) / 70_000,
    lat: LAT,
  }));
  return {
    thresholds: THRESHOLDS,
    standard: 0.3,
    detections: THRESHOLDS.map((t) => {
      const kept = boxes.filter((b) => b.score >= t);
      return {
        vehicleCount: kept.length,
        confidence: 0.5,
        model: "fake",
        boxes: kept,
      };
    }),
  };
}

const lot: BoundaryResult["polygon"] = {
  type: "Polygon",
  coordinates: [
    [
      [LON - 0.0001, LAT - 0.0001],
      [LON + 0.0005, LAT - 0.0001],
      [LON + 0.0005, LAT + 0.0001],
      [LON - 0.0001, LAT + 0.0001],
      [LON - 0.0001, LAT - 0.0001],
    ],
  ],
};

function queueWith(
  images: ImageryCandidate[],
  vehiclesByRelease: Record<number, number>,
  options: {
    failRelease?: number;
    /** An archived version whose tiles are all white. */
    blankRelease?: number;
    onCapture?: () => void;
    discover?: () => Promise<ImageryCandidate[]>;
    /** One cadastre building well west of the vehicles: a roof mask. */
    roofs?: boolean;
  } = {},
): InstanceType<typeof StockScanQueue> {
  return new StockScanQueue({
    discover: options.discover ?? (async () => images),
    modelId: () => "fake@1",
    footprints: async () =>
      ({
        evidence: null,
        official: {
          buildings: options.roofs
            ? [
                {
                  ring: [
                    [LON - 0.0012, LAT],
                    [LON - 0.001, LAT],
                    [LON - 0.001, LAT + 0.0002],
                    [LON - 0.0012, LAT],
                  ],
                  parkingRoof: false,
                  functionKnown: true,
                },
              ]
            : [],
          state: options.roofs ? "NW" : null,
          truncated: false,
        },
      }) as never,
    capture: async (img) => {
      options.onCapture?.();
      if (
        options.failRelease != null &&
        img.wayback?.release === options.failRelease
      ) {
        throw new Error("tiles unreachable");
      }
      return {
        rgba: null,
        width: 1,
        height: 1,
        bbox: [0, 0, 0, 0],
        originLon: 0,
        originLat: 0,
        lonSpan: 0,
        latSpan: 0,
        zoom: 20,
        validTileCount:
          options.blankRelease != null &&
          img.wayback?.release === options.blankRelease
            ? 0
            : 4,
        tileCount: 4,
        // Which image: carried to the fake sweep below.
        // An archive flight by its year.
        imagery: { release: img.wayback?.release ?? img.vintage } as never,
      };
    },
    sweep: async (img) =>
      sweepWith(
        vehiclesByRelease[
          (img.imagery as unknown as { release: number }).release
        ] ?? 0,
      ),
    radiusFor: () => 125,
  });
}

function run(
  queue: InstanceType<typeof StockScanQueue>,
  keys?: string[],
): StockScanProgress {
  return queue.start({
    ...site,
    lat: LAT,
    lon: LON,
    outlines: { current: lot, periods: [] },
    ...(keys ? { keys } : {}),
  });
}

beforeEach(() => {
  memoryDb = new Database(":memory:");
  migrateDatabase(memoryDb, 0, { openCache: () => memoryDb! });
  memoryDb
    .prepare(
      "INSERT INTO sessions (id, name, created_at, updated_at, data) VALUES ('s1', 'p', '', '', '{}')",
    )
    .run();
});

const IMAGES = [
  image("2024-06-01", 0.15, 2024),
  // The same pass filed under another collection name and version.
  image("2024-06-01", 0.3, 2023, "Metro"),
  image("2021-04-10", 0.12, 2021),
  image("2018-08-20", 0.45, 2018),
];

describe("image series scan", () => {
  it("marks an older listing of the same picture and bands each count", async () => {
    const images = [
      image("2017-05-27", 0.15, 2019),
      image("2017-03-25", 0.15, 2018),
    ];
    const queue = queueWith(images, { 2019: 9, 2018: 9 });
    run(queue);
    await queue.idle();
    const series = readSeries(site, { current: lot, periods: [] }, null, {
      modelId: "fake@1",
      radiusM: 125,
    });
    expect(series.scenes.map((s) => s.duplicateOf ?? null)).toEqual([
      null,
      "2017-05-27|maxar",
    ]);
    // An edge band per threshold, from the default margin (no accuracy).
    expect(series.scenes[0].edgeM).toBe(3);
    expect(series.scenes[0].edgeLow).toHaveLength(THRESHOLDS.length);
    expect(series.scenes[0].edgeHigh).toHaveLength(THRESHOLDS.length);
  });

  it("lets a state archive flight stand in for Esri's copy, outside the stock range", async () => {
    // Esri's copy of the state's 2019 aerial, filed under 1 January.
    const copy = {
      ...image("2019-01-01", 0.2, 2020),
      esri: { ...image("2019-01-01", 0.2, 2020).esri!, source: "Geobasis NRW" },
    };
    const flight: ImageryCandidate = {
      id: "dop-archive:NW:2019",
      kind: "state-dop",
      label: "Historische DOP NRW 2019",
      capturedAt: "2019-06-17",
      dateSource: "state-flight-index",
      resolutionM: 0.1,
      zoom: 20,
      attribution: "test",
      state: "NW",
      vintage: 2019,
      archive: true,
    };
    const queue = queueWith([copy, flight], { 2020: 6, 2019: 9 });
    run(queue);
    await queue.idle();
    const series = readSeries(site, { current: lot, periods: [] }, null, {
      modelId: "fake@1",
      radiusM: 125,
    });
    expect(series.scenes.map((s) => [s.key, s.duplicateOf ?? null])).toEqual([
      ["2019-06-17|survey:NW", null],
      ["2019-01-01|survey", "2019-06-17|survey:NW"],
    ]);
    // The risk model's stock range reads the Esri image as before.
    const timeline = stockRangeTimeline(site, {
      source: "manual",
      polygon: lot,
      areaSqm: 1,
      confidence: 1,
    })!;
    expect(timeline.counts.map((c) => c.candidateId)).toEqual([
      "wayback:2020:z20",
    ]);
  });

  it("counts a coarse archive flight again that was counted unsmoothed", async () => {
    const flight = (year: number, resolutionM: number): ImageryCandidate => ({
      id: `dop-archive:BY:${year}`,
      kind: "state-dop",
      label: `Historische DOP Bayern ${year}`,
      capturedAt: `${year}-06-17`,
      dateSource: "state-flight-index",
      resolutionM,
      zoom: 20,
      attribution: "test",
      state: "BY",
      vintage: year,
      archive: true,
    });
    const images = [flight(2004, 0.4), flight(2010, 0.2)];
    const scan = async (n: number): Promise<number> => {
      const queue = queueWith(images, { 2010: 6, 2004: n });
      run(queue);
      await queue.idle();
      return queue.progress(site)!.total;
    };
    const stale = (): (boolean | undefined)[] =>
      readSeries(site, { current: lot, periods: [] }, null, {
        modelId: "fake@1",
        radiusM: 125,
      }).scenes.map((s) => s.stale);

    expect(await scan(3)).toBe(2);
    expect(stale()).toEqual([undefined, undefined]);
    expect(listScenes(site).map((s) => s.smoothingM)).toEqual([
      0.4 * 0.375,
      undefined,
    ]);

    // As an earlier version stored it: no smoothing on record.
    memoryDb!
      .prepare(
        "UPDATE stock_scenes SET data = json_remove(data, '$.smoothingM')",
      )
      .run();
    expect(stale()).toEqual([undefined, true]);
    expect(await scan(9)).toBe(1);
    expect(stale()).toEqual([undefined, undefined]);
    expect(await scan(9)).toBe(0);
  });

  it("keeps the user's review of an image through a recount", async () => {
    const queue = queueWith(IMAGES, { 2024: 9, 2021: 6, 2018: 3 });
    run(queue);
    await queue.idle();
    const key = "2021-04-10|maxar";
    reviewStockScene(site, key, {
      excluded: "obstructed",
      note: "snow",
      reviewedAt: "2026-12-08T10:00:00Z",
    });
    // Counted again (another model would mark it stale): the review stays.
    run(queue, [key]);
    await queue.idle();
    const read = (): StockSeriesScene | undefined =>
      readSeries(site, { current: lot, periods: [] }, null, {
        modelId: "fake@1",
        radiusM: 125,
      }).scenes.find((s) => s.key === key);
    expect(read()?.review).toMatchObject({ excluded: "obstructed" });
    // The stock range of the risk model does not read reviews.
    const timeline = stockRangeTimeline(site, {
      source: "manual",
      polygon: lot,
      areaSqm: 1,
      confidence: 1,
    })!;
    expect(timeline.counts.map((c) => c.capturedAt)).toContain("2021-04-10");
    // An empty review is removed.
    reviewStockScene(site, key, { reviewedAt: "2026-12-08T10:01:00Z" });
    expect(read()?.review).toBeUndefined();
  });

  it("maps the used area from survey flights only, each counted once", async () => {
    const flight = (year: number, day: string): ImageryCandidate => ({
      id: `dop-archive:NW:${year}`,
      kind: "state-dop",
      label: `Historische DOP NRW ${year}`,
      capturedAt: `${year}-${day}`,
      dateSource: "state-flight-index",
      resolutionM: 0.1,
      zoom: 20,
      attribution: "test",
      state: "NW",
      vintage: year,
      archive: true,
    });
    // A satellite image with more vehicles: too coarse for 5 m cells.
    const images = [
      image("2024-06-01", 0.15, 2024),
      flight(2019, "06-17"),
      flight(2016, "05-02"),
    ];
    const queue = queueWith(
      images,
      { 2024: 9, 2019: 6, 2016: 3 },
      { roofs: true },
    );
    run(queue);
    await queue.idle();
    const outlines = { current: lot, periods: [] };
    const context = { modelId: "fake@1", radiusM: 125 };
    const area = readUsedArea(site, LAT, LON, outlines, null, context);
    expect(area.images).toBe(2);
    expect(area.cellM).toBe(5);
    // Kept at the standard threshold: vehicles 3, 6, 12 and 15 m east in
    // 2019, 3 and 6 m east in 2016.
    const hits = Object.fromEntries(area.cells.map((c) => [c.i, c.hits]));
    expect(hits).toEqual({ 0: 2, 1: 2, 2: 1, 3: 1 });
    expect(area.cells.every((c) => c.j === 0)).toBe(true);
    // An image the user excluded drops out of the used area.
    reviewStockScene(site, "2016-05-02|survey:NW", {
      excluded: "obstructed",
      reviewedAt: "2026-12-08T10:00:00Z",
    });
    expect(readUsedArea(site, LAT, LON, outlines, null, context).images).toBe(
      1,
    );
  });

  it("counts an image the map shows without looking up the archive", async () => {
    const discover = vi.fn(async () => IMAGES);
    const queue = queueWith(IMAGES, { 2021: 6 }, { discover });
    const shown = IMAGES[2];
    queue.start({
      ...site,
      lat: LAT,
      lon: LON,
      outlines: { current: lot, periods: [] },
      keys: ["2021-04-10|maxar"],
      images: [shown],
    });
    await queue.idle();
    expect(discover).not.toHaveBeenCalled();
    const scenes = listScenes(site);
    expect(scenes.map((s) => [s.key, s.status])).toEqual([
      ["2021-04-10|maxar", "done"],
    ]);
    const series = readSeries(site, { current: lot, periods: [] }, null, {
      modelId: "fake@1",
      radiusM: 125,
    });
    expect(series.discoveredAt).toBeNull();
    // A full scan later looks the archive up and adds the rest.
    run(queue);
    await queue.idle();
    expect(discover).toHaveBeenCalledTimes(1);
    expect(listScenes(site)).toHaveLength(3);
  });

  it("looks the archive up when a wanted image is not known yet", async () => {
    const discover = vi.fn(async () => IMAGES);
    const queue = queueWith(IMAGES, { 2018: 3 }, { discover });
    run(queue, ["2018-08-20|maxar"]);
    await queue.idle();
    expect(discover).toHaveBeenCalledTimes(1);
    expect(
      listScenes(site).find((s) => s.key === "2018-08-20|maxar")?.status,
    ).toBe("done");
  });

  it("counts every distinct image once and stores its vehicles", async () => {
    const queue = queueWith(IMAGES, { 2024: 9, 2021: 6, 2018: 3 });
    const events: StockScanProgress[] = [];
    queue.onProgress((p) => events.push(p));
    run(queue);
    await queue.idle();
    expect(events.at(-1)).toMatchObject({ state: "done", done: 3, total: 3 });
    const series = readSeries(site, { current: lot, periods: [] }, null, {
      modelId: "fake@1",
      radiusM: 125,
    });
    expect(series.scenes.map((s) => s.image.capturedAt)).toEqual([
      "2024-06-01",
      "2021-04-10",
      "2018-08-20",
    ]);
    // The sharper copy of the shared pass is kept.
    expect(series.scenes[0].image.resolutionM).toBe(0.15);
    // At 0.3: two of every three vehicles.
    expect(series.scenes.map((s) => s.counts?.[1])).toEqual([6, 4, 2]);
  });

  it("keeps going past an image that fails and counts it on the next run", async () => {
    const failing = queueWith(
      IMAGES,
      { 2024: 9, 2021: 6, 2018: 3 },
      {
        failRelease: 2021,
      },
    );
    run(failing);
    await failing.idle();
    expect(failing.progress(site)).toMatchObject({ state: "done", failed: 1 });
    expect(listScenes(site).find((s) => s.key.startsWith("2021"))?.status).toBe(
      "failed",
    );

    let captures = 0;
    const retry = queueWith(
      IMAGES,
      { 2024: 9, 2021: 6, 2018: 3 },
      {
        onCapture: () => captures++,
      },
    );
    run(retry);
    await retry.idle();
    // Only the failed image is counted again.
    expect(captures).toBe(1);
    expect(listScenes(site).every((s) => s.status === "done")).toBe(true);
  });

  it("keeps a white image as not seen, never as a count of 0", async () => {
    const queue = queueWith(
      IMAGES,
      { 2024: 9, 2021: 0, 2018: 3 },
      { blankRelease: 2021 },
    );
    run(queue);
    await queue.idle();
    expect(queue.progress(site)).toMatchObject({ state: "done", failed: 1 });
    const blank = listScenes(site).find((s) => s.key.startsWith("2021"));
    expect(blank?.status).toBe("failed");
    expect(blank?.candidates).toBeUndefined();
  });

  it("stops after the image being counted and resumes from there", async () => {
    let queue: InstanceType<typeof StockScanQueue> | null = null;
    let captures = 0;
    queue = queueWith(
      IMAGES,
      { 2024: 9, 2021: 6, 2018: 3 },
      {
        onCapture: () => {
          captures++;
          if (captures === 1) queue!.cancel(site);
        },
      },
    );
    run(queue);
    await queue.idle();
    expect(queue.progress(site)).toMatchObject({ state: "cancelled", done: 1 });
    expect(listScenes(site).filter((s) => s.status === "done")).toHaveLength(1);
    const resumed = queueWith(IMAGES, { 2024: 9, 2021: 6, 2018: 3 });
    run(resumed);
    await resumed.idle();
    expect(resumed.progress(site)).toMatchObject({ done: 2, total: 2 });
  });

  it("stops and writes nothing more once the site is deleted", async () => {
    const db = memoryDb!;
    db.prepare(
      "INSERT INTO session_sites (session_id, site_id, data) VALUES ('s1', 'a', '{}')",
    ).run();
    let captures = 0;
    const queue = queueWith(
      IMAGES,
      { 2024: 9, 2021: 6, 2018: 3 },
      {
        onCapture: () => {
          captures++;
          // A save removes the location while its first image is counted;
          // the trigger drops its series.
          if (captures === 1)
            db.prepare(
              "DELETE FROM session_sites WHERE session_id = 's1' AND site_id = 'a'",
            ).run();
        },
      },
    );
    run(queue);
    await queue.idle();
    expect(captures).toBe(1);
    expect(queue.progress(site)).toMatchObject({ state: "cancelled" });
    const left = (table: string): number =>
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM ${table} WHERE session_id = 's1' AND site_id = 'a'`,
          )
          .get() as { n: number }
      ).n;
    expect(left("stock_scenes")).toBe(0);
    expect(left("stock_series")).toBe(0);
  });

  it("resets a site's series, its reviews and a scan still counting", async () => {
    let reset: Promise<void> | null = null;
    const queue = queueWith(
      IMAGES,
      { 2024: 9, 2021: 6, 2018: 3 },
      {
        onCapture: () => {
          reset ??= queue.reset(site);
        },
      },
    );
    run(queue);
    reviewStockScene(site, "any", {
      excluded: "other",
      reviewedAt: "2026-12-22T00:00:00Z",
    });
    await queue.idle();
    await reset;
    expect(listScenes(site)).toEqual([]);
    expect(queue.progress(site)).toBeNull();
    const { n } = memoryDb!
      .prepare("SELECT COUNT(*) AS n FROM stock_scene_reviews")
      .get() as { n: number };
    expect(n).toBe(0);
  });

  it("refuses a second scan of a site that is already scanning", () => {
    const queue = queueWith(IMAGES, {});
    run(queue);
    expect(() => run(queue)).toThrow(/STOCK_SCAN_BUSY/);
  });

  it("serves one image's vehicles on the lot for the map", async () => {
    const queue = queueWith(IMAGES, { 2024: 9 });
    run(queue);
    await queue.idle();
    const key = listScenes(site).find((s) => s.key.startsWith("2024"))!.key;
    const boxes = readSceneBoxes(site, key, { current: lot, periods: [] })!;
    expect(boxes.counts).toEqual([9, 6, 3]);
    expect(boxes.boxes).toHaveLength(9);
  });

  it("hands the boundary the vehicles of each usable archived image", async () => {
    const queue = queueWith(IMAGES, { 2024: 9, 2021: 6, 2018: 3 });
    run(queue);
    await queue.idle();
    const scenes = archiveVehicles(site);
    // Newest first, at the standard threshold (two in three of the row);
    // the 0.45 m image of 2018 is too coarse for the boundary.
    expect(scenes.map((vehicles) => vehicles.length)).toEqual([6, 4]);
    // Positions as stored: the row east of the point.
    expect(scenes[0].every(([lon, lat]) => lat === LAT && lon > LON)).toBe(
      true,
    );
  });

  it("reads no archived images for a site without a series", () => {
    expect(archiveVehicles({ sessionId: "s1", siteId: "none" })).toEqual([]);
  });

  it("builds the stock range from sharp dated images only", async () => {
    const queue = queueWith(IMAGES, { 2024: 9, 2021: 6, 2018: 3 });
    run(queue);
    await queue.idle();
    const timeline = stockRangeTimeline(site, {
      source: "manual",
      polygon: lot,
      areaSqm: 1,
      confidence: 1,
    })!;
    // 2018 is 0.45 m: not in the range the risk model reads.
    expect(timeline.counts.map((c) => c.capturedAt)).toEqual([
      "2024-06-01",
      "2021-04-10",
    ]);
    expect(timeline.counts.map((c) => c.vehicleCount)).toEqual([6, 4]);
    expect(timeline.median).toBe(5);
    expect(timeline.threshold).toBe(0.3);
  });

  it("counts images before a period's end inside that period's outline", async () => {
    const queue = queueWith(IMAGES, { 2024: 9, 2021: 6, 2018: 3 });
    run(queue);
    await queue.idle();
    const small: BoundaryResult["polygon"] = {
      type: "Polygon",
      coordinates: [
        [
          [LON - 0.0001, LAT - 0.0001],
          [LON + 0.00005, LAT - 0.0001],
          [LON + 0.00005, LAT + 0.0001],
          [LON - 0.0001, LAT + 0.0001],
          [LON - 0.0001, LAT - 0.0001],
        ],
      ],
    };
    const series = readSeries(
      site,
      {
        current: lot,
        periods: [
          { until: "2022-01-01", polygon: small, areaSqm: 1, createdAt: "" },
        ],
      },
      null,
      { modelId: "fake@1", radiusM: 125 },
    );
    const [newest, middle] = series.scenes;
    expect(newest.outline).toEqual({ kind: "current" });
    expect(middle.outline).toEqual({ kind: "period", until: "2022-01-01" });
    // The small outline holds the first two vehicles only.
    expect(middle.counts?.[0]).toBe(2);
  });
});
