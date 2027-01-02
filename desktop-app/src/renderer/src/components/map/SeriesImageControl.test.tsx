// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { StockScanProgress, StockSeries } from "@shared/stock-series";
import type { AnalyzedDealership } from "@shared/types";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  makeArchived,
  makeDetection,
  makeImage,
  makeScene,
  makeSeries,
  makeSite,
  pass,
  plain,
  renderOnMap,
  settle,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { SeriesImageControl } from "./SeriesImageControl";
import { thresholdPreviewKey, type RecountImage } from "./useMapImagery";
import { useSeriesImageVehicles } from "./useSeriesImageVehicles";

const site = makeSite("a");
/** Newest first, as the series and the archive list are. */
const y25 = makeArchived(15, "2025-06-10");
const y22 = makeArchived(12, "2022-06-10");
const y19 = makeArchived(9, "2019-06-10");
const flight = makeImage({
  id: "archive:2010",
  capturedAt: "2010-05-02",
  archive: true,
  state: "NW",
});

const targetOf = (
  candidate: ImageryCandidate,
  more: Partial<RecountImage> = {},
): RecountImage => ({
  siteId: "a",
  wayback: candidate.wayback ?? null,
  candidate,
  counted: null,
  modelMissing: false,
  ...more,
});

interface Shown {
  site?: AnalyzedDealership;
  target?: RecountImage | null;
  series?: StockSeries | null;
  progress?: StockScanProgress;
  archive?: ImageryCandidate[];
}

function show(
  { site: shown = site, target = null, series = null, ...rest }: Shown,
  api?: Partial<Window["api"]>,
): ReturnType<typeof renderWithProviders> {
  return renderWithProviders(
    <SeriesImageControl
      site={shown}
      target={target}
      series={series}
      progress={rest.progress}
      archive={rest.archive ?? []}
    />,
    { api },
  );
}

const button = (name: string): HTMLElement =>
  screen.getByRole("button", { name });
const text = (): string => plain(document.body.textContent);

describe("stepping through a site's images", () => {
  it("goes to the next older and newer image and shows its vehicles", () => {
    useMapStore.getState().setLayers({ detections: false });
    useMapStore.getState().setPinnedWayback(y22.wayback!, "a");
    show({
      series: makeSeries(...[y25, y22, y19].map((i) => makeScene(i, 5))),
    });
    expect(text()).toContain("Bild 2 von 3 des Standorts");

    fireEvent.click(button("Älteres Bild"));
    expect(useMapStore.getState().pinnedWayback).toEqual(y19.wayback);
    expect(useMapStore.getState().pinnedForSite).toBe("a");
    expect(useMapStore.getState().layers.detections).toBe(true);
    expect(text()).toContain("Bild 3 von 3");
    expect(button("Älteres Bild")).toHaveProperty("disabled", true);

    fireEvent.click(button("Neueres Bild"));
    fireEvent.click(button("Neueres Bild"));
    expect(useMapStore.getState().pinnedWayback).toEqual(y25.wayback);
    // Newer than the newest archived image is the automatic one.
    fireEvent.click(button("Neueres Bild"));
    expect(useMapStore.getState().pinnedWayback).toBeNull();
  });

  it("pins a flight of the state archive as such", () => {
    useMapStore.getState().setPinnedWayback(y19.wayback!, "a");
    show({ series: makeSeries(makeScene(y19, 5), makeScene(flight, 4)) });
    fireEvent.click(button("Älteres Bild"));
    expect(useMapStore.getState().pinnedArchive).toEqual(flight);
    expect(useMapStore.getState().pinnedWayback).toBeNull();
    expect(text()).toContain("Bild 2 von 2");
    expect(text()).toContain("4 Fahrzeuge auf dem Gelände in diesem Bild");
  });

  it("walks the archive at the map centre for a site without a series", () => {
    show({ archive: [y25, y22] });
    expect(text()).toContain("2 Archivbilder");
    expect(button("Neueres Bild")).toHaveProperty("disabled", true);
    fireEvent.click(button("Älteres Bild"));
    expect(useMapStore.getState().pinnedWayback).toEqual(y25.wayback);
  });

  it("has nowhere to go without images", () => {
    show({});
    expect(text()).toContain("0 Archivbilder");
    expect(button("Älteres Bild")).toHaveProperty("disabled", true);
    expect(button("Neueres Bild")).toHaveProperty("disabled", true);
  });
});

