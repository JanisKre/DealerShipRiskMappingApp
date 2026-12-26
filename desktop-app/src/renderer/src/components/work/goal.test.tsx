// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type { AnalyzedDealership, Settings } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useGoalStore } from "@renderer/store/goalStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";
import {
  installFakeApi,
  renderWithProviders,
} from "@renderer/test/renderWithProviders";
import { WorkDialogs } from "./WorkDialogs";
import { WorkStatusCard } from "./WorkStatusCard";

vi.mock("@renderer/components/dashboard/detail/BoundaryPreview", () => ({
  BoundaryPreview: () => <div data-testid="preview" />,
}));

const site = (
  id: string,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership =>
  ({
    id,
    name: `Autohaus ${id}`,
    lat: 48,
    lon: 11,
    deductibleEur: 1000,
    detection: { vehicleCount: 5, confidence: 0.9, model: "yolo" },
    risk: {
      overallScore: 1,
      perils: [],
      eal: 1,
      exposureEur: 1,
      evidence: [],
      limitations: [],
      computedAt: "2026-12-01T00:00:00Z",
    },
    ...extra,
  }) as AnalyzedDealership;
const inDoubt = {
  source: "osm",
  areaSqm: 5000,
  confidence: 0.5,
  polygon: {
    type: "Polygon",
    coordinates: [
      [
        [11, 48],
        [11.001, 48],
        [11.001, 48.001],
        [11, 48],
      ],
    ],
  },
  reviewRequired: true,
} as unknown as AnalyzedDealership["boundary"];

const settings = (model: string): Partial<Settings> => ({
  llm: { provider: "claude", model, hasApiKey: true },
});
const onReview = vi.fn();
const page = (
  <MemoryRouter>
    <WorkStatusCard onAnalyse={() => undefined} onReview={onReview} />
    <WorkDialogs />
  </MemoryRouter>
);
const openGoal = (): void => {
  fireEvent.click(screen.getByRole("button", { name: "Ziel festlegen" }));
};

beforeEach(() => {
  onReview.mockReset();
  useWorkDialogStore.setState({ open: null, only: undefined });
  useGoalStore.setState({ goal: null });
  useAppStore.getState().resetFilters();
  useAppStore.setState({
    dealerships: [
      site("south", { salesPartner: "Agentur Süd", boundary: inDoubt }),
      site("north", { salesPartner: "Makler Nord", boundary: inDoubt }),
    ],
    parameters: DEFAULT_RISK_PARAMETERS,
    pendingAnalysis: [],
    analysisErrors: {},
    boundaryEditIds: [],
    analyzing: false,
    proposals: [],
    runs: [],
  });
});

describe("goal in one sentence", () => {
  async function ask(plan: unknown): Promise<ReturnType<typeof vi.fn>> {
    const translateGoal = vi.fn(async () => ({ plan }));
    renderWithProviders(page);
    installFakeApi({
      getSettings: async () => settings("claude-opus-5-6"),
      translateGoal,
    } as never);
    openGoal();
    const input = await screen.findByLabelText("Ziel in einem Satz");
    fireEvent.change(input, { target: { value: "Grenzen der Agentur Süd" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Schritte vorschlagen" }),
    );
    await waitFor(() => expect(translateGoal).toHaveBeenCalled());
    return translateGoal;
  }

  it("shows what was understood and starts nothing by itself", async () => {
    const translateGoal = await ask({
      steps: ["boundaries"],
      filter: { salesPartner: "Agentur Süd" },
    });
    expect(await screen.findByText("1 von 2 Standorten")).toBeTruthy();
    expect(screen.getByText("Vertriebspartner: Agentur Süd")).toBeTruthy();
    expect(useWorkDialogStore.getState().open).toBe("goal");
    // Names for the filter only: no location goes along.
    expect(JSON.stringify(translateGoal.mock.calls[0])).not.toContain(
      "Autohaus",
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Öffnen: 1 Grenze prüfen" }),
    );
    expect(await screen.findByText("Autohaus south")).toBeTruthy();
    expect(screen.queryByText("Autohaus north")).toBeNull();
    // Closing the step leads back to the goal.
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    await waitFor(() =>
      expect(useWorkDialogStore.getState().open).toBe("goal"),
    );
  });

  it("says so when the app has no step for it", async () => {
    await ask(null);
    expect(
      await screen.findByText(/Dafür hat die App keinen Schritt/),
    ).toBeTruthy();
    expect(useGoalStore.getState().goal).toBeNull();
  });

  it("is not offered with a model that was not measured", async () => {
    renderWithProviders(page);
    installFakeApi({
      getSettings: async () => settings("claude-haiku-5-5"),
    } as never);
    openGoal();
    expect(
      await screen.findByText(/claude-haiku-5-5 ist dafür nicht geprüft/),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Ziel in einem Satz")).toBeNull();
  });
});

describe("goal from the dashboard filter, without AI", () => {
  it("lists every step for the filtered locations", async () => {
    renderWithProviders(page);
    act(() =>
      useAppStore.getState().setFilters({ salesPartner: "Makler Nord" }),
    );
    openGoal();
    fireEvent.click(
      screen.getByRole("button", { name: "1 gefilterten Standort nehmen" }),
    );
    expect(await screen.findByText("Dashboard-Filter")).toBeTruthy();
    expect(useGoalStore.getState().goal?.ids).toEqual(["north"]);
    expect(
      screen.getByRole("button", { name: "Öffnen: 1 Grenze prüfen" }),
    ).toBeTruthy();
    expect(screen.getByText("Alle Standorte analysiert")).toBeTruthy();
  });

  it("starts the analysis and the review for these locations only", async () => {
    const resumeAnalysis = vi.fn(async () => undefined);
    useAppStore.setState({
      resumeAnalysis,
      dealerships: [
        site("open", { risk: undefined, salesPartner: "Makler Nord" }),
        site("other", { risk: undefined }),
      ],
    });
    renderWithProviders(page);
    act(() =>
      useAppStore.getState().setFilters({ salesPartner: "Makler Nord" }),
    );
    openGoal();
    fireEvent.click(
      screen.getByRole("button", { name: "1 gefilterten Standort nehmen" }),
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Starten: 1 Standort analysieren",
      }),
    );
    expect(resumeAnalysis).toHaveBeenCalledWith(["open"]);
    expect(useWorkDialogStore.getState().open).toBeNull();
  });
});
