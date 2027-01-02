// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  aggregateAsIf,
  type AsIfEvent,
  type AsIfHistory,
  type CandidateDays,
} from "@shared/as-if-history";
import type { HailEventSummary } from "@shared/hail-events";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import {
  currentPath,
  makeRisk,
  makeSite,
  openMenu,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { AsIfHistoryPanel } from "./AsIfHistoryPanel";

const evidence = {
  source: "DWD",
  retrievedAt: "2027-01-01T00:00:00.000Z",
  method: "test",
  confidence: 0.5,
  fallbackUsed: false,
  limitations: [],
};
const SITES = [
  makeSite("a", { risk: makeRisk(1, { exposureEur: 1_000_000 }) }),
  makeSite("b", { lat: 52, risk: makeRisk(1, { exposureEur: 200_000 }) }),
];

/** A storm that reached these sites; the damage rates are 10/5/1 %. */
const storm = (
  day: string,
  ...ids: string[]
): AsIfEvent & { hits: AsIfEvent["hits"] } => ({
  id: `event-${day}`,
  source: "radklim",
  day,
  hits: ids.map((id) => ({
    id,
    hailClass: "large",
    exposureEur: SITES.find((d) => d.id === id)?.risk?.exposureEur ?? 0,
  })),
});
function historyOf(...events: AsIfEvent[]): AsIfHistory {
  const { days, years, totals } = aggregateAsIf(events, {
    large: 0.1,
    hail: 0.05,
    mixed: 0.01,
  });
  return {
    days,
    years,
    totals: { ...totals, sites: SITES.length, exposureEur: 1_200_000 },
    radiusKm: 1,
    evidence,
  };
}
const HISTORY = historyOf(
  storm("2013-07-28", "a", "b"),
  storm("2013-08-06"),
  storm("2016-05-29", "b"),
);
const candidates = (
  days: string[],
  more: Partial<CandidateDays> = {},
): CandidateDays => ({
  days: days.map((day) => ({
    day,
    stations: 1,
    sites: 2,
    exposureEur: 1_200_000,
    loaded: false,
  })),
  stationsUsed: 3,
  sitesCovered: 2,
  sitesTotal: 2,
  firstYear: 2001,
  lastYear: 2011,
  evidence,
  ...more,
});
const loaded = (cells: number): HailEventSummary => ({
  id: "event",
  source: "radklim",
  name: null,
  start: 0,
  end: 1,
  timed: true,
  maxClass: "hail",
  maxDbz: 60,
  tracks: 1,
  cells,
  bbox: [13, 51, 14, 52],
});

async function open(
  api: Partial<Window["api"]> = {},
  sites = SITES,
): Promise<{
  api: ReturnType<typeof renderDashboard>["api"];
  onSelect: ReturnType<typeof vi.fn>;
}> {
  const onSelect = vi.fn();
  const view = renderDashboard(
    <AsIfHistoryPanel dealerships={sites} onSelect={onSelect} />,
    { hailEventsAsIf: async () => HISTORY, ...api },
  );
  await settle();
  return { api: view.api, onSelect };
}
const press = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const figure = (label: RegExp): string =>
  pageText(screen.getByText(label, { selector: "dt" }).parentElement!);

beforeEach(() => {
  useHailReplayStore.setState(useHailReplayStore.getInitialState(), true);
  useAppStore.setState({ sessionId: "s1", dealerships: SITES });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("the real storm days applied to the portfolio", () => {
  it("give the worst day, the worst year and the sum", async () => {
    const { api } = await open();
    expect(
      api.hailEventsAsIf.mock.calls[0][0].sites.map(
        (site: { id: string }) => site.id,
      ),
    ).toEqual(["a", "b"]);
    expect(figure(/^Schlechtester Tag/)).toContain("120.000 € · 28.07.2013");
    expect(figure(/^Schlechtestes Jahr/)).toContain("120.000 € · 2013");
    expect(figure(/^Summe/)).toContain("140.000 €");
    expect(pageText()).toContain(
      "3 echte Unwettertage geprüft; an 2 wurde mindestens ein Standort getroffen.",
    );
  });

  it("say so when no day hit anything", async () => {
    await open({ hailEventsAsIf: async () => historyOf(storm("2013-08-06")) });
    expect(figure(/^Schlechtester Tag/)).toContain("kein Schaden");
    expect(figure(/^Schlechtestes Jahr/)).toContain("kein Schaden");
    expect(pageText()).toContain("Hagel an der nächsten Wetterstation");
  });

  it("are explained while none is loaded", async () => {
    await open({ hailEventsAsIf: async () => historyOf() });
    expect(
      screen.getByText("Noch kein echter Unwettertag geladen"),
    ).toBeTruthy();
  });

  it("say when they cannot be calculated", async () => {
    await open({
      hailEventsAsIf: async () => {
        throw new Error("broken");
      },
    });
    expect(screen.getByRole("alert").textContent).toBe(
      "Die As-if-Historie konnte nicht berechnet werden.",
    );
  });

  it("tell a year without a loaded day from one without a loss", async () => {
    await open();
    const chart = document.querySelector(".recharts-wrapper")!;
    const over = async (x: number): Promise<string> => {
      fireEvent.mouseMove(chart, { clientX: x, clientY: 60 });
      await settle(250);
      return pageText(document.querySelector(".recharts-tooltip-wrapper")!);
    };
    // Four years side by side: 2013 to 2016.
    const first = await over(100);
    expect(first).toContain("2013");
    expect(first).toContain("Stresstest-Schaden: 120.000 €");
    expect(first).toContain("2 Tage geprüft, 1 mit Treffer");
    expect(first).toContain("Größter Tag: 28.07.2013 (120.000 €)");
    const second = await over(300);
    expect(second).toContain("2014");
    expect(second).toContain("Kein Tag geladen: nicht geprüft");
  });
});

describe("the list of days", () => {
  it("is sorted by loss and leads to the sites and the map", async () => {
    const { api, onSelect } = await open({
      hailEventsGet: async () => null,
      hailEventsList: async () => ({
        events: [],
        archiveFrom: null,
        archiveTo: null,
        steps: 0,
        synced: true,
        syncing: false,
      }),
    });
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => pageText(row).slice(0, 10))).toEqual([
      "28.07.2013",
      "29.05.2016",
      "06.08.2013",
    ]);
    expect(pageText(rows[0])).toContain("Großhagel");
    expect(pageText(rows[0])).toContain("Historisch");
    // A day that hit nothing has no loss, not a loss of zero.
    expect(pageText(rows[2])).toMatch(/0––/);
    fireEvent.click(
      within(rows[0]).getByRole("button", { name: "Autohaus B" }),
    );
    expect(onSelect).toHaveBeenCalledWith(SITES[1]);
    press("Unwettertag 28.07.2013 auf der Karte abspielen");
    await settle();
    expect(api.hailEventsGet).toHaveBeenCalledWith("event-2013-07-28");
    expect(currentPath()).toBe("/map");
  });

  it("shows eight at first", async () => {
    await open({
      hailEventsAsIf: async () =>
        historyOf(
          ...Array.from({ length: 10 }, (_, i) =>
            storm(`2013-07-${10 + i}`, "a"),
          ),
        ),
    });
    expect(screen.getAllByRole("row")).toHaveLength(9);
    press("Alle 10 anzeigen");
    expect(screen.getAllByRole("row")).toHaveLength(11);
    press("Weniger anzeigen");
    expect(screen.getAllByRole("row")).toHaveLength(9);
  });

  it("is exported for the same sites", async () => {
    const { api } = await open({
      exportAsIfHistory: async () => ({ path: "/exporte/tage.csv" }),
    });
    const write = async (): Promise<void> => {
      openMenu(screen.getByRole("button", { name: "Tage exportieren" }));
      fireEvent.click(
        screen.getByRole("menuitem", { name: "Als CSV exportieren" }),
      );
      await settle();
    };
    await write();
    expect(api.exportAsIfHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "s1",
        format: "csv",
        locale: "de",
        siteIds: ["a", "b"],
      }),
    );
    expect(
      screen.getByText("As-if-Historie gespeichert: tage.csv"),
    ).toBeTruthy();
    api.exportAsIfHistory.mockRejectedValue(new Error("disk full"));
    await write();
    expect(screen.getByText("Export fehlgeschlagen")).toBeTruthy();
  });
});

