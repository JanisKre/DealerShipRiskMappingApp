// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  makeArchived,
  makeChoice,
  makeImage,
  makeSite,
  openMenu,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { LayerPanel, type LayerPanelProps } from "./LayerPanel";
import { MarkerContextMenu } from "./MarkerContextMenu";

type MapLayers = ReturnType<typeof useMapStore.getState>["layers"];
const props = (more: Partial<LayerPanelProps> = {}): LayerPanelProps => ({
  capturing: false,
  onExport: () => {},
  selectedId: null,
  detectionEditing: false,
  onStartDetectionEditing: () => {},
  onCancelDetectionEdits: () => {},
  imageryTimeline: null,
  imageryTimelineLoading: false,
  imageryTimelineAvailable: false,
  countedImagery: null,
  autoImagery: null,
  ...more,
});
const header = (): HTMLElement =>
  screen.getByRole("button", { name: /^Ebenen/ });
/** Opens the panel; `set` gives it other props. */
const openPanel = (
  more: Partial<LayerPanelProps> = {},
): { set: (next: Partial<LayerPanelProps>) => void } => {
  let setProps: (next: LayerPanelProps) => void = () => {};
  function Panel(): ReactNode {
    const [shown, set] = useState(props(more));
    setProps = set;
    return <LayerPanel {...shown} />;
  }
  renderWithProviders(<Panel />);
  fireEvent.click(header());
  return { set: (next) => act(() => setProps(props({ ...more, ...next }))) };
};
const section = (name: RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const layer = (name: RegExp): HTMLElement =>
  screen.getByRole("checkbox", { name });
const layersOn = (more: Partial<MapLayers>): void =>
  useMapStore.getState().setLayers(more);
const text = (): string => document.body.textContent ?? "";

describe("layers on and off", () => {
  it.each<[RegExp, keyof MapLayers]>([
    [/^Betriebsflächen/, "boundaries"],
    [/^Fahrzeuge/, "detections"],
    [/^Gebäude/, "buildings"],
    [/^Hagelzonen/, "hailZones"],
    [/^Kumulationen/, "accumulationClusters"],
    [/^Versicherte Nachbarn/, "nearbyInsured"],
    [/^Flurstücke/, "parcels"],
  ])("switches %s", (name, key) => {
    openPanel();
    const before = useMapStore.getState().layers[key];
    expect(layer(name).getAttribute("aria-checked")).toBe(String(before));
    fireEvent.click(layer(name));
    expect(useMapStore.getState().layers[key]).toBe(!before);
    expect(layer(name).getAttribute("aria-checked")).toBe(String(!before));
  });

  it("switches the used area, which only its own group shows", () => {
    openPanel();
    const name = /^(Genutzte|Belegte|Stellfl)/;
    fireEvent.click(layer(name));
    expect(useMapStore.getState().layers.usedArea).toBe(true);
  });

  it("says what a layer needs before it can show anything", () => {
    layersOn({ buildings: true, usedArea: true, parcels: true });
    const { set } = openPanel({ parcelsStatus: "zoomIn" });
    expect(text()).toContain("Wähle einen Standort, um seine Gebäude zu sehen");
    const atFirst = text();
    set({ selectedId: "a", parcelsStatus: "shown" });
    expect(text()).not.toContain("Wähle einen Standort, um seine Gebäude");
    expect(text()).toContain("Nur zur Orientierung, kein amtlicher Nachweis");
    expect(atFirst).not.toContain("kein amtlicher Nachweis");
  });

  it("says what the used area rests on", () => {
    layersOn({ usedArea: true });
    const { set } = openPanel({
      selectedId: "a",
      usedAreaStatus: { kind: "few", images: 2 },
    });
    const few = text();
    set({ usedAreaStatus: { kind: "shown", images: 7 } });
    const shown = text();
    set({ usedAreaStatus: { kind: "failed" } });
    expect(new Set([few, shown, text()]).size).toBe(3);
    expect(few).toContain("2");
    expect(shown).toContain("7");
  });
});

describe("the basemap", () => {
  const choose = async (name: string): Promise<void> => {
    openMenu(screen.getByRole("combobox", { name: "Basiskarte wählen" }));
    fireEvent.keyDown(await screen.findByRole("option", { name }), {
      key: "Enter",
    });
  };

  it("is chosen from a list and named in the folded section", async () => {
    openPanel();
    expect(section(/^Basiskarte/).textContent).toContain("Luftbild");
    fireEvent.click(section(/^Basiskarte/));
    await choose("Gelände");
    expect(useMapStore.getState().basemap).toBe("terrain");
    expect(section(/^Basiskarte/).textContent).toContain("Gelände");
  });

  it("carries the year of the shown image", () => {
    const { set } = openPanel({
      imageryTimelineAvailable: true,
      shownImagery: makeChoice(makeImage({ capturedAt: "2024-05-01" })),
    });
    expect(section(/^Basiskarte/).textContent).toContain("Luftbild · 2024");
    act(() =>
      useMapStore
        .getState()
        .setPinnedWayback({ release: 12, publishedAt: "2022-03-16" }),
    );
    // Not the year Esri published it in.
    set({ pinnedImage: makeArchived(12, "2020-05-01") });
    expect(section(/^Basiskarte/).textContent).toContain("Luftbild · 2020");
    set({ pinnedImage: null });
    expect(section(/^Basiskarte/).textContent).toContain("Luftbild · Archiv");
  });
});

describe("correcting the analysis", () => {
  const unfold = (): void => {
    fireEvent.click(section(/^Bearbeiten/));
  };

  it("edits boundaries, and drops an open vehicle review for it", () => {
    const cancel = vi.fn();
    useMapStore.getState().setDetectionEditing(true);
    const { set } = openPanel({
      detectionEditing: true,
      onCancelDetectionEdits: cancel,
    });
    // The section is open as soon as something is edited.
    expect(text()).toContain("Fahrzeuge werden geprüft.");
    fireEvent.click(screen.getByRole("button", { name: "Grenzen bearbeiten" }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(useMapStore.getState()).toMatchObject({
      editing: true,
      detectionEditing: false,
    });
    set({ detectionEditing: false });
    expect(
      screen.queryByRole("button", { name: "Grenzen bearbeiten" }),
    ).toBeNull();
    expect(section(/^Bearbeiten/).textContent).toContain("aktiv");
  });

  it("says which layer or selection is missing", () => {
    layersOn({ boundaries: false });
    const start = vi.fn();
    const { set } = openPanel({ onStartDetectionEditing: start });
    unfold();
    expect(
      screen.getByRole("button", { name: "Grenzen bearbeiten" }),
    ).toHaveProperty("disabled", true);
    expect(text()).toContain("Blende die Ebene „Betriebsflächen“ ein");
    expect(text()).toContain("Wähle einen Standort auf der Karte");
    act(() => layersOn({ detections: false }));
    expect(text()).toContain("Blende die Ebene „Fahrzeuge“ ein");
    act(() => layersOn({ detections: true }));
    set({ selectedId: "a" });
    fireEvent.click(screen.getByRole("button", { name: "Fahrzeuge prüfen" }));
    expect(start).toHaveBeenCalledTimes(1);
  });
});

describe("the panel itself", () => {
  const isOpen = (): boolean =>
    header().getAttribute("aria-expanded") === "true";

  it("folds on a narrow map and under an open legend", () => {
    const opened = vi.fn();
    const { set } = openPanel({ onOpenChange: opened });
    expect(opened).toHaveBeenLastCalledWith(true);
    set({ narrow: true });
    expect(isOpen()).toBe(false);
    fireEvent.click(header());
    expect(isOpen()).toBe(true);
    set({ narrow: true, foldWhen: true });
    expect(isOpen()).toBe(false);
    expect(opened).toHaveBeenLastCalledWith(false);
  });

  it("saves and copies the map picture", () => {
    const save = vi.fn();
    const { set } = openPanel({ onExport: save });
    const buttons = [/^Bild speichern/, /^Bild kopieren/].map((name) =>
      screen.getByRole("button", { name }),
    );
    for (const button of buttons) fireEvent.click(button);
    expect(save.mock.calls).toEqual([["save"], ["clipboard"]]);
    set({ capturing: true });
    expect(buttons.map((b) => (b as HTMLButtonElement).disabled)).toEqual([
      true,
      true,
    ]);
  });

  it("says in the folded section which hail storm is on the map", () => {
    openPanel();
    const hail = (): string => section(/Hagel/).textContent!;
    const none = hail();
    act(() =>
      useAppStore.setState({
        scenario: {
          id: "h",
          name: "Test",
          pathCoordinates: [],
          widthKm: 5,
          intensityLevel: "LOW",
          returnPeriodYears: 10,
          exposureMultiplier: 1,
          modelVersion: "test",
        },
      }),
    );
    const corridor = hail();
    act(() => useHailReplayStore.getState().setMapMode("draw"));
    expect(hail()).toContain("zeichnet");
    expect(new Set([none, corridor, hail()]).size).toBe(3);
  });
});

describe("the menu of a marker", () => {
  const site = makeSite("a");

  it.each(["Details", "Neu analysieren", "Löschen"] as const)(
    "offers %s for that location",
    async (name) => {
      const chosen = {
        Details: vi.fn(),
        "Neu analysieren": vi.fn(),
        Löschen: vi.fn(),
      };
      renderWithProviders(
        <MarkerContextMenu
          state={{ dealership: site, x: 10, y: 20 }}
          onClose={() => {}}
          onDetails={chosen.Details}
          onReanalyze={chosen["Neu analysieren"]}
          onDelete={chosen.Löschen}
        />,
      );
      expect(await screen.findByText("Autohaus A")).toBeTruthy();
      fireEvent.click(screen.getByRole("menuitem", { name }));
      for (const [item, called] of Object.entries(chosen))
        expect(called.mock.calls).toEqual(item === name ? [["a"]] : []);
    },
  );

  it("closes on Escape", async () => {
    const close = vi.fn();
    renderWithProviders(
      <MarkerContextMenu
        state={{ dealership: site, x: 10, y: 20 }}
        onClose={close}
        onDetails={() => {}}
        onReanalyze={() => {}}
        onDelete={() => {}}
      />,
    );
    fireEvent.keyDown(await screen.findByRole("menu"), { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
  });
});
