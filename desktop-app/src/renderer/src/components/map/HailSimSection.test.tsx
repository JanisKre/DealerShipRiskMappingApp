// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  summarizeEvent,
  type HailEventCell,
  type HailEventDetail,
  type HailEventList,
  type HailEventSource,
} from "@shared/hail-events";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { makeSite, plain, settle } from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { HailSimSection } from "./HailSimSection";

const store = (): ReturnType<typeof useHailReplayStore.getState> =>
  useHailReplayStore.getState();
const text = (): string => plain(document.body.textContent);
const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const slider = (name: RegExp): HTMLElement =>
  screen.getByRole("slider", { name });
const more = (name: RegExp): void => {
  fireEvent.keyDown(slider(name), { key: "ArrowRight" });
};
const option = (name: string): void => {
  fireEvent.click(screen.getByRole("radio", { name }));
};
/** Its settings come from disk, so the first render settles. */
const show = async (
  api: Partial<Window["api"]> = {},
): Promise<ReturnType<typeof renderWithProviders>> => {
  const result = renderWithProviders(<HailSimSection />, { api });
  await settle();
  return result;
};

const sites = [
  makeSite("a", { lat: 51, lon: 10, insured: true }),
  makeSite("b", { lat: 51.05, lon: 10.2, insured: true }),
];

