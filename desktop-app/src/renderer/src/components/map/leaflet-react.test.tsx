// @vitest-environment jsdom
import L from "leaflet";
import "@geoman-io/leaflet-geoman-free";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { STATE_DOP_SERVICES, stateTileTemplate } from "@shared/imagery-sources";
import {
  CENTER,
  MAP_SIZE,
  credits,
  drawn,
  pass,
  renderOnMap,
  settle,
  shapes,
} from "@renderer/test/renderMap";
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Polygon,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
} from "./leaflet-react";

const TILES = "https://tiles.example/{z}/{x}/{y}.png";
const OTHER = "https://other.example/{z}/{x}/{y}.png";

const tiles = (host = "tiles.example"): HTMLImageElement[] =>
  [...document.querySelectorAll<HTMLImageElement>("img.leaflet-tile")].filter(
    (img) => img.src.includes(host),
  );

/** Every image of a source has arrived. */
function tilesArrive(host: string): void {
  act(() => {
    for (const img of tiles(host)) fireEvent.load(img);
  });
}

/** Images that load (or fail) as soon as they get an address. */
function stubImages(loads: (url: string) => boolean | null): string[] {
  const asked: string[] = [];
  vi.stubGlobal(
    "Image",
    class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      url = "";
      set src(url: string) {
        this.url = url;
        asked.push(url);
        const result = loads(url);
        if (result === null) return;
        queueMicrotask(() => (result ? this.onload?.() : this.onerror?.()));
      }
    },
  );
  return asked;
}

describe("map container", () => {
  it("opens Leaflet's own credit link in a new window", () => {
    const { map } = renderOnMap(null);
    const link = map
      .getContainer()
      .querySelector(".leaflet-control-attribution a");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noreferrer");
  });

  it("turns animations off when the system asks for reduced motion", () => {
    const original = window.matchMedia;
    window.matchMedia = (query) => ({ ...original(query), matches: true });
    let map: L.Map | null = null;
    const Capture = (): null => {
      map = useMap();
      return null;
    };
    render(
      <MapContainer center={[CENTER.lat, CENTER.lon]} zoom={12}>
        <Capture />
      </MapContainer>,
    );
    window.matchMedia = original;
    expect(map).toHaveProperty("options.zoomAnimation", false);
    expect(map).toHaveProperty("options.fadeAnimation", false);
  });

  it("removes the map with the page", () => {
    const { map, unmount } = renderOnMap(null);
    const gone = vi.fn();
    map.on("unload", gone);
    unmount();
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("tells a developer who uses a layer outside a map", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<TileLayer url={TILES} />)).toThrow(
      "useMap must be used inside <MapContainer>",
    );
  });
});

