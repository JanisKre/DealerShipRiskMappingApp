import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LonLat } from "./boundary-geometry";
import type { ParcelLookup } from "../geodata/alkis.service";
import { ringAreaSqm, unprojectPoint } from "./boundary-geometry";

const mocks = vi.hoisted(() => ({
  fetchParcelsNear: vi.fn(),
  osmEvidenceBy: vi.fn(),
  bavariaParcelsNear: vi.fn(),
  siteBuildingsBy: vi.fn(),
}));

vi.mock("../geodata/alkis.service", () => ({
  fetchParcelsNear: mocks.fetchParcelsNear,
  PARCEL_SEARCH_RADIUS_M: 250,
}));
vi.mock("../geodata/bavaria-parcels.service", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../geodata/bavaria-parcels.service")
  >()),
  bavariaParcelsNear: mocks.bavariaParcelsNear,
}));
vi.mock("./osm-evidence.service", () => ({
  osmEvidenceBy: mocks.osmEvidenceBy,
}));
vi.mock("../imagery/detection/roof-mask.service", () => ({
  siteBuildingsBy: mocks.siteBuildingsBy,
}));

const runCascade = vi.hoisted(() => vi.fn());
vi.mock("./cascade", async (importOriginal) => {
  const original = await importOriginal<typeof import("./cascade")>();
  runCascade.mockImplementation(original.runCascade);
  return { ...original, runCascade };
});

import {
  detectBoundary,
  mergeParcels,
  OFF_SITE_MARKER_RADIUS_M,
  SYNTHETIC_BOUNDARY_RADIUS_M,
  syntheticFallbackBoundary,
} from "./boundary.service";

const LAT = 51.0133;
const LON = 13.792;
const ANCHOR: LonLat = [LON, LAT];

function at(east: number, north: number): LonLat {
  return unprojectPoint([east, north], ANCHOR);
}

function rect(
  west: number,
  south: number,
  east: number,
  north: number,
): LonLat[] {
  const ring = [
    at(west, south),
    at(east, south),
    at(east, north),
    at(west, north),
  ];
  ring.push(ring[0]);
  return ring;
}

function cars(
  west: number,
  south: number,
  east: number,
  north: number,
): LonLat[] {
  const points: LonLat[] = [];
  for (let x = west + 2.5; x < east; x += 5) {
    for (let y = south + 2.5; y < north; y += 5) points.push(at(x, y));
  }
  return points;
}

function parcels(...rings: LonLat[][]): ParcelLookup {
  return {
    parcels: rings.map((ring) => ({
      ring,
      areaSqm: ringAreaSqm(ring),
      state: "Sachsen",
      landUse: { commercial: 1 },
    })),
    state: "Sachsen",
    truncated: false,
    reachable: true,
    containsAnchor: true,
    status: "success",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetchParcelsNear.mockResolvedValue(parcels());
  mocks.bavariaParcelsNear.mockResolvedValue(null);
  mocks.osmEvidenceBy.mockResolvedValue({ evidence: null, status: "pending" });
  mocks.siteBuildingsBy.mockResolvedValue({
    rings: [rect(-10, -10, -2, -2)],
    source: "state",
  });
});