describe("a new storm", () => {
  beforeEach(() => useAppStore.setState({ dealerships: sites }));

  it("is aimed at the portfolio, then rolled again", async () => {
    await show();
    fireEvent.click(button("Auf mein Portfolio"));
    const first = store().detail!.summary;
    expect(first.source).toBe("simulation");
    expect(first.name).toMatch(/^Unwetter auf Portfolio #\d+$/);
    expect(store().playing).toBe(true);
    fireEvent.click(button("Neu würfeln"));
    expect(store().detail!.summary.id).not.toBe(first.id);
  });

  it("takes the worst track through the locations", async () => {
    await show();
    fireEvent.click(button("Ungünstigste Zugbahn"));
    expect(store().detail!.summary.name).toMatch(/^Ungünstigste Zugbahn #/);
    expect(store().recipe?.kind).toBe("through");
  });

  it("changes the storm on the map with every setting", async () => {
    await show();
    fireEvent.click(button("Auf mein Portfolio"));
    const before = store();
    fireEvent.click(button("Weitere Einstellungen"));
    more(/^Zugrichtung/);
    more(/^Zuggeschwindigkeit/);
    more(/^Dauer/);
    more(/Hagelunwetter$/);
    option("Extrem");
    const after = store();
    expect(after.sim).toMatchObject({
      headingDeg: before.sim.headingDeg + 5,
      speedKmh: before.sim.speedKmh + 5,
      durationMin: before.sim.durationMin + 10,
      storms: before.sim.storms + 1,
      strength: "extreme",
    });
    expect(after.detail!.summary.id).toBe(before.detail!.summary.id);
    expect(after.detail!.cells).not.toEqual(before.detail!.cells);
    expect(text()).toContain("Großhagel · Zelle bis");
    // A second click on the active option keeps it.
    option("Extrem");
    expect(store().sim.strength).toBe("extreme");
  });

  it("only offers storms over Germany without a portfolio", async () => {
    useAppStore.setState({ dealerships: [] });
    await show();
    for (const name of ["Auf mein Portfolio", "Ungünstigste Zugbahn"])
      expect(button(name)).toHaveProperty("disabled", true);
    expect(text()).toContain("braucht es Standorte mit Koordinaten");
    fireEvent.click(button("Zufällig über Deutschland"));
    expect(store().detail!.summary.name).toMatch(/^Unwetterlage #/);
  });

  it("waits for a start point on the map", async () => {
    await show();
    option("Startpunkt");
    fireEvent.click(button("Startpunkt per Klick"));
    expect(store().mapMode).toBe("pickStart");
    fireEvent.click(button("Abbrechen"));
    expect(store().mapMode).toBeNull();
  });
});

describe("a line on the map", () => {
  const line = async (): Promise<void> => {
    await show();
    option("Linie");
  };
  const asCorridor = (): void => {
    fireEvent.click(screen.getByRole("checkbox", { name: /^Statischer/ }));
  };

  it("is drawn as a storm's track at first", async () => {
    await line();
    expect(text()).toContain("zieht in 5-Minuten-Schritten entlang der Linie");
    fireEvent.click(button("Zugbahn einzeichnen"));
    expect(store()).toMatchObject({ mapMode: "draw", draw: { kind: "track" } });
    // Another kind of line starts over.
    asCorridor();
    expect(store()).toMatchObject({
      mapMode: null,
      draw: { kind: "corridor" },
    });
    asCorridor();
    expect(store().draw.kind).toBe("track");
  });

  it("keeps the settings for the next corridor", async () => {
    await line();
    asCorridor();
    more(/^Breite/);
    option("Niedrig");
    fireEvent.click(button("Weitere Einstellungen"));
    option("10 Jahre");
    more(/^Exposure/);
    expect(store().corridor).toEqual({
      widthKm: 21,
      intensityLevel: "LOW",
      returnPeriodYears: 10,
      exposureMultiplier: expect.closeTo(1.1),
    });
    fireEvent.click(button("Korridor einzeichnen"));
    expect(store().mapMode).toBe("draw");
  });

  it("changes the corridor on the map at once", async () => {
    useAppStore.setState({
      scenario: {
        id: "k",
        name: "Testkorridor",
        pathCoordinates: [
          [10, 51],
          [11, 51],
        ],
        widthKm: 40,
        intensityLevel: "HIGH",
        modelVersion: "test",
      },
    });
    await line();
    asCorridor();
    expect(text()).toContain("Breite: 40 km");
    const rate = text().match(/Schadensatz [\d,.]+ ?%/)?.[0];
    expect(rate).toBeTruthy();
    more(/^Breite/);
    option("Extrem");
    expect(useAppStore.getState().scenario).toMatchObject({
      name: "Testkorridor",
      widthKm: 41,
      intensityLevel: "EXTREME",
    });
    expect(text()).not.toContain(rate);
    expect(button("Korridor neu zeichnen")).toBeTruthy();
  });
});

describe("real and saved storms", () => {
  const T0 = Date.UTC(2026, 5, 12, 12);
  const cells: HailEventCell[] = [
    {
      t: T0,
      track: 0,
      c: "large",
      d: 60,
      p: [10, 51],
      b: [9.98, 50.98, 10.02, 51.02],
      r: [[9.98, 50.98, 10.02, 50.98, 10.02, 51.02]],
    },
  ];
  const detail = (
    id: string,
    source: HailEventSource,
    name: string | null = null,
  ): HailEventDetail => ({
    summary: summarizeEvent(id, source, name, true, cells),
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
  const stored = [
    detail("r1", "radar"),
    detail("d1", "radklim"),
    detail("s1", "simulation", "Mein Sturm"),
    detail("i1", "import"),
  ];
  const list = (events = stored): HailEventList => ({
    events: events.map((e) => e.summary),
    archiveFrom: null,
    archiveTo: null,
    steps: 0,
    synced: true,
    syncing: false,
  });
  const open = async (
    api: Partial<Window["api"]> = {},
  ): Promise<ReturnType<typeof renderWithProviders>> => {
    store().setTab("open");
    return show({
      hailEventsList: async () => list(),
      hailEventsGet: async (id) =>
        stored.find((e) => e.summary.id === id) ?? null,
      ...api,
    });
  };
  const rows = (): string[] =>
    within(screen.getByRole("list", { name: "Gespeicherte Ereignisse" }))
      .getAllByRole("listitem")
      .map((row) => plain(row.textContent));
  const press = async (name: string | RegExp): Promise<void> => {
    fireEvent.click(button(name));
    await settle();
  };

  it("are listed with their source, known days first", async () => {
    await open();
    const [known, radar, day, own, imported] = rows();
    expect(known).toContain("„Andreas“ · 28.07.2013");
    expect(radar).toMatch(/12\.0?6\.2026.*Großhagel.*Radar$/);
    expect(day).toMatch(/12\.0?6\.2026.*Historisch$/);
    expect(own).toBe("Mein SturmSimuliert");
    expect(imported).toBe("Importierter FußabdruckImport");
    expect(text()).toContain("Das Radar-Archiv ist noch leer.");
    // The radar archive is no one's to delete.
    expect(screen.getAllByRole("button", { name: /löschen$/ })).toHaveLength(3);
  });

  it("is opened and played", async () => {
    const { api } = await open();
    await press(/^Mein Sturm/);
    expect(api.hailEventsGet).toHaveBeenCalledWith("s1");
    expect(store().detail?.summary.id).toBe("s1");
    expect(button(/^Mein Sturm/).getAttribute("aria-current")).toBe("true");
  });

  it("says when one is gone or cannot be read", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(notify, "error");
    let gone = true;
    const { api } = await open({
      hailEventsGet: async () => {
        if (gone) return null;
        throw new Error("database locked");
      },
    });
    await press(/^Mein Sturm/);
    expect(error).toHaveBeenLastCalledWith(
      "Dieses Ereignis ist nicht mehr vorhanden",
    );
    expect(api.hailEventsList).toHaveBeenCalledTimes(2);
    gone = false;
    await press(/^Mein Sturm/);
    expect(error).toHaveBeenLastCalledWith(
      "Das Ereignis konnte nicht geladen werden",
    );
    expect(store().detail).toBeNull();
  });

  it("is deleted only after a question", async () => {
    const { api } = await open({ hailEventsDelete: async () => true });
    await press(/^Mein Sturm/);
    await press("Ereignis Mein Sturm löschen");
    expect(
      screen.getByRole("dialog", { name: "Ereignis Mein Sturm löschen?" }),
    ).toBeTruthy();
    await press("Abbrechen");
    expect(api.hailEventsDelete).not.toHaveBeenCalled();
    await press("Ereignis Mein Sturm löschen");
    await press("Löschen");
    expect(api.hailEventsDelete).toHaveBeenCalledWith("s1");
    // The one on the map goes with it.
    expect(store().detail).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("loads a known storm day from the weather service", async () => {
    const day = detail("radklim-20130728", "radklim");
    let loaded: (value: HailEventDetail["summary"]) => void = () => {};
    const { api } = await open({
      hailEventsList: async () => list([]),
      hailEventsGet: async () => day,
      hailEventsLoadHistoric: () => new Promise((done) => (loaded = done)),
    });
    expect(text()).toContain("Noch keine gespeicherten Hagelunwetter");
    await press(/^„Andreas“/);
    expect(api.hailEventsLoadHistoric).toHaveBeenCalledWith("2013-07-28");
    expect(button("Laden")).toHaveProperty("disabled", true);
    await act(async () => loaded(day.summary));
    await settle();
    expect(store().detail?.summary.id).toBe("radklim-20130728");
    expect(store().speed).toBe("fast");
    expect(button("Laden")).toHaveProperty("disabled", false);
  });

  it("says when the day cannot be loaded", async () => {
    const error = vi.spyOn(notify, "error");
    const { api } = await open({
      hailEventsLoadHistoric: async () => {
        throw new Error("offline");
      },
    });
    act(() => store().setHistoricDay("2021-06-23"));
    await press("Laden");
    expect(api.hailEventsLoadHistoric).toHaveBeenCalledWith("2021-06-23");
    expect(error.mock.calls[0][0]).toBe("Der Tag konnte nicht geladen werden");
  });

  it("says when the list cannot be loaded, and tries again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let broken = true;
    await open({
      hailEventsList: async () => {
        if (broken) throw new Error("database locked");
        return {
          ...list(),
          archiveFrom: "2026-05-01T10:00:00Z",
          archiveTo: "2026-06-30T10:00:00Z",
          steps: 1234,
        };
      },
    });
    expect(screen.getByRole("alert").textContent).toContain(
      "konnten nicht geladen werden",
    );
    broken = false;
    await press("Ereignisliste aktualisieren");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(text()).toContain("1.234 Radarschritte");
    expect(rows()).toHaveLength(5);
  });

  describe("importing a footprint", () => {
    const choose = async (content: string): Promise<void> => {
      const input =
        document.querySelector<HTMLInputElement>("input[type=file]")!;
      const file = new File([content], "hagel.geojson");
      // jsdom's File has no text().
      file.text = async () => content;
      fireEvent.change(input, { target: { files: [file] } });
      await settle();
    };

    it("adds it to the list and shows it", async () => {
      const success = vi.spyOn(notify, "success");
      const imported = detail("i1", "import", "hagel");
      const { api } = await open({
        hailEventsImport: async () => imported.summary,
      });
      const pick = vi
        .spyOn(HTMLInputElement.prototype, "click")
        .mockImplementation(() => {});
      await press("GeoJSON importieren");
      expect(pick).toHaveBeenCalledTimes(1);
      await choose('{"type":"FeatureCollection"}');
      expect(api.hailEventsImport).toHaveBeenCalledWith(
        "hagel",
        '{"type":"FeatureCollection"}',
      );
      expect(success).toHaveBeenCalledWith("„hagel“ importiert");
      expect(store().detail?.summary.id).toBe("i1");
    });

    it("says what is wrong with a file", async () => {
      const error = vi.spyOn(notify, "error");
      const { api } = await open({
        hailEventsImport: async () => {
          throw new Error("The file has no polygon footprints");
        },
      });
      await choose("  ");
      expect(api.hailEventsImport).not.toHaveBeenCalled();
      await choose("{}");
      expect(error.mock.calls).toEqual([
        [
          "Import fehlgeschlagen",
          { description: "Die Datei ist kein gültiges JSON." },
        ],
        [
          "Import fehlgeschlagen",
          {
            description: expect.stringContaining("keine Polygon-Fußabdrücke"),
          },
        ],
      ]);
    });
  });
});
