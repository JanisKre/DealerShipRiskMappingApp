// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { PortfolioMetaSection } from "./ContractSections";

function site(extra: Partial<AnalyzedDealership> = {}): AnalyzedDealership {
  return {
    id: "a",
    name: "Autohaus",
    lat: 51,
    lon: 13,
    ...extra,
  } as AnalyzedDealership;
}

/** A counted site: 20 cars at the portfolio's value per vehicle. */
function countedSite(assetValue: number | undefined): AnalyzedDealership {
  return site({
    assetValue,
    detection: { vehicleCount: 20, confidence: 0.9, model: "yolo" },
    risk: { exposureEur: 1_000_000, eal: 1000 },
  } as Partial<AnalyzedDealership>);
}

function Live({ id }: { id: string }): React.JSX.Element {
  const d = useAppStore((s) => s.dealerships.find((x) => x.id === id)!);
  return <PortfolioMetaSection d={d} />;
}

function mount(d: AnalyzedDealership): ReturnType<typeof renderWithProviders> {
  useAppStore.setState({ dealerships: [d] });
  return renderWithProviders(<Live id={d.id} />, {
    api: {
      saveSession: async () => ({}) as never,
      saveSessionChanges: async () => ({ ok: false }) as never,
      scoreRisk: async () => ({ exposureEur: 3_000_000, eal: 1 }) as never,
    },
  });
}

function typeInto(label: string, value: string): HTMLElement {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
  return input;
}

/** Text of the page with non-breaking spaces turned into plain ones. */
function pageText(): string {
  return (document.body.textContent ?? "").replace(/[\u00a0\u202f]/g, " ");
}

beforeEach(() => {
  useAppStore.setState({ dealerships: [] });
});

describe("PortfolioMetaSection amounts", () => {
  it("stores the limit and the deductible in the German notation", async () => {
    mount(site());
    typeInto("Höchstentschädigung (€)", "2.000.000");
    typeInto("Selbstbehalt (€)", "5.000");
    await waitFor(() => {
      const [d] = useAppStore.getState().dealerships;
      expect(d.productLimitEur).toBe(2_000_000);
      expect(d.deductibleEur).toBe(5000);
    });
    // The change is in the site's history.
    expect(useAppStore.getState().dealerships[0].history?.length).toBe(2);
  });

  it("rescores the site when the declared value changes", async () => {
    const { api } = mount(countedSite(undefined));
    typeInto("Versicherungssumme (€)", "3.000.000");
    await waitFor(() =>
      expect(useAppStore.getState().dealerships[0].assetValue).toBe(3_000_000),
    );
    expect(api.scoreRisk).toHaveBeenCalled();
    expect(useAppStore.getState().dealerships[0].risk?.exposureEur).toBe(
      3_000_000,
    );
  });

  it("removes an amount when the field is emptied", async () => {
    mount(site({ deductibleEur: 5000 }));
    typeInto("Selbstbehalt (€)", "");
    await waitFor(() =>
      expect(useAppStore.getState().dealerships[0].deductibleEur).toBe(
        undefined,
      ),
    );
  });

  it("keeps the edited fields mounted, so Tab moves on (D18)", async () => {
    mount(site());
    const limit = typeInto("Höchstentschädigung (€)", "1000000");
    const contract = typeInto("Vertragsnummer / Standort-ID", "V-2026-0042");
    await waitFor(() => {
      const [d] = useAppStore.getState().dealerships;
      expect(d.productLimitEur).toBe(1_000_000);
      expect(d.contractId).toBe("V-2026-0042");
    });
    // The same nodes: a remount would drop the focus to the dialog.
    expect(screen.getByLabelText("Höchstentschädigung (€)")).toBe(limit);
    expect(screen.getByLabelText("Vertragsnummer / Standort-ID")).toBe(
      contract,
    );
    // The saved amount reads in the UI notation.
    expect((limit as HTMLInputElement).value).toBe("1.000.000");
  });

  it("shows a value changed elsewhere in a field not being edited", async () => {
    mount(site({ deductibleEur: 5000 }));
    const input = screen.getByLabelText<HTMLInputElement>("Selbstbehalt (€)");
    expect(input.value).toBe("5.000");
    useAppStore.setState({ dealerships: [site({ deductibleEur: 7500 })] });
    await waitFor(() => expect(input.value).toBe("7.500"));
  });

  it("marks an unreadable amount and keeps the stored one", () => {
    mount(site({ productLimitEur: 1_000_000 }));
    const input = typeInto("Höchstentschädigung (€)", "viel");
    expect(screen.getByRole("alert").textContent).toMatch(
      /Kein lesbarer Betrag/,
    );
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(useAppStore.getState().dealerships[0].productLimitEur).toBe(
      1_000_000,
    );
  });
});

describe("PortfolioMetaSection terms the app does not calculate with", () => {
  it("edits the deductible text and says it is not in the net view", async () => {
    mount(site({ deductibleText: "5 %" }));
    expect(pageText()).toMatch(/geht nicht in die Netto-Rechnung ein/);
    typeInto("Selbstbehalt laut Angabe", "10 % des Schadens, min. 2.500 €");
    await waitFor(() => {
      const [d] = useAppStore.getState().dealerships;
      expect(d.deductibleText).toBe("10 % des Schadens, min. 2.500 €");
      expect(d.deductibleEur).toBeUndefined();
      expect(d.history?.at(-1)).toMatchObject({ field: "deductibleText" });
    });
  });

  it("shows the declared vehicles next to the count", async () => {
    mount({ ...countedSite(undefined), declaredVehicles: 45 });
    expect(pageText()).toMatch(/Gemeldet: 45 Fahrzeuge, gezählt: 20/);
    typeInto("Gemeldete Fahrzeuge", "12,5");
    expect(screen.getByRole("alert").textContent).toMatch(/Keine ganze Zahl/);
    typeInto("Gemeldete Fahrzeuge", "50");
    await waitFor(() =>
      expect(useAppStore.getState().dealerships[0].declaredVehicles).toBe(50),
    );
  });
});

describe("PortfolioMetaSection counted against declared", () => {
  it("hints at possible under-insurance, as a screening note", () => {
    mount(countedSite(500_000));
    const text = pageText();
    expect(text).toMatch(
      /Gezählt 1\.000\.000 € gegenüber angegeben 500\.000 €/,
    );
    expect(text).toMatch(/Hinweis auf mögliche Unterversicherung/);
    expect(text).toMatch(/Screening-Hinweis/);
    expect(text).toMatch(/keine Feststellung/);
  });

  it("says the declared value is above the count", () => {
    mount(countedSite(2_000_000));
    expect(pageText()).toMatch(/weniger gezählt/);
  });

  it("calls a close value within tolerance", () => {
    mount(countedSite(1_050_000));
    expect(pageText()).toMatch(/im Rahmen/);
  });

  it("shows no comparison without a declared value", () => {
    mount(countedSite(undefined));
    expect(pageText()).not.toMatch(/gegenüber angegeben/);
    expect(pageText()).toMatch(/erkannte Fahrzeuge/);
  });
});
