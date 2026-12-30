import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  instead: vi.fn(),
  loadTile: vi.fn(),
  fetchTile: vi.fn(),
  fork: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { getPath: () => "/tmp", isPackaged: false, getAppPath: () => "/tmp" },
  utilityProcess: { fork: mocks.fork },
}));
vi.mock("../../db/cache-database", () => ({ reclaimCacheSpace: vi.fn() }));
vi.mock("../core/cache.service", () => ({
  pruneExpired: vi.fn(),
  trimCacheToSize: vi.fn(),
}));
vi.mock("./tile-load", async (importOriginal) => ({
  flatColour: (await importOriginal<typeof import("./tile-load")>()).flatColour,
  loadTile: mocks.loadTile,
  fetchTile: mocks.fetchTile,
}));
// A source is named by what tells it apart; the tiles are scripted per name.
vi.mock("./imagery-source.service", () => ({
  ESRI_TILE_SOURCE: { cacheId: "esri" },
  selectImageryForDetection: mocks.select,
  automaticInsteadOfOwnSource: mocks.instead,
  tileSourceForCandidate: (c: ImageryCandidate) => ({
    cacheId:
      c.kind === "esri" ? "esri" : `${c.id}${c.endpoint ? ":alternate" : ""}`,
    ...(c.kind === "custom" ? { userConfigured: true } : {}),
  }),
}));

import { TILE_SIZE } from "@shared/constants";
import {
  FLIGHT_INDEX_SILENT_NOTE,
  lat2tile,
  lon2tile,
  type ImageryCandidate,
  type ImagerySelection,
} from "@shared/imagery-sources";
import { LEGACY_VISDRONE_MANIFEST } from "@shared/model-manifest";
import { isImageMissing } from "@shared/risk-math";
import type { DetectionResult } from "@shared/types";
import { withAbortSignal } from "../analysis/job-signal";
import {
  attachImageryProvenance,
  hasNoImagery,
  OnnxYoloDetector,
} from "./detection.service";
import { forgetSourceFailures } from "./source-health";
import {
  aerialImageForBbox,
  aerialImageForContext,
  aerialImageForContextFrom,
  mosaicCoverage,
} from "./tiles.service";

const LAT = 48.4974718;
const LON = 9.1524614;

function candidate(
  id: string,
  resolutionM: number,
  extra: Partial<ImageryCandidate> = {},
): ImageryCandidate {
  return {
    id,
    kind: "esri",
    label: id,
    capturedAt: "2025-06-18",
    dateSource: "esri-metadata",
    resolutionM,
    zoom: id === "esri:z19" ? 19 : 20,
    attribution: "",
    ...extra,
  };
}
const bw = candidate("dop:BW", 0.2, {
  kind: "state-dop",
  state: "BW",
  capturedAt: "2023-08-18",
});
const esri = candidate("esri:z19", 0.5);

function selectionOf(
  chosen: ImageryCandidate,
  candidates: ImageryCandidate[] = [chosen],
): ImagerySelection {
  return {
    mode: "auto",
    chosen,
    reason: "newest",
    candidates,
    toleranceDays: 183,
    resolvedAt: "2026-12-29T00:00:00.000Z",
  };
}

type Answer = "ok" | "blank" | "unreachable";
/** Which answer a source gives for a tile, `dx`/`dy` tiles off the centre. */
type World = (source: string, z: number, dx: number, dy: number) => Answer;

/** A photo: no flat colour. */
const TILE = Buffer.from(
  Uint8Array.from({ length: TILE_SIZE * TILE_SIZE * 3 }, (_v, i) =>
    i % 2 ? 90 : 110,
  ),
);
let centre = { lat: LAT, lon: LON };

function world(answers: World): void {
  mocks.loadTile.mockImplementation(
    async (
      { cacheId }: { cacheId: string },
      z: number,
      y: number,
      x: number,
    ) => {
      const answer = answers(
        cacheId,
        z,
        x - lon2tile(centre.lon, z),
        y - lat2tile(centre.lat, z),
      );
      return answer === "ok"
        ? { ok: true, data: TILE, bytes: TILE }
        : { ok: false, gap: answer, down: answer === "unreachable" };
    },
  );
}

/** How many tiles each source was asked for. */
function requests(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [{ cacheId }] of mocks.loadTile.mock.calls)
    counts[cacheId] = (counts[cacheId] ?? 0) + 1;
  return counts;
}

