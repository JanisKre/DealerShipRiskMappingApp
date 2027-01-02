// @vitest-environment jsdom
import { useState, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaceSuggestion } from "@shared/ipc-schema";
import type { AnalyzedDealership } from "@shared/types";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useDealerDirectoryStore } from "@renderer/store/dealerDirectoryStore";
import { useMapStore } from "@renderer/store/mapStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";
import {
  CENTER,
  makeBoundary,
  makeDetection,
  makeRisk,
  makeSite,
  openMenu,
  pass,
  plain,
  settle,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { LocationsPanel } from "./LocationsPanel";

const onOpenDetails = vi.fn();

/** The panel on the store, as the workspace mounts it. */
function Panel({
  analyzingIds = [],
  onUploadFile,
  variant,
}: {
  analyzingIds?: string[];
  onUploadFile?: (file: File) => void;
  variant?: "float" | "dock";
}): ReactNode {
  const dealerships = useAppStore((s) => s.dealerships);
  const [selectedId, select] = useState<string | null>(null);
  return (
    <LocationsPanel
      dealerships={dealerships}
      selectedId={selectedId}
      analyzingIds={analyzingIds}
      onSelect={select}
      onOpenDetails={onOpenDetails}
      onUploadFile={onUploadFile}
      variant={variant}
    />
  );
}

function show(
  dealerships: AnalyzedDealership[],
  props: Parameters<typeof Panel>[0] = {},
  api?: Partial<Window["api"]>,
): ReturnType<typeof renderWithProviders> {
  useAppStore.setState({ dealerships });
  return renderWithProviders(
    <MemoryRouter>
      <Panel {...props} />
    </MemoryRouter>,
    { api },
  );
}

/** Twelve locations: enough for the search and sort tools. */
const many = Array.from({ length: 12 }, (_, i) =>
  makeSite(`s${i}`, {
    name: `Autohaus ${String.fromCharCode(65 + i)}`,
    lat: CENTER.lat + i * 0.5,
    risk: makeRisk({ eal: 1000 * (12 - i) }),
    hailZone: i === 4 ? 6 : 2,
  }),
);

const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const rows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>("[data-row-id]"),
];
const names = (): string[] =>
  rows().map((r) => r.querySelector(".font-medium")?.textContent ?? "");