describe("loading more days", () => {
  it("takes a day from the calendar and calculates again", async () => {
    const { api } = await open({
      hailEventsLoadHistoric: async () => loaded(0),
    });
    const load = screen.getByRole("button", { name: "Laden" });
    expect(load).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByLabelText("Echter Unwettertag"));
    await settle();
    fireEvent.click(
      screen.getAllByRole("button").find((b) => b.textContent === "1")!,
    );
    await settle();
    fireEvent.click(load);
    await settle();
    expect(api.hailEventsLoadHistoric).toHaveBeenCalledWith("2027-01-01");
    expect(api.hailEventsAsIf).toHaveBeenCalledTimes(2);
    expect(
      screen.getByText("Am 01.01.2027 gab es keine starken Gewitterkerne"),
    ).toBeTruthy();
  });

  it("proposes days and loads several, until stopped", async () => {
    let finish = (): void => {};
    const { api } = await open({
      hailEventsSuggestDays: async () =>
        candidates(["2003-06-01", "2004-06-01", "2005-06-01"]),
      hailEventsLoadHistoric: () =>
        new Promise((resolve) => {
          finish = () => resolve(loaded(5));
        }),
    });
    press("Tage vorschlagen");
    await settle();
    expect(pageText()).toContain(
      "2 von 2 Standorten abgedeckt), Aufzeichnungen 2001–2011",
    );
    press("Die nächsten 3 Tage laden");
    await settle();
    expect(pageText()).toContain("Lädt 01.06.2003 vom DWD (Tag 1 von 3)…");
    finish();
    await settle();
    expect(pageText()).toContain("Tag 2 von 3");
    press("Nach diesem Tag abbrechen");
    finish();
    await settle();
    expect(api.hailEventsLoadHistoric.mock.calls.map(([day]) => day)).toEqual([
      "2003-06-01",
      "2004-06-01",
    ]);
    expect(screen.getAllByText("geladen")).toHaveLength(2);
    // At the start and after each day; the map's list once at the end.
    expect(api.hailEventsAsIf).toHaveBeenCalledTimes(3);
    expect(api.hailEventsList).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "01.06.2005 laden" }),
    ).toBeTruthy();
  });

  it("names a day that could not be loaded and goes on", async () => {
    const { api } = await open({
      hailEventsSuggestDays: async () =>
        candidates(["2003-06-01", "2004-06-01"]),
    });
    api.hailEventsLoadHistoric
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(loaded(5));
    press("Tage vorschlagen");
    await settle();
    press("Die nächsten 2 Tage laden");
    await settle();
    expect(
      screen.getByText("01.06.2003 konnte nicht geladen werden"),
    ).toBeTruthy();
    expect(screen.getAllByText("geladen")).toHaveLength(1);
  });

  it("says when there is no station, and when the proposals fail", async () => {
    const { api } = await open({
      hailEventsSuggestDays: async () =>
        candidates([], { stationsUsed: 0, firstYear: null, lastYear: null }),
    });
    press("Tage vorschlagen");
    await settle();
    expect(pageText()).toContain("Keine DWD-Station mit Hagelbeobachtungen");
    api.hailEventsSuggestDays.mockRejectedValue(new Error("offline"));
    press("Tage vorschlagen");
    await settle();
    expect(
      screen.getByText("Die Vorschläge konnten nicht geladen werden"),
    ).toBeTruthy();
  });

  it("has nothing to propose without sites", async () => {
    await open({}, []);
    expect(
      screen.getByRole("button", { name: "Tage vorschlagen" }),
    ).toHaveProperty("disabled", true);
  });
});
