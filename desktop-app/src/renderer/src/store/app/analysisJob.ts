import type {
  AnalyzedDealership,
  DealershipInput,
  RiskParameters,
} from "@shared/types";
import type { ReanalysisRequest } from "@shared/reanalysis";
import {
  isJobActive,
  type AnalysisJobEvent,
  type AnalysisJobSummary,
  type AnalysisSiteOutcome,
} from "@shared/analysis-job";
import { type AppState, type StoreSet } from "./types";
import {
  analyzedChange,
  createCoalescedSaver,
  errorMessage,
  withChange,
  withoutKey,
} from "./helpers";

/**
 * The window's side of a batch analysis. The queue itself runs in the main
 * process (main/services/analysis/analysis-queue.service.ts); this module starts and
 * cancels it, shows its progress, and writes every finished site into the
 * portfolio through the usual save. After each save the stored outcomes are
 * acknowledged, so main forgets them; a window that reloads mid-run
 * attaches to the job and takes over the outcomes it has not stored.
 *
 * An outcome is applied only while its site is still queued in the open
 * portfolio (`pendingAnalysis`): a site deleted meanwhile stays deleted, and
 * an outcome stored before a reload is not applied twice.
 *
 * A re-analysis of stored sites runs as the same kind of job; its outcomes
 * are merged into the stored site (`storeReanalysis`) while the site still
 * exists, whether or not it is queued.
 */

/**
 * Locations removed by the user. A batch still analysing one of them drops
 * its result instead of adding the location again; a new batch for the same
 * id clears the mark.
 */
export const removedIds = new Set<string>();

interface Bound {
  set: StoreSet;
  get: () => AppState;
}

let bound: Bound | null = null;
/** The job this window follows (started here or attached to). */
let current: { jobId: string; sessionId: string } | null = null;
/** Callers of `runAnalysisQueue` waiting for their job to end. */
const waiters = new Map<string, Array<() => void>>();
/** The newest summary seen per job (events can overtake the start reply). */
const latest = new Map<string, AnalysisJobSummary>();
/** Outcomes applied but not saved yet, by job. */
let unsaved = new Map<string, Set<string>>();

const checkpoint = createCoalescedSaver(
  async () => {
    if (!bound) return;
    const stored = unsaved;
    unsaved = new Map();
    await bound.get().saveSession();
    for (const [jobId, ids] of stored) {
      void window.api
        .acknowledgeAnalysisJob(jobId, [...ids])
        .catch((err: unknown) => {
          console.error("Acknowledging analysis results failed:", err);
        });
    }
  },
  (err) => console.error("Analysis checkpoint save failed:", err),
);

function bind(set: StoreSet, get: () => AppState): Bound {
  if (bound) return bound;
  bound = { set, get };
  window.api.onAnalysisJobEvent(handleEvent);
  return bound;
}

/** Portfolios deleted in this window: late results must not recreate them. */
const deletedSessions = new Set<string>();

/**
 * The open portfolio is about to be deleted: its job stops, and results
 * that still arrive for it are dropped (a checkpoint save would write the
 * deleted portfolio back).
 */
export function forgetDeletedPortfolio(sessionId: string): void {
  deletedSessions.add(sessionId);
  if (current?.sessionId === sessionId) leaveAnalysisJob();
}

function handleEvent(event: AnalysisJobEvent): void {
  if (!bound) return;
  latest.set(event.job.jobId, event.job);
  if (deletedSessions.has(event.job.sessionId)) return;
  if (event.job.sessionId !== bound.get().sessionId) return;
  if (event.outcome) applyOutcome(event.job.jobId, event.outcome);
  if (current?.jobId === event.job.jobId) applySummary(event.job);
  // A job replaced while it was stopping (a new batch started meanwhile)
  // still ends for the callers that wait for it.
  else if (!isJobActive(event.job) && waiters.has(event.job.jobId))
    void finish(event.job.jobId);
}

function markUnsaved(jobId: string, id: string): void {
  const ids = unsaved.get(jobId) ?? new Set<string>();
  ids.add(id);
  unsaved.set(jobId, ids);
}

