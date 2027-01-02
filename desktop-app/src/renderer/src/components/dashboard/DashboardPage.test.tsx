// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultDashboardSurface } from "@shared/a2ui";
import type { AnalyzedDealership, Dashboard } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  currentPath,
  makeBoundary,
  makeRisk,
  makeSite,
  NOW,
  openMenu,
  outline,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { DashboardPage } from "./DashboardPage";
import { usePausedReview } from "./reviewRunStore";

const LAYOUT_KEY = "dealership-risk-dashboard-tiles-v3";
const WITH_AI = {
  getSettings: async () =>
    ({ llm: { provider: "local", model: "test-model" } }) as never,
};
const WITHOUT_AI = { getSettings: async () => ({}) as never };

const reviewed = (
  id: string,
  lat: number,
  eal: number,
  reviewRequired = true,
): AnalyzedDealership =>
  makeSite(id, {
    lat,
    boundary: makeBoundary({ reviewRequired, polygon: outline(13, lat) }),
    risk: makeRisk(eal),
  });
/** Two open boundaries (the second weighs more) and a finished site. */
const SITES = [
  reviewed("a", 50, 1_000),
  reviewed("b", 51, 5_000),
  reviewed("c", 52, 9_000, false),
];
const dashboard = (
  name = "Mein Blick",
  prompt = "Zeige alle Standorte",
): Dashboard => ({
  id: "d1",
  name,
  createdAt: NOW,
  updatedAt: NOW,
  prompt,
  surface: defaultDashboardSurface({
    title: name,
    count: "Anzahl",
    eal: "Verlust",
    exposure: "Werte",
    vehicles: "Autos",
    byZone: "Nach Zone",
    topEal: "Größte",
    table: "Liste",
  }),
});
const stored = (saved: Dashboard): Partial<Window["api"]> => ({
  listDashboards: async () => [
    { id: saved.id, name: saved.name, updatedAt: saved.updatedAt },
  ],
  loadDashboard: async () => saved,
});

async function open(
  api: Partial<Window["api"]> = {},
  sites = SITES,
): Promise<ReturnType<typeof renderDashboard>["api"]> {
  useAppStore.setState({ sessionId: "s1", dealerships: sites });
  const view = renderDashboard(<DashboardPage />, {
    ...WITHOUT_AI,
    listDashboards: async () => [],
    listConversations: async () => [],
    onHailModelProgress: () => () => undefined,
    stockSeries: async () =>
      ({ scenes: [], discoveredAt: null, job: null }) as never,
    ...api,
  });
  await settle();
  return view.api;
}
/** Limits the page to these tiles, as a saved layout does. */
const layout = (...ids: string[]): void =>
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(ids));
/** The tiles on the page, in order. */
const tiles = (): (string | null)[] =>
  [...document.querySelectorAll("section[draggable]")].map((tile) =>
    tile.getAttribute("aria-label"),
  );
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};

