import { useState, type ReactNode } from "react";
import { act, fireEvent, type RenderResult } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import type L from "leaflet";
import type {
  ImageryCandidate,
  ImagerySelection,
} from "@shared/imagery-sources";
import type { PickerParcel } from "@shared/parcel-picker";
import {
  sceneKey,
  type StockSeries,
  type StockSeriesScene,
} from "@shared/stock-series";
import type {
  AnalyzedDealership,
  BoundaryResult,
  DetectionResult,
  RiskAssessment,
} from "@shared/types";
import { MapContainer, useMap } from "@renderer/components/map/leaflet-react";
import { useParcelPickerStore } from "@renderer/components/map/parcelPickerStore";
import i18n from "@renderer/i18n";
import { useStockScanStore } from "@renderer/lib/useStockSeries";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { useMapStore } from "@renderer/store/mapStore";
import { renderWithProviders } from "./renderWithProviders";

/**
 * Shared helper for the map's component tests: the real Leaflet in jsdom,
 * which has no layout and no canvas, plus made-up locations. The stores start
 * fresh in every test of a file that imports it.
 */

/** Size every element reports, so Leaflet has a view to draw in. */
export const MAP_SIZE = { width: 800, height: 600 } as const;
/** The map centre of the tests: a field, no dealership. */
export const CENTER = { lat: 51.2, lon: 10.4 } as const;

/** What was drawn on canvases: method name and arguments, in order. */
export const drawn: { method: string; args: unknown[] }[] = [];

beforeEach(async () => {
  localStorage.clear();
  drawn.length = 0;
  useAppStore.setState(useAppStore.getInitialState(), true);
  useMapStore.setState(useMapStore.getInitialState(), true);
  useHailReplayStore.setState(useHailReplayStore.getInitialState(), true);
  useParcelPickerStore.setState(useParcelPickerStore.getInitialState(), true);
  useStockScanStore.setState(useStockScanStore.getInitialState(), true);
  await i18n.changeLanguage("de");

  // jsdom has no CSS object; the ids of the tests need no escaping.
  if (!("CSS" in window)) vi.stubGlobal("CSS", { escape: String });
  const size = Element.prototype;
  // Marker groups move with element animations, which jsdom lacks.
  for (const [name, value] of [
    ["animate", () => undefined],
    ["getAnimations", () => []],
  ] as const)
    if (!(name in size))
      Object.defineProperty(size, name, { value, configurable: true });
  vi.spyOn(size, "clientWidth", "get").mockReturnValue(MAP_SIZE.width);
  vi.spyOn(size, "clientHeight", "get").mockReturnValue(MAP_SIZE.height);
  // Leaflet divides by it to find the scale of a mouse position.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(
    MAP_SIZE.width,
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
    MAP_SIZE.height,
  );
  vi.spyOn(size, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: MAP_SIZE.width,
    bottom: MAP_SIZE.height,
    ...MAP_SIZE,
    toJSON: () => ({}),
  });
  // Leaflet focuses the map on a click and keeps the page where it is.
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const context = new Proxy(
    {},
    {
      get:
        (_target, method) =>
        (...args: unknown[]): void => {
          drawn.push({ method: String(method), args });
        },
      set: () => true,
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as null,
  );
});