describe("detectBoundary", () => {
  it("builds the lot from the parcels holding the vehicles", async () => {
    mocks.fetchParcelsNear.mockResolvedValue(
      parcels(rect(-12, -12, 12, 12), rect(-52, -12, -12, 12)),
    );
    const result = await detectBoundary(
      LAT,
      LON,
      "Autopark",
      undefined,
      undefined,
      [...cars(-50, -10, -14, 10), at(0, 5), at(5, 5), at(-5, 5)],
    );
    expect(result.quality?.cascadeStage).toBe(1);
    expect(result.provider).toBe("alkis-vehicle-parcels");
    expect(result.reviewRequired).toBe(false);
    expect(result.candidates?.[0].provider).toBe("alkis-vehicle-parcels");
  });

  it("reads the parcels around a wider image's centre as well", async () => {
    const near = parcels(rect(-12, -12, 12, 12));
    const far = parcels(rect(-12, -12, 12, 12), rect(100, -12, 140, 12));
    mocks.fetchParcelsNear
      .mockResolvedValueOnce(near)
      .mockResolvedValueOnce(far);
    const centre = at(120, 0);
    await detectBoundary(LAT, LON, undefined, undefined, undefined, null, {
      parcelCentre: centre,
    });
    expect(mocks.fetchParcelsNear).toHaveBeenCalledTimes(2);
    expect(mocks.fetchParcelsNear.mock.calls[1][0]).toBeCloseTo(centre[1], 6);
    expect(mocks.fetchParcelsNear.mock.calls[1][1]).toBeCloseTo(centre[0], 6);
  });

  it("reads no second set for a centre near the point", async () => {
    mocks.fetchParcelsNear.mockResolvedValue(parcels(rect(-12, -12, 12, 12)));
    await detectBoundary(LAT, LON, undefined, undefined, undefined, null, {
      parcelCentre: at(20, 0),
    });
    expect(mocks.fetchParcelsNear).toHaveBeenCalledTimes(1);
  });

  it("passes the OSM deadline through and never needs OSM", async () => {
    await detectBoundary(LAT, LON, undefined, undefined, undefined, null, {
      osmDeadline: 123,
    });
    expect(mocks.osmEvidenceBy).toHaveBeenCalledWith(LAT, LON, 123);
  });

  describe("with OpenStreetMap cached or not", () => {
    const pending = { evidence: null, status: "pending" };
    const cached = (...areas: object[]): object => ({
      evidence: { areas, lines: [], addressNodes: [] },
      status: "answered",
    });
    const lot = [...cars(-50, -10, -14, 10), at(0, 5), at(5, 5), at(-5, 5)];
    const detect = (
      vehicles: LonLat[] | null = lot,
    ): ReturnType<typeof detectBoundary> =>
      detectBoundary(LAT, LON, "Autopark", undefined, undefined, vehicles);
    // A hall across the line to the yard behind: it would join the two.
    const hall = {
      kind: "building",
      ring: rect(-8, 2, 8, 30),
      tags: { building: "retail" },
    };
    const dealer = {
      kind: "dealerArea",
      ring: rect(-30, -30, 30, 30),
      tags: { shop: "car" },
    };
    const passedBuildings = (): LonLat[][][] =>
      runCascade.mock.calls.map(([input]) => input.buildings);

    beforeEach(() => {
      runCascade.mockClear();
      mocks.fetchParcelsNear.mockResolvedValue(
        parcels(
          rect(-12, -12, 12, 12),
          rect(-52, -12, -12, 12),
          rect(-12, 12, 12, 40),
        ),
      );
    });

    it("gives the same outline where official buildings exist", async () => {
      mocks.osmEvidenceBy.mockResolvedValue(pending);
      const first = await detect();
      mocks.osmEvidenceBy.mockResolvedValue(cached(hall, dealer));
      const second = await detect();
      expect(second.polygon).toEqual(first.polygon);
      const [before, after] = passedBuildings();
      expect(after).toEqual(before);
      expect(first.quality?.reviewFlags ?? []).not.toContain("osmMissing");
    });

    it("uses OSM's buildings without official ones, and says when they are out", async () => {
      mocks.siteBuildingsBy.mockResolvedValue({ rings: [], source: "tiles" });
      mocks.osmEvidenceBy.mockResolvedValue(pending);
      const first = await detect();
      expect(first.quality?.reviewFlags).toContain("osmMissing");
      expect(first.quality?.reasons).toContain(
        "OpenStreetMap had not answered — re-analysing may change the boundary",
      );
      expect(first.reviewRequired).toBe(true);
      mocks.osmEvidenceBy.mockResolvedValue(cached(hall));
      const second = await detect();
      expect(passedBuildings()[1]).toEqual([hall.ring]);
      expect(second.quality?.reviewFlags ?? []).not.toContain("osmMissing");
    });

    it("says so where only OSM's dealer area could still give a lot", async () => {
      mocks.osmEvidenceBy.mockResolvedValue(pending);
      const first = await detect([]);
      expect(first.quality?.cascadeStage).toBe(4);
      expect(first.quality?.reviewFlags).toContain("osmMissing");
      mocks.osmEvidenceBy.mockResolvedValue(cached(dealer));
      const second = await detect([]);
      expect(second.provider).toBe("osm-dealer-area");
      expect(second.quality?.reviewFlags ?? []).not.toContain("osmMissing");
      // Answered, and no dealer there: nothing is open any more.
      mocks.osmEvidenceBy.mockResolvedValue(cached());
      const third = await detect([]);
      expect(third.polygon).toEqual(first.polygon);
      expect(third.quality?.reviewFlags ?? []).not.toContain("osmMissing");
    });
  });

  it("falls back to the circle and says why", async () => {
    mocks.fetchParcelsNear.mockRejectedValue(new Error("offline"));
    const result = await detectBoundary(LAT, LON);
    expect(result.source).toBe("synthetic");
    expect(result.quality?.cascadeStage).toBe(5);
    expect(result.reviewRequired).toBe(true);
    expect(result.evidence?.fallbackUsed).toBe(true);
    expect(result.quality?.reasons).toEqual(
      expect.arrayContaining([
        "stage 5: synthetic circle around the point",
        "no vehicle detection — re-analyse with a model",
        "cadastre service unreachable — re-analyse when online",
      ]),
    );
  });

  it("names a cadastre that did not answer as a reason for review", async () => {
    mocks.fetchParcelsNear.mockRejectedValue(new Error("offline"));
    const result = await detectBoundary(LAT, LON);
    expect(result.quality?.reviewFlags).toContain("cadastreUnavailable");
  });

  it("blames the image, not the model, when no tile loaded", async () => {
    const result = await detectBoundary(
      LAT,
      LON,
      undefined,
      undefined,
      undefined,
      null,
      { imageryMissing: true },
    );
    expect(result.quality?.reasons).toContain(
      "aerial image did not load — re-analyse later",
    );
    expect(result.quality?.reasons.join(" ")).not.toContain("with a model");
  });

  it("draws only a small marker at a point in a wood", async () => {
    mocks.siteBuildingsBy.mockResolvedValue({ rings: [], source: "state" });
    mocks.fetchParcelsNear.mockRejectedValue(new Error("offline"));
    const r = 0.01;
    const forest = {
      west: LON - r,
      south: LAT - r,
      east: LON + r,
      north: LAT + r,
      width: 50,
      height: 50,
      cells: new Uint8Array(2500).fill(1),
    };
    const result = await detectBoundary(
      LAT,
      LON,
      undefined,
      undefined,
      undefined,
      [],
      { vegetation: forest },
    );
    expect(result.source).toBe("synthetic");
    expect(result.quality?.reviewFlags).toContain("pointOffSite");
    expect(result.quality?.reviewFlags).not.toContain("osmMissing");
    const full = syntheticFallbackBoundary(LAT, LON).areaSqm;
    expect(result.areaSqm).toBeLessThan(full / 20);
    expect(result.quality?.reasons).toContain(
      `stage 5: ${OFF_SITE_MARKER_RADIUS_M} m marker at the point (off the site)`,
    );
  });
});

