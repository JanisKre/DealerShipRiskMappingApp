import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { BoundaryResult } from "@shared/types";

const mocks = vi.hoisted(() => ({
  isModelAvailable: vi.fn(),
  detectVehicles: vi.fn(),
  detectVehiclesSweepInContext: vi.fn(),
  filterDetectionToBoundary: vi.fn(),
  aerialImageForContextFrom: vi.fn(),
  waybackTimeline: vi.fn(),
  waybackSiteHistory: vi.fn(),
  waybackVersionImage: vi.fn(),
  applyRoofMask: vi.fn(),
  roofFootprintsAt: vi.fn(),
}));

vi.mock("./detection.service", () => ({
  isModelAvailable: mocks.isModelAvailable,
  detectVehicles: mocks.detectVehicles,
  detectVehiclesSweepInContext: mocks.detectVehiclesSweepInContext,
  filterDetectionToBoundary: mocks.filterDetectionToBoundary,
}));
vi.mock("./tiles.service", () => ({
  aerialImageForContextFrom: mocks.aerialImageForContextFrom,
  CONTEXT_CAPTURE_RADIUS_M: 125,
  WIDE_CONTEXT_CAPTURE_RADIUS_M: 190,
}));
vi.mock("./wayback.service", () => ({
  waybackTimeline: mocks.waybackTimeline,
  waybackSiteHistory: mocks.waybackSiteHistory,
  waybackVersionImage: mocks.waybackVersionImage,
}));
// The roof mask needs OSM; without footprints it passes detections through.
vi.mock("./detection/roof-mask.service", () => ({
  applyRoofMask: mocks.applyRoofMask,
  roofFootprintsAt: mocks.roofFootprintsAt,
  OFFICIAL_BUILDINGS_WAIT_MS: 5000,
}));

import {
  completeCapture,
  timelineRadiusM,
  waybackContextCapture,
} from "./vehicle-timeline.service";

function candidate(
  release: number,
  capturedAt: string | null,
  resolutionM: number | null,
): ImageryCandidate {
  return {
    id: `wayback:${release}:z20`,
    kind: "esri-wayback",
    label: `Esri Wayback ${release}`,
    capturedAt,
    dateSource: capturedAt ? "esri-wayback-metadata" : "none",
    resolutionM,
    zoom: 20,
    attribution: "",
    wayback: { release, publishedAt: `20${release % 100}-01-01` },
  };
}

describe("completeCapture", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("asks for missing tiles once more and keeps the better capture", async () => {
    mocks.aerialImageForContextFrom
      .mockResolvedValueOnce({ zoom: 20, validTileCount: 6, tileCount: 9 })
      .mockResolvedValueOnce({ zoom: 20, validTileCount: 8, tileCount: 9 });

    const image = await completeCapture(
      candidate(63124, "2024-06-01", 0.15),
      51,
      13.7,
      125,
    );

    expect(mocks.aerialImageForContextFrom).toHaveBeenCalledTimes(2);
    expect(image.validTileCount).toBe(8);
  });

  it("keeps a good coarser image over an empty one at the full zoom", async () => {
    // The second try fell into an outage: z20, and not a single tile.
    const good = { zoom: 19, validTileCount: 9, tileCount: 9 };
    const empty = { zoom: 20, validTileCount: 0, tileCount: 9 };
    const capture = (): ReturnType<typeof completeCapture> =>
      completeCapture(candidate(63124, "2024-06-01", 0.15), 51, 13.7, 125);
    mocks.aerialImageForContextFrom
      .mockResolvedValueOnce(good)
      .mockResolvedValueOnce(empty);
    expect(await capture()).toBe(good);
    // And the other way round.
    mocks.aerialImageForContextFrom
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(good);
    expect(await capture()).toBe(good);
  });

  it("asks again when the capture fell back to a coarser zoom", async () => {
    // Too many tiles failed at z20 the first time: the capture is z19.
    mocks.aerialImageForContextFrom
      .mockResolvedValueOnce({ zoom: 19, validTileCount: 9, tileCount: 9 })
      .mockResolvedValueOnce({ zoom: 20, validTileCount: 9, tileCount: 9 });

    const image = await completeCapture(
      candidate(63124, "2024-06-01", 0.15),
      51,
      13.7,
      125,
    );

    expect(mocks.aerialImageForContextFrom).toHaveBeenCalledTimes(2);
    expect(image.zoom).toBe(20);
  });

  it("asks only once when every tile loaded", async () => {
    mocks.aerialImageForContextFrom.mockResolvedValueOnce({
      zoom: 20,
      validTileCount: 9,
      tileCount: 9,
    });
    await completeCapture(candidate(63124, "2024-06-01", 0.15), 51, 13.7, 125);
    expect(mocks.aerialImageForContextFrom).toHaveBeenCalledTimes(1);
  });
});

describe("timelineRadiusM", () => {
  it("uses the wide capture for a lot reaching past the normal one", () => {
    const d = 150 / 111_320;
    const boundary = {
      source: "alkis",
      polygon: {
        type: "Polygon",
        coordinates: [
          [
            [13, 52 - d],
            [13 + d, 52],
            [13, 52 + d],
            [13, 52 - d],
          ],
        ],
      },
      areaSqm: 40_000,
      confidence: 0.8,
    } as unknown as BoundaryResult;
    expect(timelineRadiusM(52, 13, boundary)).toBe(190);
    expect(timelineRadiusM(52, 13)).toBe(125);
  });
});

