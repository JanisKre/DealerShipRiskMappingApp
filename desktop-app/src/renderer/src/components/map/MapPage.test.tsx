// @vitest-environment jsdom
// Geoman extends the global Leaflet, so Leaflet comes first.
import L from "leaflet";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ImagerySelection } from "@shared/imagery-sources";
import type { AnalyzedDealership } from "@shared/types";
import { usePausedReview } from "@renderer/components/dashboard/reviewRunStore";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  CENTER,
  editableSites,
  lot,
  makeArchived,
  makeBoundary,
  makeChoice,
  makeDetection,
  makeImage,
  makeRisk,
  makeScene,
  makeSeries,
  makeSite,
  openMenu,
  plain,
  settle,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { MapPage } from "./MapPage";
import { useParcelPickerStore } from "./parcelPickerStore";

// Zooms end at once instead of with a CSS transition, which jsdom never ends.
L.Map.mergeOptions({ zoomAnimation: false });

type Api = Partial<Window["api"]>;
const DEFAULT_API = {
  getSettings: async () => ({}),
  scoreRisk: async () => makeRisk(),
  modelStatus: async () => ({ available: false }),
  selectImagery: async () => makeChoice(),
  imageryTimeline: async () => null,
} as unknown as Api;

function Path(): ReactNode {
  return <output aria-label="path">{useLocation().pathname}</output>;
}
/** The page with these locations, its first answers in. */
const open = async (
  dealerships: AnalyzedDealership[],
  api: Api = {},
): Promise<ReturnType<typeof renderWithProviders>> => {
  editableSites(...dealerships);
  const result = renderWithProviders(
    <MemoryRouter initialEntries={["/map"]}>
      <MapPage />
      <Path />
    </MemoryRouter>,
    { api: { ...DEFAULT_API, ...api } },
  );
  await settle();
  return result;
};
const text = (): string => plain(document.body.textContent);
const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(button(name));
  await settle();
};
const key = async (init: KeyboardEventInit): Promise<void> => {
  fireEvent.keyDown(document.body, init);
  await settle();
};
const stored = (id: string): AnalyzedDealership | undefined =>
  useAppStore.getState().dealerships.find((d) => d.id === id);
const select = async (id: string): Promise<void> => {
  act(() => useAppStore.getState().select(id));
  await settle();
};
const selected = (): string | null => useAppStore.getState().selectedId;
/** Where the map is, as it saves it after every move. */
const view = (): { lat: number; lon: number; zoom: number } => {
  const { center, zoom } = useMapStore.getState().view!;
  return { lat: center[0], lon: center[1], zoom };
};

/** Three locations some kilometres apart, two with a boundary to check. */
const place = (id: string, i: number, review = true): AnalyzedDealership => {
  const at = CENTER.lat + i * 0.05;
  return makeSite(id, {
    lat: at,
    boundary: makeBoundary({
      polygon: lot(at, CENTER.lon),
      reviewRequired: review,
      ...(id === "b" ? { source: "synthetic" } : {}),
    }),
  });
};
const a = place("a", 0);
const b = place("b", 1);
const c = place("c", 2, false);

afterEach(() => usePausedReview.getState().clear());

describe("an empty map", () => {
  it("shows Germany, and that addresses are still being located", async () => {
    await open([]);
    expect(document.querySelectorAll(".leaflet-marker-icon")).toHaveLength(0);
    expect(text()).not.toContain("verortet");
    act(() =>
      useAppStore.setState({
        analyzing: true,
        pendingAnalysis: [
          { id: "n", name: "Autohaus N", address: "Musterweg 1" },
        ],
      }),
    );
    expect(text()).toContain("1 Standort wird verortet…");
  });
});

