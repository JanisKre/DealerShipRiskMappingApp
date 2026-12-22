// @vitest-environment jsdom
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import type { UnlocatedRow } from "@shared/unlocated-rows";
import { hasDeclaredExposure } from "@shared/estimates";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { DataCompletenessBanner } from "./DataCompletenessBanner";
import { ExportPrecheck } from "./DashboardActions";
import { NoEalBadge } from "./EstimateMark";

/** Rows without a location are named wherever the sums are read (UW-17). */

const site = (vehicleCount: number): AnalyzedDealership =>
  ({
    id: "a",
    name: "Autohaus A",
    lat: 51,
    lon: 10,
    assetValue: 2_000_000,
    detection: { vehicleCount, confidence: 0.9, model: "yolo" },
    risk: {
      overallScore: 40,
      perils: [],
      eal: vehicleCount * 80,
      exposureEur: vehicleCount > 0 ? vehicleCount * 25_000 : 2_000_000,
      computedAt: "2026-12-01T00:00:00Z",
    },
  }) as AnalyzedDealership;

const unlocated: UnlocatedRow[] = [
  {
    input: { id: "u", name: "Autohaus Ohneort", assetValue: 750_000 },
    reason: "notFound",
  },
];

const pageText = (): string =>
  (document.body.textContent ?? "").replace(/[\u00a0\u202f]/g, " ");

beforeEach(() => useAppStore.setState({ dealerships: [site(10)] }));

describe("rows without a location", () => {
  it("leads the banner when every located site is counted", () => {
    renderWithProviders(
      <MemoryRouter>
        <DataCompletenessBanner
          dealerships={[site(10)]}
          openReviews={0}
          unlocated={unlocated}
        />
      </MemoryRouter>,
    );
    expect(pageText()).toContain(
      "1 gemeldete Zeile ist nicht verortet (Versicherungssumme 750.000 €)",
    );
  });

  it("stands below the provisional total otherwise", () => {
    renderWithProviders(
      <MemoryRouter>
        <DataCompletenessBanner
          dealerships={[site(0)]}
          openReviews={0}
          unlocated={unlocated}
        />
      </MemoryRouter>,
    );
    expect(pageText()).toContain("Versicherungssumme 750.000 €");
    expect(pageText()).toContain("1 von 1");
  });

  it("shows no banner without a gap", () => {
    renderWithProviders(
      <MemoryRouter>
        <DataCompletenessBanner dealerships={[site(10)]} openReviews={0} />
      </MemoryRouter>,
    );
    expect(pageText()).not.toContain("verortet");
  });

  it("is named in the notice before an export", () => {
    renderWithProviders(
      <ExportPrecheck dealerships={[site(10)]} unlocated={unlocated} />,
    );
    expect(pageText()).toContain("1 Zeile nicht verortet (VS 750.000 €)");
  });
});

describe("export while the analysis runs (T5-1)", () => {
  it("says how many sites are analyzed", () => {
    renderWithProviders(
      <ExportPrecheck
        dealerships={[site(10), { ...site(10), id: "p", risk: undefined }]}
        unlocated={[]}
      />,
    );
    expect(pageText()).toContain("Vorläufig: 1 von 2 Standorten analysiert");
  });
});

describe("exposure from the sum insured (UW-21)", () => {
  it("is told apart from a site with an EAL", () => {
    expect(hasDeclaredExposure(site(0))).toBe(true);
    expect(hasDeclaredExposure(site(10))).toBe(false);
    renderWithProviders(<NoEalBadge declaredExposure />);
    expect(pageText()).toContain("keine EAL · nicht gezählt");
  });
});
