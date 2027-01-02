// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HAIL_EVENT_GONE } from "@shared/event-export";
import {
  summarizeEvent,
  type HailEventCell,
  type HailEventDetail,
  type HailEventSource,
} from "@shared/hail-events";
import type { HailstormScenario } from "@shared/types";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import {
  makeRisk,
  makeSite,
  openMenu,
  pass,
  plain,
  settle,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { HailEventCard } from "./HailEventCard";

vi.mock("@renderer/lib/savedPortfolio", () => ({
  savedPortfolioId: async () => "session-1",
}));

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 5, 12, 16);
/** A cell of about 2 km, `i` steps of five minutes and 7 km further east. */
const cell = (i: number, c: HailEventCell["c"] = "hail"): HailEventCell => {
  const [w, e] = [9.985 + i * 0.1, 10.015 + i * 0.1];
  const [s, n] = [50.99, 51.01];
  return {
    t: T0 + i * 5 * MINUTE,
    track: 0,
    c,
    d: 50,
    p: [10 + i * 0.1, 51],
    b: [w, s, e, n],
    r: [[w, s, e, s, e, n, w, n]],
  };
};
const event = (
  source: HailEventSource,
  timed = true,
  cells = [cell(0), cell(1), cell(2, "large")],
): HailEventDetail => ({
  summary: summarizeEvent("ev-1", source, "Teststurm", timed, cells),
  cells,
  evidence: {
    source: "",
    retrievedAt: "",
    method: "",
    confidence: 0.4,
    fallbackUsed: false,
    limitations: [],
  },
});
/** Hit first and last: B is worth more and hit harder. */
const first = makeSite("a", {
  lat: 51,
  lon: 10,
  insured: true,
  risk: makeRisk({ exposureEur: 100_000 }),
});
const last = makeSite("b", {
  lat: 51,
  lon: 10.2,
  insured: true,
  risk: makeRisk({ exposureEur: 400_000 }),
});
const store = (): ReturnType<typeof useHailReplayStore.getState> =>
  useHailReplayStore.getState();
const text = (): string => plain(document.body.textContent);
const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
/** The large figure under a label. */
const figure = (label: string): string =>
  plain(
    screen.getByText(label, { selector: "div" }).nextElementSibling!
      .textContent,
  );
const load = (
  detail: HailEventDetail,
  api: Partial<Window["api"]> = {},
): ReturnType<typeof renderWithProviders> => {
  store().setDetail(detail);
  store().setDetailsOpen(true);
  return renderWithProviders(<HailEventCard />, { api });
};

beforeEach(() => {
  useAppStore.setState({ dealerships: [first, last] });
  useHailReplayStore.setState({ radiusKm: 0 });
});

describe("playing a storm", () => {
  it("adds up what it has reached so far", () => {
    load(event("simulation"));
    expect(text()).toContain("Teststurm");
    expect(text()).toContain("Simuliert · 1 Zug · Großhagel");
    expect(figure("Getroffen")).toBe("1");
    expect(text()).toContain("von 2");
    fireEvent.click(button("Zum nächsten getroffenen Standort"));
    expect(store().time).toBe(T0 + 10 * MINUTE);
    expect(figure("Getroffen")).toBe("2");
    expect(figure("Exposure")).toContain("0,5 Mio. €");
    // After the last one it starts over.
    fireEvent.click(button("Zum nächsten getroffenen Standort"));
    expect(store().time).toBe(T0);
  });

  it("runs at the chosen speed and stops after the storm", async () => {
    vi.useFakeTimers();
    load(event("simulation"));
    openMenu(screen.getByRole("combobox", { name: "Abspielgeschwindigkeit" }));
    fireEvent.keyDown(screen.getByRole("option", { name: "Langsam" }), {
      key: "Enter",
    });
    expect(store().speed).toBe("slow");
    fireEvent.click(button("Abspielen"));
    await pass(1000);
    // Slow: three minutes of the storm in one second.
    expect((store().time - T0) / MINUTE).toBeGreaterThan(2.8);
    expect((store().time - T0) / MINUTE).toBeLessThan(3.2);
    fireEvent.click(button("Pause"));
    const paused = store().time;
    await pass(100);
    expect(store().time).toBe(paused);

    act(() => store().setSpeed("fast"));
    fireEvent.click(button("Abspielen"));
    await pass(1000);
    expect(store().playing).toBe(false);
    fireEvent.click(button("Von vorn abspielen"));
    expect(store().time).toBe(T0);
    expect(store().playing).toBe(true);
  });

  it("stops where the timeline is moved to", () => {
    load(event("simulation"));
    act(() => store().setPlaying(true));
    const line = screen.getByRole("slider", {
      name: "Zeitleiste des Ereignisses",
    });
    fireEvent.keyDown(line, { key: "ArrowRight" });
    expect(store()).toMatchObject({ playing: false, time: T0 + MINUTE });
  });
});

