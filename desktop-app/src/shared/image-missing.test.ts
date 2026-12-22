import { describe, expect, it } from "vitest";
import { generateAlerts } from "./analytics";
import { countedNoVehicles } from "./estimates";
import { countingModel } from "./model-release";
import {
  countedVehicles,
  detectionEvidence,
  effectiveVehicleCount,
  isCountUnavailable,
  NO_IMAGE_METHOD,
} from "./risk-math";
import type { AnalyzedDealership, DetectionResult } from "./types";

/** As stored by earlier builds when every tile of the image was missing. */
const missing: DetectionResult = {
  vehicleCount: 0,
  confidence: 0,
  model: "dealer_vehicles",
  evidence: {
    source: "dealer_vehicles ONNX",
    retrievedAt: "2026-12-22T00:00:00Z",
    dataVersion: "2026-12-22.2",
    method: NO_IMAGE_METHOD,
    confidence: 0,
    fallbackUsed: true,
    limitations: ["No image", "Vehicles counted on Esri, captured 2024-05-01"],
  },
};
const zero: DetectionResult = {
  ...missing,
  boxes: [],
  evidence: { ...missing.evidence!, method: "sliding-window detection" },
};

const site = (detection: DetectionResult): AnalyzedDealership =>
  ({
    id: "a",
    name: "A",
    lat: 51,
    lon: 10,
    detection,
    risk: { overallScore: 1, perils: [], eal: 0, exposureEur: 0 },
  }) as unknown as AnalyzedDealership;

const kinds = (detection: DetectionResult): string[] =>
  generateAlerts([site(detection)]).map((a) => a.kind);

describe("a count without an image", () => {
  it("is no count of zero", () => {
    expect(countedVehicles(missing)).toBeNull();
    expect(countedNoVehicles(site(missing))).toBe(false);
    expect(kinds(missing)).toContain("no-image");
    expect(kinds(missing)).not.toContain("no-detection");
    // Sums stay as they were.
    expect(effectiveVehicleCount(missing)).toBe(0);
  });

  it("leaves a real zero a zero", () => {
    expect(countedVehicles(zero)).toBe(0);
    expect(countedNoVehicles(site(zero))).toBe(true);
    expect(kinds(zero)).toContain("no-detection");
    expect(kinds(zero)).not.toContain("no-image");
  });

  it("gives way to a reviewed count", () => {
    const reviewed = { ...missing, manualVehicleCount: 12 };
    expect(isCountUnavailable(reviewed)).toBe(false);
    expect(countedVehicles(reviewed)).toBe(12);
  });

  it("names no image and no model it was counted with", () => {
    expect(detectionEvidence(missing)?.limitations).toEqual(["No image"]);
    expect(countingModel(missing)).toBeNull();
    expect(countingModel(zero)).toBe("Dealer Vehicles OBB 2026-12-22.2");
  });
});