describe("the boundary check", () => {
  it("steps through the boundaries, frames each and confirms it", async () => {
    const success = vi.spyOn(notify, "success");
    await open([a, b, c]);
    expect(text()).toContain("2 Prüfpunkte, davon 2 Grenzen");
    expect(text()).toContain("1 davon ist nur eine geschätzte Grenze");
    await press("Grenzen auf der Karte prüfen");
    expect(selected()).toBe("a");
    expect(text()).toContain("1/2 · Autohaus A");
    // The lot fills the map, not just a street view around the pin.
    expect(view().zoom).toBeGreaterThan(16);
    expect(view().lat).toBeCloseTo(a.lat, 2);

    await key({ key: "n" });
    expect(selected()).toBe("b");
    expect(text()).toContain("2/2 · Autohaus B");
    await key({ key: "N" });
    expect(selected()).toBe("a");

    await key({ key: "Enter" });
    expect(stored("a")?.boundary).toMatchObject({
      reviewRequired: false,
      confirmedAt: expect.any(String),
    });
    expect(success.mock.calls[0][0]).toBe("Grenze von „Autohaus A“ bestätigt");
    expect(selected()).toBe("b");
    expect(view().lat).toBeCloseTo(b.lat, 2);

    // Undo leads back to the outline that is open again.
    const { action } = success.mock.calls[0][1] as {
      action: { onClick: () => void };
    };
    act(() => action.onClick());
    await waitFor(() => expect(view().lat).toBeCloseTo(a.lat, 2));
    expect(stored("a")?.boundary?.reviewRequired).toBe(true);
  });

  it("frames the lot again when it is the only one", async () => {
    await open([a, c]);
    await press("Grenzen auf der Karte prüfen");
    const framed = view();
    await press("Verkleinern");
    expect(view().zoom).toBeLessThan(framed.zoom);
    await key({ key: "n" });
    expect(view().zoom).toBe(framed.zoom);
  });

  it("leaves the keys to text fields, buttons, menus and shortcuts", async () => {
    await open([a, b]);
    await select("a");
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "e" });
    field.remove();
    fireEvent.keyDown(button(/^Ebenen/), { key: "Enter" });
    await key({ key: "e", ctrlKey: true });
    await key({ key: "x" });
    const menu = document.body.appendChild(document.createElement("div"));
    menu.setAttribute("role", "menu");
    await key({ key: "Enter" });
    menu.remove();
    expect(stored("a")?.boundary?.reviewRequired).toBe(true);
    expect(useMapStore.getState().editing).toBe(false);
    expect(selected()).toBe("a");
  });

  it("corrects a boundary with E and drops the keys meanwhile", async () => {
    await open([a, b]);
    useMapStore.getState().setLayers({ boundaries: false });
    await select("a");
    await key({ key: "e" });
    expect(useMapStore.getState()).toMatchObject({
      editing: true,
      layers: { boundaries: true },
    });
    expect(text()).toContain("Grenzen bearbeiten");
    await key({ key: "n" });
    expect(selected()).toBe("a");
  });

  it("starts the dashboard's review run", async () => {
    await open([a, b, c]);
    await press("Prüfen (2)");
    expect(screen.getByLabelText("path").textContent).toBe("/dashboard");
    const { ids, resumeId } = usePausedReview.getState();
    expect([...ids!].sort()).toEqual(["a", "b"]);
    expect(resumeId).toBe(ids![0]);
  });

  it("narrows the map to the estimated boundaries", async () => {
    await open([a, b, c]);
    await press("Geschätzte Grenzen zeigen");
    expect(useAppStore.getState().filters.boundarySource).toBe("fallback");
    expect(screen.getByTitle("Autohaus B")).toBeTruthy();
    expect(screen.queryByTitle("Autohaus A")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Geschätzte Grenzen zeigen" }),
    ).toBeNull();
  });
});

