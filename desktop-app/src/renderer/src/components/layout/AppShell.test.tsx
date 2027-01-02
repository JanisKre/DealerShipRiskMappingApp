// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import type { UpdateStatus } from "@shared/ipc-schema";
import type { Session } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  analyzedSite,
  click,
  expectToast,
  renderApp,
  route,
  session,
  settle,
  subscription,
  toasts,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { AppShell } from "./AppShell";

const NORD = session("nord", "Hagel Nord", [
  analyzedSite("n1", "Autohaus Nordlicht", 9_000),
]);
const SUED = session("sued", "Hagel Süd", [
  analyzedSite("s1", "Autohaus Südwind", 4_000),
]);

let flush = subscription<void>();
let updates = subscription<UpdateStatus>();

function resizeTo(width: number): void {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  vi.stubGlobal("__APP_VERSION__", "0.0.0-test");
  resizeTo(1_600);
  flush = subscription();
  updates = subscription();
});

function Broken(): React.JSX.Element {
  throw new Error("page broke");
}

async function start(
  saved: Session[] = [],
  options: { api?: Partial<DrmApi>; at?: string } = {},
): Promise<FakeApi> {
  const view = renderApp(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/parameters" element={<Broken />} />
        <Route path="*" element={<p>Seiteninhalt</p>} />
      </Route>
    </Routes>,
    {
      at: options.at,
      api: {
        listSessions: async () => saved,
        loadSession: async (id) => saved.find((s) => s.id === id) ?? null,
        attachAnalysisJob: async () => ({ job: null, outcomes: [] }),
        onFlushRequest: flush.method,
        onAgentCommand: () => () => {},
        onProxyAuth: () => () => {},
        onUpdateStatus: updates.method,
        ...options.api,
      },
    },
  );
  await settle();
  return view.api;
}

describe("the portfolio at start-up", () => {
  it("opens the one that was open last, not the newest", async () => {
    localStorage.setItem("drm-last-open-portfolio", "sued");
    await start([NORD, SUED]);
    const state = useAppStore.getState();
    expect(state.sessionId).toBe("sued");
    expect(state.dealerships).toEqual(SUED.dealerships);
    expect(
      screen.getByRole("button", { name: /^Hagel Süd: Portfolio wechseln/ }),
    ).toBeTruthy();
    expect(localStorage.getItem("drm-last-open-portfolio")).toBe("sued");
  });

  it("starts empty when nothing is saved", async () => {
    const api = await start([]);
    expect(api.loadSession).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /^Neues Portfolio: / }),
    ).toBeTruthy();
  });

  it("starts empty when the saved ones cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await start([NORD], {
      api: { loadSession: () => Promise.reject(new Error("file damaged")) },
    });
    expect(useAppStore.getState().sessionId).toBeNull();
    expect(screen.getByText("Seiteninhalt")).toBeTruthy();
  });
});

describe("saving by itself", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  const pass = (ms: number): Promise<void> =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const change = (name: string): void =>
    act(() =>
      useAppStore.setState({
        dealerships: [analyzedSite("n1", name, 9_000)],
      }),
    );

  it("saves a change once it has rested for a while", async () => {
    const api = await start([NORD]);
    await pass(10_000);
    // Opening a portfolio is no change.
    expect(api.saveSession).not.toHaveBeenCalled();

    change("Autohaus Nordstern");
    await pass(7_000);
    change("Autohaus Nordwind");
    await pass(7_000);
    expect(api.saveSession).not.toHaveBeenCalled();
    await pass(1_000);
    expect(api.saveSession).toHaveBeenCalledTimes(1);
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "nord",
        dealerships: [expect.objectContaining({ name: "Autohaus Nordwind" })],
      }),
    );
    expect(
      screen
        .getAllByRole("status")
        .some((s) => s.textContent?.startsWith("Automatisch gespeichert · ")),
    ).toBe(true);
  });

  it("does not save in the middle of an analysis", async () => {
    const api = await start([NORD]);
    act(() => useAppStore.setState({ analyzing: true }));
    change("Autohaus Nordstern");
    await pass(20_000);
    expect(api.saveSession).not.toHaveBeenCalled();
  });

  it("shows in the header that saving failed, with the reason once", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await start([NORD], {
      api: { saveSession: () => Promise.reject(new Error("disk full")) },
    });
    change("Autohaus Nordstern");
    await pass(8_500);
    expect(screen.getByRole("alert").textContent).toBe(
      "Speichern fehlgeschlagen",
    );
    expect(toasts()).toContain("disk full");

    act(() => useAppStore.setState({ saveError: null }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("saves what is open before the window closes", async () => {
    const api = await start([NORD]);
    change("Autohaus Nordstern");
    await flush.emit();
    expect(api.saveSession).toHaveBeenCalledTimes(1);
    expect(api.flushDone).toHaveBeenCalledTimes(1);
  });

  it("lets the window close even when saving fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const api = await start([NORD], {
      api: {
        saveSession: () => Promise.reject(new Error("disk full")),
        flushDone: () => Promise.reject(new Error("window gone")),
      },
    });
    change("Autohaus Nordstern");
    await flush.emit();
    expect(api.flushDone).toHaveBeenCalledTimes(1);
  });

  it("stores no empty portfolio on closing", async () => {
    const api = await start([]);
    await flush.emit();
    expect(api.saveSession).not.toHaveBeenCalled();
    expect(api.flushDone).toHaveBeenCalledTimes(1);
  });
});

