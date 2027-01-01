// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import type { ImageryCandidate } from "@shared/imagery-sources";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { CountOnShownImage } from "./CountOnShownImage";
import { ThresholdPreviewControl } from "./ThresholdPreviewControl";
import type { RecountImage } from "./useMapImagery";

/**
 * "This image" is the automatic choice, made again in the main process: the
 * answer names the image really used, and the app must say that one.
 */

const state: ImageryCandidate = {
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
  ...state,
  id: "esri:z19",
  kind: "esri",
  label: "Esri World Imagery",
  capturedAt: "2026-02-01",
  state: undefined,
};
const target: RecountImage = {
  siteId: "a",
  wayback: null,
  candidate: state,
  counted: null,
  modelMissing: false,
};
const site = {
  id: "a",
  name: "Autohaus A",
  lat: 48.78,
  lon: 9.18,
  detection: { vehicleCount: 3, confidence: 0.9, model: "dealer_vehicles" },
} as AnalyzedDealership;
const text = (): string =>
  (document.body.textContent ?? "").replace(/[\u00a0\u202f]/g, " ");

beforeEach(() => {
  vi.restoreAllMocks();
  useAppStore.setState({ dealerships: [site], detectionUpdateIds: [] });
  useMapStore.setState({ thresholdPreview: null, stockViewThreshold: null });
});

describe("a count on the shown image", () => {
  const recount = async (image: ImageryCandidate): Promise<void> => {
    useAppStore.setState({
      countVehiclesOnImage: vi.fn(async () => ({
        from: 3,
        to: 40,
        ealBefore: null,
        ealAfter: null,
        roofRemoved: null,
        image,
        previous: {} as never,
      })),
    });
    renderWithProviders(<CountOnShownImage target={target} />);
    fireEvent.click(screen.getByRole("button", { name: /neu zählen/ }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Zählen und ersetzen" }),
    );
  };

  it("confirms the image when it was used", async () => {
    const success = vi.spyOn(notify, "success");
    await recount({ ...state, endpoint: "alternate", zoom: 20 });
    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(success.mock.calls[0][0]).toContain("Auf diesem Bild gezählt: 40");
  });

  it("names the other image that was used instead", async () => {
    const warning = vi.spyOn(notify, "warning");
    await recount(esri);
    await waitFor(() => expect(warning).toHaveBeenCalled());
    expect(warning.mock.calls[0][0]).toMatch(
      /Nicht auf dem gezeigten Bild gezählt.*Esri World Imagery.*40/,
    );
  });
});

describe("the threshold preview", () => {
  const preview = async (chosen: ImageryCandidate): Promise<void> => {
    renderWithProviders(<ThresholdPreviewControl target={target} />, {
      api: {
        sweepVehiclesOnImage: async () => ({
          thresholds: [0.4],
          threshold: 0.4,
          boxes: [],
          counts: [12],
          imagery: { chosen },
        }),
      } as never,
    });
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(text()).toContain("12 Fahrzeuge auf"));
  };

  it("counts on this image", async () => {
    await preview(state);
    expect(text()).toContain("12 Fahrzeuge auf diesem Bild");
    expect(text()).not.toContain("anderes Bild");
  });

  it("says when it counted another one", async () => {
    await preview(esri);
    expect(text()).toContain("12 Fahrzeuge auf einem anderen Bild");
    expect(text()).toMatch(/Gezählt auf .*Esri World Imagery/);
  });
});
