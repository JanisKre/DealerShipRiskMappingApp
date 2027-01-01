// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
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

describe("a site scored with a hail model with loss scatter", () => {
  const withTerms = (ownLimit: boolean): AnalyzedDealership => {
    const d = site();
    const detail = d.risk!.ealBreakdown!.hailDetail!;
    Object.assign(detail, {
      vehicles: 10,
      exposedVehicles: 10,
      frequencySource: "hailModel",
      hailModelVersion: "m-1",
      hailModel: {
        ...{ lambdaS: 0.05, lambdaM: 0.03, lambdaL: 0.02 },
        ...{ pS: 0.5, pM: 0.3, pL: 0.2 },
        severityEur: { S: 100, M: 1_000, L: 2_000 },
        severityNetEur: { S: 50, M: 900, L: 1_900 },
        terms: { deductibleEur: 0, limitEur: 120_000, ownLimit },
      },
    });
    return d;
  };

  it.each([
    [true, /Höchstentschädigung des Standorts begrenzt \(120\.000/],
    [false, /üblichen Wert des Modells begrenzt \(120\.000/],
  ])("says which limit the loss has (own: %s)", (ownLimit, text) => {
    renderWithProviders(<HailOverview d={withTerms(ownLimit)} />);
    fireEvent.click(screen.getByText("Woher die Werte kommen"));
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText(/kennt die Streuung der Schäden/)).toBeTruthy();
    expect(screen.queryByText(/kennt keine Verteilung/)).toBeNull();
  });
});
