import { describe, expect, it } from "vitest";
import type { AnalyzedDealership } from "./types";
import { sharedLots, sharedLotTotals } from "./shared-lots";

/** A rectangular lot; 0.001° of latitude is about 111 m. */
function site(
  id: string,
  west: number,
  width: number,
  vehicles: number,
  patch: Partial<AnalyzedDealership> = {},
  source = "alkis",
): AnalyzedDealership {
  const [e, s, n] = [west + width, 48.126, 48.127];
  return {
    id,
    name: `Autohaus ${id}`,
    lat: 48.1265,
    lon: west,
    risk: { eal: 100, exposureEur: vehicles * 1000, perils: [] },
    detection: { vehicleCount: vehicles, confidence: 0.8, model: "yolo" },
    boundary: {
      source,
      areaSqm: 1,
      confidence: 0.75,
      polygon: {
        type: "Polygon",
        coordinates: [
          [
            [west, s],
            [e, s],
            [e, n],
            [west, n],
            [west, s],
          ],
        ],
      },
    },
    ...patch,
  } as unknown as AnalyzedDealership;
}

describe("sharedLots", () => {
  it("finds two dealers that were given the same parcel", () => {
    const sites = [
      site("d", 11.6, 0.002, 14),
      site("g", 11.6, 0.002, 14),
      site("h", 11.7, 0.002, 30),
    ];
    const shared = sharedLots(sites);
    expect(shared.get("d")?.map((d) => d.id)).toEqual(["g"]);
    expect(shared.get("g")?.map((d) => d.id)).toEqual(["d"]);
    expect(shared.has("h")).toBe(false);
    expect(sharedLotTotals(sites)).toEqual({ sites: 2, vehicles: 14 });
  });

  it("leaves neighbours alone whose lots touch or overlap a little", () => {
    expect(
      sharedLots([
        site("a", 11.6, 0.002, 10),
        site("b", 11.602, 0.002, 10),
        site("c", 11.6035, 0.002, 10),
      ]).size,
    ).toBe(0);
  });

  it("finds a small lot inside a large one and counts a group once", () => {
    const sites = [
      site("a", 11.6, 0.004, 50),
      site("b", 11.601, 0.001, 12),
      site("c", 11.603, 0.001, 8),
    ];
    expect(sharedLots(sites).get("a")).toHaveLength(2);
    expect(sharedLotTotals(sites)).toEqual({ sites: 3, vehicles: 20 });
  });

  it("ignores declined sites, fallback circles and lots split by hand", () => {
    const a = site("a", 11.6, 0.002, 14);
    const declined = { review: { status: "decline" } } as never;
    expect(sharedLots([a, site("b", 11.6, 0.002, 14, declined)]).size).toBe(0);
    expect(
      sharedLots([a, site("b", 11.6, 0.002, 14, {}, "synthetic")]).size,
    ).toBe(0);
    const byHand = (
      id: string,
      manualVehicleCount: number,
    ): AnalyzedDealership =>
      site(id, 11.6, 0.002, 14, {
        detection: { vehicleCount: 14, manualVehicleCount } as never,
      });
    expect(sharedLots([byHand("a", 6), byHand("b", 8)]).size).toBe(0);
    // One count by hand does not say what the other site keeps.
    expect(sharedLots([byHand("a", 6), site("b", 11.6, 0.002, 14)]).size).toBe(
      2,
    );
  });
});