describe("hints", () => {
  const estimated = {
    ...b,
    detection: makeDetection({ model: "stub-area-heuristic" }),
  };

  it("take turns and stay away once dismissed", async () => {
    useAppStore.setState({ sessionId: "s1" });
    await open([a, estimated]);
    expect(text()).toContain("Fahrzeugzahlen für 1 von 2 Standorten");
    expect(text()).not.toContain("Prüfpunkte");
    await press("Nächster Hinweis (1 von 2)");
    expect(text()).toContain("Prüfpunkte");
    await press("Hinweis ausblenden");
    expect(text()).not.toContain("Prüfpunkte");
    expect(text()).not.toContain("Nächster Hinweis");
    await press("Hinweis ausblenden");
    expect(screen.queryByRole("button", { name: "Hinweis ausblenden" })).toBe(
      null,
    );
  });

  it("offer a new count once the model is installed", async () => {
    const again = vi.fn(async () => {});
    await open([a, estimated], {
      modelStatus: async () => ({ available: true }),
    } as unknown as Api);
    useAppStore.setState({ reanalyzeDealerships: again });
    await settle();
    await press("1 Standort neu analysieren");
    expect(again).toHaveBeenCalledWith(["b"]);
  });

  it("explain an accumulation layer with nothing on it", async () => {
    const quiet = { ...c, id: "q", lat: CENTER.lat + 3 };
    await open([c, quiet]);
    act(() => useMapStore.getState().setLayers({ accumulationClusters: true }));
    expect(text()).toContain("Keine Kumulationen");
    await press("Hinweis ausblenden");
    expect(text()).not.toContain("Keine Kumulationen");
    // Switched on again, it says so again.
    act(() => useMapStore.getState().toggleLayer("accumulationClusters"));
    act(() => useMapStore.getState().toggleLayer("accumulationClusters"));
    expect(text()).toContain("Keine Kumulationen");
  });

  it("say that the accumulation lies elsewhere", async () => {
    const pair = [c, { ...c, id: "d", name: "Autohaus D" }];
    await open([...pair, { ...c, id: "far", lat: CENTER.lat + 3 }]);
    act(() => useMapStore.getState().setLayers({ accumulationClusters: true }));
    await select("c");
    expect(text()).not.toContain("Kumulation liegt nicht im Ausschnitt");
    await select("far");
    expect(text()).toContain("Kumulation liegt nicht im Ausschnitt");
  });

  it("can put away errors until the next analysis", async () => {
    await open([c]);
    act(() => useAppStore.setState({ analysisErrors: { c: "timeout" } }));
    await press("Hinweis ausblenden");
    expect(text()).not.toContain("konnte nicht analysiert werden");
    act(() => useAppStore.setState({ analyzing: true }));
    act(() => useAppStore.setState({ analyzing: false }));
    expect(text()).toContain("1 Standort konnte nicht analysiert werden");
  });

  it("can put off an interrupted analysis", async () => {
    await open([c, { ...a, risk: undefined, boundary: undefined }]);
    expect(text()).toContain("1 Standort noch nicht analysiert");
    await press("Später");
    expect(text()).not.toContain("noch nicht analysiert");
  });
});

describe("a pin", () => {
  const near = { ...c, lat: CENTER.lat, boundary: makeBoundary() };
  const menuItem = async (name: string): Promise<void> => {
    fireEvent.contextMenu(screen.getByTitle("Autohaus C"), {
      clientX: 10,
      clientY: 20,
    });
    fireEvent.click(await screen.findByRole("menuitem", { name }));
    await settle();
  };

  it("opens the details from its menu", async () => {
    await open([near]);
    await menuItem("Details");
    expect(useMapStore.getState().detailDialogId).toBe("c");
    expect(selected()).toBe("c");
  });

  it("is deleted only after a question", async () => {
    const success = vi.spyOn(notify, "success");
    await open([near]);
    await menuItem("Löschen");
    expect(text()).toContain("„Autohaus C“ wird mit Analyse und Notizen");
    await press("Abbrechen");
    expect(stored("c")).toBeTruthy();
    await menuItem("Löschen");
    await press("Löschen");
    expect(stored("c")).toBeUndefined();
    expect(success).toHaveBeenCalledWith("1 Standort gelöscht");
  });

  it("is analysed again, with one message that follows the run", async () => {
    const progress = vi.spyOn(notify, "progress").mockReturnValue("run-1");
    const success = vi.spyOn(notify, "success");
    const error = vi.spyOn(notify, "error");
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = false;
    const { api } = await open([near], {
      analyzeDealership: async () => {
        if (fail) throw new Error("offline");
        return { ...near, hailZone: 5 };
      },
    });
    await menuItem("Neu analysieren");
    expect(progress).toHaveBeenCalledWith("„Autohaus C“ wird neu analysiert…");
    expect(api.analyzeDealership).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalledWith("„Autohaus C“ neu analysiert", {
      id: "run-1",
    });
    fail = true;
    await menuItem("Neu analysieren");
    expect(error.mock.calls[0]).toEqual([
      "„Autohaus C“ konnte nicht neu analysiert werden",
      expect.objectContaining({ id: "run-1" }),
    ]);
  });

  it("shows its card, which confirms the boundary and opens the details", async () => {
    const open1 = { ...near, boundary: makeBoundary({ reviewRequired: true }) };
    await open([open1]);
    fireEvent.click(screen.getByTitle("Autohaus C"));
    await settle();
    expect(selected()).toBe("c");
    await press("Details anzeigen");
    expect(useMapStore.getState().detailDialogId).toBe("c");
    await press("Grenze bestätigen");
    expect(stored("c")?.boundary?.reviewRequired).toBe(false);
  });
});