describe("the effect of a new boundary", () => {
  const impact = {
    id: "n1",
    name: "Autohaus Nordlicht",
    vehiclesBefore: 50,
    vehiclesAfter: 80,
    manualCount: null,
    eal: 9_000,
    changedImage: null,
    at: 1,
  };

  it.each([
    ["a new count", {}, ["Fahrzeuge 50 → 80", "Hagel-EAL jetzt 9.000"]],
    ["the same count", { vehiclesBefore: 80 }, ["80 Fahrzeuge (unverändert)"]],
    [
      "a count by hand that stays",
      { manualCount: 95 },
      ["Erkennung jetzt 80, deine Zahl 95 gilt weiter"],
    ],
    ["no result", { vehiclesAfter: null, eal: null }, ["noch keine Hagel-EAL"]],
    [
      "another image",
      {
        changedImage: {
          id: "dop:NW",
          kind: "state-dop" as const,
          label: "DOP NW",
          capturedAt: "2025-05-01",
          dateSource: "state-flight-index" as const,
          resolutionM: 0.1,
          zoom: 20,
          attribution: "Testamt",
        },
      },
      ["Auch das Luftbild hat gewechselt"],
    ],
  ])("is told after saving: %s", async (_, extra, texts) => {
    await start([NORD]);
    act(() =>
      useAppStore.setState({ boundaryImpact: { ...impact, ...extra } }),
    );
    await expectToast("Grenze von Autohaus Nordlicht gespeichert", ...texts);
  });
});

describe("header and navigation", () => {
  it("names the page and hides the portfolio on the settings page", async () => {
    await start([NORD], { at: "/settings" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Einstellungen",
    );
    expect(
      screen.queryByRole("button", { name: /Portfolio wechseln/ }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "KI-Assistent ein-/ausblenden" }),
    ).toBeNull();
    click("link", "Dashboard");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Dashboard",
    );
  });

  it("keeps the navigation when a page breaks", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await start([NORD], { at: "/parameters" });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Erneut versuchen" }),
    ).toBeTruthy();
    click("link", "Dashboard");
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Seiteninhalt")).toBeTruthy();
  });

  it("opens the commands with the keyboard and with the button", async () => {
    await start([NORD]);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByRole("dialog", { name: "Befehlspalette" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    // Only with the modifier: "k" alone is text.
    fireEvent.keyDown(window, { key: "k" });
    expect(screen.queryByRole("dialog")).toBeNull();
    click("button", /^Befehle und Standorte suchen/);
    expect(screen.getByRole("dialog", { name: "Befehlspalette" })).toBeTruthy();
  });

  it("opens and closes the docks beside the map", async () => {
    useMapStore.setState({ locationsPanelOpen: true, chatPanelOpen: false });
    await start([NORD]);
    const list = screen.getByRole("button", {
      name: "Standortliste ein-/ausblenden",
    });
    expect(list.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(list);
    expect(useMapStore.getState().locationsPanelOpen).toBe(false);
    click("button", "KI-Assistent ein-/ausblenden");
    expect(useMapStore.getState().chatPanelOpen).toBe(true);
  });

  it("closes the assistant once the window gets narrow", async () => {
    useMapStore.setState({ chatPanelOpen: true });
    await start([NORD]);
    resizeTo(1_000);
    fireEvent(window, new Event("resize"));
    expect(useMapStore.getState().chatPanelOpen).toBe(false);
    // Opened again on purpose, it stays while the window stays narrow.
    act(() => useMapStore.setState({ chatPanelOpen: true }));
    resizeTo(990);
    fireEvent(window, new Event("resize"));
    expect(useMapStore.getState().chatPanelOpen).toBe(true);
  });

  it("says when the computer is offline", async () => {
    await start([NORD]);
    const offline = "Offline – Daten aus dem Zwischenspeicher";
    expect(screen.queryByText(offline)).toBeNull();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent(window, new Event("offline"));
    expect(screen.getByText(offline)).toBeTruthy();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    fireEvent(window, new Event("online"));
    expect(screen.queryByText(offline)).toBeNull();
  });

  it("keeps an update in view until it is installed", async () => {
    await start([NORD]);
    const status = { currentVersion: "1.0.0", canAutoInstall: false };
    await updates.emit({ ...status, state: "checking" });
    expect(screen.queryByText(/^Update auf/)).toBeNull();
    await updates.emit({
      ...status,
      state: "available",
      latestVersion: "1.1.0",
    });
    fireEvent.click(screen.getByText("Update auf 1.1.0 verfügbar"));
    expect(route()).toBe("/settings?section=general");
  });
});
