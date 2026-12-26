import { AI_BLOCKED_BY_POLICY } from "./policy";
import {
  RUN_MAX_TRIES,
  type FailureCause,
  type RunFailure,
  type RunUsage,
} from "./agent-runs";
import { REVIEW_REASONS, type ReviewReason } from "./review-plan";
import {
  SCREENING_DEFAULT_BUDGET,
  type ScreeningBudget,
} from "./screening-budget";

/**
 * Screening run up to the human (docs/ai-features.md, "Screening run"): a
 * fixed pipeline, not an agent loop. In this order and nothing else:
 *
 * 1. analysis of every location without a result (an interrupted import
 *    first, then failed locations, then locations that never got one);
 * 2. optionally, the AI site questions on the aerial images, only when an
 *    engine is set up, the AI policy allows it and the model reads images;
 *    within a budget of AI calls and images, stopping on a policy block and
 *    after N failures in a row, with one more try for a location that failed
 *    for a passing reason (the user's budget from the settings, lowered
 *    by the machine-wide policy; shared/screening-budget.ts);
 * 3. the review queue (the same fixed rules as "Prüfung starten");
 * 4. a summary of what needs a human.
 *
 * Without AI the run does steps 1, 3 and 4. The AI never decides anything
 * here: its answers become review points by the same fixed rules as an
 * answer asked by hand, and every number in the summary is counted by the
 * app.
 */

export {
  SCREENING_DEFAULT_BUDGET,
  type ScreeningBudget,
} from "./screening-budget";

/** One site-question request sends one aerial image. */
export const SCREENING_IMAGES_PER_CALL = 1;

/** Why the AI step did not run at all. */
export const SCREENING_AI_SKIP_REASONS = [
  /** The run was started without the AI step. */
  "notWanted",
  /** No engine for the site questions is set up. */
  "noEngine",
  /** The engine is the app's AI and it has no provider, model or key. */
  "notSetUp",
  /** The configured model cannot read images (connection test). */
  "notCapable",
  /** The machine-wide AI policy does not allow this engine. */
  "policy",
  /** Every analysed location already has this engine's answers. */
  "nothingToAsk",
] as const;
export type ScreeningAiSkipReason = (typeof SCREENING_AI_SKIP_REASONS)[number];

/** Why the AI step ended. */
export const SCREENING_AI_STOP_REASONS = [
  "done",
  "budgetCalls",
  "budgetImages",
  "policyBlocked",
  /** Key, address or model do not work: the same for every location. */
  "setup",
  "failures",
  "stopped",
] as const;
export type ScreeningAiStopReason = (typeof SCREENING_AI_STOP_REASONS)[number];

export type ScreeningPhase = "analysis" | "ai" | "review";

export interface ScreeningAiCounter {
  calls: number;
  images: number;
  answered: number;
  consecutiveFailures: number;
}

/**
 * The stop rule before the next AI request: the reason to stop, or null
 * when the request may go out.
 */
export function aiStopBeforeCall(
  counter: ScreeningAiCounter,
  budget: ScreeningBudget,
): "failures" | "budgetCalls" | "budgetImages" | null {
  if (counter.consecutiveFailures >= budget.maxConsecutiveFailures)
    return "failures";
  if (counter.calls + 1 > budget.maxAiCalls) return "budgetCalls";
  if (counter.images + SCREENING_IMAGES_PER_CALL > budget.maxImages)
    return "budgetImages";
  return null;
}

/** Whether a failed AI request was refused by the machine-wide AI policy. */
export function isPolicyBlock(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return text.includes(AI_BLOCKED_BY_POLICY);
}

/**
 * Why a request failed, from the message that reaches the window (an IPC
 * error carries nothing else). What is not recognised counts as this
 * location's own problem and is not tried again.
 */
export function failureCause(error: unknown): FailureCause {
  if (isPolicyBlock(error)) return "policy";
  const text = error instanceof Error ? error.message : String(error);
  if (
    /\b(408|425|429|5\d\d)\b|time(d)? ?out|ETIMEDOUT|ECONNRESET|ENOTFOUND|network|fetch failed|request failed|overloaded|rate.?limit/i.test(
      text,
    )
  )
    return "temporary";
  if (
    /\b(401|403)\b|api.?key|unauthori[sz]ed|not configured|not set up|model.*not found|ECONNREFUSED|OLLAMA_UNREACHABLE/i.test(
      text,
    )
  )
    return "setup";
  return "content";
}

