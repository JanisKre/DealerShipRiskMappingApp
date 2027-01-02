// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import type L from "leaflet";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BuildingOverlay,
  BuildingOverlaySourceStatus,
} from "@shared/building-overlay";
import type { UsedArea } from "@shared/stock-series";
import type { AnalyzedDealership, HailstormScenario } from "@shared/types";
import { notify } from "@renderer/lib/notify";
import { useStockScanStore } from "@renderer/lib/useStockSeries";
import { useAppStore } from "@renderer/store/appStore";
import {
  CENTER,
  MAP_SIZE,
  credits,
  lot,
  makeDetection,
  makeRisk,
  makeSite,
  pass,
  plain,
  renderOnMap,
  settle,
  shapes,
} from "@renderer/test/renderMap";
import { AccumulationClusterLayer } from "./AccumulationClusterLayer";
import { BuildingLayer } from "./BuildingLayer";
import { CadastreLayer, type ParcelsStatus } from "./CadastreLayer";
import { HailstormScenarioLayer } from "./HailstormScenarioLayer";
import { NearbyInsuredLayer } from "./NearbyInsuredLayer";
import { useBuildingOverlay } from "./useBuildingOverlay";
import { UsedAreaLayer, useUsedArea } from "./UsedAreaLayer";
import { useMapExport } from "./useMapExport";

const { lat, lon } = CENTER;
const attr = (map: L.Map, name: string): (string | null)[] =>
  shapes(map).map((s) => s.getAttribute(name));
const tooltip = (shape: Element): string => {
  fireEvent.mouseOver(shape);
  return plain(document.querySelector(".leaflet-tooltip")?.textContent);
};

describe("cadastral parcels", () => {
  const view = { south: lat - 0.01, west: lon - 0.01, north: lat, east: lon };
  /** Saarland has no open service; the sea has none either. */
  const atSea = { south: 55.5, west: 3, north: 55.6, east: 3.1 };
  const tiles = (): HTMLImageElement[] => [
    ...document.querySelectorAll<HTMLImageElement>("img.leaflet-tile"),
  ];
  const finish = (event: "load" | "error"): void =>
    act(() => {
      for (const tile of tiles())
        if (event === "load") fireEvent.load(tile);
        else fireEvent.error(tile);
    });
  const show = (
    props: Partial<Parameters<typeof CadastreLayer>[0]> = {},
  ): ReturnType<typeof renderOnMap> & {
    status: ReturnType<typeof vi.fn<(s: ParcelsStatus) => void>>;
    set: (next: Partial<Parameters<typeof CadastreLayer>[0]>) => void;
  } => {
    const status = vi.fn<(s: ParcelsStatus) => void>();
    let now = {
      bounds: view,
      zoom: 17,
      overImagery: true,
      onStatus: status,
      ...props,
    };
    const mounted = renderOnMap(<CadastreLayer {...now} />);
    return {
      ...mounted,
      status,
      set: (next) => {
        now = { ...now, ...next };
        mounted.update(<CadastreLayer {...now} />);
      },
    };
  };

  it("loads the parcels of the state in view and says when they are there", () => {
    const { map, status, update } = show();
    expect(status).toHaveBeenLastCalledWith("loading");
    expect(tiles().length).toBeGreaterThan(0);
    for (const tile of tiles())
      expect(decodeURIComponent(tile.src)).toMatch(
        /REQUEST=GetMap.*BBOX=-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+$/,
      );
    expect(credits(map)).toContain("©");
    finish("load");
    expect(status).toHaveBeenLastCalledWith("shown");
    status.mockClear();
    update(null);
    // The line under the switch must not stay on "failed" or "loading".
    expect(status).toHaveBeenLastCalledWith("shown");
  });

  it("says that the service does not answer", () => {
    const { status } = show();
    finish("error");
    expect(status).toHaveBeenLastCalledWith("failed");
  });

  it("asks to zoom in, and says where there is no service", () => {
    const { status, set } = show({ zoom: 15 });
    expect(status).toHaveBeenLastCalledWith("zoomIn");
    set({ zoom: 17, bounds: atSea });
    expect(status).toHaveBeenLastCalledWith("noService");
    expect(tiles()).toHaveLength(0);
  });

  it("waits for the map's view", () => {
    const { status } = show({ bounds: null });
    expect(status).not.toHaveBeenCalled();
    expect(tiles()).toHaveLength(0);
  });

  it("recolours the lines over a light map only", () => {
    const { set } = show();
    expect(document.querySelector(".cadastre-recolor")).toBeNull();
    set({ overImagery: false });
    expect(document.querySelector(".cadastre-recolor")).toBeTruthy();
  });
});

