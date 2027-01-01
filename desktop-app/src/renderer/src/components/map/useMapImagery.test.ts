// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TFunction } from "i18next";
import type { AnalyzedDealership } from "@shared/types";
import type {
  ImageryCandidate,
  ImagerySelection,
} from "@shared/imagery-sources";
import { useMapStore } from "@renderer/store/mapStore";
import { installFakeApi } from "@renderer/test/renderWithProviders";
import { useMapImagery, type MapImagery } from "./useMapImagery";

/** What the map draws for a site counted on Baden-Württemberg's WMS. */

const wms: ImageryCandidate = {
  id: "dop:BW",
  kind: "state-dop",
  label: "DOP20 Baden-Württemberg",
  capturedAt: "2024-06-01",
  dateSource: "bkg-flight-index",
  resolutionM: 0.2,
  zoom: 18,
  attribution: "© LGL-BW",
  state: "BW",
};
const esri: ImageryCandidate = {
  ...wms,
  id: "esri:z18",
  kind: "esri",
  label: "Esri World Imagery",
  capturedAt: "2023-05-01",
  attribution: "Esri",
  state: undefined,
};
const selection = (
  chosen: ImageryCandidate,
  more: Partial<ImagerySelection> = {},
): ImagerySelection => ({
  mode: "auto",
  chosen,
  reason: "newest",
  candidates: [chosen],
  toleranceDays: 183,
  resolvedAt: "2026-12-29T00:00:00Z",
  ...more,
});
const blankWms = { id: wms.id, label: wms.label, gap: "blank" as const };
const site = (vehicleCount: number): AnalyzedDealership =>
  ({
    id: "a",
    name: "Autohaus A",
    lat: 48.78,
    lon: 9.18,
    detection: {
      vehicleCount,
      confidence: 0.9,
      model: "dealer_vehicles",
      imagery: selection(wms),
    },
  }) as AnalyzedDealership;

const t = ((key: string) => key) as unknown as TFunction;
const view = (zoom: number): { lat: number; lon: number; zoom: number } => ({
  lat: 48.78,
  lon: 9.18,
  zoom,
});

function renderImagery(
  answer: ImagerySelection,
  selected: AnalyzedDealership | null,
): {
  result: { current: MapImagery };
  rerender: (props: { zoom: number }) => void;
  selectImagery: ReturnType<typeof vi.fn>;
} {
  const selectImagery = vi.fn(async () => answer);
  installFakeApi({ getSettings: async () => ({}), selectImagery } as never);
  const { result, rerender } = renderHook(
    ({ zoom }: { zoom: number }) =>
      useMapImagery({
        t,
        basemap: "satellite",
        mapView: view(zoom),
        detectionsShown: true,
        selected,
      }),
    { initialProps: { zoom: 18 } },
  );
  return { result, rerender, selectImagery };
}
const answered = (result: { current: MapImagery }): Promise<void> =>
  waitFor(() => expect(result.current.autoImagery).not.toBeNull());

beforeEach(() => {
  useMapStore.setState({
    pinnedWayback: null,
    pinnedArchive: null,
    useCountedImage: true,
  });
});

describe("useMapImagery with a blank state service", () => {
  it("draws the second endpoint's deeper tiles, never the white one", async () => {
    const found = selection(
      { ...wms, endpoint: "alternate", drawZoom: 20 },
      { unavailable: [blankWms] },
    );
    const { result, rerender } = renderImagery(found, site(12));
    // Before the first answer: Esri, not the service that may be white.
    expect(result.current.tileUrl).toContain("arcgisonline");
    expect(result.current.underlayAttribution).toBeNull();
    await answered(result);
    expect(result.current.tileUrl).toContain("/BW/alternate/0/0/20/");
    // Esri below it, and both credited.
    expect(result.current.tileAttribution).toContain("LGL-BW");
    expect(result.current.underlayAttribution).toContain("Esri");
    expect(result.current.shownImagery).toBe(found);
    // The same product: the dots belong to it, nothing to recount.
    expect(result.current.offImageDetections).toBeNull();
    expect(result.current.recountImage).toBeNull();
    expect(result.current.previewImage?.wayback).toBeNull();

    // Zoomed out: the service's own level, and Esri below its first zoom.
    rerender({ zoom: 16 });
    expect(result.current.tileUrl).toContain("/BW/alternate/0/0/0/");
    rerender({ zoom: 13 });
    expect(result.current.tileUrl).toContain("arcgisonline");
  });

  it("shows the automatic image where every endpoint is blank", async () => {
    const found = selection(esri, {
      unavailable: [blankWms, { ...blankWms, endpoint: "alternate" }],
    });
    const { result } = renderImagery(found, site(12));
    await answered(result);
    expect(result.current.tileUrl).toContain("arcgisonline");
    expect(result.current.countedCandidate).toBeNull();
    expect(result.current.shownImagery).toBe(found);
    // The dots were counted on the image that is not shown.
    expect(result.current.offImageDetections?.only).toBe("a");
    expect(result.current.selectedOffImage).toEqual(wms);
    // A new count may find the state image again: not offered as one on Esri.
    expect(result.current.recountImage).toBeNull();
    expect(result.current.previewImage).toMatchObject({
      candidate: esri,
      uncertain: true,
    });
  });

  it("offers a recount on an image that is not just a fallback", async () => {
    const { result } = renderImagery(selection(esri), site(12));
    await answered(result);
    expect(result.current.recountImage).toMatchObject({
      candidate: esri,
      counted: wms,
    });
    expect(result.current.previewImage?.uncertain).toBeUndefined();
  });

  it("keeps Esri where the count fell back to it", async () => {
    const counted = selection(esri, { unavailable: [blankWms], coverage: 1 });
    const { result } = renderImagery(selection(wms), {
      ...site(12),
      detection: { ...site(12).detection!, imagery: counted },
    });
    await answered(result);
    expect(result.current.tileUrl).toContain("arcgisonline");
    expect(result.current.shownImagery).toBe(counted);
    expect(result.current.offImageDetections).toBeNull();
    // The counted image itself is shown: a preview on it is offered.
    expect(result.current.previewImage?.uncertain).toBeUndefined();

    // Switched off in the version list: the state image, with faint dots.
    act(() => useMapStore.setState({ useCountedImage: false }));
    expect(result.current.tileUrl).toContain("/BW/primary/");
    expect(result.current.offImageDetections?.only).toBe("a");
    expect(result.current.recountImage).toBeNull();
  });

  it("names an own source without an image also over the counted image", async () => {
    const fallbackFrom = { label: "Mein Server", gap: "blank" as const };
    const counted = selection(esri, { unavailable: [blankWms], coverage: 1 });
    const { result } = renderImagery(selection(wms, { fallbackFrom }), {
      ...site(12),
      detection: { ...site(12).detection!, imagery: counted },
    });
    await answered(result);
    expect(result.current.shownImagery).toEqual({ ...counted, fallbackFrom });
  });

  it("offers a new count for a zero that may come from a blank image", async () => {
    const { result } = renderImagery(
      selection({ ...wms, endpoint: "alternate", drawZoom: 20 }),
      site(0),
    );
    await answered(result);
    expect(result.current.recountImage).toMatchObject({
      candidate: { id: "dop:BW", endpoint: "alternate" },
      counted: null,
    });
    // No dots, so no word about dots from another image.
    expect(result.current.selectedOffImage).toBeNull();
  });
});
