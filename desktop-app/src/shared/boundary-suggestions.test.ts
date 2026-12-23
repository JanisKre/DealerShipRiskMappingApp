import { describe, expect, it } from "vitest";
import { comparableCount, moreVehiclesNearby } from "./boundary-suggestions";
import type { AnalyzedDealership, BoundaryCandidate } from "./types";

const polygon = {
  type: "Polygon",
  coordinates: [
    [
      [7, 51],
      [7.001, 51],
      [7.001, 51.001],
      [7, 51],
    ],
  ],
} as BoundaryCandidate["polygon"];
const outline = (
  areaSqm: number,
  vehicleCount?: number,
): BoundaryCandidate => ({
  source: "alkis",
  polygon,
  areaSqm,
  confidence: 0.75,
  ...(vehicleCount != null ? { vehicleCount } : {}),
});

function site(
  own: number,
  others: number[],
  counted = own,
): Pick<AnalyzedDealership, "boundary" | "detection"> {
  return {
    boundary: {
      ...outline(1_000),
      candidates: [
        outline(1_000, own),
        ...others.map((n, i) => outline(2_000 + i * 100, n)),
      ],
    },
    detection: { vehicleCount: counted, confidence: 0.8, model: "m" },
  } as Pick<AnalyzedDealership, "boundary" | "detection">;
}

describe("vehicles in the other suggestions", () => {
  it("points out a suggestion with many more vehicles", () => {
    expect(moreVehiclesNearby(site(40, [45, 90]))).toBe(50);
  });

  it("keeps quiet about few more, in number or in share", () => {
    expect(moreVehiclesNearby(site(10, [35]))).toBeNull();
    expect(moreVehiclesNearby(site(200, [240]))).toBeNull();
  });

  it("compares nothing once the site was counted anew", () => {
    const recounted = site(40, [90], 55);
    expect(comparableCount(recounted)).toBeNull();
    expect(moreVehiclesNearby(recounted)).toBeNull();
  });

  it("says nothing on an outline or a count a user settled", () => {
    const confirmed = site(40, [90]);
    confirmed.boundary!.confirmedAt = "2026-12-23T10:00:00Z";
    expect(moreVehiclesNearby(confirmed)).toBeNull();
    const manual = site(40, [90]);
    manual.detection!.manualVehicleCount = 41;
    expect(moreVehiclesNearby(manual)).toBeNull();
  });

  it("has nothing to compare on sites analysed before v19", () => {
    const old = site(40, [90]);
    old.boundary!.candidates = [outline(1_000), outline(2_000)];
    expect(moreVehiclesNearby(old)).toBeNull();
  });
});