/** Writes one site's outcome into the open portfolio (see module doc). */
function applyOutcome(jobId: string, outcome: AnalysisSiteOutcome): void {
  if (!bound) return;
  const { set, get } = bound;
  const { id } = outcome;
  markUnsaved(jobId, id);
  checkpoint.request();
  if (outcome.reanalysis) {
    if (outcome.status === "failed") {
      if (get().dealerships.some((d) => d.id === id)) {
        set((s) => ({
          analysisErrors: { ...s.analysisErrors, [id]: outcome.error },
        }));
      }
      return;
    }
    const latest = get().dealerships.find((d) => d.id === id);
    // Stored before a reload and replayed: the same run is not added twice.
    const stored =
      latest?.risk?.computedAt != null &&
      outcome.recountError == null &&
      latest.risk.computedAt === outcome.result.risk?.computedAt;
    if (!stored)
      storeReanalysis(set, get, outcome.result, outcome.recountError);
    return;
  }
  const input = get().pendingAnalysis.find((p) => p.id === id);
  if (!input || removedIds.has(id)) return;
  if (outcome.status === "failed") {
    set((s) => ({
      analysisErrors: { ...s.analysisErrors, [id]: outcome.error },
      failedInputs: { ...s.failedInputs, [id]: input },
    }));
    return;
  }
  const result = outcome.result;
  // A retried location keeps its site answers.
  const kept = get().dealerships.find((d) => d.id === id);
  get().upsertDealership(
    withChange(
      kept?.siteAnswers ? { ...result, siteAnswers: kept.siteAnswers } : result,
      analyzedChange(result),
    ),
  );
  set((s) => ({
    pendingAnalysis: s.pendingAnalysis.filter((p) => p.id !== id),
    analysisErrors: withoutKey(s.analysisErrors, id),
    failedInputs: withoutKey(s.failedInputs, id),
  }));
}

/**
 * Stores a re-analysis result over the stored site, keeping what is the
 * underwriter's: notes and website edited while the run went, the review
 * decision, site answers, the history (plus an "analysed" entry), hand
 * counts, earlier outlines and the AI commentary. The commentary stays
 * stored; it names the `risk.computedAt` it describes, so a new risk makes
 * it "outdated" (`aiCommentaryStatus`) and the report leaves it out until
 * the user takes a new one. With `recountError` the site keeps its
 * previous count and risk (and so a commentary that still describes it)
 * and shows the error. A site deleted meanwhile stays deleted.
 */
export function storeReanalysis(
  set: StoreSet,
  get: () => AppState,
  result: AnalyzedDealership,
  recountError?: string,
): void {
  const { id } = result;
  const latest = get().dealerships.find((x) => x.id === id);
  if (!latest) return;
  const site: AnalyzedDealership =
    recountError != null
      ? { ...result, detection: latest.detection, risk: latest.risk }
      : result;
  get().upsertDealership({
    ...withChange({ ...site, history: latest.history }, analyzedChange(site)),
    notes: latest.notes,
    notesUpdatedAt: latest.notesUpdatedAt,
    review: latest.review,
    // The IPC input does not carry the site answers.
    siteAnswers: latest.siteAnswers,
    // A link found by this run fills an empty slot only.
    website: latest.website ?? site.website,
    websiteSource: latest.website ? latest.websiteSource : site.websiteSource,
    // The user's work on the image series and in the report: the IPC
    // input does not carry it, so it comes from the stored site.
    ...(latest.handCounts ? { handCounts: latest.handCounts } : {}),
    ...(latest.boundaryPeriods
      ? { boundaryPeriods: latest.boundaryPeriods }
      : {}),
    ...(latest.aiCommentary ? { aiCommentary: latest.aiCommentary } : {}),
  });
  if (recountError != null) {
    set((s) => ({
      analysisErrors: { ...s.analysisErrors, [id]: recountError },
    }));
  }
}

/** Progress, sites in flight, and the end of the followed job. */
function applySummary(job: AnalysisJobSummary): void {
  if (!bound) return;
  if (isJobActive(job)) {
    bound.set({
      analyzing: true,
      analyzingIds: job.running,
      progress: { done: job.done, total: job.total, startedAt: job.startedAt },
      ...(job.state === "cancelling" ? { analysisCancelRequested: true } : {}),
    });
    return;
  }
  void finish(job.jobId);
}

/**
 * Ends the followed job in the window: the last results are saved, the
 * notice goes. Inputs not analysed stay pending, also after "Stop": rows
 * without coordinates are on neither the map nor the list otherwise and
 * would vanish; the resume notice offers to continue or discard them.
 */
async function finish(jobId: string): Promise<void> {
  if (current?.jobId === jobId) current = null;
  await checkpoint.flush();
  if (bound && current == null) {
    bound.set({
      analyzing: false,
      analyzingIds: [],
      analysisCancelRequested: false,
    });
  }
  for (const resolve of waiters.get(jobId) ?? []) resolve();
  waiters.delete(jobId);
}

/**
 * Analyses `inputs` (new sites) and re-analyses `reanalyze` (stored sites)
 * as a job in the main process, or adds them to the portfolio's running
 * job, and resolves once that job has ended and its results are saved.
 */