describe("editing boundaries", () => {
  const edited: AnalyzedDealership = {
    ...c,
    boundary: makeBoundary({
      source: "manual",
      polygon: lot(c.lat, c.lon, 0.0002),
    }),
    boundaryBeforeManualEdit: c.boundary,
  };
  const undo = { key: "z", ctrlKey: true };

  it("takes back the last change with Ctrl+Z", async () => {
    await open([edited]);
    act(() =>
      useAppStore.setState({
        boundaryEditIds: ["c"],
        boundaryHistory: { c: [c.boundary!] },
        detectionUpdateIds: ["c"],
      }),
    );
    // Not while its vehicles are being counted.
    await key(undo);
    expect(stored("c")?.boundary?.source).toBe("manual");
    act(() => useAppStore.setState({ detectionUpdateIds: [] }));
    await key(undo);
    expect(stored("c")?.boundary?.polygon).toEqual(c.boundary!.polygon);
    await key(undo);
    expect(stored("c")?.boundary?.polygon).toEqual(c.boundary!.polygon);
  });

  it("takes the location in view for the parcel tool", async () => {
    await open([c]);
    expect(selected()).toBeNull();
    act(() => {
      useParcelPickerStore.setState({ tool: "parcels" });
      useMapStore.getState().setEditing(true);
    });
    await settle();
    expect(selected()).toBe("c");
  });

  it("frames the lot and ends an open vehicle review", async () => {
    await open([c]);
    await select("c");
    await press(/^Ebenen/);
    await press(/^Bearbeiten/);
    await press("Fahrzeuge prüfen");
    expect(text()).toContain("Erkannt 42");
    await press("Grenzen bearbeiten");
    expect(text()).not.toContain("Erkannt 42");
    expect(useMapStore.getState()).toMatchObject({
      editing: true,
      detectionEditing: false,
    });
    expect(view().zoom).toBeGreaterThan(16);
  });
});

describe("the image under the map", () => {
  const sources = (): string =>
    [...document.querySelectorAll<HTMLImageElement>("img.leaflet-tile")]
      .map((tile) => tile.src)
      .join("\n");
  const DELAY = 500;
  const lookedUp = async (): Promise<void> => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DELAY);
    });
  };
  /** Opens with the location selected, the image of the view looked up. */
  const openAt = async (site: AnalyzedDealership, api: Api): Promise<void> => {
    vi.useFakeTimers();
    useAppStore.setState({ sessionId: "s1" });
    await open([site], api);
    await select(site.id);
    await lookedUp();
  };
  const counted = (selection: ImagerySelection): AnalyzedDealership => ({
    ...c,
    detection: makeDetection({
      vehicleCount: 1,
      boxes: [{ x: 0, y: 0, w: 1, h: 1, score: 0.9, lat: c.lat, lon: c.lon }],
      imagery: selection,
    }),
  });
  const esri = makeImage({
    id: "esri",
    kind: "esri",
    label: "Esri World Imagery",
    attribution: "Esri",
    dateSource: "esri-metadata",
  });

  it("is the user's own source, credited with its own line", async () => {
    await openAt(c, {
      getSettings: async () => ({
        satelliteProvider: "wms",
        wmsTileUrl: "https://tiles.example/{z}/{x}/{y}.png",
        customImagery: { name: "Mein <b>Bild</b>" },
      }),
      selectImagery: async () =>
        makeChoice(makeImage({ id: "custom", kind: "custom" }), {
          mode: "wms",
        }),
    } as unknown as Api);
    expect(sources()).toContain("https://tiles.example/");
    // The image before goes once the new one is there.
    act(() => {
      for (const tile of document.querySelectorAll("img.leaflet-tile"))
        fireEvent.load(tile);
    });
    const credit = document.querySelector(".leaflet-control-attribution")!;
    expect(credit.textContent).toContain("Mein <b>Bild</b>");
    expect(credit.textContent).not.toContain("Esri");
  });

  it("is the one the vehicles were counted on", async () => {
    const old = makeArchived(12, "2021-05-01");
    await openAt(counted(makeChoice(old, { reason: "pinned-version" })), {
      selectImagery: async () => makeChoice(esri),
    });
    expect(sources()).toMatch(/tile\/12\//);
    await press("Legende");
    expect(text()).toContain("01.05.2021");
    act(() => useMapStore.getState().setUseCountedImage(false));
    await lookedUp();
    expect(text()).not.toContain("01.05.2021");
    expect(text()).toContain("01.06.2025");
  });

  it("is the version picked for the location, with its own vehicles", async () => {
    const old = makeArchived(12, "2021-05-01");
    const scene = makeScene(old, 1);
    const site = counted(makeChoice(esri));
    vi.useFakeTimers();
    useAppStore.setState({ sessionId: "s1" });
    const { api } = await open([site, a], {
      selectImagery: async () => makeChoice(esri),
      waybackVersionImage: async () => old,
      stockSeries: async () => makeSeries(scene),
      stockSceneBoxes: async () => ({
        thresholds: [0.3, 0.5],
        threshold: 0.5,
        boxes: [
          { lat: c.lat, lon: c.lon, kept: [3] },
          { lat: c.lat + 0.0002, lon: c.lon, kept: [1] },
        ],
      }),
    } as unknown as Api);
    act(() => useAppStore.getState().select("c"));
    await lookedUp();
    act(() =>
      useMapStore
        .getState()
        .setPinnedWayback({ release: 12, publishedAt: "2022-03-16" }, "c"),
    );
    await lookedUp();
    await lookedUp();
    expect(sources()).toMatch(/tile\/12\//);
    expect(api.stockSceneBoxes).toHaveBeenCalledWith(
      expect.objectContaining({ siteId: "c", key: scene.key }),
    );
    // Close enough to check the vehicles on it.
    expect(view().zoom).toBeGreaterThanOrEqual(17);
    const dots = (): number =>
      [...document.querySelectorAll(".leaflet-overlay-pane path")].filter((p) =>
        p.getAttribute("d")?.includes("a"),
      ).length;
    expect(dots()).toBe(1);
    act(() => useMapStore.getState().setStockViewThreshold(0.3));
    expect(dots()).toBe(2);
    // Another location returns to the automatic image.
    act(() => useAppStore.getState().select("a"));
    await lookedUp();
    expect(useMapStore.getState().pinnedWayback).toBeNull();
  });
});