beforeEach(() => {
  usePausedReview.getState().clear();
  useMapStore.setState({ chatPanelOpen: false });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("what the page shows", () => {
  it("offers the import while there is no portfolio", async () => {
    const api = await open({ parseCsv: async () => undefined as never }, []);
    expect(screen.getByText("Noch keine Analyse")).toBeTruthy();
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const picker = vi.spyOn(input, "click");
    await press("Portfolio importieren");
    expect(picker).toHaveBeenCalledTimes(1);
    fireEvent.change(input, {
      target: { files: [new File(["x"], "liste.docx")] },
    });
    await settle();
    expect(api.parseCsv).not.toHaveBeenCalled();
    expect(
      screen.getByText("Dieser Dateityp lässt sich nicht importieren"),
    ).toBeTruthy();
  });

  it("counts the analysed sites", async () => {
    layout("summary");
    await open({}, [...SITES, makeSite("neu", { risk: undefined, lat: 48 })]);
    expect(pageText()).toContain("3 von 4 analysiert · 1 ausstehend");
  });

  it("says that no site passes the filters, once", async () => {
    await open({}, SITES);
    act(() => useAppStore.getState().setFilters({ group: "Leer" }));
    expect(pageText()).toContain("0 von 3 Standorten (gefiltert)");
    expect(screen.getByText("Kein Standort passt zu den Filtern")).toBeTruthy();
    expect(tiles()).toEqual([]);
    await press("Filter zurücksetzen");
    expect(pageText()).toContain("3 Standorte analysiert");
    expect(tiles().length).toBeGreaterThan(5);
  });
});

describe("the tiles", () => {
  it("are moved with buttons and removed, and the layout is kept", async () => {
    layout("summary", "zones", "insights");
    await open();
    expect(tiles()).toEqual([
      "Portfolio-KPIs",
      "Hagelzonen-Verteilung",
      "Prüfhinweise",
    ]);
    expect(
      screen.getByRole("button", {
        name: "Kachel nach vorne verschieben: Portfolio-KPIs",
      }),
    ).toHaveProperty("disabled", true);
    await press("Kachel nach vorne verschieben: Prüfhinweise");
    await press("Kachel nach hinten verschieben: Portfolio-KPIs");
    expect(tiles()).toEqual([
      "Prüfhinweise",
      "Portfolio-KPIs",
      "Hagelzonen-Verteilung",
    ]);
    await press("Kachel entfernen: Portfolio-KPIs");
    expect(tiles()).toEqual(["Prüfhinweise", "Hagelzonen-Verteilung"]);
    expect(localStorage.getItem(LAYOUT_KEY)).toMatch(/insights.*zones/);
  });

  it("are dragged onto another tile's place", async () => {
    layout("summary", "zones", "insights");
    await open();
    const tile = (name: string): Element =>
      document.querySelector(`section[aria-label="${name}"]`)!;
    fireEvent.dragStart(tile("Prüfhinweise"));
    fireEvent.dragOver(tile("Portfolio-KPIs"));
    fireEvent.drop(tile("Portfolio-KPIs"));
    expect(tiles()[0]).toBe("Prüfhinweise");
    // Dropped on itself, or let go beside the tiles: nothing moves.
    const before = tiles();
    fireEvent.dragStart(tile("Prüfhinweise"));
    fireEvent.drop(tile("Prüfhinweise"));
    fireEvent.dragEnd(tile("Prüfhinweise"));
    fireEvent.drop(tile("Hagelzonen-Verteilung"));
    expect(tiles()).toEqual(before);
  });

  it("come back after the last one was removed", async () => {
    layout("summary");
    await open();
    await press("Kachel entfernen: Portfolio-KPIs");
    expect(screen.getByText("Keine Dashboard-Kacheln ausgewählt")).toBeTruthy();
    await press("Layout zurücksetzen");
    expect(tiles()[0]).toBe("Portfolio-KPIs");
    expect(tiles()).toContain("Standorttabelle");
  });

  it("leave out the accumulations when there are none", async () => {
    await open();
    expect(tiles()).not.toContain("Größte Kumulationen");
    const near = { ...SITES[1], id: "nah", lat: 51.01 };
    act(() =>
      useAppStore.setState({
        dealerships: [
          ...SITES,
          { ...near, boundary: makeBoundary({ polygon: outline(13, 51.01) }) },
        ],
      }),
    );
    expect(tiles()).toContain("Größte Kumulationen");
  });

  it("follow commands in the assistant", async () => {
    layout("summary");
    useMapStore.setState({ chatPanelOpen: true });
    await open();
    const say = async (text: string): Promise<void> => {
      const composer = screen.getByRole("textbox", { name: /Frag|Nachricht/ });
      fireEvent.change(composer, { target: { value: text } });
      fireEvent.keyDown(composer, { key: "Enter" });
      await settle();
    };
    await say("Standorttabelle anzeigen");
    expect(tiles()).toEqual(["Portfolio-KPIs", "Standorttabelle"]);
    expect(screen.getByText("Hinzugefügt: Standorttabelle")).toBeTruthy();
    await say("Standorttabelle anzeigen");
    expect(screen.getByText("Schon sichtbar: Standorttabelle")).toBeTruthy();
    await say("Standorttabelle ausblenden");
    expect(tiles()).toEqual(["Portfolio-KPIs"]);
    expect(screen.getByText("Entfernt: Standorttabelle")).toBeTruthy();
    await say("Standorttabelle ausblenden");
    expect(
      screen.getByText("Schon ausgeblendet: Standorttabelle"),
    ).toBeTruthy();
    await say("Dashboard zurücksetzen");
    expect(screen.getByText("Dashboard-Layout zurückgesetzt.")).toBeTruthy();
    expect(tiles()).toContain("Hagelzonen-Verteilung");
  });
});

describe("the review run", () => {
  const position = (): string | undefined =>
    /Standort \d von \d · \d erledigt/.exec(pageText())?.[0];
  const openName = (): string | null =>
    within(screen.getByRole("dialog")).getAllByRole("heading")[0].textContent;

  it("starts with the site that weighs most and ends with the last", async () => {
    await open();
    await press("Prüfen (2)");
    expect(openName()).toContain("Autohaus B");
    expect(position()).toBe("Standort 1 von 2 · 0 erledigt");
    await press(/^Grenze bestätigen · weiter/);
    expect(openName()).toContain("Autohaus A");
    expect(position()).toBe("Standort 2 von 2 · 1 erledigt");
    await press(/^Grenze bestätigen · weiter/);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Alle Prüfpunkte erledigt")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Prüfen (0)" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("takes the order of the AI, which sees no names", async () => {
    const api = await open({
      ...WITH_AI,
      proposeReviewOrder: async () => ({
        order: ["a", "invented"],
        notes: { a: "Hier ist die Grenze am unsichersten." },
      }),
    });
    await press("KI-Reihenfolge");
    const [request] = api.proposeReviewOrder.mock.calls[0] as Parameters<
      Window["api"]["proposeReviewOrder"]
    >;
    expect(request.items.map((item) => item.id)).toEqual(["b", "a"]);
    expect(JSON.stringify(request)).not.toContain("Autohaus");
    expect(openName()).toContain("Autohaus A");
    expect(pageText()).toContain("Hier ist die Grenze am unsichersten.");
    expect(position()).toBe("Standort 1 von 2 · 0 erledigt");
  });

  it("keeps the fixed order when the AI fails", async () => {
    await open({
      ...WITH_AI,
      proposeReviewOrder: async () => {
        throw new Error("no answer");
      },
    });
    await press("KI-Reihenfolge");
    expect(screen.getByText("KI-Reihenfolge nicht verfügbar")).toBeTruthy();
    expect(openName()).toContain("Autohaus B");
  });

  it("pauses for a boundary on the map and goes on afterwards", async () => {
    await open();
    await press("Prüfen (2)");
    await press("Grenze korrigieren");
    expect(currentPath()).toBe("/");
    expect(usePausedReview.getState().resumeId).toBe("b");
  });

  it("resumes the paused run once", async () => {
    usePausedReview.getState().pause(["b", "a"], "a");
    await open();
    expect(openName()).toContain("Autohaus A");
    expect(position()).toBe("Standort 2 von 2 · 0 erledigt");
    expect(usePausedReview.getState().ids).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(useAppStore.getState().selectedId).toBeNull();
  });
});

describe("a new dashboard", () => {
  it("is the app's template without an AI, and only once", async () => {
    let saved: Dashboard[] = [];
    const api = await open({
      listDashboards: async () =>
        saved.map(({ id, name, updatedAt }) => ({ id, name, updatedAt })),
      loadDashboard: async (id) => saved.find((d) => d.id === id) ?? null,
      saveDashboard: async (next) => {
        saved = [...saved, next];
        return { ok: true };
      },
    });
    await press("Neues Dashboard");
    expect(
      screen.getByText("Vorlage „Portfolio-Überblick“ angelegt"),
    ).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "Portfolio-Überblick" }),
    ).toBeTruthy();
    expect(pageText()).toContain("Standardvorlage der App");
    await press("Neues Dashboard");
    expect(api.saveDashboard).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(
        "Vorlage „Portfolio-Überblick“ ist schon vorhanden und jetzt geöffnet",
      ),
    ).toBeTruthy();
  });

  it("says when it could not be saved", async () => {
    await open({
      saveDashboard: async () => {
        throw new Error("disk full");
      },
    });
    await press("Neues Dashboard");
    expect(pageText()).toContain("disk full");
    expect(tiles()).toContain("Portfolio-KPIs");
  });

  it("is started in the assistant with an AI", async () => {
    await open(WITH_AI);
    await press("Neues Dashboard");
    expect(useMapStore.getState().chatPanelOpen).toBe(true);
    expect(screen.getByDisplayValue(/^Baue mir ein Dashboard zu/)).toBeTruthy();
  });
});

