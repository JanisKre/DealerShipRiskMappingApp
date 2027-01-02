// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership, Session } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import {
  choose,
  makeBoundary,
  makeDetection,
  makeHailDetail,
  makeRisk,
  makeSite,
  NOW,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { ComparisonView } from "./ComparisonView";

const meta = (
  id: string,
  name: string,
): Omit<Session, "dealerships"> & { locationCount: number } => ({
  id,
  name,
  createdAt: NOW,
  updatedAt: "2026-06-01T10:00:00.000Z",
  locationCount: 1,
});
const baseline = (dealerships: AnalyzedDealership[]): Session => ({
  ...meta("old", "Stand Sommer"),
  dealerships,
});

async function open(
  before: AnalyzedDealership[],
  api: Partial<Window["api"]> = {},
): Promise<ReturnType<typeof renderDashboard>> {
  const view = renderDashboard(
    <ComparisonView open onOpenChange={vi.fn()} baselineId="old" />,
    {
      listSessions: async () => [
        meta("s1", "Aktuell"),
        meta("old", "Stand Sommer"),
      ],
      loadSession: async () => baseline(before),
      ...api,
    },
  );
  await settle();
  return view;
}
const row = (name: string | RegExp): HTMLElement =>
  screen.getByRole("row", { name });

beforeEach(() => {
  useAppStore.setState({
    sessionId: "s1",
    sessionName: "Aktuell",
    dealerships: [makeSite("a", { name: "Autohaus Nord" })],
  });
});

describe("choosing what to compare with", () => {
  it("offers the other portfolios, not the open one, and shows the result", async () => {
    const view = renderDashboard(
      <ComparisonView open onOpenChange={vi.fn()} />,
      {
        listSessions: async () => [
          meta("s1", "Aktuell"),
          meta("old", "Stand Sommer"),
          meta("dated", "Aktuell – Stand 01.06.2026, 12:00"),
        ],
        loadSession: async () =>
          baseline([makeSite("a", { name: "Autohaus Nord" })]),
      },
    );
    await settle();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
      // A name that carries its date is not given a second one.
    ).toEqual([
      "Stand Sommer · 01.06.2026",
      "Aktuell – Stand 01.06.2026, 12:00",
    ]);
    fireEvent.keyDown(screen.getByRole("option", { name: /Sommer/ }), {
      key: "Enter",
    });
    await settle();
    expect(view.api.loadSession).toHaveBeenCalledWith("old");
    expect(pageText()).toContain(
      "0 hinzugekommen · 0 entfernt · 0 geändert · 1 unverändert",
    );
  });

  it("explains how to get a state when there is none, and saves one", async () => {
    let saved: Session | undefined;
    const { api } = renderDashboard(
      <ComparisonView open onOpenChange={vi.fn()} />,
      {
        listSessions: async () =>
          saved ? [meta(saved.id, saved.name)] : [meta("s1", "Aktuell")],
        saveSession: async (session) => {
          saved = session as Session;
          return { ok: true, revision: 1 } as never;
        },
      },
    );
    await settle();
    expect(
      screen.getByText(
        "Noch kein anderer gespeicherter Stand zum Vergleichen.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stand speichern" }));
    await settle();
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        name: expect.stringContaining("Aktuell – Stand 02.01.2027"),
        snapshotOf: "s1",
      }),
    );
    expect(saved?.id).not.toBe("s1");
    expect(screen.getByText(/^„Aktuell – Stand .*“ gespeichert$/)).toBeTruthy();
    // The new state can be picked at once.
    choose(screen.getByRole("combobox"), /Aktuell – Stand/);
  });

  it("says when a state cannot be saved", async () => {
    await open([], {
      saveSession: async () => {
        throw new Error("disk full");
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Stand speichern" }));
    await settle();
    expect(
      screen.getByText("Stand konnte nicht gespeichert werden"),
    ).toBeTruthy();
    expect(screen.getByText("disk full")).toBeTruthy();
  });

  it("shows no result when the state given cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await open([], {
      loadSession: async () => {
        throw new Error("gone");
      },
    });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("combobox")).toBeTruthy();
  });
});