describe("detectBoundary near a state border", () => {
  // The cadastre of record answers with a neighbouring state's parcels
  // across the border, none of which holds the point; the parcel map of the
  // point's own state (in Germany: Bayern's) has the parcel at the point.
  const neighbour = (): ParcelLookup => ({
    ...parcels(rect(40, -30, 100, 30), rect(-30, 40, 30, 100)),
    state: "Hessen",
    containsAnchor: false,
    truncated: true,
  });
  const ownParcel = parcels(rect(-30, -30, 30, 30)).parcels;

  it("asks the gap filler and takes its parcel at the point", async () => {
    mocks.fetchParcelsNear.mockResolvedValue(neighbour());
    mocks.bavariaParcelsNear.mockResolvedValue(ownParcel);
    const result = await detectBoundary(LAT, LON);
    expect(mocks.bavariaParcelsNear).toHaveBeenCalled();
    expect(result.source).not.toBe("synthetic");
    expect(result.quality?.cascadeStage).toBe(4);
    expect(result.quality?.pointRelation).toBe("inside");
    // The neighbour's capped answer was set aside: nothing is missing.
    expect(result.quality?.reviewFlags ?? []).not.toContain(
      "cadastreIncomplete",
    );
  });

  it("keeps the cadastre's parcels when the gap filler has none at the point", async () => {
    mocks.fetchParcelsNear.mockResolvedValue(neighbour());
    mocks.bavariaParcelsNear.mockResolvedValue(
      parcels(rect(200, 200, 260, 260)).parcels,
    );
    const result = await detectBoundary(LAT, LON);
    expect(result.quality?.reviewFlags).toContain("cadastreIncomplete");
  });

  it("does not report the cadastre unreachable when the gap filler holds the point", async () => {
    mocks.fetchParcelsNear.mockResolvedValue({
      ...parcels(),
      reachable: false,
      containsAnchor: false,
      status: "transientFailure",
    });
    mocks.bavariaParcelsNear.mockResolvedValue(ownParcel);
    const result = await detectBoundary(LAT, LON);
    expect(result.quality?.cascadeStage).toBe(4);
    expect(result.quality?.reasons).not.toContain(
      "cadastre service unreachable — re-analyse when online",
    );
  });

  it("does not ask the gap filler when the cadastre holds the point", async () => {
    mocks.fetchParcelsNear.mockResolvedValue(parcels(rect(-30, -30, 30, 30)));
    await detectBoundary(LAT, LON);
    expect(mocks.bavariaParcelsNear).not.toHaveBeenCalled();
  });
});

describe("synthetic fallback boundary", () => {
  it("creates an octagon with the calibrated radius", () => {
    const boundary = syntheticFallbackBoundary(51, 10);
    const ring = boundary.polygon.coordinates[0];

    expect(boundary.source).toBe("synthetic");
    expect(ring).toHaveLength(9); // eight vertices plus the closing point
    expect(ring[0]).toEqual(ring.at(-1));
    // Regular octagon: 2·√2·r² with r = 160 m.
    expect(boundary.areaSqm).toBeGreaterThan(70_000);
    expect(boundary.areaSqm).toBeLessThan(75_000);
    expect(SYNTHETIC_BOUNDARY_RADIUS_M).toBe(160);
  });
});

describe("mergeParcels", () => {
  it("keeps every parcel once, the first lookup's first", () => {
    const a = parcels(rect(-12, -12, 12, 12), rect(12, -12, 40, 12)).parcels;
    const b = parcels(rect(12, -12, 40, 12), rect(40, -12, 80, 12)).parcels;
    const merged = mergeParcels(a, b);
    expect(merged).toHaveLength(3);
    expect(merged[0]).toBe(a[0]);
    expect(merged[1]).toBe(a[1]);
    expect(merged[2]).toBe(b[1]);
  });
});
