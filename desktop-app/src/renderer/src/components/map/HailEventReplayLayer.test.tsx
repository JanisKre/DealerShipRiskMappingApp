// @vitest-environment jsdom
import { act, fireEvent } from "@testing-library/react";
import type L from "leaflet";
import { beforeEach, describe, expect, it } from "vitest";
import {
  summarizeEvent,
  type HailEventCell,
  type HailEventDetail,
} from "@shared/hail-events";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import {
  at,
  REDRAWN_MS,
  clickGround,
  drawn,
  makeSite,
  wait,
  renderOnMap,
  shapes,
} from "@renderer/test/renderMap";
import { HailEventReplayLayer } from "./HailEventReplayLayer";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 5, 12, 16);
/** Cells every five minutes, 7 km apart, on as many tracks as given. */
const storm = (tracks = 1, timed = true): HailEventDetail => {
  const cells = [0, 1, 2].flatMap((i) =>
    Array.from({ length: tracks }, (_, track): HailEventCell => {
      const [w, e] = [9.985 + i * 0.1, 10.015 + i * 0.1];
      const s = 50.99 + track * 0.05;
      return {
        t: T0 + i * 5 * MINUTE,
        track,
        c: "hail",
        d: 50,
        p: [10 + i * 0.1, s + 0.01],
        b: [w, s, e, s + 0.02],
        r: [[w, s, e, s, e, s + 0.02, w, s + 0.02]],
      };
    }),
  );
  return {
    summary: summarizeEvent(`ev-${tracks}`, "simulation", "Test", timed, cells),
    cells,
    evidence: {
      source: "",
      retrievedAt: "",
      method: "",
      confidence: 0.4,
      fallbackUsed: false,
      limitations: [],
    },
  };
};
const store = (): ReturnType<typeof useHailReplayStore.getState> =>
  useHailReplayStore.getState();
const arrows = (map: L.Map): SVGPathElement[] =>
  shapes(map).filter((p) => p.getAttribute("transform")?.startsWith("rotate"));
const handle = (): HTMLElement =>
  document.querySelector<HTMLElement>(".map-handle")!.parentElement!;

/** What the canvas shows after its next frame. */
const painted = async (
  change: () => void = () => {},
): Promise<{ fills: number; rings: number }> => {
  await wait(REDRAWN_MS);
  drawn.length = 0;
  act(change);
  await wait(REDRAWN_MS);
  const count = (method: string): number =>
    drawn.filter((call) => call.method === method).length;
  return { fills: count("fill"), rings: count("arc") };
};

beforeEach(() => {
  useHailReplayStore.setState({ radiusKm: 0 });
});

