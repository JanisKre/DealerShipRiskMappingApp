// @vitest-environment jsdom
// Geoman extends the global Leaflet, so Leaflet comes first.
import type L from "leaflet";
import "leaflet";
import "@geoman-io/leaflet-geoman-free";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import i18n from "@renderer/i18n";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  CENTER,
  clickGround,
  makeSite,
  renderOnMap,
} from "@renderer/test/renderMap";
import {
  FitBounds,
  GeomanLanguage,
  MapResizer,
  MapViewReporter,
  ZoomControl,
  type FitRequest,
} from "./mapControls";
import { DEFAULT_VIEW, ViewPersistence } from "./ViewPersistence";
import type { AnalyzedDealership } from "@shared/types";

const { lat, lon } = CENTER;

describe("reporting the view", () => {
  it("gives centre, zoom and visible area at first and after each move", () => {
    const view = vi.fn();
    const bounds = vi.fn();
    const { map } = renderOnMap(
      <MapViewReporter onChange={view} onBounds={bounds} />,
      { zoom: 22 },
    );
    // No image source goes deeper than 19.
    expect(view.mock.lastCall![0].zoom).toBeLessThan(22);
    act(() => void map.setView([lat + 0.1, lon], 14, { animate: false }));
    expect(view).toHaveBeenLastCalledWith({
      lat: expect.closeTo(lat + 0.1, 4),
      lon: expect.closeTo(lon, 4),
      zoom: 14,
    });
    const area = bounds.mock.lastCall![0];
    expect(area.south).toBeLessThan(lat + 0.1);
    expect(area.north).toBeGreaterThan(lat + 0.1);
    expect(area.west).toBeLessThan(lon);
    expect(area.east).toBeGreaterThan(lon);
  });
});

describe("the map's controls", () => {
  it("zooms with the buttons, and a click on them is none on the map", () => {
    const { map } = renderOnMap(<ZoomControl />, { zoom: 10 });
    const clicked = vi.fn();
    map.on("click", clicked);
    fireEvent.click(screen.getByRole("button", { name: "Vergrößern" }));
    expect(map.getZoom()).toBe(11);
    fireEvent.click(screen.getByRole("button", { name: "Verkleinern" }));
    fireEvent.click(screen.getByRole("button", { name: "Verkleinern" }));
    expect(map.getZoom()).toBe(9);
    expect(clicked).not.toHaveBeenCalled();
    clickGround(map, lat, lon);
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("follows the size of its panel", () => {
    let resized: () => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe = vi.fn();
        disconnect = disconnect;
      },
    );
    const { map, update } = renderOnMap(<MapResizer />);
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(400);
    expect(map.getSize().x).toBe(800);
    act(() => resized());
    expect(map.getSize().x).toBe(400);
    update(null);
    expect(disconnect).toHaveBeenCalled();
  });

  it("gives the drawing tools the language of the app", async () => {
    const { map } = renderOnMap(<GeomanLanguage />);
    const setLang = vi.spyOn(map.pm, "setLang");
    await act(async () => void (await i18n.changeLanguage("fr")));
    expect(setLang).toHaveBeenLastCalledWith("fr");
    await act(async () => void (await i18n.changeLanguage("en")));
    expect(setLang).toHaveBeenLastCalledWith("en");
  });
});

describe("fitting an area", () => {
  const request: FitRequest = {
    bounds: [
      [lat - 0.001, lon - 0.001],
      [lat + 0.001, lon + 0.001],
    ],
  };
  const frame = (
    overlays?: () => { top: number; right: number },
  ): { top: number; right: number; bottom: number } => {
    const { map, unmount } = renderOnMap(
      <FitBounds request={request} overlays={overlays} />,
      { zoom: 6 },
    );
    const corner = map.latLngToContainerPoint(request.bounds[1]);
    const low = map.latLngToContainerPoint(request.bounds[0]);
    const at = {
      top: corner.y,
      right: map.getSize().x - corner.x,
      bottom: map.getSize().y - low.y,
    };
    unmount();
    return at;
  };

  it("keeps it clear of what covers the map", () => {
    expect(frame().top).toBeGreaterThanOrEqual(159);
    const covered = frame(() => ({ top: 250, right: 300 }));
    expect(covered.top).toBeGreaterThanOrEqual(273);
    expect(covered.right).toBeGreaterThanOrEqual(323);
  });

  it("leaves room for it, however much covers the map", () => {
    const covered = frame(() => ({ top: 5000, right: 5000 }));
    expect(covered.top).toBeLessThan(600);
    expect(covered.bottom).toBeGreaterThan(0);
    expect(covered.right).toBeLessThan(800);
  });

  it("does nothing without a request", () => {
    const { map } = renderOnMap(<FitBounds request={null} />, { zoom: 6 });
    expect(map.getZoom()).toBe(6);
  });
});

