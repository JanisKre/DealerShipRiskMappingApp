// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import {
  PORTFOLIO_FILE_INVALID,
  PORTFOLIO_FILE_TOO_LARGE,
} from "@shared/constants";
import type { Session } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import {
  analyzedSite,
  click,
  openMenu,
  renderApp,
  session,
  settle,
  site,
  expectToast,
  type,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { PortfolioSwitcher } from "./PortfolioSwitcher";

const NORD = session("nord", "Hagel Nord", [
  analyzedSite("n1", "Autohaus Nordlicht", 9_000),
]);
const SUED = session("sued", "Hagel Süd", [
  site("s1", "Autohaus Südwind", { lat: 48.1, lon: 11.5 }),
  site("s2", "Autohaus Alpenblick", { lat: 47.6, lon: 11.1 }),
]);
const STAND = session("stand", "Hagel Süd im März", [], { snapshotOf: "sued" });

let saved: Session[] = [];

beforeEach(() => {
  saved = [NORD, SUED, STAND];
  useAppStore.setState({
    sessionId: NORD.id,
    sessionName: NORD.name,
    dealerships: NORD.dealerships,
  });
});

const trigger = (): HTMLElement =>
  screen.getByRole("button", {
    name: /Portfolio wechseln, umbenennen oder löschen/,
    hidden: true,
  });

async function openList(api: Partial<DrmApi> = {}): Promise<FakeApi> {
  const view = renderApp(<PortfolioSwitcher />, {
    api: {
      listSessions: async () => saved,
      loadSession: async (id) => saved.find((s) => s.id === id) ?? null,
      attachAnalysisJob: async () => ({ job: null, outcomes: [] }),
      deleteSession: async (id) => {
        saved = saved.filter((s) => s.id !== id);
        return { ok: true };
      },
      ...api,
    },
  });
  fireEvent.click(trigger());
  await settle();
  return view.api;
}

async function rowAction(name: string, action: string): Promise<void> {
  openMenu(screen.getByRole("button", { name: `Aktionen für ${name}` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
  await settle();
}

async function pick(name: string | RegExp): Promise<void> {
  fireEvent.click(screen.getByRole("option", { name }));
  await settle();
}

describe("the list of saved portfolios", () => {
  it("marks the open one and lists saved states apart", async () => {
    await openList();
    const open = screen.getByRole("option", { name: /Hagel Nord/ });
    expect(open.getAttribute("aria-current")).toBe("true");
    expect(open.textContent).toContain("Jetzt geöffnet");
    const states = screen.getByRole("group", {
      name: "Gespeicherte Stände (Vergleichspunkte)",
    });
    expect(states.textContent).toContain("Hagel Süd im März");
    expect(states.textContent).not.toContain("Hagel Nord");
  });

  it("says when nothing is saved", async () => {
    saved = [];
    await openList();
    expect(
      screen.getByText("Noch keine gespeicherten Portfolios."),
    ).toBeTruthy();
  });

  it("stays usable when the list cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await openList({
      listSessions: () => Promise.reject(new Error("database locked")),
    });
    expect(
      screen.getByText("Noch keine gespeicherten Portfolios."),
    ).toBeTruthy();
    expect(
      screen.getByRole("option", { name: "Neues Portfolio" }),
    ).toBeTruthy();
  });

  it("names an unnamed portfolio in the user's language, with the page below", () => {
    useAppStore.setState(useAppStore.getInitialState(), true);
    useAppStore.setState({ sessionSnapshotOf: "sued" });
    renderApp(<PortfolioSwitcher descriptionKey="nav.dashboard" />);
    expect(trigger().textContent).toBe("Neues PortfolioStandDashboard");
  });
});

describe("switching", () => {
  it("opens another portfolio and closes the list", async () => {
    await openList();
    await pick(/^Hagel Süd(?! im)/);
    const state = useAppStore.getState();
    expect(state.sessionId).toBe("sued");
    expect(state.dealerships.map((d) => d.id)).toEqual(["s1", "s2"]);
    expect(screen.queryByRole("option")).toBeNull();
    expect(trigger().textContent).toContain("Hagel Süd");
  });

  it("only closes the list for the one that is open already", async () => {
    const api = await openList();
    await pick(/Hagel Nord/);
    expect(api.loadSession).not.toHaveBeenCalled();
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("keeps the open one and says why when loading fails", async () => {
    await openList({
      loadSession: () => Promise.reject(new Error("file damaged")),
    });
    await pick(/^Hagel Süd(?! im)/);
    await expectToast("Portfolio konnte nicht gewechselt werden");
    await expectToast("file damaged");
    expect(useAppStore.getState().sessionId).toBe("nord");
  });

  it("starts an empty portfolio after saving the open one", async () => {
    const api = await openList();
    await pick("Neues Portfolio");
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: "nord", name: "Hagel Nord" }),
    );
    expect(useAppStore.getState().dealerships).toEqual([]);
    expect(useAppStore.getState().sessionId).toBeNull();
    expect(trigger().textContent).toBe("Neues Portfolio");
  });
});