describe("the stored count of the image in view", () => {
  it("compares it with the older image and the count basis", () => {
    const counted = makeSite("a", {
      detection: makeDetection({
        imagery: {
          mode: "auto",
          chosen: y25,
          reason: "newest",
          candidates: [y25],
          toleranceDays: 183,
          resolvedAt: "2026-12-01T00:00:00.000Z",
        },
      }),
    });
    show({
      site: counted,
      target: targetOf(y22),
      series: makeSeries(
        makeScene(y25, 30),
        makeScene(y22, 25),
        makeScene(y19, 20),
      ),
    });
    expect(text()).toContain("25 Fahrzeuge auf dem Gelände in diesem Bild");
    expect(text()).toContain("vergleichbar");
    expect(text()).toMatch(/\+5 ggü\. \S*2019/);
    expect(text()).toContain("−5 ggü. Zählbasis");
  });

  it("skips images that were not counted when it looks for the older one", () => {
    show({
      target: targetOf(y25),
      series: makeSeries(
        makeScene(y25, 20),
        makeScene(y22, 7, { status: "failed" }),
        makeScene(y19, 20),
      ),
    });
    expect(text()).toMatch(/±0 ggü\. \S*2019/);
  });

  it("follows the threshold chosen on the map", () => {
    useMapStore.getState().setStockViewThreshold(0.3);
    show({ target: targetOf(y25), series: makeSeries(makeScene(y25, 20)) });
    expect(text()).toContain("30 Fahrzeuge");
  });
});

describe("counting an image that is not in the series", () => {
  it("counts exactly the image in view, inside the site's outline", async () => {
    useAppStore.setState({ sessionId: "s1", dealerships: [site] });
    const running: StockScanProgress = {
      sessionId: "s1",
      siteId: "a",
      state: "scanning",
      done: 0,
      total: 1,
      failed: 0,
    };
    const { api } = show(
      { target: targetOf(y22) },
      { scanStockSeries: async () => running },
    );
    fireEvent.click(button("Dieses Bild zählen"));
    await settle();
    expect(api.scanStockSeries).toHaveBeenCalledTimes(1);
    expect(api.scanStockSeries.mock.calls[0][0]).toMatchObject({
      sessionId: "s1",
      siteId: "a",
      lat: site.lat,
      lon: site.lon,
      outlines: { current: site.boundary!.polygon, periods: [] },
      images: [y22],
      keys: [makeScene(y22, 0).key],
    });
  });

  it("says when the count could not start", async () => {
    useAppStore.setState({ sessionId: "s1", dealerships: [site] });
    const error = vi.spyOn(notify, "error").mockReturnValue(undefined as never);
    show(
      { target: targetOf(y22) },
      {
        scanStockSeries: async () => {
          throw new Error("busy");
        },
      },
    );
    fireEvent.click(button("Dieses Bild zählen"));
    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(error.mock.calls[0][0]).toBe("Das Bild konnte nicht gezählt werden");
  });

  it("offers a new count when the stored one is outdated", () => {
    show({
      target: targetOf(y22),
      series: makeSeries(makeScene(y22, 5, { stale: true })),
    });
    expect(button("Dieses Bild neu zählen")).toHaveProperty("disabled", false);
    expect(text()).not.toContain("5 Fahrzeuge");
  });

  it("shows that this image is being counted", () => {
    const scene = makeScene(y22, 0, { status: "queued" });
    show({
      target: targetOf(y22),
      series: makeSeries(scene),
      progress: {
        sessionId: "s1",
        siteId: "a",
        state: "scanning",
        done: 0,
        total: 1,
        failed: 0,
        current: scene.key,
      },
    });
    expect(button("Bild wird gezählt…")).toHaveProperty("disabled", true);
  });

  it("asks for the detection model when it is missing", () => {
    show({ target: targetOf(y22, { modelMissing: true }) });
    expect(button("Dieses Bild zählen")).toHaveProperty("disabled", true);
    expect(text()).toContain("Erfordert die Fahrzeugerkennung");
  });
});