describe("a saved dashboard", () => {
  const menu = async (item: string): Promise<void> => {
    openMenu(screen.getByRole("button", { name: "Optionen für „Mein Blick“" }));
    fireEvent.click(screen.getByRole("menuitem", { name: item }));
    await settle();
  };
  async function openSaved(
    api: Partial<Window["api"]> = {},
    saved = dashboard(),
  ): Promise<ReturnType<typeof renderDashboard>["api"]> {
    localStorage.setItem("drm-ai-dashboard-active", saved.id);
    return open({ ...stored(saved), ...api });
  }

  it("is the one shown last time, and the tabs switch", async () => {
    await openSaved();
    expect(screen.getByRole("region", { name: "Mein Blick" })).toBeTruthy();
    expect(pageText()).toContain("Erstellt aus: „Zeige alle Standorte“");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Übersicht" }));
    await settle();
    expect(tiles()).toContain("Portfolio-KPIs");
    expect(localStorage.getItem("drm-ai-dashboard-active")).toBeNull();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mein Blick" }));
    await settle();
    expect(screen.getByRole("region", { name: "Mein Blick" })).toBeTruthy();
  });

  it("is renamed, but not to a figure", async () => {
    const api = await openSaved();
    await menu("Umbenennen");
    const field = screen.getByRole("textbox", { name: "Umbenennen" });
    fireEvent.change(field, { target: { value: "Verlust 5.000 €" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await settle();
    expect(
      screen.getByText(
        "Der Name darf keine Beträge oder Prozentwerte enthalten",
      ),
    ).toBeTruthy();
    expect(api.saveDashboard).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: " Lage " } });
    await press("Speichern");
    expect(api.saveDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ id: "d1", name: "Lage" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("region", { name: "Lage" })).toBeTruthy();
  });

  it("is deleted after a second yes", async () => {
    const api = await openSaved();
    await menu("Löschen");
    expect(pageText()).toContain("„Mein Blick“ wird gelöscht.");
    await press("Abbrechen");
    expect(api.deleteDashboard).not.toHaveBeenCalled();
    await menu("Löschen");
    await press("Löschen");
    expect(api.deleteDashboard).toHaveBeenCalledWith("d1");
    expect(tiles()).toContain("Portfolio-KPIs");
  });

  it("is changed in the chat, which needs an AI", async () => {
    await openSaved();
    await menu("Im Chat ändern");
    expect(
      screen.getByText("KI-Dashboards brauchen einen KI-Anbieter"),
    ).toBeTruthy();
    expect(useMapStore.getState().chatPanelOpen).toBe(false);
    await press("KI einrichten");
    expect(currentPath()).toBe("/settings");
  });

  it("keeps a new order, and takes it back when saving fails", async () => {
    const api = await openSaved();
    // The row of figures is the first part, the row of charts the second.
    const chartsFirst = (): boolean =>
      pageText().indexOf("Nach Zone") < pageText().indexOf("Anzahl");
    const move = async (way: string): Promise<void> => {
      fireEvent.click(
        screen
          .getAllByRole("button", { name: `Element ${way} verschieben` })
          .find((button) => !(button as HTMLButtonElement).disabled)!,
      );
      await settle();
    };
    expect(chartsFirst()).toBe(false);
    await move("nach hinten");
    expect(chartsFirst()).toBe(true);
    expect(api.saveDashboard).toHaveBeenCalledTimes(1);
    api.saveDashboard.mockRejectedValue(new Error("disk full"));
    await move("nach hinten");
    expect(
      screen.getByText("Die neue Anordnung konnte nicht gespeichert werden"),
    ).toBeTruthy();
    expect(chartsFirst()).toBe(true);
  });

  it("opens a site from its table", async () => {
    await openSaved();
    const row = screen
      .getAllByRole("row")
      .find((r) => r.textContent.includes("Autohaus C"))!;
    fireEvent.click(row);
    await settle();
    expect(
      within(screen.getByRole("dialog")).getAllByRole("heading")[0].textContent,
    ).toContain("Autohaus C");
    expect(useAppStore.getState().selectedId).toBe("c");
  });
});
