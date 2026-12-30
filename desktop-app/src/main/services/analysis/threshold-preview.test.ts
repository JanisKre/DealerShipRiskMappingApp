import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BoundaryResult,
  DetectionBox,
  DetectionResult,
} from "@shared/types";

const mocks = vi.hoisted(() => ({
  isModelAvailable: vi.fn(),
  detectVehiclesSweepInContext: vi.fn(),
  detectVehiclesInContext: vi.fn(),
  applyRoofMask: vi.fn(),
  maskRoofDetections: vi.fn(),
  roofFootprintsAt: vi.fn(),
  aerialImageForContext: vi.fn(),
  waybackContextCapture: vi.fn(),
}));

vi.mock("../imagery/detection.service", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../imagery/detection.service")>();
  return {
    attachImageryProvenance: (d: DetectionResult) => d,
    filterDetectionToBoundary: actual.filterDetectionToBoundary,
    isUnseenZero: actual.isUnseenZero,
    detectVehicles: vi.fn(),
    detectVehiclesInContext: mocks.detectVehiclesInContext,
    detectVehiclesSweepInContext: mocks.detectVehiclesSweepInContext,
    isModelAvailable: mocks.isModelAvailable,
  };
});
vi.mock("../imagery/detection/roof-mask.service", () => ({
  applyRoofMask: mocks.applyRoofMask,
  maskRoofDetections: mocks.maskRoofDetections,
  prefetchRoofFootprints: vi.fn(),
  roofFootprintsAt: mocks.roofFootprintsAt,
  OFFICIAL_BUILDINGS_WAIT_MS: 5000,
}));
vi.mock("../imagery/tiles.service", () => ({
  aerialImageForContext: mocks.aerialImageForContext,
  CONTEXT_CAPTURE_RADIUS_M: 125,
  WIDE_CONTEXT_CAPTURE_RADIUS_M: 190,
}));
vi.mock("../imagery/vehicle-timeline.service", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../imagery/vehicle-timeline.service")
    >();
  return { ...actual, waybackContextCapture: mocks.waybackContextCapture };
});
vi.mock("./natcat.service", () => ({
  resolveNatCatSource: async () => ({}),
}));
vi.mock("../hail/hail-zone-overlay/overlay.service", () => ({
  cachedHailZoneAt: async () => null,
}));
vi.mock("./risk.service", () => ({ scoreRisk: async () => ({}) }));

import { recountVehicles, sweepVehiclesOnImage } from "./analyze.service";

const LAT = 51.05;
const LON = 13.7;
const boundary = {
  polygon: {
    type: "Polygon",
    coordinates: [
      [
        [LON - 0.001, LAT - 0.001],
        [LON + 0.001, LAT - 0.001],
        [LON + 0.001, LAT + 0.001],
        [LON - 0.001, LAT + 0.001],
        [LON - 0.001, LAT - 0.001],
      ],
    ],
  },
} as BoundaryResult;

const box = (score: number, dLon: number): DetectionBox => ({
  x: 0,
  y: 0,
  w: 0.01,
  h: 0.01,
  score,
  classLabel: "car",
  lon: LON + dLon,
  lat: LAT,
});
// On the lot at 0.9 and 0.25, on a roof at 0.15, beside the lot at 0.9.
const [onLot, weak, onRoof, beside] = [
  box(0.9, 0),
  box(0.25, 0.0002),
  box(0.15, 0.0004),
  box(0.9, 0.01),
];
const detection = (boxes: DetectionBox[]): DetectionResult => ({
  vehicleCount: boxes.length,
  confidence: 0.5,
  model: "dealer_vehicles",
  boxes,
});
const sweep = {
  thresholds: [0.1, 0.2, 0.3],
  standard: 0.2,
  detections: [
    detection([onLot, weak, onRoof, beside]),
    detection([onLot, weak, beside]),
    detection([onLot, beside]),
  ],
};
const dropRoof = (d: DetectionResult): DetectionResult =>
  detection((d.boxes ?? []).filter((b) => b !== onRoof));

