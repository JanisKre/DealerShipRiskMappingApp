// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_FOOTPRINT_BYTES,
  summarizeEvent,
  type HailEventDetail,
  type HailEventList,
} from "@shared/hail-events";
import { simulateRecipe, simulationEvidence } from "@shared/hail-sim";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import {
  analysedSite,
  bareSite,
  resetAppStore,
  watchToasts,
  type ShownToast,
} from "@renderer/test/coreFixtures";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useHailSimActions } from "./useHailSimActions";

type Api = NonNullable<Parameters<typeof renderWithProviders>[1]>["api"];
type Actions = ReturnType<typeof useHailSimActions>;

let toasts: ShownToast[];
beforeEach(() => {
  toasts = watchToasts();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  resetAppStore();
  useHailReplayStore.setState(useHailReplayStore.getInitialState(), true);
});
afterEach(() => vi.restoreAllMocks());

const replay = (): ReturnType<typeof useHailReplayStore.getState> =>
  useHailReplayStore.getState();

const T0 = Date.UTC(2026, 6, 4, 13);
/** A stored storm near the made-up sites. */
function stored(
  id: string,
  source: "radar" | "simulation" = "radar",
): HailEventDetail {
  const cells = simulateRecipe(
    { kind: "point", seed: 3, t0: T0, start: [11, 48] },
    replay().sim,
  );
  return {
    summary: summarizeEvent(id, source, "Juli-Unwetter", true, cells),
    cells,
    evidence: simulationEvidence("simulation"),
  };
}
const listOf = (...details: HailEventDetail[]): HailEventList => ({
  events: details.map((d) => d.summary),
  archiveFrom: null,
  archiveTo: null,
  steps: 0,
  synced: true,
  syncing: false,
});

function mount(
  api: Api = {},
): { actions: Actions } & ReturnType<typeof renderWithProviders> {
  let actions!: Actions;
  function Probe(): null {
    actions = useHailSimActions();
    return null;
  }
  const view = renderWithProviders(<Probe />, {
    api: { hailEventsList: async () => listOf(), ...api },
  });
  return { ...view, actions };
}

describe("the list of hail events", () => {
  it("is loaded, and keeps its last state when that fails", async () => {
    const storm = stored("radar-1");
    const { actions, api } = mount({
      hailEventsList: async () => listOf(storm),
    });
    await actions.refresh();
    expect(replay().list?.events.map((e) => e.id)).toEqual(["radar-1"]);

    api.hailEventsList.mockRejectedValueOnce(new Error("locked"));
    await actions.refresh();
    expect(replay()).toMatchObject({
      listError: "Die Hagelereignisse konnten nicht geladen werden.",
      listLoading: false,
    });
    expect(replay().list?.events).toHaveLength(1);
  });

  it("opens a storm and plays it", async () => {
    const storm = stored("radar-1");
    const { actions, api } = mount({ hailEventsGet: async () => storm });
    await actions.open("radar-1");
    expect(api.hailEventsGet).toHaveBeenCalledWith("radar-1");
    expect(replay()).toMatchObject({
      detail: storm,
      playing: true,
      detailLoading: false,
    });
    await actions.open("radar-1", false);
    expect(replay().playing).toBe(false);
  });

  it("says when a storm is gone or cannot be read", async () => {
    const { actions, api } = mount({ hailEventsGet: async () => null });
    await actions.open("radar-1");
    expect(toasts.at(-1)?.title).toBe(
      "Dieses Ereignis ist nicht mehr vorhanden",
    );
    // The list is read again, so the missing one disappears from it.
    expect(api.hailEventsList).toHaveBeenCalledOnce();
    api.hailEventsGet.mockRejectedValueOnce(new Error("locked"));
    await actions.open("radar-1");
    expect(toasts.at(-1)?.title).toBe(
      "Das Ereignis konnte nicht geladen werden",
    );
    expect(replay().detail).toBeNull();
  });

  it("deletes a storm and clears it from the map", async () => {
    const storm = stored("radar-1");
    const { actions, api } = mount({ hailEventsGet: async () => storm });
    await actions.open("radar-1");
    await actions.remove("radar-2");
    expect(replay().detail).toBe(storm);
    await actions.remove("radar-1");
    expect(api.hailEventsDelete).toHaveBeenLastCalledWith("radar-1");
    expect(replay().detail).toBeNull();
  });
});