describe("building footprints", () => {
  const ring = lot(lat, lon, 0.0002).coordinates[0] as [number, number][];
  const answer = (
    sources: Partial<
      Record<keyof BuildingOverlay["sources"], BuildingOverlaySourceStatus>
    > = {},
    buildings: BuildingOverlay["buildings"] = [
      { ring, source: "osm", role: "roof", label: "Werkstatt <1>" },
    ],
  ): BuildingOverlay => ({
    buildings,
    sources: {
      tiles: "answered",
      state: "answered",
      osm: "answered",
      heights: "answered",
      ...sources,
    },
    stateName: "Musterland",
    attributions: ["© Landesamt Muster"],
    vehiclesOnRoofs: 0,
    truncated: false,
    radiusM: 100,
  });

  it("fills roofs, outlines decks and dashes canopies", () => {
    const { map } = renderOnMap(
      <BuildingLayer
        interactive
        overlay={answer({}, [
          { ring, source: "osm", role: "roof" },
          { ring, source: "bkg", role: "parking" },
          { ring, source: "heights", role: "canopy" },
        ])}
      />,
    );
    expect(attr(map, "fill")).toEqual(["#7c3aed", "none", "#7c3aed"]);
    expect(attr(map, "stroke-dasharray")).toEqual([null, "5 4", "4 3"]);
  });

  it("says what a building is and where it comes from", () => {
    const state = answer({}, [{ ring, source: "state", role: "deck" }]);
    const { map, update } = renderOnMap(
      <BuildingLayer interactive overlay={answer()} />,
    );
    expect(tooltip(shapes(map)[0])).toBe(
      "Werkstatt <1> · Dach: Treffer hier werden nicht gezählt · OpenStreetMap",
    );
    expect(credits(map)).toContain("OpenStreetMap-Mitwirkende");
    expect(credits(map)).toContain("© Landesamt Muster");
    update(<BuildingLayer interactive overlay={state} />);
    expect(tooltip(shapes(map)[0])).toContain("Land Musterland");
    expect(credits(map)).not.toContain("OpenStreetMap-Mitwirkende");
    update(<BuildingLayer interactive overlay={null} />);
    expect(shapes(map)).toHaveLength(0);
    expect(credits(map)).not.toContain("© Landesamt Muster");
  });

  it("lets clicks through while a map mode needs them", () => {
    const { map } = renderOnMap(
      <BuildingLayer interactive={false} overlay={answer()} />,
    );
    expect(tooltip(shapes(map)[0])).toBe("");
    expect(shapes(map)[0].classList.contains("leaflet-interactive")).toBe(
      false,
    );
  });

  describe("looking them up", () => {
    beforeEach(() => vi.useFakeTimers());
    const site = makeSite("a", {
      detection: makeDetection({
        boxes: [
          { x: 0, y: 0, w: 1, h: 1, score: 1, lat, lon },
          { x: 0, y: 0, w: 1, h: 1, score: 1 },
        ],
      }),
    });
    let state: ReturnType<typeof useBuildingOverlay> | null = null;
    function Probe({
      subject = site,
      enabled = true,
    }: {
      subject?: AnalyzedDealership | null;
      enabled?: boolean;
    }): null {
      const { t } = useTranslation();
      state = useBuildingOverlay(subject, enabled, t);
      return null;
    }
    type Lookup = Window["api"]["buildingOverlay"];

    it("shows the fastest source at once and asks on for the others", async () => {
      const answers = [
        answer({ osm: "pending", heights: "pending" }),
        answer({ heights: "pending" }),
        answer(),
      ];
      const lookups: ((v: BuildingOverlay) => void)[] = [];
      const { api } = renderOnMap(<Probe />, {
        api: {
          buildingOverlay: (() =>
            new Promise((done) => lookups.push(done))) as Lookup,
        },
      });
      expect(state).toEqual({ overlay: null, loading: true });
      for (const [i, loading] of [true, true, false].entries()) {
        await act(async () => lookups[i](answers[i]));
        expect(state).toEqual({ overlay: answers[i], loading });
      }
      const asked = api.buildingOverlay.mock.calls.map(([r]) => r);
      expect(asked.map((r) => r.have.length)).toEqual([0, 2, 3]);
      expect(asked[0]).toMatchObject({ lat, lon, vehicles: [[lon, lat]] });
      // The lot reaches about 56 m; the area has a margin around it.
      expect(asked[0].radiusM).toBeGreaterThan(56);
    });

    it("stops when a source never answers", async () => {
      const { api } = renderOnMap(<Probe />, {
        api: { buildingOverlay: async () => answer({ osm: "pending" }) },
      });
      await pass(0);
      await pass(0);
      expect(api.buildingOverlay).toHaveBeenCalledTimes(2);
      expect(state?.loading).toBe(false);
    });

    it("covers a lot of several parts", async () => {
      const far = lot(lat, lon + 0.003).coordinates;
      const { api } = renderOnMap(
        <Probe
          subject={{
            ...site,
            boundary: {
              ...site.boundary!,
              polygon: {
                type: "MultiPolygon",
                coordinates: [lot().coordinates, far] as [number, number][][][],
              },
            },
          }}
        />,
        { api: { buildingOverlay: async () => answer() } },
      );
      await pass(0);
      expect(api.buildingOverlay.mock.calls[0][0].radiusM).toBeGreaterThan(240);
    });

    it("says that it loads after half a second, and when it failed", async () => {
      const progress = vi.spyOn(notify, "progress");
      const error = vi.spyOn(notify, "error");
      let fail: (reason: Error) => void = () => {};
      renderOnMap(<Probe />, {
        api: {
          buildingOverlay: (() =>
            new Promise((_done, no) => (fail = no))) as Lookup,
        },
      });
      await pass(499);
      expect(progress).not.toHaveBeenCalled();
      await pass(1);
      expect(progress.mock.calls[0][0]).toBe("Gebäudeumrisse werden geladen…");
      await act(async () => fail(new Error("offline")));
      expect(error.mock.calls[0][0]).toBe(
        "Die Gebäude-Ebene konnte nicht geladen werden",
      );
      expect(state).toEqual({ overlay: null, loading: false });
    });

    it("asks for nothing while it is off or without a site", async () => {
      const error = vi.spyOn(notify, "error");
      const { api, update } = renderOnMap(<Probe enabled={false} />, {
        api: {
          buildingOverlay: async () => {
            throw new Error("offline");
          },
        },
      });
      update(<Probe subject={null} />);
      expect(api.buildingOverlay).not.toHaveBeenCalled();
      // Switched off before the answer: no message about it.
      update(<Probe />);
      update(<Probe enabled={false} />);
      await pass(0);
      expect(api.buildingOverlay).toHaveBeenCalledTimes(1);
      expect(error).not.toHaveBeenCalled();
      expect(state).toEqual({ overlay: null, loading: false });
    });
  });
});

