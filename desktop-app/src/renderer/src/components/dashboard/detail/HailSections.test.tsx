// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { HailOverview } from "./HailSections";

/** A site without vehicles in the EAL, detected or corrected by hand. */
function site(manualVehicleCount?: number): AnalyzedDealership {
  return {
    id: "a",
    name: "Autohaus",
    lat: 51,
    lon: 13,
    detection: {
      vehicleCount: 297,
      confidence: 0.9,
      model: "yolo",
      ...(manualVehicleCount != null ? { manualVehicleCount } : {}),
    },
    risk: {
      exposureEur: 0,
      eal: 0,
      ealBreakdown: {
        hail: 0,
        total: 0,
        hailDetail: { vehicles: 0, frequency: 0.002, meanSeverityEur: 4709 },
      },
    },
  } as unknown as AnalyzedDealership;
}

describe("a site without vehicles in the hail EAL", () => {
  it("names a 0 entered by hand instead of an area estimate", () => {
    renderWithProviders(<HailOverview d={site(0)} />);
    expect(screen.getByText(/Du hast 0 Fahrzeuge eingetragen/)).toBeTruthy();
    expect(screen.queryByText(/Flächenschätzung/)).toBeNull();
  });

  it("keeps the area estimate text without a count by hand", () => {
    renderWithProviders(<HailOverview d={site()} />);
    expect(screen.getByText(/Flächenschätzung/)).toBeTruthy();
  });
});
