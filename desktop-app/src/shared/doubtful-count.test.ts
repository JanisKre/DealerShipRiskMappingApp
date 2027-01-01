import { describe, expect, it } from "vitest";
import {
  AREA_ESTIMATE_DETECTOR,
  isDoubtfulImageCount,
  NO_IMAGE_METHOD,
} from "./risk-math";
import type { DetectionResult } from "./types";

/** A count of 0 on Baden-Württemberg's orthophoto, as 0.8.2 stored it. */
const old = {
  vehicleCount: 0,
  confidence: 0.9,
  model: "dealer_vehicles",
  imagery: { chosen: { id: "dop:BW", kind: "state-dop", state: "BW" } },
} as unknown as DetectionResult;

const chosen = (kind: string): DetectionResult["imagery"] =>
  ({ chosen: { id: "x", kind } }) as unknown as DetectionResult["imagery"];

const counted = (retrievedAt: string, state = "BW"): DetectionResult =>
  ({
    ...old,
    vehicleCount: 9,
    imagery: { chosen: { id: `dop:${state}`, kind: "state-dop", state } },
    evidence: { retrievedAt },
  }) as unknown as DetectionResult;

describe("isDoubtfulImageCount", () => {
  it("doubts a count above 0 since the service with gaps went white", () => {
    expect(isDoubtfulImageCount(counted("2026-12-20T10:00:00Z"))).toBe(true);
    expect(isDoubtfulImageCount(counted("2026-11-30T23:59:59Z"))).toBe(false);
    // Nordrhein-Westfalen's service is not known to have gaps.
    expect(isDoubtfulImageCount(counted("2026-12-20T10:00:00Z", "NW"))).toBe(
      false,
    );
    expect(
      isDoubtfulImageCount({
        ...counted("2026-12-20T10:00:00Z"),
        manualVehicleCount: 45,
      }),
    ).toBe(false);
  });

  it("doubts an old zero on a state orthophoto", () => {
    expect(isDoubtfulImageCount(old)).toBe(true);
  });

  it.each<[string, DetectionResult | undefined]>([
    ["no detection", undefined],
    ["vehicles counted at an unknown time", { ...old, vehicleCount: 3 }],
    ["a reviewed count", { ...old, manualVehicleCount: 0 }],
    ["an area estimate", { ...old, model: AREA_ESTIMATE_DETECTOR }],
    [
      "blank tiles told apart",
      { ...old, imagery: { ...old.imagery!, coverage: 1 } },
    ],
    [
      "an incomplete but checked image",
      { ...old, imagery: { ...old.imagery!, coverage: 0 } },
    ],
    ["Esri imagery", { ...old, imagery: chosen("esri") }],
    ["the own source", { ...old, imagery: chosen("custom") }],
    ["no imagery record", { ...old, imagery: undefined }],
    [
      "an image known to be missing",
      { ...old, evidence: { method: NO_IMAGE_METHOD } } as DetectionResult,
    ],
  ])("trusts or handles elsewhere: %s", (_, detection) => {
    expect(isDoubtfulImageCount(detection)).toBe(false);
  });
});