beforeEach(() => {
  vi.clearAllMocks();
  forgetSourceFailures();
  mocks.fetchTile.mockResolvedValue({
    ok: false,
    gap: "unreachable",
    down: true,
  });
  centre = { lat: LAT, lon: LON };
  mocks.select.mockResolvedValue(selectionOf(bw, [esri, bw]));
});

describe("capture with a fallback between sources", () => {
  it("records full coverage and nothing else in the good case", async () => {
    world(() => "ok");
    const { imagery, validTileCount, tileCount } = await aerialImageForContext(
      LAT,
      LON,
    );
    expect(validTileCount).toBe(tileCount);
    expect(imagery).toMatchObject({ chosen: bw, coverage: 1 });
    expect(imagery?.unavailable).toBeUndefined();
    expect(requests()).toEqual({ "dop:BW": tileCount });
  });

  it("goes to the second endpoint after a handful of blank tiles", async () => {
    world((source) => (source === "dop:BW" ? "blank" : "ok"));
    const { imagery } = await aerialImageForContext(LAT, LON);
    expect(imagery?.chosen).toEqual({ ...bw, endpoint: "alternate" });
    expect(imagery?.unavailable).toEqual([
      { id: "dop:BW", label: "dop:BW", gap: "blank" },
    ]);
    expect(requests()["dop:BW"]).toBeLessThanOrEqual(5);
    expect(requests().esri).toBeUndefined();
  });

  it("goes on to Esri, with the reason among what was left", async () => {
    world((source) => (source === "esri" ? "ok" : "blank"));
    const capture = await aerialImageForContext(LAT, LON);
    expect(capture.zoom).toBe(19);
    expect(capture.requestedZoom).toBeUndefined();
    expect(capture.imagery).toMatchObject({
      chosen: { id: "esri:z19" },
      reason: "no-sharp-source",
      coverage: 1,
      unavailable: [
        { id: "dop:BW", gap: "blank" },
        { id: "dop:BW", endpoint: "alternate", gap: "blank" },
      ],
    });
  });

  it("keeps the larger part of a sharp image over a whole coarse one", async () => {
    // Blank from the centre column's western neighbour on.
    world((source, _z, dx) =>
      source === "dop:BW"
        ? "blank"
        : source !== "esri" && dx < -1
          ? "blank"
          : "ok",
    );
    const { imagery } = await aerialImageForContext(LAT, LON);
    expect(imagery?.coverage).toBeGreaterThanOrEqual(0.5);
    expect(imagery?.coverage).toBeLessThan(0.75);
    expect(imagery?.chosen.endpoint).toBe("alternate");
    // Esri's best case, 0.25, was already beaten: not asked at all.
    expect(requests().esri).toBeUndefined();
  });

  it("prefers the coarse image where the sharp one misses the lot", async () => {
    world((source, _z, dx) =>
      source === "dop:BW"
        ? "blank"
        : source !== "esri" && dx < 1
          ? "blank"
          : "ok",
    );
    // A third of the place would weigh more than Esri's 0.25, but it is no
    // image to count on.
    const { imagery } = await aerialImageForContext(LAT, LON);
    expect(imagery?.chosen.id).toBe("esri:z19");
    expect(imagery?.coverage).toBe(1);
    expect(imagery?.unavailable?.[1]).toMatchObject({
      endpoint: "alternate",
      gap: "partial",
    });
  });

  describe("with states derived from the location", () => {
    const derived = (state: "BW" | "BY" | "HE"): ImageryCandidate =>
      candidate(`dop:${state}`, 0.2, {
        kind: "state-dop",
        state,
        capturedAt: null,
        dateSource: "none",
        note: FLIGHT_INDEX_SILENT_NOTE,
      });
    const [he, by] = [derived("HE"), derived("BY")];
    beforeEach(() => {
      mocks.select.mockResolvedValue({
        ...selectionOf(he, [esri, he, by]),
        reason: "undated-state",
      });
    });

    it("passes a neighbour's white answer on to the next state", async () => {
      world((source) => (source === "dop:HE" ? "blank" : "ok"));
      const { imagery } = await aerialImageForContext(LAT, LON);
      expect(imagery).toMatchObject({
        chosen: by,
        reason: "undated-state",
        unavailable: [{ id: "dop:HE", gap: "blank" }],
      });
      expect(requests().esri).toBeUndefined();
    });

    it("asks no further state when the network is down", async () => {
      world(() => "unreachable");
      const capture = await aerialImageForContext(LAT, LON);
      expect(capture.validTileCount).toBe(0);
      expect(requests()["dop:HE"]).toBeGreaterThan(0);
      expect(requests()["dop:BY"]).toBeUndefined();
      expect(mocks.fetchTile).toHaveBeenCalledTimes(1);
    });
  });

  it("never mixes tiles of two sources in one image", async () => {
    world((source, _z, dx) =>
      source === "dop:BW"
        ? "blank"
        : source !== "esri" && dx < -3
          ? "blank"
          : "ok",
    );
    const { rgba, validTileCount, tileCount } = await aerialImageForContext(
      LAT,
      LON,
    );
    let grey = 0;
    for (let i = 0; i < rgba!.length; i += 4) if (rgba![i] === 128) grey += 1;
    expect(grey).toBe((tileCount - validTileCount) * TILE_SIZE * TILE_SIZE);
  });

  it("reads the second endpoint at z20 where the report asks for z19", async () => {
    world((source, z) =>
      source === "dop:BW:alternate" && z === 20 ? "ok" : "blank",
    );
    const d = 0.0008;
    const capture = await aerialImageForBbox(
      [LON - d, LAT - d, LON + d, LAT + d],
      19,
    );
    expect(capture.zoom).toBe(20);
    expect(capture.requestedZoom).toBeUndefined();
    expect(capture.imagery?.chosen.endpoint).toBe("alternate");
  });

  it("steps down a level only when no source shows half of the place", async () => {
    world((_source, z) => (z <= 18 ? "ok" : "blank"));
    const capture = await aerialImageForContext(LAT, LON);
    expect(capture.zoom).toBe(18);
    expect(capture.requestedZoom).toBe(20);
    expect(capture.imagery).toMatchObject({
      chosen: { id: "dop:BW", zoom: 18 },
      requestedZoom: 20,
      coverage: 1,
    });
  });

  it("ends without an image when nothing has one", async () => {
    world(() => "blank");
    const capture = await aerialImageForContext(LAT, LON);
    expect(capture.validTileCount).toBe(0);
    expect(capture.imagery?.coverage).toBe(0);
    expect(new Set(capture.rgba!.filter((_v, i) => i % 4 !== 3))).toEqual(
      new Set([128]),
    );
  });

  it("does not swallow a cancelled job", async () => {
    const controller = new AbortController();
    mocks.loadTile.mockImplementation(async () => {
      controller.abort();
      controller.signal.throwIfAborted();
    });
    await expect(
      withAbortSignal(controller.signal, () => aerialImageForContext(LAT, LON)),
    ).rejects.toThrow(/abort/);
    expect(requests().esri).toBeUndefined();
  });
});