export async function runAnalysisQueue(
  inputs: DealershipInput[],
  set: StoreSet,
  get: () => AppState,
  reanalyze: ReanalysisRequest[] = [],
): Promise<void> {
  bind(set, get);
  for (const input of inputs) removedIds.delete(input.id);
  // The job belongs to the portfolio's id, so a reloaded window finds it;
  // a portfolio not saved yet gets its id now.
  const sessionId = get().sessionId ?? crypto.randomUUID();
  // Everything of this batch counts as pending until it succeeds; earlier
  // pending inputs (another interrupted batch) are kept.
  const ids = new Set(inputs.map((input) => input.id));
  set((s) => ({
    sessionId,
    pendingAnalysis: [
      ...s.pendingAnalysis.filter((input) => !ids.has(input.id)),
      ...inputs,
    ],
    analysisErrors: Object.fromEntries(
      Object.entries(s.analysisErrors).filter(([id]) => !ids.has(id)),
    ),
    failedInputs: Object.fromEntries(
      Object.entries(s.failedInputs).filter(([id]) => !ids.has(id)),
    ),
  }));
  // A re-analysed site is not queued: it stays in the portfolio as it is
  // until its result arrives. Its last error goes.
  const again = new Set(reanalyze.map((r) => r.input.id));
  if (again.size > 0) {
    set((s) => ({
      analysisErrors: Object.fromEntries(
        Object.entries(s.analysisErrors).filter(([id]) => !again.has(id)),
      ),
    }));
  }
  let started: AnalysisJobSummary;
  try {
    started = await window.api.startAnalysisJob({
      sessionId,
      inputs,
      ...(reanalyze.length > 0 ? { reanalyze } : {}),
      parameters: get().parameters,
    });
  } catch (err) {
    console.error("Starting the batch analysis failed:", err);
    set({ analyzing: false, analyzingIds: [], analysisCancelRequested: false });
    return;
  }
  // Another portfolio was opened while the job started.
  if (get().sessionId !== sessionId) {
    void window.api.cancelAnalysisJob(started.jobId).catch(() => undefined);
    return;
  }
  const done = new Promise<void>((resolve) => {
    waiters.set(started.jobId, [
      ...(waiters.get(started.jobId) ?? []),
      resolve,
    ]);
  });
  current = { jobId: started.jobId, sessionId };
  applySummary(latest.get(started.jobId) ?? started);
  // "Stop" pressed before the job had answered.
  if (get().analysisCancelRequested) cancelAnalysisJob();
  await done;
}

/** "Stop": the job aborts the sites in flight and drops the queue. */
export function cancelAnalysisJob(): void {
  if (!current) return;
  void window.api.cancelAnalysisJob(current.jobId).catch((err: unknown) => {
    console.error("Cancelling the batch analysis failed:", err);
  });
}

/** The portfolio is being left: its job stops, its callers return. */
export function leaveAnalysisJob(): void {
  removedIds.clear();
  const leaving = current;
  current = null;
  unsaved = new Map();
  if (!leaving) return;
  void window.api.cancelAnalysisJob(leaving.jobId).catch(() => undefined);
  for (const resolve of waiters.get(leaving.jobId) ?? []) resolve();
  waiters.delete(leaving.jobId);
}

/** New parameters reach the sites the running job has not started yet. */
export function analysisJobParametersChanged(parameters: RiskParameters): void {
  if (!current) return;
  void window.api
    .setAnalysisJobParameters(current.jobId, parameters)
    .catch((err: unknown) => {
      console.error("Passing the parameters to the analysis failed:", err);
    });
}

/**
 * After the portfolio was opened (start, reload, switch): follows its job
 * in main if one runs and stores the results the window has not stored yet.
 */
export async function attachAnalysisJob(
  set: StoreSet,
  get: () => AppState,
): Promise<void> {
  bind(set, get);
  const sessionId = get().sessionId;
  if (!sessionId) return;
  let state: Awaited<ReturnType<typeof window.api.attachAnalysisJob>>;
  try {
    state = await window.api.attachAnalysisJob(sessionId);
  } catch (err) {
    console.error("Attaching to the batch analysis failed:", errorMessage(err));
    return;
  }
  const { job } = state;
  if (!job || get().sessionId !== sessionId) return;
  for (const outcome of state.outcomes) applyOutcome(job.jobId, outcome);
  if (isJobActive(job)) {
    current = { jobId: job.jobId, sessionId };
    applySummary(latest.get(job.jobId) ?? job);
  }
}