describe("what the map shows of the portfolio", () => {
  const sites = [
    makeSite("a", { lat: 51, lon: 10 }),
    makeSite("b", { lat: 53, lon: 11 }),
    makeSite("c", { lat: 49, lon: 9 }),
  ];
  const view = (
    dealerships: AnalyzedDealership[],
    more: Partial<Parameters<typeof ViewPersistence>[0]> = {},
  ): React.JSX.Element => (
    <ViewPersistence
      dealerships={dealerships}
      selectedId={null}
      lastAddedIds={[]}
      onSelect={() => {}}
      {...more}
    />
  );
  const centre = (map: L.Map): [number, number] => {
    const c = map.getCenter();
    return [Number(c.lat.toFixed(2)), Number(c.lng.toFixed(2))];
  };
  const inView = (map: L.Map, ...shown: AnalyzedDealership[]): boolean =>
    shown.every((d) => map.getBounds().contains([d.lat, d.lon]));

  it("goes to the selected location without zooming out again", () => {
    const { map, update } = renderOnMap(view(sites, { selectedId: "a" }), {
      zoom: 6,
    });
    expect([centre(map), map.getZoom()]).toEqual([[51, 10], 15]);
    act(() => void map.setZoom(18, { animate: false }));
    update(view(sites, { selectedId: "b" }));
    expect([centre(map), map.getZoom()]).toEqual([[53, 11], 18]);
    update(view(sites, { selectedId: "deleted" }));
    expect(centre(map)).toEqual([53, 11]);
  });

  it("widens with each new location until the user moves the map", () => {
    const added = ["a", "b", "c"];
    const show = (...found: AnalyzedDealership[]): React.JSX.Element =>
      view(found, { lastAddedIds: added });
    const { map, update } = renderOnMap(show(sites[0]), { zoom: 6 });
    expect([centre(map), map.getZoom()]).toEqual([[51, 10], 15]);
    update(show(sites[0], sites[1]));
    expect(inView(map, sites[0], sites[1])).toBe(true);
    act(() => void map.setView([40, 0], 12, { animate: false }));
    fireEvent.wheel(map.getContainer());
    update(show(...sites));
    expect(centre(map)).toEqual([40, 0]);
  });

  it("shows the locations asked for elsewhere, once", () => {
    const { map } = renderOnMap(view(sites), { zoom: 6 });
    act(() => useAppStore.setState({ mapFocusIds: ["b"] }));
    expect([centre(map), map.getZoom()]).toEqual([[53, 11], 15]);
    expect(useAppStore.getState().mapFocusIds).toBeNull();
    act(() => useAppStore.setState({ mapFocusIds: ["a", "c"] }));
    expect(inView(map, sites[0], sites[2])).toBe(true);
    // With the radius of an accumulation its whole circle is in view.
    act(() =>
      useAppStore.setState({ mapFocusIds: ["b"], mapFocusRadiusKm: 10 }),
    );
    expect(map.getBounds().contains([53.09, 11])).toBe(true);
    expect(map.getZoom()).toBeLessThan(13);
  });

  it("remembers the view the user leaves", () => {
    useAppStore.setState({ sessionId: "s1" });
    const { map } = renderOnMap(view(sites), { zoom: 6 });
    act(() => void map.setView([50, 8], 12, { animate: false }));
    expect(useMapStore.getState().view).toEqual({
      center: [expect.closeTo(50, 3), expect.closeTo(8, 3)],
      zoom: 12,
      sessionId: "s1",
    });
  });

  it("shows the other portfolio after a switch, Germany when it is empty", () => {
    useAppStore.setState({ sessionId: "s1" });
    const { map, update } = renderOnMap(view([sites[0]]), { zoom: 15 });
    act(() => {
      useAppStore.setState({ sessionId: "s2" });
      update(view([]));
    });
    expect([centre(map), map.getZoom()]).toEqual([
      DEFAULT_VIEW.center,
      DEFAULT_VIEW.zoom,
    ]);
    update(view([sites[1], sites[2]]));
    expect(inView(map, sites[1], sites[2])).toBe(true);
    expect(map.getZoom()).toBeGreaterThanOrEqual(6);
  });

  it("steps through the filtered list with the arrow keys", () => {
    const select = vi.fn();
    const keyboardOrder = [sites[2], sites[0]];
    const shown = (selectedId: string | null): React.JSX.Element =>
      view(sites, { keyboardOrder, selectedId, onSelect: select });
    const { map, update } = renderOnMap(shown(null), { zoom: 6 });
    const press = (key: string): string => {
      fireEvent.keyDown(map.getContainer(), { key });
      return select.mock.lastCall?.[0];
    };
    expect(press("ArrowDown")).toBe("c");
    update(shown("c"));
    expect(press("ArrowDown")).toBe("a");
    expect(press("ArrowUp")).toBe("a");
    select.mockClear();
    press("x");
    update(view([], { keyboardOrder: [], onSelect: select }));
    press("ArrowDown");
    expect(select).not.toHaveBeenCalled();
  });
});
