// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_USAGE, type RunRecord } from "@shared/agent-runs";
import { awaitsDecision, decisionSites } from "@shared/decision-list";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { DecisionDialog } from "./DecisionDialog";
import { WorkStatusCard } from "./WorkStatusCard";

const site = (
  id: string,
  eal: number,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership =>
  ({
    id,
    name: `Autohaus ${id}`,
    lat: 48,
    lon: 11 + eal / 100,
    detection: { vehicleCount: 5, confidence: 0.9, model: "yolo" },
    risk: {
      overallScore: 1,
      perils: [],
      eal,
      exposureEur: 1,
      evidence: [],
      limitations: [],
      computedAt: "2026-12-01T00:00:00Z",
    },
    ...extra,
  }) as AnalyzedDealership;
const decided = { status: "write" as const, at: "2026-12-02T00:00:00Z" };
const renewed: AnalyzedDealership["history"] = [
  {
    at: "2026-12-10T00:00:00Z",
    kind: "contractChanged",
    field: "assetValue",
    value: "renewal",
  },
];

beforeEach(() => {
  useWorkDialogStore.setState({ open: null });
  useAppStore.setState({
    dealerships: [
      site("low", 1),
      site("high", 9),
      site("done", 5, { review: decided }),
      site("again", 3, { review: decided, history: renewed }),
    ],
    parameters: DEFAULT_RISK_PARAMETERS,
    pendingAnalysis: [],
    analysisErrors: {},
    boundaryEditIds: [],
    analyzing: false,
    proposals: [],
    runs: [],
    saveSession: async () => undefined,
  });
});

describe("decision list", () => {
  it("holds undecided locations and those decided before a renewal", () => {
    const { dealerships } = useAppStore.getState();
    expect(
      decisionSites(["high", "done", "again", "low", "gone"], dealerships),
    ).toEqual(["high", "again", "low"]);
    expect(
      awaitsDecision(site("x", 1, { review: { ...decided, status: "open" } })),
    ).toBe(true);
  });
});

describe("DecisionDialog", () => {
  it("goes through them one by one with nothing chosen beforehand", async () => {
    renderWithProviders(
      <DecisionDialog onClose={() => undefined} onOpenSite={() => undefined} />,
    );
    expect(screen.getByText("Autohaus high")).toBeTruthy();
    expect(document.body.textContent).toContain("1 von 3, noch 3 offen");
    expect(
      screen.getByRole("radio", { name: "Offen" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Mit Auflagen" }));
    await waitFor(() =>
      expect(document.body.textContent).toContain("1 von 3, noch 2 offen"),
    );
    // Stays on the decided one until the user goes on.
    expect(screen.getByText("Autohaus high")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    expect(screen.getByText("Autohaus again")).toBeTruthy();
    expect(document.body.textContent).toContain(
      "aus der Zeit vor der Bestandsaktualisierung",
    );
  });
});

describe("RenewalDialog", () => {
  it("shows what is left, leads to it and ends only by hand", async () => {
    const run: RunRecord = {
      id: "r",
      kind: "renewal",
      status: "paused",
      startedAt: "2026-12-10T00:00:05Z",
      updatedAt: "2026-12-10T00:00:05Z",
      startedBy: "person",
      ai: false,
      done: 0,
      total: 0,
      usage: NO_USAGE,
      renewal: { baselineId: "last-year", missing: ["low", "gone"] },
    };
    useAppStore.setState({ runs: [run] });
    renderWithProviders(
      <MemoryRouter>
        <WorkStatusCard onAnalyse={vi.fn()} onReview={vi.fn()} />
      </MemoryRouter>,
    );
    const steps = (): void =>
      void fireEvent.click(
        screen.getByRole("button", { name: "Schritte anzeigen" }),
      );
    steps();
    const text = document.body.textContent;
    expect(text).toContain("Vertragsdaten bei 1 Standort geändert");
    expect(text).toContain("1 Standort fehlte in der Datei");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Öffnen: Mit dem Stand davor vergleichen",
      }),
    );
    expect(useWorkDialogStore.getState()).toMatchObject({
      open: "comparison",
      baselineId: "last-year",
    });
    steps();
    fireEvent.click(
      screen.getAllByRole("button", { name: "Abschließen" }).at(-1)!,
    );
    await waitFor(() =>
      expect(useAppStore.getState().runs[0].status).toBe("finished"),
    );
  });
});