describe("the differences", () => {
  it("lists new and removed sites and the totals", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", { name: "Autohaus Nord" }),
        makeSite("n", {
          name: "Autohaus Neu",
          address: "Neuweg 1, 20095 Hamburg",
          lat: 53.5,
          lon: 10,
          risk: makeRisk(1_000),
        }),
      ],
    });
    await open([
      makeSite("a", { name: "Autohaus Nord" }),
      makeSite("r", {
        name: "Autohaus Weg",
        address: "Altweg 9, 50667 Köln",
        lat: 50.9,
        lon: 7,
        risk: makeRisk(4_032),
      }),
    ]);
    expect(pageText()).toContain(
      "1 hinzugekommen · 1 entfernt · 0 geändert · 1 unverändert",
    );
    expect(pageText(row(/Autohaus Neu/))).toContain("neu");
    expect(pageText(row(/Autohaus Neu/))).toContain("+1.000 €");
    expect(pageText(row(/Autohaus Weg/))).toContain("entfernt");
    expect(pageText(row(/Autohaus Weg/))).toContain("-4.032 €");
    const eal = row(/^Hagel-EAL/);
    expect(
      within(eal)
        .getAllByRole("cell")
        .map((cell) => pageText(cell)),
    ).toEqual(["Hagel-EAL", "8.064 €", "5.032 €", "-3.032 €"]);
    expect(screen.queryByText(/Abgelehnt \(nicht/)).toBeNull();
  });

  it("names what changed at a site", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", {
          name: "Autohaus Nord",
          assetValue: 2_000_000,
          productLimitEur: 500_000,
          boundary: makeBoundary({ areaSqm: 7_000 }),
          detection: makeDetection({ vehicleCount: 150 }),
          risk: makeRisk(5_000, {
            ealBreakdown: {
              hail: 5_000,
              total: 5_000,
              hailDetail: makeHailDetail({ zone: 4 }),
            },
          }),
        }),
        // A neighbour makes an accumulation of the two.
        makeSite("b", { name: "Autohaus Nah", lat: 51.001 }),
      ],
    });
    await open([
      makeSite("a", { name: "Autohaus Nord", assetValue: 1_000_000 }),
    ]);
    const text = pageText(row(/Autohaus Nord/));
    expect(text).toContain("Hagelzone 3 → 4");
    expect(text).toContain("Außerdem anders: Grenze");
    expect(text).toContain("Versicherungssumme 1.000.000 € → 2.000.000 €");
    expect(text).toContain("Höchstentschädigung – → 500.000 €");
    expect(text).not.toContain("Selbstbehalt");
    expect(text).toContain("Kumul – → 6.000.000 €");
    expect(text).toContain("+30");
    expect(text).toContain("+968 €");
  });

  it("marks sites that were or are declined and counts them apart", async () => {
    const decline = { status: "decline", at: NOW } as const;
    const nord = { name: "Autohaus Nord", contractId: "N" };
    const sued = {
      name: "Autohaus Süd",
      contractId: "S",
      address: "Südweg 1, 80331 München",
      lat: 48,
      lon: 11.5,
    };
    useAppStore.setState({
      dealerships: [
        makeSite("a", { ...nord, review: decline }),
        makeSite("b", sued),
      ],
    });
    await open([
      makeSite("a", nord),
      makeSite("b", { ...sued, review: decline }),
    ]);
    expect(row(/Autohaus Nord/).textContent).toContain(
      "abgelehnt, nicht in den Summen",
    );
    expect(row(/Autohaus Süd/).textContent).toContain("vorher abgelehnt");
    expect(
      within(row(/Abgelehnt \(nicht in den Summen\)/))
        .getAllByRole("cell")
        .slice(1)
        .map((cell) => cell.textContent),
    ).toEqual(["1", "1", "0"]);
  });
});

describe("the Excel export", () => {
  const press = async (): Promise<void> => {
    fireEvent.click(
      screen.getByRole("button", { name: "Als Excel exportieren" }),
    );
    await settle();
  };

  it("is written from both saved portfolios", async () => {
    const { api } = await open([makeSite("a")], {
      exportComparison: async () => ({ path: "/exporte/vergleich.xlsx" }),
    });
    await press();
    expect(api.exportComparison).toHaveBeenCalledWith({
      currentId: "s1",
      baselineId: "old",
      locale: "de",
    });
    expect(
      screen.getByText("Vergleich gespeichert: vergleich.xlsx"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Im Ordner zeigen" }));
    expect(api.showExportedFile).toHaveBeenCalledWith(
      "/exporte/vergleich.xlsx",
    );
  });

  it("says nothing when the dialog was cancelled, and why it failed", async () => {
    const { api } = await open([makeSite("a")], {
      exportComparison: async () => ({ path: null }),
    });
    await press();
    expect(screen.queryByText(/Vergleich gespeichert/)).toBeNull();
    api.exportComparison.mockRejectedValue(new Error("disk full"));
    await press();
    expect(screen.getByText("Export fehlgeschlagen")).toBeTruthy();
    expect(screen.getByText("disk full")).toBeTruthy();
  });
});