describe("services that do not answer", () => {
  /** A capture at a place some kilometres further on. */
  const captureAt = (n: number): ReturnType<typeof aerialImageForContext> => {
    centre = { lat: LAT + n * 0.05, lon: LON };
    mocks.loadTile.mockClear();
    return aerialImageForContext(centre.lat, centre.lon);
  };
  const stateDown: World = (source) =>
    source === "esri" ? "ok" : "unreachable";

  it("are asked at two places, then passed over for a while", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      world(stateDown);
      await captureAt(0);
      await captureAt(1);
      expect(requests()["dop:BW"]).toBeGreaterThan(0);
      const third = await captureAt(2);
      expect(requests()["dop:BW"]).toBeUndefined();
      expect(third.imagery).toMatchObject({
        chosen: { id: "esri:z19" },
        unavailable: [
          { id: "dop:BW", gap: "unreachable" },
          { id: "dop:BW", endpoint: "alternate", gap: "unreachable" },
        ],
      });
      vi.advanceTimersByTime(3 * 60 * 1000);
      world(() => "ok");
      expect((await captureAt(3)).imagery?.chosen).toEqual(bw);
    } finally {
      vi.useRealTimers();
    }
  });

  it("are remembered when the other sources came from the cache", async () => {
    mocks.loadTile.mockImplementation(
      async ({ cacheId }: { cacheId: string }) =>
        cacheId === "esri"
          ? { ok: true, data: TILE, bytes: TILE, remembered: true }
          : { ok: false, gap: "unreachable", down: true },
    );
    // Nothing proves the network: Esri is asked, and does not answer either.
    await captureAt(0);
    await captureAt(1);
    expect(mocks.fetchTile).toHaveBeenCalledTimes(2);
    await captureAt(2);
    expect(requests()["dop:BW"]).toBeGreaterThan(0);
    // With the network up the state service is remembered.
    mocks.fetchTile.mockImplementation(
      async ({ cacheId }: { cacheId: string }) =>
        cacheId === "esri"
          ? { ok: true }
          : { ok: false, gap: "unreachable", down: true },
    );
    await captureAt(3);
    await captureAt(4);
    await captureAt(5);
    expect(requests()["dop:BW"]).toBeUndefined();
  });

  it("are asked once more before a coarse image is used", async () => {
    world(stateDown);
    mocks.fetchTile.mockResolvedValue({
      ok: false,
      gap: "unreachable",
      down: true,
    });
    await captureAt(0);
    await captureAt(1);
    const away = (await captureAt(2)).imagery;
    expect(away?.chosen).toEqual(esri);
    expect(away?.unavailable?.[0]?.gap).toBe("unreachable");
    // The service is back within the two minutes it would be passed over.
    world(() => "ok");
    mocks.fetchTile.mockResolvedValue({ ok: true });
    const back = (await captureAt(3)).imagery;
    expect(back?.chosen).toEqual(bw);
    expect(back?.unavailable).toBeUndefined();
  });

  it("are preferred with four fifths of the place once they are back", async () => {
    world(stateDown);
    mocks.fetchTile.mockResolvedValue({
      ok: false,
      gap: "unreachable",
      down: true,
    });
    await captureAt(0);
    await captureAt(1);
    world((source, _z, dx) => (source === "esri" || dx < 4 ? "ok" : "blank"));
    mocks.fetchTile.mockResolvedValue({ ok: true });
    const back = (await captureAt(3)).imagery;
    expect(back?.chosen).toMatchObject({ id: "dop:BW" });
    expect(back?.coverage).toBeGreaterThan(0.5);
    expect(back?.coverage).toBeLessThan(0.95);
  });

  it("are not condemned for one place", async () => {
    world(stateDown);
    await captureAt(0);
    world(() => "ok");
    expect((await captureAt(1)).imagery?.chosen).toEqual(bw);
    // Having answered, it is asked again at the first place as well.
    expect((await captureAt(0)).imagery?.chosen).toEqual(bw);
  });

  it("leave no image, no lower zoom and no memory in a total outage", async () => {
    world(() => "unreachable");
    for (let n = 0; n < 3; n++) {
      const capture = await captureAt(n);
      expect(capture.validTileCount).toBe(0);
      expect(capture.zoom).toBeGreaterThanOrEqual(19);
      expect(capture.requestedZoom).toBeUndefined();
      expect(mocks.loadTile.mock.calls.length).toBeLessThanOrEqual(15);
    }
    // The network is back: the first source is used at once.
    world(() => "ok");
    expect((await captureAt(2)).imagery?.chosen).toEqual(bw);
    expect((await captureAt(4)).imagery?.chosen).toEqual(bw);
  });

  it("are given up in the middle of a capture", async () => {
    let answered = 0;
    world((source) =>
      source === "esri" || ++answered <= 20 ? "ok" : "unreachable",
    );
    const { imagery } = await captureAt(0);
    expect(imagery?.chosen.id).toBe("esri:z19");
    expect(imagery?.unavailable?.[0].gap).toBe("unreachable");
    expect(requests()["dop:BW"]).toBeLessThan(50);
  });

  it("get a second chance for single tiles", async () => {
    let failed = false;
    world((_source, _z, dx, dy) => {
      if (dx !== 3 || dy !== 3 || failed) return "ok";
      failed = true;
      return "unreachable";
    });
    const capture = await captureAt(0);
    expect(capture.validTileCount).toBe(capture.tileCount);
  });
});