export interface ScreeningReport {
  startedAt: number;
  finishedAt: number;
  /** The user (or the agent) stopped the run before its end. */
  stopped: boolean;
  analysis: {
    /** Locations the run sent to the analysis. */
    started: number;
    /** Locations of the portfolio with a result after the run. */
    analysed: number;
    /** Locations whose analysis failed (address, imagery, network). */
    failed: number;
    /** Imported rows still waiting (the analysis was stopped). */
    waiting: number;
    total: number;
  };
  ai:
    | { ran: false; skipReason: ScreeningAiSkipReason }
    | {
        ran: true;
        stopReason: ScreeningAiStopReason;
        asked: number;
        answered: number;
        failed: number;
        calls: number;
        images: number;
        /** Analysed locations the run did not get to (budget, stop). */
        notAsked: number;
        /** Tokens as the provider reported them; absent when unknown. */
        tokens?: number;
      };
  review: {
    /** Locations with open review points, highest hail EAL first. */
    ids: string[];
    byReason: Record<ReviewReason, number>;
  };
}

/** What needs a human after the run, in the order of the summary. */
export type ScreeningTodo =
  | { kind: "review"; count: number }
  | { kind: "analysisFailed"; count: number }
  | { kind: "analysisWaiting"; count: number }
  | { kind: "aiFailed"; count: number }
  | { kind: "aiNotAsked"; count: number; reason: ScreeningAiStopReason }
  | { kind: "aiPolicy" };

export function screeningTodos(report: ScreeningReport): ScreeningTodo[] {
  const todos: ScreeningTodo[] = [];
  if (report.review.ids.length > 0)
    todos.push({ kind: "review", count: report.review.ids.length });
  if (report.analysis.failed > 0)
    todos.push({ kind: "analysisFailed", count: report.analysis.failed });
  if (report.analysis.waiting > 0)
    todos.push({ kind: "analysisWaiting", count: report.analysis.waiting });
  const ai = report.ai;
  if (ai.ran) {
    if (ai.stopReason === "policyBlocked") todos.push({ kind: "aiPolicy" });
    if (ai.failed > 0) todos.push({ kind: "aiFailed", count: ai.failed });
    if (ai.notAsked > 0)
      todos.push({
        kind: "aiNotAsked",
        count: ai.notAsked,
        reason: ai.stopReason,
      });
  }
  return todos;
}

// --- The pipeline -------------------------------------------------------------

export interface ScreeningDeps {
  /**
   * Analyses the locations without a result and resolves when that
   * analysis has ended; the number of locations it started (0: nothing to
   * analyse).
   */
  analyse: () => Promise<number>;
  /** The portfolio's analysis state now. */
  analysisState: () => Omit<ScreeningReport["analysis"], "started">;
  /**
   * Whether the AI step may run, and for which locations (highest hail EAL
   * first). Checked after the analysis, so new results are included. The
   * budget given here (the settings, capped by the policy) applies unless
   * the run was started with its own.
   */
  aiPlan: () => Promise<
    | { ok: true; ids: string[]; budget?: ScreeningBudget }
    | { ok: false; reason: ScreeningAiSkipReason }
  >;
  /** Asks the site questions for one location and saves the answers. */
  askSite: (id: string) => Promise<void>;
  /**
   * What the run has really sent so far, all parts of a resumed run
   * included. The budget is counted on it: one location can take more than
   * one request. Without it every location counts as one.
   */
  usage?: () => Promise<RunUsage>;
  /** Called when a location failed, with the attempts it has had. */
  onFailure?: (id: string, failure: RunFailure) => void;
  /** The review queue after the run, with the reasons it holds. */
  reviewQueue: () => ScreeningReport["review"];
  stopRequested: () => boolean;
  onProgress?: (phase: ScreeningPhase, done: number, total: number) => void;
  now?: () => number;
}

const noReasons = (): Record<ReviewReason, number> =>
  Object.fromEntries(REVIEW_REASONS.map((r) => [r, 0])) as Record<
    ReviewReason,
    number
  >;