describe("the reached locations", () => {
  const list = (): string[] =>
    within(screen.getByRole("list", { name: "Erreichte Standorte" }))
      .getAllByRole("button")
      .map((row) => plain(row.textContent));

  it("come in the order they are hit, or the largest loss first", () => {
    load(event("simulation"));
    expect(list().map((row) => row.slice(0, 10))).toEqual([
      "Autohaus A",
      "Autohaus B",
    ]);
    fireEvent.click(screen.getByRole("radio", { name: "Nach Schaden" }));
    expect(list()[0]).toMatch(/^Autohaus B.*€$/);
    fireEvent.click(button(/^Autohaus B/));
    expect(useAppStore.getState().selectedId).toBe("b");
  });

  it("have no order in time in a footprint without times", () => {
    load(event("import", false));
    expect(screen.queryByRole("slider", { name: /Zeitleiste/ })).toBeNull();
    expect(list()[0]).toMatch(/^Autohaus B/);
    expect(list()[0]).not.toContain(":");
    expect(figure("Getroffen")).toBe("2");
  });

  it("grow with the reach and with new business", () => {
    useAppStore.setState({
      dealerships: [first, { ...last, insured: false }],
    });
    load(event("simulation"));
    expect(list()).toHaveLength(1);
    expect(text()).toContain("1 Standort im Neugeschäft erreicht");
    fireEvent.click(
      screen.getByRole("switch", { name: "Neugeschäft einbeziehen" }),
    );
    expect(list()).toHaveLength(2);
    expect(text()).not.toContain("nicht gezählt");
    fireEvent.keyDown(screen.getByRole("slider", { name: /^Wirkradius/ }), {
      key: "ArrowRight",
    });
    expect(store().radiusKm).toBe(0.5);
    expect(text()).toContain("Wirkradius: 0,5 km");
  });

  it("says how far the storm missed them all", () => {
    useAppStore.setState({ dealerships: [{ ...first, lat: 51.5 }] });
    load(event("simulation"));
    expect(text()).toContain("dem Standort „Autohaus A“ (56 km)");
    expect(button("Zum nächsten getroffenen Standort")).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("says where the storm was moved to, and moves it back", () => {
    load(event("simulation"));
    act(() => store().setShift({ northKm: -14, eastKm: 5 }));
    expect(text()).toContain("Verschoben: 14 km Süd, 5 km Ost");
    act(() => store().setShift({ northKm: 0.2, eastKm: 0 }));
    expect(text()).toContain("Verschoben: 0 km");
    fireEvent.click(button("Zurück"));
    expect(store().shift).toEqual({ northKm: 0, eastKm: 0 });
  });
});

describe("keeping and removing a storm", () => {
  const exportAs = async (format: string): Promise<void> => {
    openMenu(button("Getroffene Standorte exportieren"));
    fireEvent.click(await screen.findByRole("menuitem", { name: format }));
    await settle();
  };

  it("exports a made-up storm with its cells and says where the file is", async () => {
    const exported = vi.spyOn(notify, "exported");
    const detail = event("simulation");
    const { api } = load(detail, {
      exportHailEvent: async () => ({ path: "treffer.csv" }),
    });
    await exportAs("Als CSV exportieren");
    expect(api.exportHailEvent.mock.calls[0][0]).toMatchObject({
      format: "csv",
      event: { cells: detail.cells },
      radiusKm: 0,
    });
    expect(exported).toHaveBeenCalledWith(
      "hailReplay.hitsExported",
      "treffer.csv",
    );
  });

  it.each([
    [HAIL_EVENT_GONE, "Dieses Ereignis ist nicht mehr vorhanden"],
    ["disk full", "Export fehlgeschlagen"],
  ])("says when the export fails (%s)", async (reason, message) => {
    const error = vi.spyOn(notify, "error");
    load(event("radar"), {
      exportHailEvent: async () => {
        throw new Error(reason);
      },
    });
    await exportAs("Als Excel exportieren");
    expect(error.mock.calls[0][0]).toContain(message);
  });

  it("saves a generated storm, and removes it from the map", async () => {
    const success = vi.spyOn(notify, "success");
    const detail = event("drawn");
    const { api } = load(detail, {
      hailEventsSave: async () => detail.summary,
    });
    fireEvent.click(button("Als Szenario speichern"));
    await settle();
    expect(api.hailEventsSave).toHaveBeenCalledWith({
      name: "Teststurm",
      source: "drawn",
      cells: detail.cells,
    });
    expect(success).toHaveBeenCalledWith("„Teststurm“ gespeichert");
    fireEvent.click(button("Ereignis entfernen"));
    expect(store().detail).toBeNull();
    expect(screen.queryByTestId("hail-result")).toBeNull();
  });

  it("does not offer to save a real one", () => {
    load(event("radar"));
    expect(
      screen.queryByRole("button", { name: "Als Szenario speichern" }),
    ).toBeNull();
  });
});

describe("waiting", () => {
  it("says what to click for a start point", () => {
    store().setMapMode("pickStart");
    renderWithProviders(<HailEventCard />);
    expect(text()).toContain("Klicke in die Karte, wo das Hagelunwetter");
    fireEvent.click(button("Abbrechen"));
    expect(store().mapMode).toBeNull();
  });

  it("finishes a drawn line from its second point on", () => {
    store().setMapMode("draw");
    renderWithProviders(<HailEventCard />);
    expect(text()).toContain("Zugbahn einzeichnen");
    act(() => store().setDrawPoints([[10, 51]]));
    expect(button("Fertig (1 Punkt)")).toHaveProperty("disabled", true);
    act(() =>
      store().setDrawPoints([
        [10, 51],
        [10.5, 51.2],
      ]),
    );
    fireEvent.click(button("Fertig (2 Punkte)"));
    expect(store().detail?.summary.source).toBe("drawn");
    expect(store().mapMode).toBeNull();
  });

  it("says that an event is loading, and why a day takes long", () => {
    useHailReplayStore.setState({ detailLoading: true });
    renderWithProviders(<HailEventCard />);
    expect(text()).toContain("Ereignis wird geladen…");
    expect(text()).not.toContain("288 Radarbilder");
    act(() => useHailReplayStore.setState({ historicLoading: true }));
    expect(text()).toContain("288 Radarbilder");
  });
});

describe("a static corridor", () => {
  const corridor: HailstormScenario = {
    id: "k",
    name: "Testkorridor",
    pathCoordinates: [
      [9.9, 51],
      [10.1, 51],
    ],
    widthKm: 4,
    intensityLevel: "EXTREME",
    returnPeriodYears: 50,
    exposureMultiplier: 1.5,
    modelVersion: "test-1",
  };

  it("shows what lies inside and can be removed", () => {
    useAppStore.setState({ scenario: corridor });
    renderWithProviders(<HailEventCard />);
    expect(text()).toContain("Korridor · Extrem · 4 km · 50 Jahre");
    expect(figure("Getroffen")).toBe("1");
    expect(figure("Exposure")).toContain("0,15 Mio. €");
    fireEvent.click(button(/Testkorridor/));
    expect(text()).toContain("Modell test-1, Exposure × 1,5.");
    fireEvent.click(button("Autohaus A"));
    expect(useAppStore.getState().selectedId).toBe("a");
    fireEvent.click(button("Korridor entfernen"));
    expect(useAppStore.getState().scenario).toBeNull();
    expect(screen.queryByTestId("hail-corridor")).toBeNull();
  });

  it("lists nothing when no location lies inside", () => {
    useAppStore.setState({ scenario: corridor, dealerships: [last] });
    renderWithProviders(<HailEventCard />);
    fireEvent.click(button(/Testkorridor/));
    expect(figure("Getroffen")).toBe("0");
    expect(screen.queryByRole("list")).toBeNull();
  });
});
