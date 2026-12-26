import { create } from "zustand";
import {
  addUsage,
  NO_USAGE,
  usageSince,
  type RunRecord,
} from "@shared/agent-runs";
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
import { useAppStore, type AppState } from "@renderer/store/appStore";
import { useDecisionStore } from "@renderer/store/decisionStore";
import { portfolioGeneration } from "@renderer/store/app/runtime";
import { markAnalysis } from "@renderer/store/app/helpers";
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
  state: Pick<AppState, "dealerships" | "parameters">,
): ScreeningReport["review"] {
  const ids = buildReviewQueue(state.dealerships, state.parameters);
  const byId = new Map(state.dealerships.map((d) => [d.id, d]));
  return {
    ids,
    byReason: countReviewReasons(
      ids.flatMap((id) => {
        const d = byId.get(id);
        return d ? [reviewReasons(d, state.dealerships, state.parameters)] : [];
      }),
    ),
  };
}

/** What the parts of a resumed run sent before the app was restarted. */
type Resumed = Pick<RunRecord, "usage" | "failures">;

function liveDeps(run: RunRecord, resumed: Resumed | null): ScreeningDeps {
  const app = useAppStore.getState;
  const store = useScreeningRunStore;
  // The main process counts per run since the app started; what this run
  // had sent before it was resumed is in its record already.
  const counted = resumed ? window.api.aiRunUsage(run.id) : null;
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
        ids: siteRunCandidates(
          app().dealerships,
          engine,
          new Set(buildReviewQueue(app().dealerships, app().parameters)),
        ),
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
        runId: run.id,
        lat: d.lat,
        lon: d.lon,
        boundary: d.boundary,
      });
      await app().recordSiteAnswers(id, result.answers);
    },
    usage: async () => {
      const now = await window.api.aiRunUsage(run.id);
      if (!resumed || !counted) return now;
      return addUsage(resumed.usage, usageSince(await counted, now));
    },
    reviewQueue: () => reviewSummary(app()),
    stopRequested: () => store.getState().stopRequested,
    onProgress: (phase, done, total) => store.setState({ phase, done, total }),
  };
}

/** The counts of a finished run, as they are kept with the portfolio. */
function resultCounts(report: ScreeningReport): Record<string, number> {
  const { analysis, ai, review } = report;
  return {
    analysisStarted: analysis.started,
    analysed: analysis.analysed,
    analysisFailed: analysis.failed,
    ...(ai.ran
      ? {
          aiAnswered: ai.answered,
          aiFailed: ai.failed,
          aiNotAsked: ai.notAsked,
        }
      : {}),
    needsReview: review.ids.length,
  };
}

const newRun = (ai: boolean, startedBy: RunRecord["startedBy"]): RunRecord => {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    kind: "screening",
    status: "running",
    startedAt: now,
    updatedAt: now,
    startedBy,
    ai,
    done: 0,
    total: 0,
    usage: NO_USAGE,
  };
};

/**
 * Starts a run in the background. Refused (false) while a run or an
 * analysis is running, or with an empty portfolio. The run is kept with the
 * portfolio (shared/agent-runs.ts): closed in the middle, it is offered for
 * resuming, never resumed by itself. A resumed run keeps its budget and its
 * count of attempts, and looks at what is open now.
 */
export function startScreeningRun(
  options: {
    ai: boolean;
    startedBy?: RunRecord["startedBy"];
    resume?: RunRecord;
  },
  testDeps?: ScreeningDeps,
): boolean {
  const app = useAppStore.getState;
  const { resume } = options;
  if (
    useScreeningRunStore.getState().running ||
    app().analyzing ||
    (app().dealerships.length === 0 && app().pendingAnalysis.length === 0)
  )
    return false;
  useScreeningRunStore.setState({
    running: true,
    phase: "analysis",
    done: 0,
    total: 0,
    stopRequested: false,
    report: null,
  });
  const generation = portfolioGeneration();
  let run: RunRecord = resume
    ? { ...resume, status: "running" }
    : newRun(options.ai, options.startedBy ?? "person");
  const update = (patch: Partial<RunRecord>): void => {
    if (generation !== portfolioGeneration()) return;
    run = { ...run, ...patch, updatedAt: new Date().toISOString() };
    app().recordRun(run);
  };
  update({});
  markAnalysis({
    runId: run.id,
    ...(run.startedBy === "agent" ? { origin: "agent" } : {}),
  });
  const deps =
    testDeps ??
    liveDeps(
      run,
      resume ? { usage: resume.usage, failures: resume.failures } : null,
    );
  const save = (): Promise<void> =>
    app()
      .saveSession()
      .catch((error: unknown) => {
        console.error("Saving the run failed:", error);
      });
  void runScreening(
    {
      ...deps,
      onProgress: (phase, done, total) => {
        deps.onProgress?.(phase, done, total);
        // Every answer is saved with its location; the state goes with it.
        update({ done, total });
      },
      onFailure: (id, failure) => {
        deps.onFailure?.(id, failure);
        update({ failures: { ...run.failures, [id]: failure } });
      },
      ...(deps.usage
        ? {
            usage: async () => {
              const usage = await deps.usage!();
              update({ usage });
              return usage;
            },
          }
        : {}),
    },
    { ai: run.ai, failures: resume?.failures },
  )
    .then((report) => {
      // A summary of the portfolio left meanwhile says nothing about this one.
      if (generation !== portfolioGeneration()) return undefined;
      update({
        // Stopped by the user: the rest can be done later.
        status: report.stopped ? "paused" : "finished",
        ...(report.stopped
          ? {}
          : { finishedAt: new Date(report.finishedAt).toISOString() }),
        result: resultCounts(report),
        stopReason: report.ai.ran ? report.ai.stopReason : report.ai.skipReason,
      });
      useScreeningRunStore.setState({ report, unseen: true });
      return save();
    })
    .catch((error: unknown) => {
      console.error("Screening run failed:", error);
      update({ status: "failed", finishedAt: new Date().toISOString() });
      return generation === portfolioGeneration() ? save() : undefined;
    })
    .finally(() => {
      useScreeningRunStore.setState({
        running: false,
        phase: null,
        stopRequested: false,
      });
      markAnalysis({});
    });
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
