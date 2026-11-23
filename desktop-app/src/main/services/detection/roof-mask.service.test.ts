import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DetectionResult } from "@shared/types";

const mocks = vi.hoisted(() => ({
  osmEvidenceBy: vi.fn(),
  fetchOfficialBuildings: vi.fn(),
}));

vi.mock("../boundary/osm-evidence.service", () => ({
  osmEvidenceBy: mocks.osmEvidenceBy,
}));
vi.mock("../alkis-buildings.service", () => ({
  fetchOfficialBuildings: mocks.fetchOfficialBuildings,
}));

import { maskRoofDetections } from "./roof-mask.service";

// A 20 m square roof around (13.0001, 52.0001).
const d = 0.0002;
const roof: [number, number][] = [
  [13, 52],
  [13 + d, 52],
  [13 + d, 52 + d],
  [13, 52 + d],
  [13, 52],
];

function detection(points: Array<[number, number]>): DetectionResult {
  return {
    vehicleCount: points.length,
    confidence: 0.8,
    model: "test",
    boxes: points.map(([lon, lat]) => ({
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      score: 0.8,
      cls: "car",
      lon,
      lat,
    })),
    evidence: {
      source: "test",
      retrievedAt: "2026-11-23T00:00:00Z",
      method: "test",
      confidence: 0.8,
      fallbackUsed: false,
      limitations: [],
    },
  } as DetectionResult;
}

describe("maskRoofDetections", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchOfficialBuildings.mockResolvedValue({
      buildings: [],
      state: null,
      truncated: false,
    });
  });

  it("records the sources and how many detections it removed", async () => {
    mocks.osmEvidenceBy.mockResolvedValue({
      evidence: { areas: [{ ring: roof, tags: { building: "retail" } }] },
    });
    const masked = await maskRoofDetections(
      detection([
        [13.0001, 52.0001], // on the roof
        [13.001, 52.001], // on the lot
      ]),
      52,
      13,
    );
    expect(masked.vehicleCount).toBe(1);
    expect(masked.roofMask).toEqual({ sources: "OSM buildings", removed: 1 });
  });

  it("records a mask that removed nothing, so it can be told from no mask", async () => {
    mocks.osmEvidenceBy.mockResolvedValue({
      evidence: { areas: [{ ring: roof, tags: { building: "retail" } }] },
    });
    const masked = await maskRoofDetections(
      detection([[13.001, 52.001]]),
      52,
      13,
    );
    expect(masked.roofMask).toEqual({ sources: "OSM buildings", removed: 0 });
  });

  it("leaves no mask record without footprints (service down)", async () => {
    mocks.osmEvidenceBy.mockResolvedValue({ evidence: null });
    mocks.fetchOfficialBuildings.mockRejectedValue(new Error("down"));
    const masked = await maskRoofDetections(
      detection([[13.0001, 52.0001]]),
      52,
      13,
    );
    expect(masked.vehicleCount).toBe(1);
    expect(masked.roofMask).toBeUndefined();
  });
});