describe("an image of too little of the place", () => {
  const detector = new OnnxYoloDetector(
    "/m/test.onnx",
    LEGACY_VISDRONE_MANIFEST,
  );
  /** What an analysis stores for a capture without a vehicle on it. */
  const stored = async (
    capture: Awaited<ReturnType<typeof aerialImageForContext>>,
  ): Promise<DetectionResult> =>
    attachImageryProvenance(
      await detector.detect(capture),
      capture.imagery,
      capture,
    );

  it.each([5, 20, 80])(
    "is no image when every service drops after %i tiles",
    async (good) => {
      const left: Record<string, number> = {};
      world((source) => {
        left[source] = (left[source] ?? good) - 1;
        return source.startsWith("dop") && left[source] >= 0
          ? "ok"
          : "unreachable";
      });
      const capture = await aerialImageForContext(LAT, LON);
      expect(hasNoImagery(capture)).toBe(true);
      expect(capture.imagery?.coverage).toBeGreaterThan(0);
      expect(capture.imagery?.coverage).toBeLessThan(0.5);
      const detection = await stored(capture);
      expect(isImageMissing(detection)).toBe(true);
      expect(detection.boxes).toBeUndefined();
      expect(detection.imagery?.coverage).toBe(capture.imagery?.coverage);
      expect(detection.evidence?.limitations.join()).toMatch(
        /Only \d+ % of the place has an image/,
      );
      expect(detection.evidence?.limitations.join()).not.toContain(
        "Vehicles counted on",
      );
      expect(mocks.fork).not.toHaveBeenCalled();
    },
  );

  it("is no image when only the centre tile exists in every source", async () => {
    world((_source, _z, dx, dy) => (dx === 0 && dy === 0 ? "ok" : "blank"));
    const capture = await aerialImageForContext(LAT, LON);
    expect(hasNoImagery(capture)).toBe(true);
    expect(isImageMissing(await stored(capture))).toBe(true);
    // The same for an archived image asked for by name.
    const archived = await aerialImageForContextFrom(
      candidate("wayback:1", 0.2, { kind: "esri-wayback" }),
      LAT,
      LON,
    );
    expect(hasNoImagery(archived)).toBe(true);
    expect(archived.coverage).toBeGreaterThan(0);
  });

  it("makes a zero 'not seen' when the hole is where the lot is", async () => {
    const zero: DetectionResult = {
      vehicleCount: 0,
      confidence: 0,
      model: "yolo",
      boxes: [],
      evidence: {
        source: "x ONNX",
        retrievedAt: "2026-12-30T00:00:00.000Z",
        method: "m",
        confidence: 0,
        fallbackUsed: false,
        limitations: [],
      },
    };
    const store = (
      capture: Awaited<ReturnType<typeof aerialImageForContext>>,
      vehicleCount: number,
    ): DetectionResult =>
      attachImageryProvenance(
        { ...zero, vehicleCount },
        capture.imagery,
        capture,
      );
    mocks.select.mockResolvedValue(selectionOf(esri));

    // A column of the middle is missing.
    world((_source, _z, dx) => (dx === 1 ? "blank" : "ok"));
    const middle = await aerialImageForContext(LAT, LON);
    expect(middle.coverage).toBeGreaterThanOrEqual(0.5);
    expect(middle.centreCoverage).toBeLessThan(0.95);
    expect(isImageMissing(store(middle, 0))).toBe(true);
    expect(store(middle, 0).boxes).toBeUndefined();
    // Vehicles that were found stay a count.
    expect(isImageMissing(store(middle, 3))).toBe(false);

    // Only the outermost column is missing: nobody parks there.
    world((_source, _z, dx) => (dx <= -3 ? "blank" : "ok"));
    const edge = await aerialImageForContext(LAT, LON);
    expect(edge.coverage).toBeLessThan(0.95);
    expect(edge.centreCoverage).toBe(1);
    expect(isImageMissing(store(edge, 0))).toBe(false);
  });
});