describe("sweepVehiclesOnImage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isModelAvailable.mockReturnValue(true);
    mocks.aerialImageForContext.mockResolvedValue({ imagery: undefined });
    mocks.waybackContextCapture.mockResolvedValue({ imagery: undefined });
    mocks.detectVehiclesSweepInContext.mockResolvedValue(sweep);
    mocks.roofFootprintsAt.mockResolvedValue({ footprints: "site" });
    mocks.applyRoofMask.mockImplementation(dropRoof);
    mocks.maskRoofDetections.mockImplementation(async (d: DetectionResult) =>
      dropRoof(d),
    );
  });

  it("marks each vehicle with the thresholds it is counted at on the lot", async () => {
    const result = await sweepVehiclesOnImage(LAT, LON, boundary);

    expect(result.thresholds).toEqual([0.1, 0.2, 0.3]);
    expect(result.threshold).toBe(0.2);
    expect(result.counts).toEqual([2, 2, 1]);
    // The roof and the neighbour's lot are counted at no threshold.
    expect(result.boxes.map((b) => [b.score, b.kept])).toEqual([
      [0.9, [0b111]],
      [0.25, [0b011]],
    ]);
    // Masked with one set of footprints, once per distinct set of boxes.
    expect(mocks.roofFootprintsAt).toHaveBeenCalledTimes(1);
    expect(mocks.applyRoofMask).toHaveBeenCalledTimes(3);
  });

  it("counts at the standard threshold what a recount on that image stores", async () => {
    mocks.detectVehiclesInContext.mockResolvedValue(sweep.detections[1]);
    const swept = await sweepVehiclesOnImage(LAT, LON, boundary);
    const recounted = await recountVehicles(LAT, LON, boundary);
    expect(swept.counts[swept.thresholds.indexOf(swept.threshold)]).toBe(
      recounted.vehicleCount,
    );
  });

  it("recounts on the capture of the stored count", async () => {
    // The analysis centred its wide image beside the point; the recount must
    // cut the same image, or the same outline gives another number.
    const capture = { lat: LAT + 0.0002, lon: LON - 0.0003, radiusM: 190 };
    mocks.detectVehiclesInContext.mockResolvedValue(sweep.detections[1]);
    const counted = await recountVehicles(
      LAT,
      LON,
      boundary,
      undefined,
      undefined,
      capture,
    );
    expect(mocks.aerialImageForContext).toHaveBeenLastCalledWith(
      capture.lat,
      capture.lon,
      undefined,
      190,
    );
    expect(counted.capture).toEqual(capture);

    // A capture that no longer holds the redrawn outline is not kept.
    const far = { lat: LAT + 0.01, lon: LON, radiusM: 125 };
    const moved = await recountVehicles(
      LAT,
      LON,
      boundary,
      undefined,
      undefined,
      far,
    );
    expect(moved.capture).toEqual({ lat: LAT, lon: LON, radiusM: 125 });
  });

  it("captures a chosen archived version, else the automatic image", async () => {
    const version = { release: 1234, publishedAt: "2022-01-12", zoom: 20 };
    await sweepVehiclesOnImage(LAT, LON, boundary, undefined, version);
    expect(mocks.waybackContextCapture).toHaveBeenCalledWith(
      version,
      LAT,
      LON,
      125,
    );
    expect(mocks.aerialImageForContext).not.toHaveBeenCalled();

    await sweepVehiclesOnImage(LAT, LON, boundary);
    expect(mocks.aerialImageForContext).toHaveBeenCalledTimes(1);
  });

  it("shows no zeros where no image was seen", async () => {
    mocks.aerialImageForContext.mockResolvedValue({ validTileCount: 0 });
    await expect(sweepVehiclesOnImage(LAT, LON, boundary)).rejects.toThrow(
      /No aerial image/,
    );
  });

  it("shows no zeros beside a hole in the middle of the image", async () => {
    mocks.detectVehiclesSweepInContext.mockResolvedValue({
      ...sweep,
      detections: sweep.detections.map((d) => ({
        ...d,
        vehicleCount: 0,
        boxes: [],
      })),
    });
    const image = { validTileCount: 120, tileCount: 169 };
    mocks.aerialImageForContext.mockResolvedValue({
      ...image,
      centreCoverage: 0.7,
    });
    await expect(sweepVehiclesOnImage(LAT, LON, boundary)).rejects.toThrow(
      /No aerial image/,
    );
    mocks.aerialImageForContext.mockResolvedValue({
      ...image,
      centreCoverage: 1,
    });
    const seen = await sweepVehiclesOnImage(LAT, LON, boundary);
    expect(seen.counts.every((n) => n === 0)).toBe(true);
  });

  it("refuses without a detection model", async () => {
    mocks.isModelAvailable.mockReturnValue(false);
    await expect(sweepVehiclesOnImage(LAT, LON, boundary)).rejects.toThrow(
      /model/,
    );
    expect(mocks.detectVehiclesSweepInContext).not.toHaveBeenCalled();
  });
});