describe("renaming", () => {
  it("renames the open portfolio", async () => {
    const api = await openList();
    await rowAction("Hagel Nord", "Umbenennen");
    const field = screen.getByLabelText("Name des Portfolios");
    expect(field).toHaveProperty("value", "Hagel Nord");
    type(field, "");
    expect(screen.getByText("Einen Namen eingeben.")).toBeTruthy();
    fireEvent.submit(field);
    expect(api.saveSession).not.toHaveBeenCalled();

    type(field, " Nordregion ");
    fireEvent.submit(field);
    await settle();
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: "nord", name: "Nordregion" }),
    );
    await expectToast("Umbenannt in „Nordregion“");
    expect(trigger().textContent).toContain("Nordregion");
  });

  it("renames another one without opening it", async () => {
    const api = await openList();
    await rowAction("Hagel Süd", "Umbenennen");
    type(screen.getByLabelText("Name des Portfolios"), "Südregion");
    click("button", "Umbenennen");
    await settle();
    expect(api.saveSession).toHaveBeenCalledWith({
      ...SUED,
      name: "Südregion",
    });
    expect(useAppStore.getState().sessionId).toBe("nord");
  });

  it("says when the new name could not be saved", async () => {
    await openList({
      saveSession: () => Promise.reject(new Error("disk full")),
    });
    await rowAction("Hagel Süd", "Umbenennen");
    type(screen.getByLabelText("Name des Portfolios"), "Südregion");
    click("button", "Umbenennen");
    await settle();
    await expectToast("Portfolio konnte nicht umbenannt werden");
    await expectToast("disk full");
  });

  it("changes nothing when it is cancelled", async () => {
    const api = await openList();
    await rowAction("Hagel Süd", "Umbenennen");
    click("button", "Abbrechen");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.saveSession).not.toHaveBeenCalled();
  });
});

describe("deleting", () => {
  it("says how many locations go with it, and deletes only on confirmation", async () => {
    const api = await openList();
    await rowAction("Hagel Süd", "Löschen");
    expect(screen.getByRole("dialog").textContent).toContain(
      "„Hagel Süd“ wird mit seinen 2 Standorten gelöscht.",
    );
    click("button", "Abbrechen");
    await settle();
    expect(api.deleteSession).not.toHaveBeenCalled();

    fireEvent.click(trigger());
    await settle();
    await rowAction("Hagel Süd", "Löschen");
    click("button", "Löschen");
    await settle();
    expect(api.deleteSession).toHaveBeenCalledWith("sued");
    await expectToast("„Hagel Süd“ gelöscht");
    expect(useAppStore.getState().sessionId).toBe("nord");
  });

  it("still asks when the locations cannot be counted", async () => {
    await openList({
      loadSession: () => Promise.reject(new Error("file damaged")),
    });
    await rowAction("Hagel Süd", "Löschen");
    expect(screen.getByRole("dialog").textContent).toContain(
      "„Hagel Süd“ wird mit allen Standorten gelöscht.",
    );
  });

  it("opens the next portfolio after the open one was deleted", async () => {
    await openList();
    await rowAction("Hagel Nord", "Löschen");
    expect(screen.getByRole("dialog").textContent).toContain(
      "„Hagel Nord“ wird mit seinem 1 Standort gelöscht.",
    );
    click("button", "Löschen");
    await settle();
    await expectToast("„Hagel Nord“ gelöscht – jetzt ist „Hagel Süd“ geöffnet");
    expect(useAppStore.getState().sessionId).toBe("sued");
  });

  it("says when deleting failed", async () => {
    await openList({
      deleteSession: () => Promise.reject(new Error("database locked")),
    });
    await rowAction("Hagel Süd", "Löschen");
    click("button", "Löschen");
    await settle();
    await expectToast("Portfolio konnte nicht gelöscht werden");
    await expectToast("database locked");
  });
});

