// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { AnalyzedDealership } from "@shared/types";
import {
  SCREENING_DEFAULT_BUDGET,
  countReviewReasons,
  type ScreeningDeps,
} from "@shared/screening-run";
import { useAppStore } from "@renderer/store/appStore";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { useScreeningRunStore } from "@renderer/lib/screeningRun";
import { ScreeningRunDialog } from "./ScreeningRunDialog";

/**
 * The dialog drives the real run store and the real pipeline
 * (shared/screening-run.ts); only the pipeline's steps are fakes, so a
 * test controls when a location's AI answer arrives.
 */
const pipeline = vi.hoisted(() => ({
  deps: null as ScreeningDeps | null,
}));
vi.mock("@renderer/lib/screeningRun", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("@renderer/lib/screeningRun")>();
  return {
    ...real,
    startScreeningRun: (options: { ai: boolean }) =>
      real.startScreeningRun(options, pipeline.deps ?? undefined),
  };
});

// The policy is read once per page load (module cache): one cap for the
// whole file, lower than the user's image budget below.
const policyApi = {
  getPolicy: async () => ({ policy: { screeningRun: { maxImages: 7 } } }),
  getSettings: async () => ({
    language: "de",
    screeningBudget: { maxAiCalls: 20, maxImages: 30 },
  }),
  decisionEngine: async () => ({ engine: null, model: "", local: false }),
};

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function fakeDeps(overrides: Partial<ScreeningDeps> = {}): ScreeningDeps & {
  asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    analyse: vi.fn(async () => 0),
    analysisState: () => ({ analysed: 3, failed: 0, waiting: 0, total: 3 }),
    aiPlan: vi.fn(async () => ({ ok: true as const, ids: ["a", "b", "c"] })),
    askSite: vi.fn(async (id: string) => {
      asked.push(id);
    }),
    reviewQueue: () => ({
      ids: ["a"],
      byReason: countReviewReasons([["boundary"]]),
    }),
    stopRequested: () => useScreeningRunStore.getState().stopRequested,
    onProgress: (phase, done, total) =>
      useScreeningRunStore.setState({ phase, done, total }),
    ...overrides,
  };
}

function open(
  aiEngine: string | null,
  onStartReview = vi.fn(),
): ReturnType<typeof vi.fn> {
  renderWithProviders(
    <ScreeningRunDialog
      open
      onOpenChange={() => undefined}
      aiEngine={aiEngine}
      onStartReview={onStartReview}
    />,
    { api: policyApi as never },
  );
  return onStartReview;
}

beforeEach(() => {
  pipeline.deps = null;
  useScreeningRunStore.setState({
    running: false,
    phase: null,
    done: 0,
    total: 0,
    report: null,
    unseen: false,
    stopRequested: false,
  });
  useAppStore.setState({
    analyzing: false,
    dealerships: ["a", "b", "c"].map(
      (id) => ({ id, name: id, lat: 51, lon: 13 }) as AnalyzedDealership,
    ),
  });
});

describe("ScreeningRunDialog", () => {
  it("runs without AI: analysis and review list only", async () => {
    const deps = fakeDeps();
    pipeline.deps = deps;
    const onStartReview = open(null);
    expect(
      screen.getByText(/Keine Quelle für die Standortfragen/),
    ).toBeTruthy();
    // Offered, but off and disabled while no engine is usable.
    const box = screen.getByRole("checkbox", {
      name: /KI-Standortfragen einbeziehen/,
    });
    expect(box.getAttribute("aria-checked")).toBe("false");
    expect((box as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Lauf starten" }));
    await screen.findByText("KI-Standortfragen: nicht gewählt.");
    expect(deps.aiPlan).not.toHaveBeenCalled();
    expect(deps.askSite).not.toHaveBeenCalled();
    expect(screen.getByText("1 Standort mit offenen Prüfpunkten")).toBeTruthy();
    expect(screen.getByText("Grundstücksgrenze prüfen: 1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Prüfung starten" }));
    expect(onStartReview).toHaveBeenCalledTimes(1);
  });

  it("shows the budget from the settings, lowered by the policy", async () => {
    open("KI-Assistent");
    expect(
      screen.getByRole("checkbox", { checked: true }).closest("label")
        ?.textContent,
    ).toContain("KI-Standortfragen einbeziehen (KI-Assistent)");
    await screen.findByText(
      /Höchstens 20 Anfragen und 7 Luftbilder je Lauf; Abbruch nach 3 Fehlern/,
    );
  });

  it("leaves the AI out when the box is unticked", async () => {
    const deps = fakeDeps();
    pipeline.deps = deps;
    open("KI-Assistent");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Lauf starten" }));
    await screen.findByText("KI-Standortfragen: nicht gewählt.");
    expect(deps.aiPlan).not.toHaveBeenCalled();
  });

  it("stops between locations when the user stops the run", async () => {
    const first = deferred();
    const deps = fakeDeps({
      askSite: vi.fn(async (id: string) => {
        deps.asked.push(id);
        if (id === "a") await first.promise;
      }),
    });
    pipeline.deps = deps;
    open("KI-Assistent");
    fireEvent.click(screen.getByRole("button", { name: "Lauf starten" }));

    // The first location is being asked.
    await screen.findByText(/KI-Standortfragen · 0 von 3/);
    const stop = screen.getByRole("button", { name: "Anhalten" });
    fireEvent.click(stop);
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Anhalten" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true),
    );
    first.resolve();

    await screen.findByText(/Der Lauf wurde angehalten/);
    expect(deps.asked).toEqual(["a"]);
    expect(
      screen.getByText("2 Standorte ohne KI-Standortfragen (angehalten)"),
    ).toBeTruthy();
    expect(useScreeningRunStore.getState().report?.ai).toMatchObject({
      ran: true,
      stopReason: "stopped",
      answered: 1,
    });
  });

  it("shows a budget stop in the summary", async () => {
    const deps = fakeDeps({
      aiPlan: vi.fn(async () => ({
        ok: true as const,
        ids: ["a", "b", "c"],
        budget: { ...SCREENING_DEFAULT_BUDGET, maxAiCalls: 1 },
      })),
    });
    pipeline.deps = deps;
    open("KI-Assistent");
    fireEvent.click(screen.getByRole("button", { name: "Lauf starten" }));
    await screen.findByText(
      "2 Standorte ohne KI-Standortfragen (Anfragebudget erreicht)",
    );
    expect(deps.asked).toEqual(["a"]);
    expect(
      screen.getByText(
        /KI-Standortfragen: 1 von 1 Standorten beantwortet \(1 Anfragen, 1 Luftbilder\)/,
      ),
    ).toBeTruthy();
  });

  it("refuses a second start while an analysis runs", () => {
    useAppStore.setState({ analyzing: true });
    open(null);
    expect(
      (
        screen.getByRole("button", {
          name: "Lauf starten",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});