const text = (): string => plain(document.body.textContent);
const rowOf = (id: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-row-id="${id}"]`)!;

async function startSelecting(): Promise<void> {
  openMenu(button("Weitere Aktionen"));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Standorte auswählen" }),
  );
}

/** The real dialogs and menus close with the answer; only the toast is read. */
const toast = (
  kind: "success" | "info" | "warning" | "error" | "failed" | "exported",
): ReturnType<typeof vi.fn> => vi.spyOn(notify, kind);

beforeEach(() => {
  onOpenDetails.mockReset();
  useWorkDialogStore.setState(useWorkDialogStore.getInitialState(), true);
  useDealerDirectoryStore.setState(
    useDealerDirectoryStore.getInitialState(),
    true,
  );
});

describe("the list", () => {
  it("shows the largest expected loss first and says what each row is worth", () => {
    show([
      makeSite("a", { risk: makeRisk({ eal: 500 }) }),
      makeSite("b", { risk: makeRisk({ eal: 9000 }) }),
      makeSite("c", { risk: undefined, hailZone: undefined }),
      makeSite("d", {
        detection: makeDetection({ vehicleCount: 0 }),
        risk: makeRisk({ eal: 0, exposureEur: 0 }),
      }),
    ]);
    expect(names().slice(0, 2)).toEqual(["Autohaus B", "Autohaus A"]);
    expect(plain(rowOf("b").textContent)).toContain("Hagel-EAL 9.000 €");
    expect(rowOf("c").textContent).toContain("Noch nicht analysiert");
    expect(plain(rowOf("d").textContent)).toContain("keine EAL · 0 Fahrzeuge");
    expect(useMapStore.getState().locationsOrder.slice(0, 2)).toEqual([
      "b",
      "a",
    ]);
  });

  it("selects a location and opens its details", () => {
    show([makeSite("a"), makeSite("b")]);
    fireEvent.click(within(rowOf("b")).getByText("Autohaus B"));
    expect(
      within(rowOf("b")).getByText("Autohaus B").closest("button"),
    ).toHaveProperty("ariaPressed", "true");
    fireEvent.click(button("Details zu Autohaus B"));
    expect(onOpenDetails).toHaveBeenCalledWith("b");
  });

  it("marks neighbours, the same group and mixed business for a selection", () => {
    show([
      makeSite("a", { group: "Gruppe Nord" }),
      makeSite("b", {
        group: "Gruppe Nord",
        insured: true,
        lat: CENTER.lat + 0.02,
      }),
      makeSite("c", {
        lat: CENTER.lat + 3,
        boundary: makeBoundary({ source: "synthetic" }),
      }),
    ]);
    fireEvent.click(within(rowOf("a")).getByText("Autohaus A"));
    expect(text()).toMatch(
      /Autohaus A: 1 versicherter Nachbar im \d+‑km‑Radius/,
    );
    expect(plain(rowOf("b").textContent)).toMatch(
      /Gruppe Nord.*Bestandsgeschäft.*gleiche Gruppe.*2,2 km · im Radius/,
    );
    expect(rowOf("c").textContent).not.toContain("im Radius");
    expect(rowOf("c").textContent).toContain("Geschätzte Grenze (Kreis)");

    fireEvent.click(within(rowOf("b")).getByText("Autohaus B"));
    expect(text()).toContain("Autohaus B: keine versicherten Nachbarn");
  });

  it("counts several neighbours", () => {
    show(["a", "b", "c"].map((id) => makeSite(id, { insured: true })));
    fireEvent.click(within(rowOf("a")).getByText("Autohaus A"));
    expect(text()).toContain("Autohaus A: 2 versicherte Nachbarn");
  });

  it("tells a running row from a waiting one", () => {
    useAppStore.setState({ analyzing: true });
    const open = { risk: undefined, hailZone: undefined };
    show([makeSite("a", open), makeSite("b", open)], { analyzingIds: ["a"] });
    expect(rowOf("a").textContent).toContain("Wird analysiert…");
    expect(rowOf("b").textContent).toContain("in der Warteschlange");
  });

  it("renders a long list in pages of a hundred", () => {
    show(
      Array.from({ length: 130 }, (_, i) =>
        makeSite(`n${i}`, { risk: makeRisk({ eal: 1000 - i }) }),
      ),
    );
    expect(rows()).toHaveLength(100);
    fireEvent.click(button("30 weitere anzeigen (noch 30)"));
    expect(rows()).toHaveLength(130);
  });

  it("folds from its header", () => {
    show([makeSite("a")], { variant: "dock" });
    fireEvent.click(button(/^Standorte/));
    expect(rows()).toHaveLength(0);
    fireEvent.click(button(/^Standorte/));
    expect(rows()).toHaveLength(1);
  });
});

describe("searching and sorting", () => {
  const search = (): HTMLElement =>
    screen.getByRole("searchbox", { name: "Name, Ort, Gruppe, Notiz…" });
  const type = (value: string): void => {
    fireEvent.change(search(), { target: { value } });
  };
  const sortBy = (name: string | RegExp): void => {
    openMenu(screen.getByRole("combobox", { name: "Sortierung" }));
    fireEvent.keyDown(screen.getByRole("option", { name }), { key: "Enter" });
  };

  it("comes with ten locations only", () => {
    show(many.slice(0, 9));
    expect(screen.queryByRole("searchbox")).toBeNull();
    act(() => useAppStore.setState({ dealerships: many }));
    expect(search()).toBeTruthy();
  });

  it("finds a location, selects it with Enter and clears with Escape", () => {
    show(many);
    type("autohaus k");
    expect(names()).toEqual(["Autohaus K"]);
    expect(button(/^Standorte/).textContent).toContain("1 von 12");
    fireEvent.keyDown(search(), { key: "Enter" });
    fireEvent.keyDown(search(), { key: "Escape" });
    expect(rows()).toHaveLength(12);
    expect(rowOf("s10").querySelector("button")).toHaveProperty(
      "ariaPressed",
      "true",
    );
  });

  it("says where a row matched when it was not the name", () => {
    show([
      ...many,
      makeSite("x", { name: "Firma X", address: "Rosenallee 3, Teststadt" }),
      makeSite("y", { name: "Firma Y", notes: "Hof mit Rosenbeet" }),
      makeSite("z", { name: "Firma Z", group: "Rosengruppe" }),
    ]);
    type("rosen");
    expect(rows()).toHaveLength(3);
    expect(rowOf("x").textContent).toContain("Rosenallee 3, Teststadt");
    expect(rowOf("y").textContent).toContain("Notiz: Hof mit Rosenbeet");
    expect(rowOf("z").textContent).toContain("Gruppe: Rosengruppe");
  });

  it("sorts by name, hail zone and distance to the selection", () => {
    show([...many].reverse());
    sortBy("Sortiert nach Name");
    expect(names().slice(0, 3)).toEqual([
      "Autohaus A",
      "Autohaus B",
      "Autohaus C",
    ]);
    sortBy("Sortiert nach Hagelzone");
    expect(names()[0]).toBe("Autohaus E");
    fireEvent.click(within(rowOf("s6")).getByText("Autohaus G"));
    sortBy("Nähe zu Autohaus G");
    expect(names()[0]).toBe("Autohaus G");
    expect(names().slice(1, 3).sort()).toEqual(["Autohaus F", "Autohaus H"]);
    expect(names().at(-1)).toBe("Autohaus A");
  });

  it("keeps the order while a batch runs", () => {
    show(many);
    act(() => useAppStore.setState({ analyzing: true }));
    act(() =>
      useAppStore.setState({
        dealerships: many.map((d) =>
          d.id === "s11" ? { ...d, risk: makeRisk({ eal: 99_000 }) } : d,
        ),
      }),
    );
    expect(text()).toContain("Analyse läuft – Sortierung pausiert");
    expect(names().at(-1)).toBe("Autohaus L");
    act(() => useAppStore.setState({ analyzing: false }));
    expect(names()[0]).toBe("Autohaus L");
  });

  it("says which matches a filter hides and offers to lift it", () => {
    show(many.map((d, i) => ({ ...d, insured: i < 6 })));
    act(() => useAppStore.getState().setFilters({ business: "existing" }));
    type("autohaus k");
    expect(text()).toContain("Keine Standorte für diese Suche oder Filter.");
    expect(text()).toContain("Durch Filter ausgeblendet: 1");
    fireEvent.click(
      screen.getAllByRole("button", { name: "Filter zurücksetzen" })[0],
    );
    expect(names()).toEqual(["Autohaus K"]);
  });

  it("opens the portfolio filters", () => {
    show(many);
    const filters = button("Filter");
    expect(filters.getAttribute("aria-expanded")).toBe("false");
    const before = screen.getAllByRole("combobox").length;
    fireEvent.click(filters);
    expect(filters.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("combobox").length).toBeGreaterThan(before);
  });
});

describe("working on several locations", () => {
  const sites = [makeSite("a"), makeSite("b"), makeSite("c")];
  const check = (name: string): void => {
    fireEvent.click(
      screen.getByRole("checkbox", { name: `${name} auswählen` }),
    );
  };
  const stored = (id: string): AnalyzedDealership =>
    useAppStore.getState().dealerships.find((d) => d.id === id)!;

  it("selects single rows, all rows and none", async () => {
    show(sites);
    await startSelecting();
    expect(text()).toContain("0 ausgewählt");
    expect(button("Ausgewählte Standorte löschen")).toHaveProperty(
      "disabled",
      true,
    );
    check("Autohaus A");
    // In this mode a click on the row checks it instead of selecting it.
    fireEvent.click(within(rowOf("b")).getByText("Autohaus B"));
    expect(text()).toContain("2 ausgewählt");
    expect(
      screen
        .getByRole("checkbox", { name: "Alle auswählen" })
        .getAttribute("aria-checked"),
    ).toBe("mixed");
    check("Autohaus A");
    expect(text()).toContain("1 ausgewählt");
    fireEvent.click(screen.getByRole("checkbox", { name: "Alle auswählen" }));
    expect(text()).toContain("3 ausgewählt");
    fireEvent.click(screen.getByRole("checkbox", { name: "Auswahl aufheben" }));
    expect(text()).toContain("0 ausgewählt");
  });

  it("is left with Escape or its button", async () => {
    show(sites);
    await startSelecting();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    await startSelecting();
    fireEvent.keyDown(rowOf("a").querySelector("button")!, { key: "Escape" });
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    await startSelecting();
    fireEvent.click(button("Auswahl beenden"));
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("names what it deletes, and deletes only after the confirmation", async () => {
    const success = toast("success");
    show(sites);
    await startSelecting();
    check("Autohaus A");
    check("Autohaus C");
    fireEvent.click(button("Ausgewählte Standorte löschen"));
    let dialog = screen.getByRole("dialog");
    expect(
      within(dialog)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Autohaus A", "Autohaus C"]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
    expect(useAppStore.getState().dealerships).toHaveLength(3);

    fireEvent.click(button("Ausgewählte Standorte löschen"));
    dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Löschen" }));
    expect(useAppStore.getState().dealerships.map((d) => d.id)).toEqual(["b"]);
    expect(success).toHaveBeenCalledWith("2 Standorte gelöscht");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("lists five names and counts the rest", async () => {
    show("abcdefg".split("").map((id) => makeSite(id)));
    await startSelecting();
    fireEvent.click(screen.getByRole("checkbox", { name: "Alle auswählen" }));
    fireEvent.click(button("Ausgewählte Standorte löschen"));
    const items = within(screen.getByRole("dialog")).getAllByRole("listitem");
    expect(items).toHaveLength(6);
    expect(items[5].textContent).toBe("und 2 weitere");
  });

  it.each([
    ["Auswahl als Bestandsgeschäft markieren", true, "Bestandsgeschäft"],
    ["Auswahl als Neugeschäft markieren", false, "Neugeschäft"],
  ])("%s", async (item, insured, word) => {
    const success = toast("success");
    show(sites.map((d) => ({ ...d, insured: !insured })));
    await startSelecting();
    check("Autohaus B");
    openMenu(button("Geschäftsart"));
    fireEvent.click(await screen.findByRole("menuitem", { name: item }));
    expect(stored("b").insured).toBe(insured);
    expect(stored("a").insured).toBe(!insured);
    expect(success).toHaveBeenCalledWith(`1 Standort als ${word} markiert`);
  });

  const setStatus = async (status: string): Promise<HTMLElement> => {
    openMenu(button("Prüfstatus setzen"));
    fireEvent.click(await screen.findByRole("menuitem", { name: status }));
    return screen.getByRole("dialog");
  };

  it("sets one review status with its reason", async () => {
    const success = toast("success");
    show(sites);
    await startSelecting();
    check("Autohaus A");
    check("Autohaus B");
    const dialog = await setStatus("Mit Auflagen");
    expect(dialog.textContent).toContain(
      "Prüfstatus „Mit Auflagen“ für 2 Standorte setzen",
    );
    fireEvent.change(within(dialog).getByRole("textbox"), {
      target: { value: "Hagelnetz fehlt" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Status setzen" }),
    );
    await settle();
    expect(stored("a").review).toMatchObject({
      status: "conditions",
      reason: "Hagelnetz fehlt",
    });
    expect(stored("c").review).toBeUndefined();
    expect(success).toHaveBeenCalledWith(
      "Prüfstatus „Mit Auflagen“ für 2 Standorte gesetzt",
    );
  });

  it("changes nothing when the review status is cancelled", async () => {
    show(sites);
    await startSelecting();
    check("Autohaus A");
    const dialog = await setStatus("Ablehnen");
    fireEvent.click(within(dialog).getByRole("button", { name: "Abbrechen" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(stored("a").review).toBeUndefined();
  });

  it("says when a review status could not be saved", async () => {
    const failed = toast("failed");
    useAppStore.setState({
      setReviewDecision: async () => {
        throw new Error("disk full");
      },
    });
    show(sites);
    await startSelecting();
    check("Autohaus A");
    const dialog = await setStatus("Zeichnen");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Status setzen" }),
    );
    await settle();
    expect(failed.mock.calls[0][1]).toBe("Speichern fehlgeschlagen");
  });

  it("analyses the selection again, but not while a batch runs", async () => {
    const info = toast("info");
    const reanalyzeDealerships = vi.fn(async () => {});
    useAppStore.setState({ reanalyzeDealerships });
    show(sites);
    await startSelecting();
    check("Autohaus A");
    check("Autohaus C");
    act(() => useAppStore.setState({ analyzing: true }));
    expect(
      button("Neu analysieren – eine Analyse läuft gerade"),
    ).toHaveProperty("disabled", true);
    act(() => useAppStore.setState({ analyzing: false }));
    fireEvent.click(button("Neu analysieren"));
    expect(reanalyzeDealerships).toHaveBeenCalledWith(["a", "c"]);
    expect(info).toHaveBeenCalledWith("2 Standorte werden neu analysiert");
    expect(text()).toContain("0 ausgewählt");
  });

  it("exports one report per location, or all in one PDF", async () => {
    const exported = toast("exported");
    useAppStore.setState({ sessionId: "s1" });
    const { api } = show(
      sites,
      {},
      {
        getSettings: async () => ({ exportIncludeNotes: true }) as never,
        exportLocationReports: async () => ({ path: "berichte", count: 2 }),
      },
    );
    await startSelecting();
    check("Autohaus A");
    check("Autohaus B");
    fireEvent.click(button("Standortberichte exportieren"));
    await settle();
    const [request] = api.exportLocationReports.mock.calls[0];
    expect(request).toMatchObject({ includeNotes: true, sessionId: "s1" });
    expect(request.items).toHaveLength(2);
    expect(request).not.toHaveProperty("combined");
    expect(exported).toHaveBeenCalledWith(
      "workflow.bulk.reportsExported",
      "berichte",
    );
    fireEvent.click(button("Standortberichte als ein PDF exportieren"));
    await settle();
    expect(api.exportLocationReports.mock.calls[1][0].combined).toBe(true);
  });

  it("says when the reports failed, and nothing when the user cancels", async () => {
    const exported = toast("exported");
    const error = toast("error");
    let answer = async (): Promise<{ path: string | null; count: number }> => ({
      path: null,
      count: 0,
    });
    show(sites, {}, { exportLocationReports: (() => answer()) as never });
    await startSelecting();
    check("Autohaus A");
    fireEvent.click(button("Standortberichte exportieren"));
    await settle();
    expect(exported).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    answer = async () => {
      throw new Error("no space");
    };
    fireEvent.click(button("Standortberichte exportieren"));
    await settle();
    expect(error.mock.calls[0][0]).toBe("Bericht konnte nicht erstellt werden");
    expect(button("Standortberichte exportieren")).toHaveProperty(
      "disabled",
      false,
    );
  });
});

describe("imported rows that are not on the map", () => {
  const input = { id: "u1", name: "Autohaus Unklar", address: "Nebenweg 4" };
  const other = { id: "u2", name: "Autohaus Offen" };

  it("lists them with the reason and lets the user discard one", () => {
    useAppStore.setState({
      pendingAnalysis: [input, other],
      failedInputs: { u1: input },
      analysisErrors: { u1: "ADDRESS_NOT_FOUND" },
    });
    show([]);
    expect(text()).toContain("2 Zeilen noch nicht auf der Karte");
    const [first, second] = screen.getAllByTestId("unlocated-row");
    expect(first.textContent).toContain("Nebenweg 4");
    expect(first.textContent).toContain("Nicht übernommen:");
    expect(second.textContent).toContain("Noch nicht analysiert");
    expect(
      within(second).queryByRole("button", { name: "Zeile verwerfen" }),
    ).toBeNull();
    fireEvent.click(
      within(first).getByRole("button", { name: "Zeile verwerfen" }),
    );
    expect(text()).toContain("1 Zeile noch nicht auf der Karte");
    expect(text()).not.toContain("Autohaus Unklar");
  });

  it("shows the progress of a running import", () => {
    useAppStore.setState({ analyzing: true, pendingAnalysis: [input, other] });
    show([], { analyzingIds: ["u1"] });
    const [first, second] = screen.getAllByTestId("unlocated-row");
    expect(first.textContent).toContain("Wird verortet und analysiert…");
    expect(second.textContent).toContain("In der Warteschlange");
    expect(
      screen.queryByRole("button", { name: "Adressen klären" }),
    ).toBeNull();
  });

  it("leads to the address work and to correcting one address", () => {
    useAppStore.setState({ pendingAnalysis: [input] });
    show([]);
    fireEvent.click(button("Adressen klären"));
    expect(useWorkDialogStore.getState().open).toBe("addresses");
    fireEvent.click(button("Adresse korrigieren"));
    expect(screen.getByRole("dialog").textContent).toContain("Autohaus Unklar");
  });
});

describe("adding locations", () => {
  const places: PlaceSuggestion[] = [
    {
      label: "Autohaus Muster, Musterweg 1, 99999 Musterstadt",
      lat: 51.3,
      lon: 10.5,
      source: "osm",
      sources: ["osm", "overture"],
      portfolio: [
        { sessionName: "Bestand Nord", notesExcerpt: "Ruft zurück" },
        { sessionName: "Bestand Süd" },
      ] as PlaceSuggestion["portfolio"],
      approximate: true,
    },
  ];
  const answer = (
    suggestions: PlaceSuggestion[],
    more: { onlineUnavailable?: boolean; proxySignInMissing?: boolean } = {},
  ): Partial<Window["api"]> => ({
    placesAutocomplete: async () => ({
      suggestions,
      onlineUnavailable: false,
      proxySignInMissing: false,
      ...more,
    }),
  });
  const field = (): HTMLElement =>
    screen.getByPlaceholderText("Adresse hinzufügen…");
  const type = async (value: string): Promise<void> => {
    fireEvent.change(field(), { target: { value } });
    await pass(300);
  };
  const open = (): void => {
    fireEvent.click(
      screen.getAllByRole("button", { name: "Adresse hinzufügen" })[0],
    );
  };

  beforeEach(() => vi.useFakeTimers());

  it("offers the ways in when the portfolio is empty", async () => {
    const onUploadFile = vi.fn();
    show([], { onUploadFile });
    expect(text()).toContain("Noch keine Standorte");
    const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
    const picker = vi.spyOn(input, "click").mockImplementation(() => {});
    fireEvent.click(button("Datei importieren"));
    expect(picker).toHaveBeenCalledTimes(1);
    const file = new File(["name\nA"], "liste.csv");
    fireEvent.change(input, { target: { files: [file] } });
    await settle();
    expect(onUploadFile).toHaveBeenCalledWith(file);
    openMenu(button("Weitere Aktionen"));
    fireEvent.click(
      screen.getByRole("menuitem", {
        name: "Portfolio importieren (CSV / Excel)",
      }),
    );
    expect(picker).toHaveBeenCalledTimes(2);
  });

  it("adds the place picked from the suggestions", async () => {
    const success = toast("success");
    const addAndAnalyze = vi.fn(async () => 0);
    useAppStore.setState({ addAndAnalyze });
    const { api } = show([], {}, answer(places));
    useMapStore.getState().saveView([50, 9], 12);
    open();
    await type("Muster");
    expect(api.placesAutocomplete).toHaveBeenCalledWith("Muster", {
      lat: 50,
      lon: 9,
      zoom: 12,
    });
    const option = screen.getByRole("option");
    expect(option.textContent).toContain("OSM + Overture");
    expect(option.textContent).toContain("Im Portfolio: Bestand Nord +1");
    expect(option.textContent).toContain("Ruft zurück");
    expect(option.textContent).toContain("Lage ungenau");
    fireEvent.click(option);
    await settle();
    expect(addAndAnalyze).toHaveBeenCalledWith([
      expect.objectContaining({
        name: "Autohaus Muster",
        address: places[0].label,
        lat: 51.3,
        lon: 10.5,
      }),
    ]);
    expect(success).toHaveBeenCalledWith(
      "„Autohaus Muster“ hinzugefügt und analysiert",
    );
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("says that a place is in the portfolio already", async () => {
    const info = toast("info");
    useAppStore.setState({ addAndAnalyze: async () => 1 });
    show([], {}, answer(places));
    open();
    await type("Muster");
    fireEvent.click(screen.getByRole("option"));
    await settle();
    expect(info.mock.calls[0][0]).toMatch(/übersprungen/);
  });

  it("takes typed coordinates as the point, without asking a service", async () => {
    const addAndAnalyze = vi.fn(async () => 0);
    useAppStore.setState({ addAndAnalyze });
    const { api } = show([], {}, answer(places));
    open();
    await type("51.25, 10.75");
    expect(api.placesAutocomplete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("option"));
    await settle();
    expect(addAndAnalyze).toHaveBeenCalledWith([
      expect.objectContaining({ lat: 51.25, lon: 10.75, address: undefined }),
    ]);
  });

  it("closes with Escape and gives the focus back", () => {
    show([makeSite("a")]);
    open();
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(document.activeElement).toBe(button("Adresse hinzufügen"));
  });

  it("shows more suggestions on request", async () => {
    show(
      [],
      {},
      answer(
        Array.from({ length: 10 }, (_, i) => ({
          label: `Platz ${i}, Musterstadt`,
          lat: 51 + i / 100,
          lon: 10,
        })),
      ),
    );
    open();
    await type("Platz");
    expect(screen.getAllByRole("option")).toHaveLength(9);
    fireEvent.click(
      screen.getByRole("option", {
        name: "2 weitere Treffer anzeigen (noch 2)",
      }),
    );
    expect(screen.getAllByRole("option")).toHaveLength(10);
  });

  it.each([
    [
      "the online search is down, with local matches",
      places,
      { onlineUnavailable: true },
      /nur Treffer aus dem lokalen Händlerverzeichnis/,
    ],
    [
      "the online search is down, without any match",
      [],
      { onlineUnavailable: true },
      /lokal gibt es keinen Treffer/,
    ],
    [
      "the proxy wants a sign-in",
      [],
      { onlineUnavailable: true, proxySignInMissing: true },
      /Anmeldung am Proxy fehlt/,
    ],
    ["nothing matches", [], {}, /Keine Treffer/],
  ])("says when %s", async (_case, suggestions, flags, line) => {
    show([], {}, answer(suggestions, flags));
    open();
    await type("Muster");
    expect(text()).toMatch(line);
  });

  it("says when the search failed, and searches again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let down = true;
    show(
      [],
      {},
      {
        placesAutocomplete: async () => {
          if (down) throw new Error("offline");
          return {
            suggestions: places,
            onlineUnavailable: false,
            proxySignInMissing: false,
          };
        },
      },
    );
    open();
    fireEvent.change(field(), { target: { value: "Muster" } });
    expect(text()).toContain("Wird gesucht…");
    await pass(300);
    expect(screen.getByRole("alert").textContent).toContain(
      "Suche fehlgeschlagen",
    );
    down = false;
    await type("Muster A");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("option")).toHaveLength(1);
    await type("Mu");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
  });

  it("points to the dealer directory while it is missing or outdated", async () => {
    useDealerDirectoryStore.setState({ status: null });
    show([], {}, answer([]));
    open();
    await type("Muster");
    expect(
      screen
        .getByRole("link", { name: "Händlerverzeichnis laden" })
        .getAttribute("href"),
    ).toBe("/settings");
    act(() =>
      useDealerDirectoryStore.setState({
        update: { updateAvailable: true, latestRelease: "2026-12-16" } as never,
      }),
    );
    expect(text()).toContain("Neues Overture-Release 2026-12-16 verfügbar.");
  });
});