describe("used area", () => {
  const area: UsedArea = {
    images: 4,
    cellM: 5,
    originLat: lat,
    originLon: lon,
    cells: [
      { i: 0, j: 0, hits: 4 },
      { i: 1, j: 0, hits: 1 },
    ],
  };
  const site = makeSite("a");
  let status: ReturnType<typeof useUsedArea>["status"] = null;
  function Probe({ enabled = true }: { enabled?: boolean }): ReactNode {
    const used = useUsedArea(site, enabled, 0.4);
    status = used.status;
    return <UsedAreaLayer area={used.area} />;
  }
  beforeEach(() => useAppStore.setState({ sessionId: "s1" }));

  it("shades cells by how often vehicles stood there", async () => {
    const { api, map, update } = renderOnMap(<Probe />, {
      api: { stockUsedArea: async () => area },
    });
    expect(status).toEqual({ kind: "loading" });
    await settle();
    expect(api.stockUsedArea).toHaveBeenCalledWith({
      sessionId: "s1",
      siteId: "a",
      lat,
      lon,
      outlines: { current: site.boundary!.polygon, periods: [] },
      threshold: 0.4,
    });
    expect(status).toEqual({ kind: "shown", images: 4 });
    expect(attr(map, "fill-opacity").map(Number)).toEqual([
      expect.closeTo(0.72),
      expect.closeTo(0.27),
    ]);
    // A new count of the series reads the grid again.
    act(() => useStockScanStore.setState({ revision: { a: 1 } }));
    await settle();
    expect(api.stockUsedArea).toHaveBeenCalledTimes(2);
    update(<Probe enabled={false} />);
    expect(shapes(map)).toHaveLength(0);
    expect(status).toBeNull();
  });

  it("draws nothing from too few images", async () => {
    const { map } = renderOnMap(<Probe />, {
      api: { stockUsedArea: async () => ({ ...area, images: 2 }) },
    });
    await settle();
    expect(status).toEqual({ kind: "few", images: 2 });
    expect(shapes(map)).toHaveLength(0);
  });

  it("says when the grid cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderOnMap(<Probe />, {
      api: {
        stockUsedArea: async () => {
          throw new Error("database locked");
        },
      },
    });
    await settle();
    expect(status).toEqual({ kind: "failed" });
  });
});

