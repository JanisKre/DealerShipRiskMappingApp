// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_USAGE } from "@shared/agent-runs";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { proposalBasis, type Proposal } from "@shared/proposals";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { BoundarySheetDialog } from "./BoundarySheetDialog";
import { ProposalList } from "./ProposalList";
import { WorkStatusCard } from "./WorkStatusCard";

vi.mock("@renderer/components/dashboard/detail/BoundaryPreview", () => ({
  BoundaryPreview: () => <div data-testid="preview" />,
}));

const polygon = {
  type: "Polygon" as const,
  coordinates: [
    [
      [11, 48],
      [11.001, 48],
      [11.001, 48.001],
      [11, 48],
    ],
  ],
};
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
  polygon,
  reviewRequired: true,
} as unknown as AnalyzedDealership["boundary"];

beforeEach(() => {
  useWorkDialogStore.setState({ open: null });
  useAppStore.setState({
    dealerships: [site("a"), site("b", { boundary: inDoubt })],
    parameters: DEFAULT_RISK_PARAMETERS,
    pendingAnalysis: [],
    analysisErrors: {},
    boundaryEditIds: [],
    analyzing: false,
    proposals: [],
    runs: [],
  });
});

describe("WorkStatusCard", () => {
  const card = (
    <MemoryRouter>
      <WorkStatusCard onAnalyse={() => undefined} onReview={() => undefined} />
    </MemoryRouter>
  );

  it("counts what is ready and leads to the open step", () => {
    renderWithProviders(card);
    expect(document.body.textContent).toContain(
      "1 von 2 Standorten prüffertig",
    );
    fireEvent.click(screen.getByRole("button", { name: "1 Grenze prüfen" }));
    expect(useWorkDialogStore.getState().open).toBe("boundaries");
  });

  it("offers a paused run and does not resume it by itself", () => {
    useAppStore.setState({
      runs: [
        {
          id: "r",
          kind: "screening",
          status: "paused",
          startedAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
          startedBy: "person",
          ai: true,
          done: 1,
          total: 2,
          usage: { ...NO_USAGE, requests: 7 },
        },
      ],
    });
    const { api } = renderWithProviders(card);
    expect(document.body.textContent).toContain("bisher 7 KI-Anfragen");
    expect(api.startAnalysisJob).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    expect(useAppStore.getState().runs[0].status).toBe("finished");
  });
});

describe("ProposalList", () => {
  const change = {
    kind: "contract" as const,
    field: "deductibleEur" as const,
    value: 500,
  };
  const proposal: Proposal = {
    id: "p",
    siteId: "a",
    at: "2026-12-02T00:00:00Z",
    source: "agent",
    by: "Claude Desktop",
    change,
    reason: "Mail vom Makler",
    basis: proposalBasis(change, site("a")),
    status: "open",
  };

  it("shows old, new, source and reason, and accepts one", async () => {
    const accept = vi.fn(async () => ({ accepted: 1, failed: {} }));
    useAppStore.setState({ acceptProposals: accept });
    renderWithProviders(<ProposalList proposals={[proposal]} />);
    const text = (document.body.textContent ?? "").replace(/\u00a0/g, " ");
    expect(text).toContain("1.000 €");
    expect(text).toContain("500 €");
    expect(text).toContain("Verbundenes Werkzeug (Claude Desktop)");
    expect(text).toContain("Mail vom Makler");
    fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
    await waitFor(() => expect(accept).toHaveBeenCalledWith(["p"]));
  });

  it("offers no group acceptance for another program's changes, and none for an outdated one", () => {
    const second = {
      ...proposal,
      id: "q",
      siteId: "b",
      basis: "something else",
    };
    renderWithProviders(<ProposalList proposals={[proposal, second]} />);
    expect(screen.queryByText(/sichere/)).toBeNull();
    const buttons = screen.getAllByRole("button", { name: "Übernehmen" });
    expect(buttons.map((b) => (b as HTMLButtonElement).disabled)).toEqual([
      false,
      true,
    ]);
  });
});

describe("BoundarySheetDialog", () => {
  it("shows the open outlines, decides one and leaves nothing preselected", async () => {
    const confirm = vi.fn(async () => undefined);
    const review = vi.fn(async () => undefined);
    useAppStore.setState({ confirmBoundary: confirm, markReviewed: review });
    renderWithProviders(
      <BoundarySheetDialog
        onClose={() => undefined}
        onOpenSite={() => undefined}
      />,
    );
    expect(screen.getAllByTestId("preview")).toHaveLength(1);
    expect(document.querySelector("[aria-pressed=true]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Grenze passt" }));
    await waitFor(() => expect(review).toHaveBeenCalledWith("b"));
    expect(confirm).toHaveBeenCalledWith("b");
  });
});