describe("a portfolio file", () => {
  const FILE = session("datei", "Hagel West", [
    site("w1", "Autohaus Westtor", { lat: 51.2, lon: 6.8 }),
    analyzedSite("n1", "Autohaus Nordlicht", 0, {
      detection: {
        vehicleCount: 80,
        manualVehicleCount: 95,
        manualVehiclePoints: [{ lat: 50.1001, lon: 8.6001 }],
        confidence: 0.9,
        model: "test-model",
      },
    }),
  ]);
  const importItem = "Gespeichertes Portfolio öffnen (.drm)…";

  it("is offered with what it holds, and can be merged", async () => {
    await openList({
      importPortfolioFile: async () => FILE,
      scoreSites: async () => ({ results: [] }),
    });
    await pick(importItem);
    expect(
      screen.getByText(
        "„Hagel West“: 2 Standorte, davon 1 mit manuell bearbeiteter Grenze oder Fahrzeugzahl.",
      ),
    ).toBeTruthy();
    click("button", "In dieses Portfolio zusammenführen");
    await settle();
    await expectToast(
      "Zusammengeführt – Standorte hinzugefügt: 1, Grenzen übernommen: 1",
    );
    const state = useAppStore.getState();
    expect(state.sessionId).toBe("nord");
    expect(state.dealerships.map((d) => d.id)).toEqual(["n1", "w1"]);
    expect(state.dealerships[0].detection?.manualVehicleCount).toBe(95);
  });

  it("names locations that were edited on both sides", async () => {
    useAppStore.setState({
      dealerships: [
        analyzedSite("n1", "Autohaus Nordlicht", 0, {
          detection: {
            vehicleCount: 80,
            manualVehicleCount: 60,
            confidence: 0.9,
            model: "test-model",
          },
        }),
      ],
    });
    await openList({
      importPortfolioFile: async () => FILE,
      scoreSites: async () => ({ results: [] }),
    });
    await pick(importItem);
    click("button", "In dieses Portfolio zusammenführen");
    await settle();
    await expectToast("1 Standort wurde auf beiden Seiten bearbeitet");
    await expectToast("Autohaus Nordlicht");
    expect(
      useAppStore.getState().dealerships[0].detection?.manualVehicleCount,
    ).toBe(60);
  });

  it("opens as a portfolio of its own", async () => {
    const api = await openList({ importPortfolioFile: async () => FILE });
    await pick(importItem);
    click("button", "Als neues Portfolio öffnen");
    await settle();
    const state = useAppStore.getState();
    expect(state.sessionName).toBe("Hagel West");
    expect(state.dealerships).toHaveLength(2);
    expect(api.saveSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: "Hagel West" }),
    );
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("is not offered for merging into an empty portfolio, and can be dropped", async () => {
    useAppStore.setState(useAppStore.getInitialState(), true);
    await openList({ importPortfolioFile: async () => FILE });
    await pick(importItem);
    expect(
      screen.queryByRole("button", {
        name: "In dieses Portfolio zusammenführen",
      }),
    ).toBeNull();
    click("button", "Abbrechen");
    expect(
      screen.queryByRole("button", { name: "Als neues Portfolio öffnen" }),
    ).toBeNull();
    expect(useAppStore.getState().dealerships).toEqual([]);
  });

  it.each([
    [PORTFOLIO_FILE_INVALID, "Die Datei ist keine lesbare Portfolio-Datei"],
    [PORTFOLIO_FILE_TOO_LARGE, "Die Datei ist zu groß für ein Portfolio."],
    ["access denied", "access denied"],
  ])("explains a file that cannot be read (%s)", async (reason, text) => {
    await openList({
      importPortfolioFile: () => Promise.reject(new Error(reason)),
    });
    await pick(importItem);
    await expectToast("Die Portfolio-Datei konnte nicht gelesen werden");
    await expectToast(text);
  });

  it.each([
    [
      "In dieses Portfolio zusammenführen",
      "Das Portfolio konnte nicht zusammengeführt werden",
    ],
    [
      "Als neues Portfolio öffnen",
      "Die Portfolio-Datei konnte nicht geöffnet werden",
    ],
  ])("says when it could not be saved (%s)", async (button, text) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await openList({
      importPortfolioFile: async () => FILE,
      scoreSites: async () => ({ results: [] }),
      saveSession: () => Promise.reject(new Error("disk full")),
    });
    await pick(importItem);
    click("button", button);
    await settle();
    await expectToast(text);
    await expectToast("disk full");
  });
});