describe("tiles", () => {
  it("loads the tiles around the centre with the credit line and opacity", () => {
    const { map, update } = renderOnMap(
      <TileLayer url={TILES} attribution="© Kartenamt" opacity={0.5} />,
    );
    // 800 x 600 pixels need at least 4 x 3 tiles of 256.
    expect(tiles().length).toBeGreaterThanOrEqual(12);
    const { x, y } = map.project([CENTER.lat, CENTER.lon], 17).divideBy(256);
    const centre = `/17/${Math.floor(x)}/${Math.floor(y)}.png`;
    expect(tiles().some((img) => img.src.endsWith(centre))).toBe(true);
    expect(credits(map)).toContain("© Kartenamt");
    const layer = document.querySelector<HTMLElement>(
      ".leaflet-tile-pane .leaflet-layer",
    );
    expect(layer?.style.opacity).toBe("0.5");

    update(<TileLayer url={TILES} attribution="© Kartenamt" />);
    expect(layer?.style.opacity).toBe("1");
  });

  it("changes the credit line without loading the tiles again", () => {
    const { map, update } = renderOnMap(
      <TileLayer url={TILES} attribution="© Anbieter A" />,
    );
    const before = tiles();
    update(<TileLayer url={TILES} attribution="© Anbieter B" />);
    expect(credits(map)).toContain("© Anbieter B");
    expect(credits(map)).not.toContain("© Anbieter A");
    expect(tiles()).toEqual(before);
    update(<TileLayer url={TILES} />);
    expect(credits(map)).not.toContain("© Anbieter");
  });

  it("keeps the old image until the new source has drawn", () => {
    const { update } = renderOnMap(<TileLayer url={TILES} />);
    update(<TileLayer url={OTHER} />);
    expect(tiles().length).toBeGreaterThan(0);
    expect(tiles("other.example").length).toBeGreaterThan(0);
    tilesArrive("other.example");
    expect(tiles()).toHaveLength(0);
    expect(tiles("other.example").length).toBeGreaterThan(0);
  });

  it("drops the old image after eight seconds when the new one never comes", () => {
    vi.useFakeTimers();
    const { update } = renderOnMap(<TileLayer url={TILES} />);
    update(<TileLayer url={OTHER} />);
    act(() => void vi.advanceTimersByTime(7900));
    expect(tiles().length).toBeGreaterThan(0);
    act(() => void vi.advanceTimersByTime(200));
    expect(tiles()).toHaveLength(0);
  });

  it("takes every source off the map when the layer goes", () => {
    const { update } = renderOnMap(<TileLayer url={TILES} />);
    update(<TileLayer url={OTHER} />);
    update(null);
    expect(tiles()).toHaveLength(0);
    expect(tiles("other.example")).toHaveLength(0);
  });

  it("reports tile events to the handler of the latest render", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { update } = renderOnMap(
      <TileLayer url={TILES} eventHandlers={{ tileerror: first }} />,
    );
    update(<TileLayer url={TILES} eventHandlers={{ tileerror: second }} />);
    fireEvent.error(tiles()[0]);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("missing tiles", () => {
  /** z, x, y of a tile address. */
  const place = (src: string): number[] =>
    src
      .match(/(\d+)\/(\d+)\/(\d+)\.png/)!
      .slice(1)
      .map(Number);

  it("shows the matching part of the next coarser tiles, then gives up", () => {
    const failed = vi.fn();
    renderOnMap(
      <TileLayer
        url={TILES}
        ancestorFallback
        eventHandlers={{ tileerror: failed }}
      />,
    );
    const tile = tiles()[0];
    const [z, x, y] = place(tile.src);
    for (const level of [1, 2, 3]) {
      fireEvent.error(tile);
      expect(place(tile.src)).toEqual([z - level, x >> level, y >> level]);
      expect(failed).not.toHaveBeenCalled();
    }
    fireEvent.error(tile);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it("leaves the hole when no fallback is wanted", () => {
    renderOnMap(<TileLayer url={TILES} />);
    const tile = tiles()[0];
    const [z] = place(tile.src);
    fireEvent.error(tile);
    expect(tile.src).not.toContain(`/${z - 1}/`);
  });
});

describe("tiles of a service with its own grid", () => {
  const service = Object.values(STATE_DOP_SERVICES).find((s) => s?.wmts)!;
  const grid = service.wmts!;
  const url = stateTileTemplate(service);
  /** In the area the service covers. */
  const center: [number, number] = [51.05, 13.74];
  const images = (): number =>
    drawn.filter((call) => call.method === "drawImage").length;

  it("puts the parts of the service's tiles together on a canvas", async () => {
    const asked = stubImages(() => true);
    const loaded = vi.fn();
    renderOnMap(<TileLayer url={url} eventHandlers={{ tileload: loaded }} />, {
      center,
      zoom: 16,
    });
    await settle();
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((u) => u.startsWith(grid.url))).toBe(true);
    expect(images()).toBe(asked.length);
    const canvases = document.querySelectorAll("canvas.leaflet-tile");
    expect(canvases.length * 256 * 256).toBeGreaterThanOrEqual(
      MAP_SIZE.width * MAP_SIZE.height,
    );
    expect(loaded).toHaveBeenCalledTimes(canvases.length);
  });

  it("shows an enlarged preview while the server renders a deep level", async () => {
    const deep = String(19 - grid.zoomOffset).padStart(2, "0");
    const seeded = String(grid.seededMaxLevel).padStart(2, "0");
    const level = (u: string): string =>
      new URL(u).searchParams.get("TILEMATRIX")!;
    // Only the pre-rendered level answers.
    const asked = stubImages((u) => (level(u) === seeded ? true : null));
    const loaded = vi.fn();
    renderOnMap(
      <TileLayer url={url} maxZoom={20} eventHandlers={{ tileload: loaded }} />,
      { center, zoom: 19 },
    );
    await settle();
    expect(new Set(asked.map(level))).toEqual(new Set([deep, seeded]));
    expect(loaded).toHaveBeenCalled();
    const width = drawn.find((c) => c.method === "drawImage")?.args[3];
    expect(width).toBe(
      256 * 2 ** (19 - grid.zoomOffset - grid.seededMaxLevel!),
    );
  });

  it("reports a tile none of whose parts arrived", async () => {
    vi.useFakeTimers();
    stubImages(() => false);
    const failed = vi.fn();
    renderOnMap(<TileLayer url={url} eventHandlers={{ tileerror: failed }} />, {
      center,
      zoom: 16,
    });
    await pass(1);
    expect(failed).toHaveBeenCalled();
    expect(images()).toBe(0);
  });

  it("asks for nothing at a zoom the service does not have", async () => {
    vi.useFakeTimers();
    const asked = stubImages(() => true);
    const failed = vi.fn();
    renderOnMap(<TileLayer url={url} eventHandlers={{ tileerror: failed }} />, {
      center,
      zoom: grid.zoomOffset - 1,
    });
    await pass(1);
    expect(asked).toEqual([]);
    expect(failed).toHaveBeenCalled();
  });
});

describe("shapes", () => {
  const SQUARE: [number, number][] = [
    [51.199, 10.399],
    [51.199, 10.401],
    [51.201, 10.401],
  ];

  it("draws a circle, moves, resizes and restyles it, and removes it", () => {
    const { map, update } = renderOnMap(
      <Circle
        center={[51.2, 10.4]}
        radius={50}
        pathOptions={{ color: "red" }}
      />,
    );
    const [circle] = shapes(map);
    const small = circle.getAttribute("d");
    expect(circle.getAttribute("stroke")).toBe("red");

    update(
      <Circle
        center={[51.2, 10.4]}
        radius={100}
        pathOptions={{ color: "blue" }}
      />,
    );
    const large = circle.getAttribute("d");
    expect(large).not.toBe(small);
    expect(circle.getAttribute("stroke")).toBe("blue");

    update(
      <Circle
        center={[51.201, 10.4]}
        radius={100}
        pathOptions={{ color: "blue" }}
      />,
    );
    expect(circle.getAttribute("d")).not.toBe(large);
    expect(shapes(map)).toEqual([circle]);

    update(null);
    expect(shapes(map)).toHaveLength(0);
  });

  it("gives a point a radius of ten pixels unless told otherwise", () => {
    const { map, update } = renderOnMap(<CircleMarker center={[51.2, 10.4]} />);
    const [dot] = shapes(map);
    expect(dot.getAttribute("d")).toContain("a10,10");
    update(<CircleMarker center={[51.2, 10.4]} radius={4} />);
    expect(dot.getAttribute("d")).toContain("a4,4");
  });

  it("calls the handler of the latest render, and none once it is gone", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { map, update } = renderOnMap(
      <CircleMarker center={[51.2, 10.4]} eventHandlers={{ click: first }} />,
    );
    const [dot] = shapes(map);
    update(
      <CircleMarker center={[51.2, 10.4]} eventHandlers={{ click: second }} />,
    );
    fireEvent.click(dot);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    update(<CircleMarker center={[51.2, 10.4]} />);
    fireEvent.click(dot);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("lets clicks through a shape that is for looking at only", () => {
    const { map } = renderOnMap(
      <>
        <Polyline positions={SQUARE} interactive={false} />
        <Polyline positions={SQUARE} />
      </>,
    );
    expect(
      shapes(map).map((s) => s.classList.contains("leaflet-interactive")),
    ).toEqual([false, true]);
  });

  it("follows a line whose points change", () => {
    const { map, update } = renderOnMap(<Polyline positions={SQUARE} />);
    const before = shapes(map)[0].getAttribute("d");
    update(<Polyline positions={SQUARE.slice(0, 2)} />);
    expect(shapes(map)[0].getAttribute("d")).not.toBe(before);
  });

  it("moves the corner handles when an outline being edited is undone", () => {
    const handlesAt = (): string[] =>
      [...document.querySelectorAll<HTMLElement>(".marker-icon")].map(
        (m) => m.style.transform || `${m.style.left},${m.style.top}`,
      );
    const { map, update } = renderOnMap(<Polygon positions={SQUARE} />);
    act(() => map.eachLayer((l) => l instanceof L.Polygon && l.pm.enable()));
    const before = handlesAt();
    expect(before.length).toBeGreaterThanOrEqual(3);
    // The same outline again: the handles stay the same elements.
    const first = document.querySelector(".marker-icon");
    update(<Polygon positions={[...SQUARE]} />);
    expect(document.querySelector(".marker-icon")).toBe(first);

    update(<Polygon positions={SQUARE.map(([a, b]) => [a + 0.0005, b])} />);
    expect(handlesAt()).toHaveLength(before.length);
    expect(handlesAt()).not.toEqual(before);
  });
});

describe("markers and tooltips", () => {
  it("places a marker and changes its icon and position", () => {
    const icon = (name: string): L.DivIcon => L.divIcon({ className: name });
    const { map, update } = renderOnMap(
      <Marker position={[51.2, 10.4]} icon={icon("one")} />,
    );
    const pos = (): string => {
      const el = map.getPane("markerPane")!.firstElementChild as HTMLElement;
      return el.style.transform || `${el.style.left},${el.style.top}`;
    };
    const before = pos();
    update(<Marker position={[51.201, 10.4]} icon={icon("two")} />);
    expect(document.querySelectorAll(".one")).toHaveLength(0);
    expect(document.querySelectorAll(".two")).toHaveLength(1);
    expect(pos()).not.toBe(before);
  });

  it("shows React content in the tooltip on hover", () => {
    const { map, update } = renderOnMap(
      <CircleMarker center={[51.2, 10.4]}>
        <Tooltip>12 Fahrzeuge</Tooltip>
      </CircleMarker>,
    );
    const [dot] = shapes(map);
    expect(screen.queryByText("12 Fahrzeuge")).toBeNull();
    fireEvent.mouseOver(dot);
    expect(screen.getByText("12 Fahrzeuge")).toBeTruthy();
    update(
      <CircleMarker center={[51.2, 10.4]}>
        <Tooltip>13 Fahrzeuge</Tooltip>
      </CircleMarker>,
    );
    expect(screen.getByText("13 Fahrzeuge")).toBeTruthy();
    update(<CircleMarker center={[51.2, 10.4]} />);
    expect(screen.queryByText("13 Fahrzeuge")).toBeNull();
  });
});