describe("comparing two images", () => {
  it("switches every second and ends on the image it started from", async () => {
    vi.useFakeTimers();
    useMapStore.getState().setPinnedWayback(y25.wayback!, "a");
    show({
      target: targetOf(y25),
      series: makeSeries(makeScene(y25, 20), makeScene(y22, 10)),
    });
    fireEvent.click(button("Mit dem älteren Bild vergleichen"));
    expect(text()).toMatch(/wechselt jede Sekunde .* vom \S*2022/);
    await pass(1000);
    expect(useMapStore.getState().pinnedWayback).toEqual(y22.wayback);
    await pass(1000);
    expect(useMapStore.getState().pinnedWayback).toEqual(y25.wayback);
    await pass(1000);
    fireEvent.click(button("Vergleich beenden"));
    expect(useMapStore.getState().pinnedWayback).toEqual(y25.wayback);
    await pass(5000);
    expect(useMapStore.getState().pinnedWayback).toEqual(y25.wayback);
  });

  it("is not offered without a second image", () => {
    useMapStore.getState().setPinnedWayback(y25.wayback!, "a");
    show({ target: targetOf(y25), series: makeSeries(makeScene(y25, 20)) });
    expect(screen.queryByRole("button", { name: /vergleichen/ })).toBeNull();
  });
});

describe("vehicles of the series image on the map", () => {
  let seen: ReturnType<typeof useSeriesImageVehicles> | null = null;
  function Probe({ target }: { target: RecountImage | null }): null {
    seen = useSeriesImageVehicles(site, target);
    return null;
  }
  const boxes = {
    key: makeScene(y22, 5).key,
    thresholds: [0.3, 0.5],
    threshold: 0.5,
    boxes: [],
    counts: [15, 5],
    image: y22,
  };
  const mount = (
    api: Partial<Window["api"]>,
    target: RecountImage | null = targetOf(y22),
  ): ReturnType<typeof renderOnMap> =>
    renderOnMap(<Probe target={target} />, { api });

  it("loads the stored vehicles of the pinned image", async () => {
    useAppStore.setState({ sessionId: "s1", dealerships: [site] });
    useMapStore.getState().setPinnedWayback(y22.wayback!, "a");
    const { api } = mount({
      stockSeries: async () => makeSeries(makeScene(y22, 5)),
      stockSceneBoxes: async () => boxes,
    });
    await settle();
    expect(api.stockSceneBoxes).toHaveBeenCalledWith({
      sessionId: "s1",
      siteId: "a",
      key: boxes.key,
      outlines: { current: site.boundary!.polygon, periods: [] },
    });
    expect(useMapStore.getState().thresholdPreview).toMatchObject({
      siteId: "a",
      imageKey: thresholdPreviewKey(targetOf(y22)),
      sweep: { counts: [15, 5], threshold: 0.5 },
    });
    expect(seen).toMatchObject({ active: true, counted: true });
  });

  it("finds a pinned archive flight while its target is looked up", async () => {
    useAppStore.setState({ sessionId: "s1", dealerships: [site] });
    useMapStore.getState().setPinnedArchive(flight, "a");
    const { api } = mount(
      { stockSeries: async () => makeSeries(makeScene(flight, 4)) },
      null,
    );
    await settle();
    expect(seen?.scene?.image).toEqual(flight);
    // Without the target nobody knows yet which image the map draws.
    expect(api.stockSceneBoxes).not.toHaveBeenCalled();
  });

  it("does nothing for an image pinned at another site", async () => {
    useAppStore.setState({ sessionId: "s1", dealerships: [site] });
    useMapStore.getState().setPinnedWayback(y22.wayback!, "b");
    const { api } = mount({});
    await settle();
    expect(seen?.active).toBe(false);
    expect(api.stockSeries).not.toHaveBeenCalled();
  });

  it("keeps the map usable when the stored vehicles cannot be read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    useAppStore.setState({ sessionId: "s1", dealerships: [site] });
    useMapStore.getState().setPinnedWayback(y22.wayback!, "a");
    mount({
      stockSeries: async () => makeSeries(makeScene(y22, 5)),
      stockSceneBoxes: async () => {
        throw new Error("database locked");
      },
    });
    await settle();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(useMapStore.getState().thresholdPreview).toBeNull();
  });
});