describe("cards and layers", () => {
  it("shows what every layer needs for the selected location", async () => {
    const { api } = await open([c, { ...c, id: "d", insured: true }]);
    act(() =>
      useMapStore.getState().setLayers({
        parcels: true,
        hailZones: true,
        usedArea: true,
        buildings: true,
        accumulationClusters: true,
        nearbyInsured: true,
      }),
    );
    useAppStore.setState({ sessionId: "s1" });
    await select("c");
    await press(/^Ebenen/);
    for (const call of ["hailZoneOverlay", "stockUsedArea", "buildingOverlay"])
      expect(api[call as keyof typeof api], call).toHaveBeenCalled();
    expect(screen.getByText("Gebäude (Dachmaske)")).toBeTruthy();
    expect(document.querySelectorAll("path").length).toBeGreaterThan(3);
  });

  it("opens the legend or the layers, never both", async () => {
    await open([c]);
    const isOpen = (name: RegExp): boolean =>
      button(name).getAttribute("aria-expanded") === "true";
    await press("Legende");
    await press(/^Ebenen/);
    expect([isOpen(/^Legende/), isOpen(/^Ebenen/)]).toEqual([false, true]);
    await press("Legende");
    expect([isOpen(/^Legende/), isOpen(/^Ebenen/)]).toEqual([true, false]);
  });

  it("folds them when the assistant leaves little room", async () => {
    const resized: ((entries: { contentRect: { width: number } }[]) => void)[] =
      [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: (typeof resized)[number]) {
          resized.push(callback);
        }
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      },
    );
    await open([c]);
    await press(/^Ebenen/);
    act(() => {
      for (const callback of resized)
        callback([{ contentRect: { width: 500 } }]);
    });
    expect(button(/^Ebenen/).getAttribute("aria-expanded")).toBe("false");
  });

  it("saves the map picture", async () => {
    const { api } = await open([c], {
      captureMap: async () => ({ ok: true }),
    } as unknown as Api);
    await press(/^Ebenen/);
    await press(/^Bild speichern/);
    expect(api.captureMap).toHaveBeenCalledWith(
      expect.objectContaining({ width: 800 }),
      "save",
      "de",
    );
  });

  it("hands the map over to a storm that is being placed", async () => {
    await open([c]);
    act(() => useHailReplayStore.getState().setMapMode("pickStart"));
    expect(screen.getByTestId("hail-hint")).toBeTruthy();
    openMenu(button(/^Ebenen/));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("hail-hint")).toBeNull();
  });
});
