import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DetectionResult } from "@shared/types";

const mocks = vi.hoisted(() => ({
  osmEvidenceBy: vi.fn(),
  fetchOfficialBuildings: vi.fn(),
  fetchBkgBuildings: vi.fn(),
  prefetchBkgBuildings: vi.fn(),
}));

vi.mock("../boundary/osm-evidence.service", () => ({
  osmEvidenceBy: mocks.osmEvidenceBy,
}));
vi.mock("../alkis-buildings.service", () => ({
  BUILDING_SEARCH_RADIUS_M: 190,
  fetchOfficialBuildings: mocks.fetchOfficialBuildings,
  officialBuildingAttribution: (state: string) => `© ${state}`,
}));

vi.mock("../bkg-buildings.service", () => ({
  bkgAttribution: () => "© BKG",
  boxAround: (lat: number, lon: number, radiusM: number) => ({
    lat,
    lon,
    radiusM,
  }),
  fetchBkgBuildings: mocks.fetchBkgBuildings,
  prefetchBkgBuildings: mocks.prefetchBkgBuildings,
}));

import {
  buildingOverlayAt,
  maskRoofDetections,
  prefetchRoofFootprints,
} from "./roof-mask.service";

const NO_TILES = { buildings: [], answered: false, complete: false };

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
    mocks.fetchBkgBuildings.mockResolvedValue(NO_TILES);
  });

  it("masks with the building tiles alone and names them", async () => {
    mocks.osmEvidenceBy.mockResolvedValue({ evidence: null });
    mocks.fetchBkgBuildings.mockResolvedValue({
      buildings: [{ ring: roof, parkingRoof: false, functionKnown: true }],
      answered: true,
      complete: true,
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
    expect(masked.roofMask).toEqual({ sources: "BKG buildings", removed: 1 });
    // The tiles are asked for the detection image plus a margin.
    expect(mocks.fetchBkgBuildings).toHaveBeenCalledWith({
      lat: 52,
      lon: 13,
      radiusM: 200,
    });
  });

  it("does not mask a car park the tiles name, whatever the state service says", async () => {
    mocks.osmEvidenceBy.mockResolvedValue({ evidence: null });
    mocks.fetchBkgBuildings.mockResolvedValue({
      buildings: [{ ring: roof, parkingRoof: true, functionKnown: true }],
      answered: true,
      complete: true,
    });
    // INSPIRE footprint of the same building, without function.
    mocks.fetchOfficialBuildings.mockResolvedValue({
      buildings: [{ ring: roof, parkingRoof: false, functionKnown: false }],
      state: "Baden-Württemberg",
      truncated: false,
    });
    const masked = await maskRoofDetections(
      detection([[13.0001, 52.0001]]),
      52,
      13,
    );
    expect(masked.vehicleCount).toBe(1);
  });

  it("names both official sources when the state service adds a building", async () => {
    const shed: [number, number][] = roof.map(([lon, lat]) => [
      lon + 0.001,
      lat,
    ]);
    mocks.osmEvidenceBy.mockResolvedValue({ evidence: null });
    mocks.fetchBkgBuildings.mockResolvedValue({
      buildings: [{ ring: roof, parkingRoof: false, functionKnown: true }],
      answered: true,
      complete: true,
    });
    mocks.fetchOfficialBuildings.mockResolvedValue({
      buildings: [
        { ring: roof, parkingRoof: false, functionKnown: true },
        { ring: shed, parkingRoof: false, functionKnown: true },
      ],
      state: "NRW",
      truncated: true,
    });
    const masked = await maskRoofDetections(
      detection([
        [13.0001, 52.0001],
        [13.0011, 52.0001],
      ]),
      52,
      13,
    );
    expect(masked.vehicleCount).toBe(0);
    expect(masked.roofMask?.sources).toBe(
      "BKG buildings + ALKIS buildings NRW",
    );
    // Complete tiles make a capped state answer harmless.
    expect(masked.evidence?.limitations.join(" ")).not.toMatch(/incomplete/);
  });

  it("takes the tiles only if they are in by the deadline", async () => {
    mocks.osmEvidenceBy.mockResolvedValue({ evidence: null });
    mocks.fetchBkgBuildings.mockReturnValue(new Promise(() => {}));
    const masked = await maskRoofDetections(
      detection([[13.0001, 52.0001]]),
      52,
      13,
      Date.now() - 1,
    );
    expect(masked.vehicleCount).toBe(1);
    expect(masked.roofMask).toBeUndefined();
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

describe("prefetchRoofFootprints", () => {
  it("starts both official requests for the wide detection image", () => {
    vi.clearAllMocks();
    mocks.fetchOfficialBuildings.mockResolvedValue({
      buildings: [],
      state: null,
      truncated: false,
    });
    prefetchRoofFootprints(52, 13);
    expect(mocks.fetchOfficialBuildings).toHaveBeenCalledWith(52, 13);
    expect(mocks.prefetchBkgBuildings).toHaveBeenCalledWith({
      lat: 52,
      lon: 13,
      radiusM: 200,
    });
  });
});

describe("buildingOverlayAt", () => {
  const request = {
    lat: 52,
    lon: 13,
    vehicles: [] as [number, number][],
    have: [] as ("tiles" | "state" | "osm")[],
    waitMs: 1_000,
    radiusM: 250,
  };
  const tiles = {
    buildings: [
      {
        ring: roof,
        parkingRoof: false,
        functionKnown: true,
        label: "Autohaus",
      },
    ],
    answered: true,
    complete: true,
  };
  const never = (): Promise<never> => new Promise(() => {});

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("answers with the tiles at once while the slow sources are still out", async () => {
    mocks.fetchBkgBuildings.mockResolvedValue(tiles);
    mocks.fetchOfficialBuildings.mockReturnValue(never());
    mocks.osmEvidenceBy.mockReturnValue(never());
    const overlay = await buildingOverlayAt(request);
    expect(overlay).toEqual({
      buildings: [
        { ring: roof, source: "bkg", role: "roof", label: "Autohaus" },
      ],
      sources: { tiles: "answered", state: "pending", osm: "pending" },
      stateName: null,
      attributions: ["© BKG"],
      vehiclesOnRoofs: 0,
      truncated: false,
      radiusM: 250,
    });
    // The overlay covers the area asked for, not the mask's fixed box.
    expect(mocks.fetchBkgBuildings).toHaveBeenCalledWith({
      lat: 52,
      lon: 13,
      radiusM: 250,
    });
  });

  it("waits for a source the caller does not have yet, then adds it", async () => {
    vi.useFakeTimers();
    try {
      const shed: [number, number][] = roof.map(([lon, lat]) => [
        lon + 0.001,
        lat,
      ]);
      mocks.fetchBkgBuildings.mockResolvedValue(tiles);
      mocks.fetchOfficialBuildings.mockReturnValue(
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                buildings: [
                  { ring: shed, parkingRoof: false, functionKnown: true },
                ],
                state: "Sachsen",
                truncated: false,
              }),
            300,
          ),
        ),
      );
      mocks.osmEvidenceBy.mockReturnValue(never());
      let settled = false;
      const pending = buildingOverlayAt({ ...request, have: ["tiles"] }).then(
        (overlay) => {
          settled = true;
          return overlay;
        },
      );
      await vi.advanceTimersByTimeAsync(200);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(150);
      const overlay = await pending;
      expect(overlay.sources).toEqual({
        tiles: "answered",
        state: "answered",
        osm: "pending",
      });
      expect(overlay.buildings.map((b) => b.source)).toEqual(["bkg", "state"]);
      expect(overlay.stateName).toBe("Sachsen");
      expect(overlay.attributions).toEqual(["© BKG", "© Sachsen"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up waiting after the longest wait and reports what is missing", async () => {
    vi.useFakeTimers();
    try {
      mocks.fetchBkgBuildings.mockResolvedValue(NO_TILES);
      mocks.fetchOfficialBuildings.mockRejectedValue(new Error("down"));
      mocks.osmEvidenceBy.mockReturnValue(never());
      const pending = buildingOverlayAt({
        ...request,
        have: ["tiles", "state"],
      });
      await vi.advanceTimersByTimeAsync(1_000);
      // The snapshot of what is in runs on its own (zero) timers.
      await vi.advanceTimersByTimeAsync(10);
      const overlay = await pending;
      expect(overlay.buildings).toEqual([]);
      expect(overlay.sources).toEqual({
        tiles: "missing",
        state: "missing",
        osm: "pending",
      });
      expect(overlay.attributions).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports an unreachable OpenStreetMap as missing and counts vehicles on roofs", async () => {
    mocks.fetchBkgBuildings.mockResolvedValue(tiles);
    mocks.fetchOfficialBuildings.mockResolvedValue({
      buildings: [],
      state: null,
      truncated: false,
    });
    mocks.osmEvidenceBy.mockResolvedValue({
      evidence: null,
      status: "unreachable",
    });
    const overlay = await buildingOverlayAt({
      ...request,
      vehicles: [
        [13.0001, 52.0001], // on the roof
        [13.001, 52.001], // on the lot
      ],
    });
    expect(overlay.sources.osm).toBe("missing");
    expect(overlay.vehiclesOnRoofs).toBe(1);
  });
});
