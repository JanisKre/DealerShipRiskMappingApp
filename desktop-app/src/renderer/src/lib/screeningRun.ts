import { create } from "zustand";
import type { TFunction } from "i18next";
import { isLlmConfigured } from "@shared/llm-config";
import { capabilitiesFor, modelServes } from "@shared/llm-capabilities";
import { aiAllowedAtAll, type ManagedPolicy } from "@shared/policy";
import { effectiveScreeningBudget } from "@shared/screening-budget";
import {
  countReviewReasons,
  runScreening,
  type ScreeningAiSkipReason,
  type ScreeningDeps,
  type ScreeningPhase,
  type ScreeningReport,
} from "@shared/screening-run";
import type { DecisionEngine } from "@shared/site-questions";
import type { AppState as AppWindowState } from "@shared/agent-control";
import type { Settings } from "@shared/types";
import {
  buildReviewQueue,
  reviewReasons,
} from "@renderer/components/dashboard/reviewQueue";
import { siteRunCandidates } from "@renderer/components/dashboard/siteQuestionsRun";
import i18n from "@renderer/i18n";
import { useAppStore, type AppState } from "@renderer/store/appStore";
import { useDecisionStore } from "@renderer/store/decisionStore";
import { portfolioGeneration } from "@renderer/store/app/runtime";
import { onPortfolioChange } from "@renderer/store/portfolioChange";

/**
 * The screening run in the window (shared/screening-run.ts): analysis →
 * optional AI site questions → review queue → summary. One run at a time;
 * started from the dashboard menu or by the agent gateway's `run_screening`
 * tool, and stopped with the analysis stop button or the dialog.
 */

interface ScreeningRunState {
  running: boolean;
  phase: ScreeningPhase | null;
  done: number;
  total: number;
  /** The last run's summary; shown until the user closes it. */
  report: ScreeningReport | null;
  /** The summary has not been shown yet. */
  unseen: boolean;
  stopRequested: boolean;
}

export const useScreeningRunStore = create<ScreeningRunState>(() => ({
  running: false,
  phase: null,
  done: 0,
  total: 0,
  report: null,
  unseen: false,
  stopRequested: false,
}));

/**
 * Whether the AI step can run with this engine: set up, allowed by the
 * machine-wide policy and, for the app's own AI, able to read images.
 * A local-only policy lets only an engine on this computer through.
 */
export function aiStepAllowed(input: {
  engine: DecisionEngine | null;
  local: boolean;
  settings: Pick<Settings, "llm" | "llmCapabilities">;
  policy: ManagedPolicy;
}): { ok: true } | { ok: false; reason: ScreeningAiSkipReason } {
  if (!input.engine) return { ok: false, reason: "noEngine" };
  if (!aiAllowedAtAll(input.policy)) return { ok: false, reason: "policy" };
  if (input.policy.ai?.mode === "local-only" && !input.local)
    return { ok: false, reason: "policy" };
  if (input.engine === "llm") {
    if (!isLlmConfigured(input.settings.llm))
      return { ok: false, reason: "notSetUp" };
    if (
      !modelServes(
        capabilitiesFor(input.settings.llmCapabilities, input.settings.llm),
        "vision",
      )
    )
      return { ok: false, reason: "notCapable" };
  }
  return { ok: true };
}

type AnalysisActions = Pick<
  AppState,
  | "dealerships"
  | "analyzing"
  | "pendingAnalysis"
  | "analysisErrors"
  | "resumeAnalysis"
  | "reanalyzeDealerships"
>;

/**
 * Analyses what has no result yet: an interrupted import first, then
 * located sites without a result. Locations that failed before are left
 * to the human (the summary lists them; "Retry" is one click).
 */
export async function analyseOpen(app: () => AnalysisActions): Promise<number> {
  let started = 0;
  const waiting = app().pendingAnalysis.length;
  if (waiting > 0) {
    started += waiting;
    await app().resumeAnalysis();
  }
  const s = app();
  const open = s.dealerships
    .filter(
      (d) =>
        d.risk == null &&
        d.lat != null &&
        d.lon != null &&
        !(d.id in s.analysisErrors) &&
        !s.pendingAnalysis.some((p) => p.id === d.id),
    )
    .map((d) => d.id);
  if (open.length > 0 && !s.analyzing) {
    started += open.length;
    await s.reanalyzeDealerships(open);
  }
  return started;
}

