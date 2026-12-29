// @vitest-environment jsdom
import { AREA_ESTIMATE_DETECTOR } from "@shared/risk-math";
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ImpactBar } from "@renderer/components/parameters/ImpactBar";
import { SummaryCards } from "./SummaryCards";
import { UnderwritingMessages } from "./UnderwritingMessages";

function site(
  id: string,
  lat: number,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return {
    id,
    name: `Autohaus ${id}`,
    lat,
    lon: 10,
    insured: true,
    detection: { vehicleCount: 10, confidence: 0.9, model: "yolo" },
    risk: {
      overallScore: 70,
      perils: [{ peril: "hail", score: 70, hazardValue: 0, unit: "score" }],
      eal: 1000,
      exposureEur: 1_000_000,
      computedAt: "2026-11-13T00:00:00Z",
    },
    ...extra,
  } as AnalyzedDealership;
}

const portfolio = [site("a", 51.0), site("b", 51.01)];

/** Text of the page with non-breaking spaces turned into plain ones. */
function pageText(): string {
  return (document.body.textContent ?? "").replace(/[\u00a0\u202f]/g, " ");
}

beforeEach(() => {
  useAppStore.setState({
    dealerships: portfolio,
    parameters: { ...DEFAULT_RISK_PARAMETERS },
  });
});

describe("SummaryCards", () => {
  it("names the share of the exposure that is a sum insured", () => {
    const declared = site("s", 53, {
      detection: undefined,
      assetValue: 2_000_000,
      risk: { ...portfolio[0].risk!, eal: 0, exposureEur: 2_000_000 },
    });
    renderWithProviders(
      <SummaryCards dealerships={[...portfolio, declared]} />,
    );
    expect(pageText()).toContain("davon 50 % Versicherungssummen");
  });

  it("leaves declined sites out of the sums and says how many (KR-2)", () => {
    const declined = site("x", 51.02, {
      review: { status: "decline", at: "2026-12-01T00:00:00Z" },
    });
    renderWithProviders(
      <SummaryCards dealerships={[...portfolio, declined]} />,
    );
    // Three locations, the sums of two.
    expect(pageText()).toContain("davon 1 abgelehnt, nicht in den Summen");
    expect(pageText()).toContain("2.000 €");
    expect(pageText()).toContain("2.000.000 €");
    expect(pageText()).not.toContain("3.000.000 €");
  });

  it("computes the largest accumulation over the whole portfolio (KR-6)", () => {
    // The filter shows a; its neighbour b is outside the filter.
    renderWithProviders(
      <SummaryCards dealerships={[portfolio[0]]} portfolio={portfolio} />,
    );
    expect(pageText()).toContain("2.000.000 €");
    expect(pageText()).toContain("inkl. 1 Standort außerhalb des Filters");
  });

  it("labels the EAL tile per year and shows the sum and its basis", () => {
    renderWithProviders(<SummaryCards dealerships={portfolio} />);
    expect(screen.getByText("Hagel-EAL pro Jahr")).toBeTruthy();
    expect(pageText()).toContain("2.000 €");
    expect(pageText()).toContain("aus 2 von 2 Standorten mit Fahrzeugzahl");
  });

  it("flags uncalibrated defaults on the EAL tile", () => {
    renderWithProviders(<SummaryCards dealerships={portfolio} />);
    expect(pageText()).toContain("nicht kalibrierte Standardwerte");
  });

  it("names edited but uncalibrated parameters as such", () => {
    useAppStore.setState({
      parameters: { ...DEFAULT_RISK_PARAMETERS, hailFrequencyZone3: 0.9 },
    });
    renderWithProviders(<SummaryCards dealerships={portfolio} />);
    expect(pageText()).toContain("eigene, nicht kalibrierte Parameter");
  });

  it("names the calibration status in the EAL ⓘ too (D7)", async () => {
    const infoText = async (): Promise<string> => {
      const button = screen
        .getAllByRole("button")
        .find((b) => /Hagel-EAL/.test(b.getAttribute("aria-label") ?? ""));
      fireEvent.click(button!);
      return (await screen.findByRole("dialog")).textContent ?? "";
    };
    const { unmount } = renderWithProviders(
      <SummaryCards dealerships={portfolio} />,
    );
    expect(await infoText()).toContain(
      "Standardwerte aus einer PLZ-Schadentabelle",
    );
    unmount();
    useAppStore.setState({
      parameters: { ...DEFAULT_RISK_PARAMETERS, hailFrequencyZone3: 0.9 },
    });
    renderWithProviders(<SummaryCards dealerships={portfolio} />);
    const own = await infoText();
    expect(own).toContain("eigene Werte, nicht an Schadendaten kalibriert");
    expect(own).not.toContain("Standardwerte");
  });

  it("names the hail model in the EAL ⓘ when it gave every value", async () => {
    const withModel = portfolio.map((d) => ({
      ...d,
      risk: {
        ...d.risk!,
        ealBreakdown: {
          hail: d.risk!.eal,
          total: d.risk!.eal,
          hailDetail: {
            ...d.risk!.ealBreakdown?.hailDetail,
            vehicles: 10,
            vehicleSource: "detected",
            frequencySource: "hailModel",
          },
        },
      },
    })) as AnalyzedDealership[];
    renderWithProviders(<SummaryCards dealerships={withModel} />);
    const button = screen
      .getAllByRole("button")
      .find((b) => /Hagel-EAL/.test(b.getAttribute("aria-label") ?? ""));
    fireEvent.click(button!);
    const text = (await screen.findByRole("dialog")).textContent ?? "";
    expect(text).toContain("aus dem installierten Hagelmodell");
    expect(text).not.toContain("PLZ-Schadentabelle");
  });

  it("leaves out a site without a count and a real boundary, and says so", () => {
    const circle = site("c", 53, {
      boundary: { source: "synthetic" } as AnalyzedDealership["boundary"],
      detection: {
        vehicleCount: 2896,
        confidence: 0.3,
        model: AREA_ESTIMATE_DETECTOR,
      },
      risk: { ...portfolio[0].risk!, eal: 0, exposureEur: 72_400_000 },
    });
    renderWithProviders(<SummaryCards dealerships={[...portfolio, circle]} />);
    expect(pageText()).toContain("2.000.000 €");
    expect(pageText()).not.toContain("74.400.000");
    expect(pageText()).toContain(
      "1 Standort ohne erkannte Betriebsfläche (nur Ersatzkreis) nicht mitgezählt",
    );
  });

  it("leaves out what was counted in a fallback circle, not a reviewed count", () => {
    const circle = (extra: object): AnalyzedDealership =>
      site("c", 53, {
        boundary: { source: "synthetic" } as AnalyzedDealership["boundary"],
        detection: {
          vehicleCount: 123,
          confidence: 0.7,
          model: "dealer_vehicles ONNX",
          ...extra,
        },
        risk: { ...portfolio[0].risk!, eal: 987_654, exposureEur: 3_000_000 },
      });
    const { unmount } = renderWithProviders(
      <SummaryCards dealerships={[...portfolio, circle({})]} />,
    );
    expect(pageText()).toContain("2.000.000 €");
    expect(pageText()).not.toContain("987.654");
    expect(pageText()).toContain("nur Ersatzkreis");
    unmount();
    renderWithProviders(
      <SummaryCards
        dealerships={[...portfolio, circle({ manualVehicleCount: 120 })]}
      />,
    );
    expect(pageText()).toContain("5.000.000 €");
    expect(pageText()).not.toContain("nur Ersatzkreis");
  });

  it("shows no calibration badge once the parameters are calibrated", () => {
    useAppStore.setState({
      parameters: {
        ...DEFAULT_RISK_PARAMETERS,
        hailCalibrationStatus: "calibrated",
      },
    });
    renderWithProviders(<SummaryCards dealerships={portfolio} />);
    expect(pageText()).not.toContain("nicht kalibrierte Standardwerte");
    expect(pageText()).not.toContain("nicht kalibrierte");
  });

  it("shows a dash instead of 0 € when no site has a vehicle count", () => {
    const uncounted = [site("a", 51, { detection: undefined })];
    renderWithProviders(<SummaryCards dealerships={uncounted} />);
    const card = screen
      .getByText("Hagel-EAL pro Jahr")
      .closest("[data-slot=card], .rounded-xl, div.border") as HTMLElement;
    expect(card.textContent).toContain("–");
    expect(card.textContent).not.toContain("0 €");
  });

  it("marks the figures as provisional while the analysis runs", () => {
    const running = [site("a", 51), site("b", 52, { risk: undefined })];
    renderWithProviders(<SummaryCards dealerships={running} />);
    expect(pageText()).toContain("vorläufig · 1/2 analysiert");
  });

  it("uses no price or reinsurance decision wording", () => {
    renderWithProviders(<SummaryCards dealerships={portfolio} />);
    expect(pageText()).not.toMatch(/Prämie|Preis|Tarif|Rückversichern: ja/);
  });
});