describe("the own source", () => {
  const own = candidate("custom", 0.1, { kind: "custom", capturedAt: null });
  beforeEach(() => {
    mocks.select.mockResolvedValue({
      ...selectionOf(own),
      mode: "wms",
      reason: "fixed-provider",
    });
    mocks.instead.mockImplementation(async (_lat, _lon, gap) => ({
      ...selectionOf(bw, [esri, bw, own]),
      mode: "wms",
      ...(gap ? { fallbackFrom: { label: "custom", gap } } : {}),
    }));
  });

  it("is used with a gap at the edge, as before", async () => {
    world((source, _z, dx) =>
      source === "custom" && dx < -3 ? "blank" : "ok",
    );
    const { imagery } = await aerialImageForContext(LAT, LON);
    expect(imagery?.chosen.kind).toBe("custom");
    expect(mocks.instead).not.toHaveBeenCalled();
  });

  it("is used at the level its tiles end", async () => {
    world((_source, z) => (z <= 18 ? "ok" : "blank"));
    const { imagery } = await aerialImageForContext(LAT, LON);
    expect(imagery).toMatchObject({
      chosen: { kind: "custom", zoom: 18 },
      requestedZoom: 20,
    });
  });

  it("gives way to the automatic choice when its image is empty", async () => {
    world((source) => (source === "custom" ? "blank" : "ok"));
    const { imagery } = await aerialImageForContext(LAT, LON);
    expect(imagery).toMatchObject({
      mode: "wms",
      chosen: bw,
      fallbackFrom: { gap: "blank" },
    });
    expect(imagery?.unavailable).toBeUndefined();
  });

  it("stands alone in the record when it is the best of too little", async () => {
    // Blank at z20, a third of the place at z19, nothing anywhere else.
    world((source, z, dx) =>
      source !== "custom" ? "unreachable" : z === 19 && dx < 0 ? "ok" : "blank",
    );
    const capture = await aerialImageForContext(LAT, LON);
    expect(mocks.instead.mock.calls[0][2]).toBeUndefined();
    expect(capture.imagery?.chosen.kind).toBe("custom");
    expect(capture.imagery?.fallbackFrom).toBeUndefined();
    expect(hasNoImagery(capture)).toBe(true);
  });

  it("has no image where it answers one flat colour, whichever", async () => {
    const beige = Buffer.from(
      Uint8Array.from(
        { length: TILE_SIZE * TILE_SIZE * 3 },
        (_v, i) => [240, 235, 220][i % 3],
      ),
    );
    mocks.loadTile.mockImplementation(
      async ({ cacheId }: { cacheId: string }) => ({
        ok: true,
        data: cacheId === "custom" ? beige : TILE,
        bytes: TILE,
      }),
    );
    const { imagery } = await aerialImageForContext(LAT, LON);
    expect(imagery).toMatchObject({
      chosen: bw,
      fallbackFrom: { gap: "blank" },
    });
    // A built-in service's flat colour other than white or black is a photo.
    mocks.select.mockResolvedValue(selectionOf(bw));
    mocks.loadTile.mockResolvedValue({ ok: true, data: beige, bytes: beige });
    expect(
      (await aerialImageForContext(LAT, LON)).imagery?.unavailable,
    ).toBeUndefined();
  });

  it("is named when it shows less than half of the place", async () => {
    world((source, _z, dx) => (source === "custom" && dx < 1 ? "blank" : "ok"));
    const { imagery } = await aerialImageForContext(LAT, LON);
    expect(imagery?.chosen).toEqual(bw);
    expect(imagery?.fallbackFrom).toBeUndefined();
    expect(imagery?.unavailable).toEqual([
      { id: "custom", label: "custom", gap: "partial" },
    ]);
  });
});