describe("made-up storms", () => {
  it("aim at the portfolio, each with its own number", () => {
    resetAppStore({ dealerships: [analysedSite("Nord")] });
    const { actions } = mount();
    actions.simulateOutbreak("portfolio");
    const first = replay().detail!;
    expect(first.summary).toMatchObject({
      source: "simulation",
      name: `Unwetter auf Portfolio #${replay().sim.seed}`,
    });
    actions.simulateOutbreak("portfolio");
    expect(replay().detail?.summary.id).not.toBe(first.summary.id);
    actions.simulateOutbreak("germany");
    expect(replay().detail?.summary.name).toBe(
      `Unwetterlage #${replay().sim.seed}`,
    );
  });

  it("fall back to Germany without a located site", () => {
    const { actions } = mount();
    actions.simulateOutbreak("portfolio");
    expect(replay().detail?.summary.name).toMatch(/^Unwetterlage #/);
  });

  it("start at a clicked point and end the map mode", () => {
    const { actions } = mount();
    replay().setMapMode("draw");
    actions.simulateAt([11, 48]);
    const [cell] = replay().detail!.cells;
    expect(cell.p[0]).toBeCloseTo(11, 0);
    expect(cell.p[1]).toBeCloseTo(48, 0);
    expect(replay()).toMatchObject({ mapMode: null, playing: true });
  });

  it("follow a drawn line; one without length keeps the drawing open", () => {
    const { actions } = mount();
    replay().setMapMode("draw");
    actions.simulateAlong([[11, 48]]);
    expect(replay()).toMatchObject({ detail: null, mapMode: "draw" });
    actions.simulateAlong([
      [11, 48],
      [11.5, 48.2],
    ]);
    expect(replay().detail?.summary).toMatchObject({
      source: "drawn",
      name: `Gezeichnetes Hagelunwetter #${replay().sim.seed}`,
    });
    expect(replay().mapMode).toBeNull();
  });

  it("search the worst track through the sites and take over its direction", () => {
    resetAppStore({
      dealerships: [
        analysedSite("A", { lat: 48, lon: 11 }),
        analysedSite("B", { lat: 48, lon: 11.3 }),
      ],
    });
    const { actions } = mount();
    expect(actions.simulateWorstTrack()).toBe(true);
    const { detail, sim, recipe } = replay();
    expect(detail?.summary.name).toBe(`Ungünstigste Zugbahn #${sim.seed}`);
    expect(recipe).toMatchObject({ kind: "through", seed: sim.seed });
    // The two sites lie on a line from west to east.
    expect(Math.abs((sim.headingDeg % 180) - 90)).toBeLessThanOrEqual(20);
  });

  it("have no worst track without a site", () => {
    const { actions } = mount();
    expect(actions.simulateWorstTrack()).toBe(false);
    expect(replay().detail).toBeNull();
  });
});

describe("a finished line on the map", () => {
  const line: [number, number][] = [
    [11, 48],
    [12, 48.5],
  ];

  it("becomes a storm along it or a corridor, as chosen", () => {
    const { actions } = mount();
    replay().setDraw({ kind: "track" });
    actions.finishDrawing(line);
    expect(replay().detail?.summary.source).toBe("drawn");
    expect(useAppStore.getState().scenario).toBeNull();

    replay().setDraw({ kind: "corridor" });
    actions.finishDrawing([[11, 48]]);
    expect(useAppStore.getState().scenario).toBeNull();
    actions.finishDrawing(line);
    const first = useAppStore.getState().scenario!;
    expect(first).toMatchObject({
      name: "Hagelkorridor",
      pathCoordinates: line,
      ...replay().corridor,
    });
    // The corridor takes the storm's place on the map.
    expect(replay().detail).toBeNull();
  });

  it("replaces a corridor but keeps its name", () => {
    const { actions } = mount();
    replay().setDraw({ kind: "corridor" });
    actions.finishDrawing(line);
    const first = useAppStore.getState().scenario!;
    useAppStore.getState().setScenario({ ...first, name: "Achse Süd" });
    const other: [number, number][] = [
      [10, 48],
      [10.5, 48],
    ];
    actions.finishDrawing(other);
    expect(useAppStore.getState().scenario).toMatchObject({
      id: first.id,
      name: "Achse Süd",
      pathCoordinates: other,
    });
  });
});

describe("a real day from the archive", () => {
  it("is loaded, opened and played fast", async () => {
    const storm = stored("radklim-1");
    const { actions, api } = mount({
      hailEventsLoadHistoric: async () => storm.summary,
      hailEventsGet: async () => storm,
      hailEventsList: async () => listOf(storm),
    });
    await actions.loadHistoric("2013-07-28");
    expect(api.hailEventsLoadHistoric).toHaveBeenCalledWith("2013-07-28");
    expect(replay()).toMatchObject({
      detail: storm,
      speed: "fast",
      historicLoading: false,
    });
    expect(toasts).toEqual([]);
  });

  it("says when nothing strong was there or the download failed", async () => {
    const calm = stored("radklim-2");
    calm.summary = { ...calm.summary, cells: 0 };
    const { actions, api } = mount({
      hailEventsLoadHistoric: async () => calm.summary,
      hailEventsGet: async () => calm,
    });
    await actions.loadHistoric("2013-01-01");
    expect(toasts.at(-1)?.title).toBe(
      "Am 2013-01-01 gab es keine starken Gewitterkerne",
    );
    api.hailEventsLoadHistoric.mockRejectedValueOnce(new Error("offline"));
    await actions.loadHistoric("2013-07-28");
    expect(toasts.at(-1)).toMatchObject({
      kind: "error",
      title: "Der Tag konnte nicht geladen werden",
      description: "offline",
    });
    expect(replay().historicLoading).toBe(false);
  });
});

describe("keeping a made-up storm", () => {
  it("saves it under its name", async () => {
    const { actions, api } = mount({
      hailEventsSave: async ({ name }) => ({
        ...stored("saved-1").summary,
        name,
      }),
    });
    await actions.saveCurrent();
    expect(api.hailEventsSave).not.toHaveBeenCalled();
    actions.simulateAt([11, 48]);
    const { detail } = replay();
    await actions.saveCurrent();
    expect(api.hailEventsSave).toHaveBeenCalledWith({
      name: detail?.summary.name,
      source: "simulation",
      cells: detail?.cells,
    });
    expect(toasts.at(-1)?.title).toMatch(/^„Einzelsturm #\d+“ gespeichert$/);

    api.hailEventsSave.mockRejectedValueOnce(new Error("disk full"));
    await actions.saveCurrent();
    expect(toasts.at(-1)).toMatchObject({
      kind: "error",
      title: "Speichern fehlgeschlagen",
      description: "disk full",
    });
  });

  it("does not store a radar storm a second time", async () => {
    const { actions, api } = mount({ hailEventsGet: async () => stored("r1") });
    await actions.open("r1");
    await actions.saveCurrent();
    expect(api.hailEventsSave).not.toHaveBeenCalled();
  });
});

describe("importing a footprint", () => {
  const file = (content: string, name = "zelle.geojson"): File =>
    new File([content], name);

  it("stores it under the file's name and shows it", async () => {
    const storm = stored("import-1");
    const { actions, api } = mount({
      hailEventsImport: async (name: string) => ({ ...storm.summary, name }),
      hailEventsGet: async () => storm,
    });
    await actions.importFile(file('{"type":"FeatureCollection"}'));
    expect(api.hailEventsImport).toHaveBeenCalledWith(
      "zelle",
      '{"type":"FeatureCollection"}',
    );
    expect(toasts.at(-1)?.title).toBe("„zelle“ importiert");
    expect(replay().detail).toBe(storm);
  });

  it("refuses a file that is too large or empty before it is sent", async () => {
    const { actions, api } = mount();
    const large = file("x");
    Object.defineProperty(large, "size", { value: MAX_FOOTPRINT_BYTES + 1 });
    await actions.importFile(large);
    expect(toasts.at(-1)?.title).toBe("Die Datei ist größer als 20 MB");
    await actions.importFile(file("  \n"));
    expect(toasts.at(-1)?.description).toBe(
      "Die Datei ist kein gültiges JSON.",
    );
    expect(api.hailEventsImport).not.toHaveBeenCalled();
  });

  it.each([
    ["The file is not valid JSON.", "Die Datei ist kein gültiges JSON."],
    [
      "The file has no polygon footprints.",
      "Die Datei enthält keine Polygon-Fußabdrücke in WGS84 (Länge/Breite).",
    ],
    [
      "The file has more than 5000 polygons.",
      "Die Datei enthält zu viele Polygone.",
    ],
    [
      '[{"code":"invalid_type","path":["features"]}]',
      "Erwartet wird eine GeoJSON-FeatureCollection oder ein Feature.",
    ],
    ["Permission denied", "Permission denied"],
  ])("words the failure %s", async (message, description) => {
    const { actions } = mount({
      hailEventsImport: async () => {
        throw new Error(message);
      },
    });
    await actions.importFile(file("{}"));
    expect(toasts.at(-1)).toMatchObject({
      kind: "error",
      title: "Import fehlgeschlagen",
      description,
    });
  });
});

describe("the sites the simulation aims at", () => {
  it("leave out a location without a place", () => {
    resetAppStore({
      dealerships: [bareSite("Ohne Ort", { lat: Number.NaN, lon: Number.NaN })],
    });
    const { actions } = mount();
    expect(actions.simulateWorstTrack()).toBe(false);
  });
});