describe("a storm on the map", () => {
  it("is brought into view with the direction it moves in", () => {
    const { map } = renderOnMap(<HailEventReplayLayer />, { zoom: 5 });
    act(() => store().setDetail(storm()));
    expect(map.getBounds().contains([51, 10])).toBe(true);
    expect(map.getBounds().contains([51, 10.2])).toBe(true);
    expect(map.getZoom()).toBeGreaterThan(8);
    const [arrow, ...more] = arrows(map);
    expect(more).toHaveLength(0);
    // East.
    expect(arrow.getAttribute("transform")).toBe("rotate(90 8 8)");
  });

  it("has no arrows on a radar day with many storms", () => {
    const { map } = renderOnMap(<HailEventReplayLayer />);
    act(() => store().setDetail(storm(30)));
    expect(arrows(map)).toHaveLength(0);
  });

  it("leaves a growing trail that shrinks when played back", async () => {
    renderOnMap(<HailEventReplayLayer />, { center: [51, 10.1], zoom: 9 });
    act(() => store().setDetail(storm()));
    const show = (minutes: number): Promise<{ fills: number }> =>
      painted(() => store().setTime(T0 + minutes * MINUTE));
    const start = (await show(0)).fills;
    const end = (await show(10)).fills;
    expect(end).toBeGreaterThan(start);
    expect((await show(0)).fills).toBeLessThan(end);
  });

  it("rings the locations once they are reached", async () => {
    useAppStore.setState({
      dealerships: [makeSite("b", { lat: 51, lon: 10.2, insured: true })],
    });
    const opacities: number[] = [];
    const { map } = renderOnMap(<HailEventReplayLayer />, {
      center: [51, 10.1],
      zoom: 9,
    });
    act(() => store().setDetail(storm()));
    const ring = (): number => {
      let opacity = -1;
      map.eachLayer((layer) => {
        const { options } = layer as L.CircleMarker;
        if ("getRadius" in layer) opacity = options.opacity!;
      });
      return opacity;
    };
    for (const minutes of [0, 9, 10, 60]) {
      act(() => store().setTime(T0 + minutes * MINUTE));
      opacities.push(ring());
    }
    expect(opacities).toEqual([0, 0, 0.9, 0.9]);
  });

  it("shows a footprint without times as a whole", async () => {
    useAppStore.setState({
      dealerships: [makeSite("b", { lat: 51, lon: 10.2, insured: true })],
    });
    renderOnMap(<HailEventReplayLayer />, { center: [51, 10.1], zoom: 9 });
    const { fills, rings } = await painted(() =>
      store().setDetail(storm(1, false)),
    );
    expect(fills).toBeGreaterThanOrEqual(3);
    expect(rings).toBeGreaterThan(0);
  });

  it("moves with its handle and is gone when it is closed", async () => {
    const { map } = renderOnMap(<HailEventReplayLayer />, {
      center: [51, 10.1],
      zoom: 9,
    });
    act(() => store().setDetail(storm()));
    const from = at(map, 51, 10.1);
    const kmPerPixel =
      map.distance(
        map.containerPointToLatLng([0, 300]),
        map.containerPointToLatLng([100, 300]),
      ) / 100_000;
    fireEvent.mouseDown(handle(), { ...from, which: 1 });
    for (const dx of [20, 60])
      act(
        () =>
          void fireEvent.mouseMove(map.getContainer(), {
            clientX: from.clientX + dx,
            clientY: from.clientY,
          }),
      );
    act(() => void fireEvent.mouseUp(map.getContainer()));
    const { eastKm, northKm } = store().shift;
    expect(eastKm).toBeGreaterThan(kmPerPixel * 50);
    expect(eastKm).toBeLessThan(kmPerPixel * 70);
    expect(Math.abs(northKm)).toBeLessThan(kmPerPixel * 2);

    const moved = handle().style.transform;
    act(() => store().setShift({ eastKm: 0, northKm: 0 }));
    expect(handle().style.transform).not.toBe(moved);

    act(() => store().setDetail(null));
    expect(document.querySelector(".map-handle")).toBeNull();
    expect(arrows(map)).toHaveLength(0);
  });
});

describe("a storm from a click or a line", () => {
  it("starts where the map is clicked", () => {
    store().setSim({ headingDeg: 90 });
    const { map } = renderOnMap(<HailEventReplayLayer />, {
      center: [51, 10],
      zoom: 9,
    });
    clickGround(map, 51, 10);
    expect(store().detail).toBeNull();
    act(() => store().setMapMode("pickStart"));
    expect(map.getContainer().style.cursor).toBe("crosshair");
    clickGround(map, 51, 10);
    const { detail, mapMode } = store();
    expect(mapMode).toBeNull();
    expect(detail?.summary).toMatchObject({ source: "simulation" });
    const [lon, lat] = detail!.cells[0].p;
    expect([lon, lat]).toEqual([expect.closeTo(10, 0), expect.closeTo(51, 0)]);
    expect(map.getContainer().style.cursor).toBe("");
  });

  it("follows the drawn line, finished with a double click", async () => {
    const { map } = renderOnMap(<HailEventReplayLayer />, {
      center: [51, 10],
      zoom: 9,
    });
    act(() => store().setMapMode("draw"));
    clickGround(map, 51, 9.8);
    // Too short for a line yet.
    fireEvent.dblClick(map.getPane("mapPane")!, at(map, 51, 9.8));
    await wait(0);
    expect(store().mapMode).toBe("draw");
    clickGround(map, 51, 10.3);
    clickGround(map, 51, 10.3);
    expect(store().drawPoints).toHaveLength(2);
    // The line and its two points.
    expect(shapes(map)).toHaveLength(3);
    const zoom = map.getZoom();
    fireEvent.dblClick(map.getPane("mapPane")!, at(map, 51, 10.3));
    await wait(0);
    expect(store().mapMode).toBeNull();
    expect(store().detail?.summary.source).toBe("drawn");
    expect(map.getZoom()).toBeGreaterThanOrEqual(zoom);
    await wait(0);
    expect(map.doubleClickZoom.enabled()).toBe(true);
  });

  it("is cancelled with Escape", () => {
    const { map } = renderOnMap(<HailEventReplayLayer />);
    act(() => store().setMapMode("draw"));
    clickGround(map, 51.2, 10.4);
    fireEvent.keyDown(document, { key: "a" });
    expect(store().mapMode).toBe("draw");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(store()).toMatchObject({ mapMode: null, drawPoints: [] });
    expect(shapes(map)).toHaveLength(0);
  });
});