describe("UnderwritingMessages", () => {
  it("states the screening qualification under the messages", () => {
    renderWithProviders(<UnderwritingMessages d={portfolio[0]} />);
    expect(screen.getByText("Systemmeldungen")).toBeTruthy();
    expect(
      screen.getByText(
        "Screening-Hinweise, keine Zeichnungs- oder Preisentscheidung.",
      ),
    ).toBeTruthy();
  });

  it("asks for a check above the threshold, never a yes or no on reinsurance", () => {
    useAppStore.setState({
      parameters: {
        ...DEFAULT_RISK_PARAMETERS,
        accumulationRadiusKm: 5,
        accumulationReinsureThresholdEur: 1_000_000,
      },
    });
    renderWithProviders(<UnderwritingMessages d={portfolio[0]} />);
    const text = pageText();
    expect(text).toContain("Rückversicherungsbedarf prüfen");
    expect(text).not.toContain("Rückversichern: ja");
    expect(text).not.toMatch(/Prämie|Tarif|Preisvorschlag/);
  });
});

describe("declined sites outside the KPI row", () => {
  const declined = site("x", 51.02, {
    review: { status: "decline", at: "2026-12-01T00:00:00Z" },
    group: "G",
  });

  it("are not in the totals of the parameters page", () => {
    useAppStore.setState({ dealerships: [...portfolio, declined] });
    renderWithProviders(<ImpactBar />);
    expect(pageText()).toContain("Exposure 2.000.000 €");
    expect(pageText()).toContain("Hagel-EAL 2.000 €");
    expect(pageText()).toContain("2 von 2 Standorten");
    expect(pageText()).toContain("1 abgelehnter Standort zählt nicht mit.");
  });

  it("are named in the group note of a site", () => {
    const member = site("a", 51, { group: "G" });
    useAppStore.setState({ dealerships: [member, declined] });
    renderWithProviders(<UnderwritingMessages d={member} />);
    expect(pageText()).toContain("kumuliertes Exposure 1.000.000 €");
    expect(pageText()).toContain("1 abgelehnter Standort zählt nicht mit.");
  });
});