afterEach(async () => {
  vi.useRealTimers();
  // A redraw still asked for would hit the canvas of a map that is gone.
  if (document.querySelector("canvas")) await wait(REDRAWN_MS);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Api = Partial<Window["api"]>;

/** Renders layers and controls inside a real map and hands that map out. */
export function renderOnMap(
  children: ReactNode,
  {
    api,
    zoom = 17,
    center = [CENTER.lat, CENTER.lon],
  }: { api?: Api; zoom?: number; center?: [number, number] } = {},
): RenderResult & {
  api: ReturnType<typeof renderWithProviders>["api"];
  map: L.Map;
  /** Shows other children in the same map. */
  update: (next: ReactNode) => void;
} {
  let map: L.Map | null = null;
  let setShown: (next: ReactNode) => void = () => {};
  function Contents(): ReactNode {
    const [shown, set] = useState(children);
    map = useMap();
    setShown = set;
    return shown;
  }
  const result = renderWithProviders(
    <MapContainer
      center={center}
      zoom={zoom}
      maxZoom={22}
      zoomAnimation={false}
      fadeAnimation={false}
      markerZoomAnimation={false}
      zoomControl={false}
    >
      <Contents />
    </MapContainer>,
    { api },
  );
  if (!map) throw new Error("The map did not mount");
  return { ...result, map, update: (next) => act(() => setShown(next)) };
}

/** Where a place is on screen, for mouse events. */
export function at(
  map: L.Map,
  lat: number,
  lon: number,
): { clientX: number; clientY: number } {
  const p = map.latLngToContainerPoint([lat, lon]);
  return { clientX: p.x, clientY: p.y };
}

/** A click on the ground at that place. */
export function clickGround(map: L.Map, lat: number, lon: number): void {
  fireEvent.click(map.getPane("mapPane")!, at(map, lat, lon));
}

/** All vector shapes on the map, in drawing order. */
export const shapes = (map: L.Map): SVGPathElement[] =>
  [...map.getContainer().querySelectorAll<SVGPathElement>("path")].filter(
    (p) => p.closest(".leaflet-overlay-pane, .leaflet-pane") != null,
  );

/** The credit lines at the bottom of the map. */
export const credits = (map: L.Map): string =>
  map.getContainer().querySelector(".leaflet-control-attribution")
    ?.textContent ?? "";

/** Leaflet redraws its canvas on the next animation frame, a real one. */
export const REDRAWN_MS = 40;
/** A moment on the real clock. */
export const wait = (ms: number): Promise<void> =>
  act(() => new Promise<void>((done) => setTimeout(done, ms)));

/** Lets pending promises settle inside React's act. */
export async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

/** Fake clock: passes time inside act. */
export async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Opens a menu or a select the way the keyboard does. */
export const openMenu = (trigger: Element): void => {
  fireEvent.keyDown(trigger, { key: "Enter" });
};

/** Text with plain spaces: German numbers carry non-breaking ones. */
export const plain = (text: string | null | undefined): string =>
  (text ?? "").replace(/[\u00a0\u202f]/g, " ");

/** An axis-parallel lot around a point, half the given size to each side. */
export const lot = (
  lat: number = CENTER.lat,
  lon: number = CENTER.lon,
  half = 0.0005,
): BoundaryResult["polygon"] => ({
  type: "Polygon",
  coordinates: [
    [
      [lon - half, lat - half],
      [lon + half, lat - half],
      [lon + half, lat + half],
      [lon - half, lat + half],
      [lon - half, lat - half],
    ],
  ],
});

export const makeBoundary = (
  more: Partial<BoundaryResult> = {},
): BoundaryResult => ({
  source: "alkis",
  polygon: lot(),
  areaSqm: 7800,
  confidence: 0.9,
  ...more,
});

export const makeDetection = (
  more: Partial<DetectionResult> = {},
): DetectionResult => ({
  vehicleCount: 42,
  confidence: 0.8,
  model: "yolo-test",
  ...more,
});

export const makeRisk = (
  more: Partial<RiskAssessment> = {},
): RiskAssessment => ({
  overallScore: 50,
  perils: [{ peril: "hail", score: 50, hazardValue: 3, unit: "zone" }],
  eal: 12_000,
  exposureEur: 900_000,
  computedAt: "2026-12-01T00:00:00.000Z",
  ...more,
});

/** An analysed, made-up location. */
export const makeSite = (
  id: string,
  more: Partial<AnalyzedDealership> = {},
): AnalyzedDealership => ({
  id,
  name: `Autohaus ${id.toUpperCase()}`,
  address: `Musterweg 1, 99999 Musterstadt-${id.toUpperCase()}`,
  lat: CENTER.lat,
  lon: CENTER.lon,
  hailZone: 3,
  boundary: makeBoundary(),
  detection: makeDetection(),
  risk: makeRisk(),
  ...more,
});

/** An aerial image the map can show or count on. */
export const makeImage = (
  more: Partial<ImageryCandidate> = {},
): ImageryCandidate => ({
  id: "state-XX",
  kind: "state-dop",
  label: "DOP20 Musterland",
  capturedAt: "2025-06-01",
  dateSource: "state-flight-index",
  resolutionM: 0.2,
  zoom: 19,
  attribution: "© Musterland",
  ...more,
});

/** An archived Esri version of the satellite image. */
export const makeArchived = (
  release: number,
  capturedAt: string | null,
  more: Partial<ImageryCandidate> = {},
): ImageryCandidate =>
  makeImage({
    id: `wayback:${release}`,
    kind: "esri-wayback",
    label: `Esri Wayback ${release}`,
    capturedAt,
    dateSource: "esri-wayback-metadata",
    attribution: "Esri",
    wayback: { release, publishedAt: `20${10 + release}-03-16` },
    ...more,
  });

/** The app's choice of the image for a view. */
export const makeChoice = (
  chosen: ImageryCandidate = makeImage(),
  more: Partial<ImagerySelection> = {},
): ImagerySelection => ({
  mode: "auto",
  chosen,
  reason: "newest",
  candidates: [chosen],
  toleranceDays: 183,
  resolvedAt: "2026-12-01T00:00:00.000Z",
  ...more,
});

/** An image of a site's series with the vehicles counted on it. */
export const makeScene = (
  image: ImageryCandidate,
  count: number,
  more: Partial<StockSeriesScene> = {},
): StockSeriesScene => ({
  key: sceneKey(image),
  image,
  status: "done",
  thresholds: [0.3, 0.5],
  standard: 0.5,
  counts: [count + 10, count],
  roofMask: "OSM",
  tileCoverage: 1,
  ...more,
});

export const makeSeries = (...scenes: StockSeriesScene[]): StockSeries => ({
  scenes,
  discoveredAt: "2026-12-01T00:00:00.000Z",
  job: null,
});

/** A square parcel around a point, as large as `lot`. */
export const makeParcel = (
  lat: number,
  lon: number,
  more: Partial<PickerParcel> = {},
): PickerParcel => {
  const { coordinates } = lot(lat, lon);
  return {
    ring: coordinates[0] as PickerParcel["ring"],
    areaSqm: 7800,
    street: false,
    ...more,
  };
};

/**
 * Boundary edits with the real store: the score comes back at once and
 * nothing is written to disk.
 */
export function editableSites(...dealerships: AnalyzedDealership[]): void {
  useAppStore.setState({ dealerships, saveSession: async () => {} });
}
