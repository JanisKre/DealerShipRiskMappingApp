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
  countVehiclesOverTime,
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

describe("countVehiclesOverTime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isModelAvailable.mockReturnValue(true);
    mocks.roofFootprintsAt.mockResolvedValue({ footprints: "site" });
    mocks.applyRoofMask.mockImplementation((d: unknown) => d);
    mocks.aerialImageForContextFrom.mockImplementation(
      async (c: ImageryCandidate) => ({
        release: c.wayback?.release,
        zoom: c.zoom,
        validTileCount: 9,
        tileCount: 9,
      }),
    );
    const counts: Record<number, number> = { 63124: 40, 10320: 12, 5217: 31 };
    // A detector without a sweep: its one detection at the threshold in use.
    mocks.detectVehiclesSweepInContext.mockImplementation(
      async (image: { release: number }) => ({
        thresholds: [0.22],
        standard: 0.22,
        detections: [{ vehicleCount: counts[image.release] }],
      }),
    );
  });

  it("stores the count at every swept threshold, clipped and masked per threshold", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [candidate(63124, "2024-06-01", 0.15)],
    });
    const [a, b, c] = [{ score: 0.9 }, { score: 0.5 }, { score: 0.25 }];
    mocks.detectVehiclesSweepInContext.mockResolvedValue({
      thresholds: [0.2, 0.22, 0.3, 0.6],
      standard: 0.22,
      detections: [
        { vehicleCount: 3, boxes: [a, b, c] },
        { vehicleCount: 3, boxes: [a, b, c] },
        { vehicleCount: 2, boxes: [a, b] },
        { vehicleCount: 1, boxes: [a] },
      ],
    });
    // The roof mask drops one vehicle while three stand there, none below.
    mocks.applyRoofMask.mockImplementation((d: { vehicleCount: number }) =>
      d.vehicleCount === 3 ? { vehicleCount: 2, roofMask: {} } : d,
    );

    const timeline = await countVehiclesOverTime(51, 13.7);

    expect(timeline.thresholds).toEqual([0.2, 0.22, 0.3, 0.6]);
    expect(timeline.threshold).toBe(0.22);
    expect(timeline.counts[0].thresholdCounts).toEqual([2, 2, 2, 1]);
    // The count the risk model reads is the one at the standard threshold.
    expect(timeline.counts[0].vehicleCount).toBe(2);
    expect(timeline).toMatchObject({ median: 2, min: 2, max: 2 });
    // The same vehicles at 0.20 and 0.22: masked once for both.
    expect(mocks.applyRoofMask).toHaveBeenCalledTimes(3);
    expect(mocks.detectVehiclesSweepInContext).toHaveBeenCalledTimes(1);
  });

  it("waits for the footprints only as long as the analysis does", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [candidate(63124, "2024-06-01", 0.15)],
    });
    const before = Date.now();

    await countVehiclesOverTime(51, 13.7);

    // OSM only where cached (public Overpass), the official sources 5 s:
    // without a deadline a busy Overpass cost about a minute per site.
    expect(mocks.roofFootprintsAt).toHaveBeenCalledTimes(1);
    const [lat, lon, osmDeadline, buildingsDeadline] =
      mocks.roofFootprintsAt.mock.calls[0];
    expect([lat, lon]).toEqual([51, 13.7]);
    expect(osmDeadline).toBeGreaterThanOrEqual(before);
    expect(osmDeadline).toBeLessThanOrEqual(Date.now());
    expect(buildingsDeadline).toBeLessThanOrEqual(Date.now() + 5000);
    expect(buildingsDeadline).toBeGreaterThan(Date.now());
  });

  it("stores no sweep for a detector that counts at one threshold only", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [candidate(63124, "2024-06-01", 0.15)],
    });

    const timeline = await countVehiclesOverTime(51, 13.7);

    expect(timeline.thresholds).toBeUndefined();
    expect(timeline.threshold).toBeUndefined();
    expect(timeline.counts[0].thresholdCounts).toBeUndefined();
  });

  it("counts only dated images sharp enough for the detector, newest first", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [
        candidate(63124, "2024-06-01", 0.15),
        candidate(40000, "2023-05-01", 0.31), // satellite, too coarse
        candidate(10320, "2020-07-01", 0.2),
        candidate(30000, null, 0.2), // undated
        candidate(5217, "2017-01-15", 0.2),
      ],
    });

    const timeline = await countVehiclesOverTime(51, 13.7);

    // Every image of the site (detection zoom and one below).
    expect(mocks.waybackSiteHistory).toHaveBeenCalledWith(51, 13.7);
    expect(timeline.counts.map((c) => [c.candidateId, c.vehicleCount])).toEqual(
      [
        ["wayback:63124:z20", 40],
        ["wayback:10320:z20", 12],
        ["wayback:5217:z20", 31],
      ],
    );
    expect(timeline).toMatchObject({ median: 31, min: 12, max: 40 });
  });

  it("stops at the maximum number of dates", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [
        candidate(63124, "2024-06-01", 0.15),
        candidate(10320, "2020-07-01", 0.2),
        candidate(5217, "2017-01-15", 0.2),
      ],
    });

    const timeline = await countVehiclesOverTime(
      51,
      13.7,
      undefined,
      undefined,
      2,
    );

    expect(timeline.counts).toHaveLength(2);
    expect(mocks.detectVehiclesSweepInContext).toHaveBeenCalledTimes(2);
  });

  it("counts like the analysis: context capture, then the boundary as a filter", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [candidate(63124, "2024-06-01", 0.15)],
    });
    const boundary = { polygon: {} } as never;
    mocks.filterDetectionToBoundary.mockReturnValue({ vehicleCount: 17 });

    const timeline = await countVehiclesOverTime(51, 13.7, boundary);

    expect(mocks.aerialImageForContextFrom).toHaveBeenCalledWith(
      expect.objectContaining({ id: "wayback:63124:z20" }),
      51,
      13.7,
      // A small lot: the normal capture, as in the analysis.
      125,
    );
    expect(mocks.filterDetectionToBoundary).toHaveBeenCalledWith(
      { vehicleCount: 40 },
      boundary,
    );
    expect(mocks.detectVehicles).not.toHaveBeenCalled();
    expect(timeline.counts[0].vehicleCount).toBe(17);
  });

  it("re-detects inside the boundary when the context result has no boxes", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [candidate(63124, "2024-06-01", 0.15)],
    });
    const boundary = { polygon: {} } as never;
    mocks.filterDetectionToBoundary.mockReturnValue(null);
    mocks.detectVehicles.mockResolvedValue({ vehicleCount: 9 });

    const timeline = await countVehiclesOverTime(51, 13.7, boundary);

    expect(timeline.counts[0].vehicleCount).toBe(9);
  });

  it("refuses without a detection model or a sharp archived image", async () => {
    mocks.isModelAvailable.mockReturnValue(false);
    await expect(countVehiclesOverTime(51, 13.7)).rejects.toThrow(
      /^VEHICLE_TIMELINE_NEEDS_MODEL: .*model/,
    );
    expect(mocks.waybackSiteHistory).not.toHaveBeenCalled();

    mocks.isModelAvailable.mockReturnValue(true);
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 19,
      truncated: false,
      candidates: [candidate(63124, "2024-06-01", 0.31)],
    });
    await expect(countVehiclesOverTime(51, 13.7)).rejects.toThrow(
      /^VEHICLE_TIMELINE_NO_SHARP_IMAGE: .*sharp enough/,
    );
  });

  it("masks every image of a run with the same footprints and says when there were none", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [
        candidate(63124, "2024-06-01", 0.15),
        candidate(10320, "2020-07-01", 0.2),
      ],
    });
    mocks.applyRoofMask.mockImplementation((d: { vehicleCount: number }) =>
      d.vehicleCount === 40
        ? { ...d, roofMask: { sources: "OSM buildings", removed: 2 } }
        : d,
    );

    const timeline = await countVehiclesOverTime(51, 13.7);

    // Looked up once for the run, before the first image, and the same
    // answer masks every image.
    expect(mocks.roofFootprintsAt).toHaveBeenCalledTimes(1);
    expect(mocks.roofFootprintsAt).toHaveBeenCalledWith(
      51,
      13.7,
      expect.any(Number),
      expect.any(Number),
    );
    expect(mocks.roofFootprintsAt.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.detectVehiclesSweepInContext.mock.invocationCallOrder[0],
    );
    expect(mocks.applyRoofMask.mock.calls.map((c) => c[1])).toEqual([
      { footprints: "site" },
      { footprints: "site" },
    ]);
    expect(timeline.counts.map((c) => c.roofMask)).toEqual([true, false]);
  });

  it("asks for missing tiles once more and records how much of the image loaded", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [candidate(63124, "2024-06-01", 0.15)],
    });
    mocks.aerialImageForContextFrom
      .mockResolvedValueOnce({
        release: 63124,
        zoom: 20,
        validTileCount: 6,
        tileCount: 9,
      })
      .mockResolvedValueOnce({
        release: 63124,
        zoom: 20,
        validTileCount: 8,
        tileCount: 9,
      });

    const timeline = await countVehiclesOverTime(51, 13.7);

    expect(mocks.aerialImageForContextFrom).toHaveBeenCalledTimes(2);
    expect(timeline.counts[0].tileCoverage).toBeCloseTo(8 / 9);
  });

  it("asks again when the capture fell back to a coarser zoom, and records the zoom it got", async () => {
    mocks.waybackSiteHistory.mockResolvedValue({
      zoom: 20,
      truncated: false,
      candidates: [candidate(63124, "2024-06-01", 0.15)],
    });
    // Too many tiles failed at z20 the first time: the capture is z19.
    mocks.aerialImageForContextFrom
      .mockResolvedValueOnce({
        release: 63124,
        zoom: 19,
        validTileCount: 9,
        tileCount: 9,
      })
      .mockResolvedValueOnce({
        release: 63124,
        zoom: 20,
        validTileCount: 9,
        tileCount: 9,
      });

    const timeline = await countVehiclesOverTime(51, 13.7);

    expect(mocks.aerialImageForContextFrom).toHaveBeenCalledTimes(2);
    expect(timeline.counts[0]).toMatchObject({ zoom: 20, tileCoverage: 1 });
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