describe("accumulation", () => {
  it("circles locations close together and filters by a click", () => {
    const near = [
      makeSite("a"),
      makeSite("b", { lat: lat + 0.01, risk: makeRisk({ eal: 3000 }) }),
    ];
    const { map, update } = renderOnMap(
      <AccumulationClusterLayer dealerships={near} />,
      { zoom: 12 },
    );
    expect(shapes(map)).toHaveLength(1);
    const [circle] = shapes(map);
    const text = tooltip(circle);
    expect(text).toContain("2 Standorte · Hagelzone");
    expect(text).toContain("Hagel-EAL: 15.000 €");
    expect(text).toContain("Exposure: 1.800.000 €");

    fireEvent.click(circle);
    const id = useAppStore.getState().filters.clusterId;
    expect(text.startsWith(id!)).toBe(true);
    expect(circle.getAttribute("stroke-width")).toBe("3");
    fireEvent.click(circle);
    expect(useAppStore.getState().filters.clusterId).toBeNull();

    update(
      <AccumulationClusterLayer
        dealerships={[near[0], makeSite("c", { lat: lat + 3 })]}
      />,
    );
    expect(shapes(map)).toHaveLength(0);
  });

  it("marks the insured neighbours of the selected location", () => {
    const a = makeSite("a");
    const b = makeSite("b", { insured: true, lat: lat + 0.02 });
    const c = makeSite("c", { insured: false, lat: lat - 0.02 });
    const far = makeSite("d", { insured: true, lat: lat + 1 });
    const { map, update } = renderOnMap(
      <NearbyInsuredLayer
        subject={a}
        dealerships={[a, b, c, far]}
        radiusKm={10}
      />,
      { zoom: 11 },
    );
    const [ring, neighbour, ...rest] = shapes(map);
    expect(rest).toHaveLength(0);
    expect(ring.getAttribute("stroke-dasharray")).toBe("6 6");
    const text = tooltip(neighbour);
    expect(text).toContain("Autohaus B");
    expect(text).toContain("2,2 km");
    expect(text).toContain("900.000 €");
    update(
      <NearbyInsuredLayer subject={null} dealerships={[b]} radiusKm={10} />,
    );
    expect(shapes(map)).toHaveLength(0);
  });

  it("draws a hail corridor in the colour of its strength", () => {
    const scenario: HailstormScenario = {
      id: "h1",
      name: "Testkorridor",
      pathCoordinates: [
        [lon - 0.05, lat],
        [lon + 0.05, lat],
      ],
      widthKm: 2,
      intensityLevel: "EXTREME",
      returnPeriodYears: 100,
      exposureMultiplier: 1,
      modelVersion: "test",
    };
    const { map, update } = renderOnMap(
      <HailstormScenarioLayer scenario={scenario} />,
      { zoom: 12 },
    );
    expect(attr(map, "fill")).toEqual(["#dc2626", "none"]);
    expect(attr(map, "stroke")).toEqual(["none", "#dc2626"]);
    update(<HailstormScenarioLayer scenario={null} />);
    expect(shapes(map)).toHaveLength(0);
  });
});

describe("exporting the map picture", () => {
  function Export(): ReactNode {
    const { t } = useTranslation();
    const { capturing, exportMap } = useMapExport(t);
    return (
      <>
        <button disabled={capturing} onClick={() => void exportMap("save")}>
          save
        </button>
        <button onClick={() => void exportMap("clipboard")}>copy</button>
      </>
    );
  }
  const press = async (name: string): Promise<void> => {
    fireEvent.click(screen.getByRole("button", { name }));
    await settle();
  };

  it("captures exactly the map and says where the picture went", async () => {
    const exported = vi.spyOn(notify, "exported");
    const success = vi.spyOn(notify, "success");
    const { api } = renderOnMap(<Export />, {
      api: {
        captureMap: async (_rect, mode) =>
          mode === "save" ? { ok: true, path: "karte.png" } : { ok: true },
      } as Partial<Window["api"]>,
    });
    await press("save");
    expect(api.captureMap).toHaveBeenCalledWith(
      { x: 0, y: 0, ...MAP_SIZE },
      "save",
      "de",
    );
    expect(exported).toHaveBeenCalledWith("map.page.mapSaved", "karte.png");
    await press("copy");
    expect(success).toHaveBeenCalledWith(
      "Kartenbild in die Zwischenablage kopiert",
    );
  });

  it("says when the picture could not be made", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(notify, "error");
    renderOnMap(<Export />, {
      api: {
        captureMap: async () => {
          throw new Error("no window");
        },
      },
    });
    await press("save");
    await press("copy");
    expect(error.mock.calls.map(([title]) => title)).toEqual([
      "Das Kartenbild konnte nicht gespeichert werden",
      "Das Kartenbild konnte nicht kopiert werden",
    ]);
    expect(screen.getByRole("button", { name: "save" })).toHaveProperty(
      "disabled",
      false,
    );
  });
});