describe("waybackContextCapture", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.waybackVersionImage.mockResolvedValue(null);
    mocks.aerialImageForContextFrom.mockImplementation(
      async (c: ImageryCandidate) => ({ release: c.wayback?.release }),
    );
  });

  // As seen in Dresden (November 2026): the 2026 version serves its 2026
  // satellite scene up to z19 (filed under other releases per zoom) and
  // still the 2020 city aerial at z20.
  function dresden(z: number): {
    zoom: number;
    truncated: boolean;
    candidates: ImageryCandidate[];
  } {
    const shot = (
      release: number,
      publishedAt: string,
      capturedAt: string,
      resolutionM: number,
      zoom: number,
    ): ImageryCandidate => ({
      ...candidate(release, capturedAt, resolutionM),
      zoom,
      wayback: { release, publishedAt },
    });
    const aerial = shot(10321, "2022-03-16", "2020-07-01", 0.2, 20);
    const candidates =
      z >= 20
        ? [aerial]
        : z === 19
          ? [shot(3600, "2026-04-01", "2026-03-18", 0.31, 19), aerial]
          : [shot(3692, "2026-11-18", "2026-03-18", 0.31, z)];
    return { zoom: z, truncated: false, candidates };
  }

  it("counts the image seen at the finest zoom that shows it, not on an older image the version keeps there", async () => {
    mocks.waybackTimeline.mockImplementation(async (_lat, _lon, z: number) =>
      dresden(z),
    );
    const image = await waybackContextCapture(
      { release: 3692, publishedAt: "2026-11-18", zoom: 16 },
      51,
      13.7,
      190,
    );
    expect(mocks.aerialImageForContextFrom).toHaveBeenCalledWith(
      expect.objectContaining({ zoom: 19, capturedAt: "2026-03-18" }),
      51,
      13.7,
      190,
    );
    expect(image.imagery).toMatchObject({
      reason: "pinned-version",
      chosen: { capturedAt: "2026-03-18", resolutionM: 0.31, zoom: 19 },
    });
  });

  it("names the zoom the capture stepped down to", async () => {
    mocks.waybackTimeline.mockImplementation(async (_lat, _lon, z: number) =>
      dresden(z),
    );
    mocks.aerialImageForContextFrom.mockResolvedValueOnce({
      zoom: 18,
      requestedZoom: 19,
    });
    const image = await waybackContextCapture(
      { release: 3692, publishedAt: "2026-11-18", zoom: 16 },
      51,
      13.7,
      190,
    );
    expect(image.imagery).toMatchObject({
      chosen: { capturedAt: "2026-03-18", zoom: 18 },
      requestedZoom: 19,
    });
  });

  it("stays at the detection zoom where the version shows the same image there", async () => {
    mocks.waybackTimeline.mockImplementation(async (_lat, _lon, z: number) =>
      dresden(z),
    );
    const image = await waybackContextCapture(
      { release: 10321, publishedAt: "2022-03-16", zoom: 20 },
      51,
      13.7,
    );
    expect(image.imagery?.chosen).toMatchObject({
      capturedAt: "2020-07-01",
      zoom: 20,
    });
    expect(mocks.waybackTimeline).toHaveBeenCalledTimes(1);
  });

  it("counts a version the list does not reach at the zoom it is seen at, without inventing a date", async () => {
    mocks.waybackTimeline.mockResolvedValue({
      zoom: 19,
      truncated: true,
      candidates: [candidate(63124, "2024-06-01", 0.15)],
    });
    const image = await waybackContextCapture(
      { release: 10, publishedAt: "2014-02-20", zoom: 19 },
      51,
      13.7,
    );
    expect(image.imagery?.chosen).toMatchObject({
      kind: "esri-wayback",
      capturedAt: null,
      zoom: 19,
      wayback: { release: 10, publishedAt: "2014-02-20" },
    });
  });

  it("looks a version up on its own when the list does not reach it (picked in the image history)", async () => {
    mocks.waybackTimeline.mockResolvedValue({
      zoom: 19,
      truncated: true,
      candidates: [candidate(63124, "2024-06-01", 0.15)],
    });
    const own: ImageryCandidate = {
      ...candidate(11, "2017-01-15", 0.2),
      zoom: 19,
      wayback: { release: 11, publishedAt: "2019-12-12" },
    };
    mocks.waybackVersionImage.mockResolvedValue(own);
    const image = await waybackContextCapture(
      { release: 11, publishedAt: "2019-12-12", zoom: 19 },
      51,
      13.7,
    );
    expect(mocks.waybackVersionImage).toHaveBeenCalledWith(
      { release: 11, publishedAt: "2019-12-12", zoom: 19 },
      51,
      13.7,
      19,
    );
    expect(image.imagery?.chosen).toMatchObject({
      capturedAt: "2017-01-15",
      zoom: 19,
    });
  });
});