describe("a named archive image", () => {
  const archived = candidate("wayback:1", 0.2, { kind: "esri-wayback" });

  it("that is white has no valid tile, at any level", async () => {
    world(() => "blank");
    const capture = await aerialImageForContextFrom(archived, LAT, LON);
    expect(capture.validTileCount).toBe(0);
    expect(mocks.loadTile.mock.calls.length).toBeLessThanOrEqual(30);
  });

  it("is never replaced by another source", async () => {
    world((source, z) => (source === "wayback:1" && z <= 19 ? "ok" : "blank"));
    const capture = await aerialImageForContextFrom(archived, LAT, LON);
    expect(capture).toMatchObject({ zoom: 19, requestedZoom: 20 });
    expect(Object.keys(requests())).toEqual(["wayback:1"]);
  });
});

describe("mosaicCoverage", () => {
  const d = 0.0017;
  const box: [number, number, number, number] = [
    LON - d,
    LAT - d,
    LON + d,
    LAT + d,
  ];
  const x0 = lon2tile(LON, 20);
  const y0 = lat2tile(LAT, 20);

  it("counts a hole in the middle more than one at the edge", () => {
    const far = (x: number, y: number): boolean =>
      Math.max(Math.abs(x - x0), Math.abs(y - y0)) > 1;
    const middle = mosaicCoverage(box, 20, far);
    const edge = mosaicCoverage(box, 20, (x, y) => x > x0 - 5 || y > y0 - 5);
    expect(mosaicCoverage(box, 20, () => true)).toBe(1);
    expect(middle).toBeLessThan(0.8);
    expect(edge).toBeGreaterThan(middle);
  });
});