/** Counts the reasons of a queue (helper for `reviewQueue`). */
export function countReviewReasons(
  reasonsPerSite: ReadonlyArray<readonly ReviewReason[]>,
): Record<ReviewReason, number> {
  const counts = noReasons();
  for (const reasons of reasonsPerSite)
    for (const reason of reasons) counts[reason]++;
  return counts;
}

/** Runs the pipeline once; never throws for a failed AI request. */
export async function runScreening(
  deps: ScreeningDeps,
  options: {
    ai: boolean;
    budget?: ScreeningBudget;
    /** A resumed run: attempts already made per location. */
    failures?: Readonly<Record<string, RunFailure>>;
  },
): Promise<ScreeningReport> {
  const now = deps.now ?? Date.now;
  const startedAt = now();

  // 1. Analysis.
  deps.onProgress?.("analysis", 0, 0);
  const started = await deps.analyse();
  let stopped = deps.stopRequested();

  // 2. AI site questions (optional).
  let ai: ScreeningReport["ai"];
  if (!options.ai) {
    ai = { ran: false, skipReason: "notWanted" };
  } else if (stopped) {
    ai = {
      ran: true,
      stopReason: "stopped",
      asked: 0,
      answered: 0,
      failed: 0,
      calls: 0,
      images: 0,
      notAsked: 0,
    };
  } else {
    const plan = await deps.aiPlan();
    if (!plan.ok) {
      ai = { ran: false, skipReason: plan.reason };
    } else if (plan.ids.length === 0) {
      ai = { ran: false, skipReason: "nothingToAsk" };
    } else {
      const budget = options.budget ?? plan.budget ?? SCREENING_DEFAULT_BUDGET;
      const counter: ScreeningAiCounter = {
        calls: 0,
        images: 0,
        answered: 0,
        consecutiveFailures: 0,
      };
      let stopReason: ScreeningAiStopReason = "done";
      const tries = new Map(
        Object.entries(options.failures ?? {}).map(([id, f]) => [id, f.tries]),
      );
      const failures = new Map<string, FailureCause>();
      let tokens: number | undefined;
      const account = async (): Promise<void> => {
        const usage = await deps.usage?.();
        if (!usage) return;
        counter.calls = usage.requests;
        counter.images = usage.images;
        tokens = usage.inputTokens + usage.outputTokens;
      };
      await account();
      const asked = new Set<string>();
      // A location that failed for a passing reason gets one more try, after
      // the others: by then the trouble may be over.
      const queue = plan.ids.filter(
        (id) => (tries.get(id) ?? 0) < RUN_MAX_TRIES,
      );
      deps.onProgress?.("ai", 0, plan.ids.length);
      for (let i = 0; i < queue.length; i++) {
        const id = queue[i];
        if (deps.stopRequested()) {
          stopped = true;
          stopReason = "stopped";
          break;
        }
        const limit = aiStopBeforeCall(counter, budget);
        if (limit) {
          stopReason = limit;
          break;
        }
        asked.add(id);
        counter.calls++;
        counter.images += SCREENING_IMAGES_PER_CALL;
        try {
          await deps.askSite(id);
          failures.delete(id);
          counter.answered++;
          counter.consecutiveFailures = 0;
        } catch (error) {
          const cause = failureCause(error);
          const attempt = (tries.get(id) ?? 0) + 1;
          tries.set(id, attempt);
          failures.set(id, cause);
          deps.onFailure?.(id, { tries: attempt, cause });
          counter.consecutiveFailures++;
          if (cause === "policy") {
            stopReason = "policyBlocked";
            break;
          }
          if (cause === "setup") {
            stopReason = "setup";
            break;
          }
          if (cause === "temporary" && attempt < RUN_MAX_TRIES) queue.push(id);
        }
        await account();
        deps.onProgress?.("ai", asked.size, plan.ids.length);
      }
      ai = {
        ran: true,
        stopReason,
        asked: asked.size,
        answered: counter.answered,
        failed: failures.size,
        calls: counter.calls,
        images: counter.images,
        notAsked: plan.ids.length - asked.size,
        ...(tokens ? { tokens } : {}),
      };
    }
  }

  // 3. Review queue; 4. the summary.
  deps.onProgress?.("review", 0, 0);
  return {
    startedAt,
    finishedAt: now(),
    stopped,
    analysis: { started, ...deps.analysisState() },
    ai,
    review: deps.reviewQueue(),
  };
}