/** The review queue with its reasons, as "Prüfung starten" builds it. */
export function reviewSummary(
  t: TFunction,
  state: Pick<AppState, "dealerships" | "parameters">,
): ScreeningReport["review"] {
  const ids = buildReviewQueue(t, state.dealerships, state.parameters);
  const byId = new Map(state.dealerships.map((d) => [d.id, d]));
  return {
    ids,
    byReason: countReviewReasons(
      ids.flatMap((id) => {
        const d = byId.get(id);
        return d
          ? [reviewReasons(t, d, state.dealerships, state.parameters)]
          : [];
      }),
    ),
  };
}

function liveDeps(): ScreeningDeps {
  const app = useAppStore.getState;
  const store = useScreeningRunStore;
  return {
    analyse: () => analyseOpen(app),
    analysisState: () => {
      const s = app();
      return {
        analysed: s.dealerships.filter((d) => d.risk != null).length,
        failed: Object.keys(s.analysisErrors).length,
        waiting: s.pendingAnalysis.length,
        total: s.dealerships.length,
      };
    },
    aiPlan: async () => {
      await useDecisionStore.getState().load();
      const { engine, local } = useDecisionStore.getState();
      const [settings, policy] = await Promise.all([
        window.api.getSettings(),
        window.api.getPolicy(),
      ]);
      const allowed = aiStepAllowed({
        engine,
        local,
        settings,
        policy: policy.policy,
      });
      if (!allowed.ok) return allowed;
      if (!engine) return { ok: false, reason: "noEngine" };
      return {
        ok: true,
        ids: siteRunCandidates(app().dealerships, engine),
        // The user's budget, lowered where the policy sets a cap.
        budget: effectiveScreeningBudget(
          settings.screeningBudget,
          policy.policy.screeningRun,
        ).budget,
      };
    },
    askSite: async (id) => {
      const d = app().dealerships.find((x) => x.id === id);
      if (!d) return;
      const result = await window.api.answerSiteQuestions({
        siteId: id,
        lat: d.lat,
        lon: d.lon,
        boundary: d.boundary,
      });
      await app().recordSiteAnswers(id, result.answers);
    },
    reviewQueue: () => reviewSummary(i18n.t.bind(i18n) as TFunction, app()),
    stopRequested: () => store.getState().stopRequested,
    onProgress: (phase, done, total) => store.setState({ phase, done, total }),
  };
}

/**
 * Starts a run in the background. Refused (false) while a run or an
 * analysis is running, or with an empty portfolio.
 */
export function startScreeningRun(
  options: { ai: boolean },
  deps: ScreeningDeps = liveDeps(),
): boolean {
  const app = useAppStore.getState();
  if (
    useScreeningRunStore.getState().running ||
    app.analyzing ||
    app.dealerships.length === 0
  )
    return false;
  useScreeningRunStore.setState({
    running: true,
    phase: "analysis",
    done: 0,
    total: 0,
    stopRequested: false,
  });
  const generation = portfolioGeneration();
  void runScreening(deps, options)
    .then((report) => {
      // A summary of the portfolio left meanwhile says nothing about this one.
      if (generation === portfolioGeneration())
        useScreeningRunStore.setState({ report, unseen: true });
    })
    .catch((error: unknown) => {
      console.error("Screening run failed:", error);
    })
    .finally(() =>
      useScreeningRunStore.setState({
        running: false,
        phase: null,
        stopRequested: false,
      }),
    );
  return true;
}

/** Stops the run: the analysis after the sites in progress, the AI step
 *  before the next location. */
export function stopScreeningRun(): void {
  if (!useScreeningRunStore.getState().running) return;
  useScreeningRunStore.setState({ stopRequested: true });
  const app = useAppStore.getState();
  if (app.analyzing) app.cancelAnalysis();
}

// A run and its summary belong to the portfolio they were started in.
onPortfolioChange(() =>
  useScreeningRunStore.setState((s) => ({
    report: null,
    unseen: false,
    stopRequested: s.running,
  })),
);

/** The run as `get_app_state` reports it: counts only, no names. */
export function screeningState(): NonNullable<AppWindowState["screening"]> {
  const run = useScreeningRunStore.getState();
  const r = run.report;
  return {
    running: run.running,
    phase: run.phase,
    done: run.done,
    total: run.total,
    last: r
      ? {
          finishedAt: Math.round(r.finishedAt),
          stopped: r.stopped,
          analysed: r.analysis.analysed,
          analysisFailed: r.analysis.failed,
          ai: r.ai.ran ? r.ai.stopReason : r.ai.skipReason,
          aiAnswered: r.ai.ran ? r.ai.answered : 0,
          needsReview: r.review.ids.length,
        }
      : null,
  };
}
