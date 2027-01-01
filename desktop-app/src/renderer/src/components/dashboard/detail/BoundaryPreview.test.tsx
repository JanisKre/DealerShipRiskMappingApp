// @vitest-environment jsdom
import { waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { BoundaryPreview } from "./BoundaryPreview";

/** The preview must not draw a state service that is white at the site. */

const wms = {
  id: "dop:BW",
  kind: "state-dop",
  label: "DOP20 Baden-Württemberg",
  capturedAt: "2024-06-01",
  resolutionM: 0.2,
  zoom: 18,
  attribution: "© LGL-BW",
  state: "BW",
};
const d = {
  id: "a",
  name: "Autohaus A",
  lat: 48.78,
  lon: 9.18,
  boundary: {
    source: "alkis",
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [9.1795, 48.7797],
          [9.1805, 48.7797],
          [9.1805, 48.7803],
          [9.1795, 48.7803],
          [9.1795, 48.7797],
        ],
      ],
    },
  },
  detection: {
    vehicleCount: 5,
    confidence: 0.9,
    model: "dealer_vehicles",
    imagery: { chosen: wms },
  },
} as unknown as AnalyzedDealership;

const tileUrls = (): string[] =>
  [...document.querySelectorAll<HTMLImageElement>("img.leaflet-tile")].map(
    (img) => img.src,
  );

beforeAll(() => {
  for (const [key, value] of [
    ["clientWidth", 480],
    ["clientHeight", 256],
  ] as const)
    Object.defineProperty(HTMLElement.prototype, key, {
      configurable: true,
      get: () => value,
    });
});

describe("BoundaryPreview", () => {
  it("asks where the image is instead of drawing the counted service", async () => {
    const selectImagery = vi.fn(async () => ({
      chosen: { ...wms, endpoint: "alternate", drawZoom: 20 },
      unavailable: [{ id: "dop:BW", label: wms.label, gap: "blank" }],
    }));
    renderWithProviders(<BoundaryPreview d={d} />, {
      api: { selectImagery } as never,
    });
    expect(tileUrls().every((url) => url.includes("arcgisonline"))).toBe(true);
    await waitFor(() =>
      expect(
        tileUrls().some((url) => url.includes("/state-tile/BW/alternate/")),
      ).toBe(true),
    );
    expect(tileUrls().some((url) => url.includes("/BW/primary/"))).toBe(false);
    // Esri stays below, for the tiles the service does not have.
    const layers = [
      ...document.querySelectorAll<HTMLElement>(
        ".leaflet-tile-pane > .leaflet-layer",
      ),
    ];
    const esri = layers.find(
      (layer) =>
        layer.style.zIndex === "0" &&
        layer.querySelector("img")?.src.includes("arcgisonline"),
    );
    expect(esri).toBeDefined();
    expect(selectImagery).toHaveBeenCalledWith(48.78, 9.18, expect.any(Number));
  });
});
