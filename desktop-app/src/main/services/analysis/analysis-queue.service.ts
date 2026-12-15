import { randomUUID } from "node:crypto";
import type {
  AnalyzedDealership,
  DealershipInput,
  RiskParameters,
} from "@shared/types";
import {
  isJobActive,
  type AnalysisJobEvent,
  type AnalysisJobStart,
  type AnalysisJobState,
  type AnalysisJobSummary,
  type AnalysisSiteOutcome,
} from "@shared/analysis-job";
import type { KeptReanalysis, ReanalysisKeep } from "@shared/reanalysis";

/**
 * Batch analysis as a main-process job (shared/analysis-job.ts).
 *
 * A job analyses a session's sites a few at a time. Every change (a site
 * started, finished or failed, the job ended) is pushed as an event; each
 * finished site's outcome is also kept until the window acknowledges it,
 * so a window that reloads mid-run takes over what it missed. A cancel
 * aborts the sites in flight through the `AbortSignal` that
 * `analyzeDealership` passes into every request and detector window; the
 * sites not finished stay queued in the session (the window's "resume").
 *
 * A job also re-analyses stored sites (`reanalyze` of the start request):
 * the analysis runs as for a new input, then `keep` puts the manual
 * corrections back (shared/reanalysis.ts) and the outcome is marked, so the
 * window merges it into the stored site instead of adding it.
 *
 * Modelled on the image-series scan queue (stock-series/scan.service.ts),
 * with concurrency and acknowledged outcomes added.
 */

/** What the queue needs from the rest of the app; replaced in tests. */
export interface AnalysisQueueDeps {
  analyze(
    input: DealershipInput,
    parameters: RiskParameters,
    signal: AbortSignal,
    /** The job's portfolio (its sites' image series are read by it). */
    sessionId: string,
  ): Promise<AnalyzedDealership>;
  /** Loads a site's imagery into the cache while another one runs. */
  prefetch?(lat: number, lon: number): void;
  /** Checks a result before it leaves the process; throws when invalid. */
  validate?(result: AnalyzedDealership): AnalyzedDealership;
  /** Re-analysis: puts the kept corrections back into a fresh result. */
  keep?(
    result: AnalyzedDealership,
    keep: ReanalysisKeep,
    parameters: RiskParameters,
    signal: AbortSignal,
  ): Promise<KeptReanalysis>;
}

/**
 * Sites analysed at once. Each analysis mostly waits on remote services
 * (boundary sources, imagery, hazard APIs), so a few in parallel cut a
 * 500-row import from many hours to a fraction of that; the host gates in
 * `http.service.ts` keep the shared public services within their fair-use
 * limits.
 */
export const ANALYSIS_CONCURRENCY = 3;

/** A site of a job; with `keep` it is a re-analysis of a stored site. */
interface QueuedSite {
  input: DealershipInput;
  keep?: ReanalysisKeep;
}

interface Job {
  summary: AnalysisJobSummary;
  /** Sites not started yet, in order. */
  queue: QueuedSite[];
  /** Ids queued or running, so an appended batch adds each site once. */
  open: Set<string>;
  parameters: RiskParameters;
  controller: AbortController;
  /** Outcomes the window has not acknowledged, by site id. */
  outcomes: Map<string, AnalysisSiteOutcome>;
  workers: number;
}

type Listener = (event: AnalysisJobEvent) => void;

export class AnalysisJobQueue {
  private readonly jobs = new Map<string, Job>();
  /** The newest job of each session. */
  private readonly latest = new Map<string, string>();
  /**
   * The session of every job started, kept after the job is dropped: a
   * window may acknowledge outcomes under the id of a job that a newer
   * one replaced (and took the outcomes over from).
   */
  private readonly sessionOfJob = new Map<string, string>();
  private listener: Listener = () => undefined;

  constructor(
    private readonly deps: AnalysisQueueDeps,
    private readonly concurrency: number = ANALYSIS_CONCURRENCY,
  ) {}

  onEvent(listener: Listener): void {
    this.listener = listener;
  }

  /**
   * Starts a job for the session's inputs. While a job of the session
   * runs, the inputs join it (each site once) and its parameters are
   * replaced: a single address added during an import is analysed in the
   * same run.
   */
  start(request: AnalysisJobStart): AnalysisJobSummary {
    const running = this.jobOf(request.sessionId);
    if (running && running.summary.state === "running") {
      running.parameters = request.parameters;
      const fresh = this.unique(queuedSites(request), running.open);
      if (fresh.length > 0) {
        running.queue.push(...fresh);
        running.summary = {
          ...running.summary,
          total: running.summary.total + fresh.length,
        };
        this.spawnWorkers(running);
        this.emit(running);
      }
      return this.copy(running.summary);
    }
    const open = new Set<string>();
    const queue = this.unique(queuedSites(request), open);
    const job: Job = {
      summary: {
        jobId: randomUUID(),
        sessionId: request.sessionId,
        state: "running",
        total: queue.length,
        done: 0,
        failed: 0,
        running: [],
        startedAt: Date.now(),
      },
      queue,
      open,
      parameters: request.parameters,
      controller: new AbortController(),
      // Outcomes of an earlier job of the session that the window has not
      // taken over yet stay available after a restart of the batch.
      outcomes: new Map(running?.outcomes ?? []),
      workers: 0,
    };
    // A job still stopping finishes on its own and is dropped then.
    if (running && !isJobActive(running.summary)) {
      this.jobs.delete(running.summary.jobId);
    }
    this.jobs.set(job.summary.jobId, job);
    this.sessionOfJob.set(job.summary.jobId, request.sessionId);
    this.latest.set(request.sessionId, job.summary.jobId);
    this.emit(job);
    if (queue.length === 0) this.finish(job);
    else this.spawnWorkers(job);
    return this.copy(job.summary);
  }

  /** Stops the job: queued sites are dropped, sites in flight aborted. */
  cancel(jobId: string): void {
    const job = this.jobs.get(jobId);
    if (!job || job.summary.state !== "running") return;
    job.queue = [];
    job.summary = { ...job.summary, state: "cancelling" };
    job.controller.abort();
    this.emit(job);
    if (job.workers === 0) this.finish(job);
  }

  /** New parameters for the sites the job has not started yet. */
  setParameters(jobId: string, parameters: RiskParameters): void {
    const job = this.jobs.get(jobId);
    if (job && isJobActive(job.summary)) job.parameters = parameters;
  }

  /** The window stored these outcomes; they are not replayed again. */
  acknowledge(jobId: string, ids: readonly string[]): void {
    const sessionId = this.sessionOfJob.get(jobId);
    if (sessionId == null) return;
    for (const job of [...this.jobs.values()]) {
      if (job.summary.sessionId !== sessionId) continue;
      for (const id of ids) job.outcomes.delete(id);
      this.forgetIfSettled(job);
    }
  }

  /**
   * The session's job and its unacknowledged outcomes, for a window that
   * opens the session (start, reload, switch). Active jobs of other
   * sessions are cancelled: no window would store their results.
   */
  attach(sessionId: string): AnalysisJobState {
    for (const job of this.jobs.values()) {
      if (job.summary.sessionId !== sessionId) this.cancel(job.summary.jobId);
    }
    return this.state(sessionId);
  }

  /** The session's job and its unacknowledged outcomes. */
  state(sessionId: string): AnalysisJobState {
    const job = this.jobOf(sessionId);
    return {
      job: job ? this.copy(job.summary) : null,
      outcomes: job ? [...job.outcomes.values()] : [],
    };
  }

  /** Resolves once no job runs (tests). */
  async idle(): Promise<void> {
    while ([...this.jobs.values()].some((job) => isJobActive(job.summary))) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  }

  private jobOf(sessionId: string): Job | undefined {
    const id = this.latest.get(sessionId);
    return id ? this.jobs.get(id) : undefined;
  }

  private unique(
    sites: readonly QueuedSite[],
    open: Set<string>,
  ): QueuedSite[] {
    const fresh: QueuedSite[] = [];
    for (const site of sites) {
      if (open.has(site.input.id)) continue;
      open.add(site.input.id);
      fresh.push(site);
    }
    return fresh;
  }

  private spawnWorkers(job: Job): void {
    const wanted = Math.min(this.concurrency - job.workers, job.queue.length);
    for (let i = 0; i < wanted; i++) {
      job.workers += 1;
      void this.work(job);
    }
  }

  private async work(job: Job): Promise<void> {
    const { signal } = job.controller;
    while (job.queue.length > 0 && !signal.aborted) {
      const site = job.queue.shift()!;
      const { input } = site;
      // While this one runs, the next site's tiles load into the cache.
      const upcoming = job.queue[0]?.input;
      if (upcoming?.lat != null && upcoming.lon != null) {
        try {
          this.deps.prefetch?.(upcoming.lat, upcoming.lon);
        } catch {
          // A failed prefetch only means the analysis loads the tiles.
        }
      }
      job.summary = {
        ...job.summary,
        running: [...job.summary.running, input.id],
      };
      this.emit(job);
      const outcome = await this.analyzeOne(job, site, signal);
      job.open.delete(input.id);
      job.summary = {
        ...job.summary,
        running: job.summary.running.filter((id) => id !== input.id),
        ...(outcome
          ? {
              done: job.summary.done + 1,
              failed:
                job.summary.failed + (outcome.status === "failed" ? 1 : 0),
            }
          : {}),
      };
      if (outcome) job.outcomes.set(outcome.id, outcome);
      this.emit(job, outcome ?? undefined);
    }
    job.workers -= 1;
    if (job.workers === 0) this.finish(job);
  }

  /** One site's outcome; null when the cancel stopped it. */
  private async analyzeOne(
    job: Job,
    { input, keep }: QueuedSite,
    signal: AbortSignal,
  ): Promise<AnalysisSiteOutcome | null> {
    const marked = keep ? { reanalysis: true as const } : {};
    try {
      const parameters = job.parameters;
      let analysed = await this.deps.analyze(
        input,
        parameters,
        signal,
        job.summary.sessionId,
      );
      let recountError: string | undefined;
      if (keep && this.deps.keep) {
        ({ site: analysed, recountError } = await this.deps.keep(
          analysed,
          keep,
          parameters,
          signal,
        ));
        // A count stopped by the cancel is not a failed count.
        if (recountError != null && signal.aborted) return null;
      }
      const result = this.deps.validate
        ? this.deps.validate(analysed)
        : analysed;
      return {
        id: input.id,
        status: "done",
        result,
        ...marked,
        ...(recountError != null ? { recountError } : {}),
      };
    } catch (error) {
      // Stopped by the cancel: the site stays queued, it did not fail.
      if (signal.aborted) return null;
      console.error(`Analysis failed for ${input.name}:`, error);
      const message = error instanceof Error ? error.message : String(error);
      return {
        id: input.id,
        status: "failed",
        error: message.slice(0, 2_000),
        ...marked,
      };
    }
  }

  private finish(job: Job): void {
    if (!isJobActive(job.summary)) return;
    job.summary = {
      ...job.summary,
      state: job.controller.signal.aborted ? "cancelled" : "done",
      running: [],
    };
    this.emit(job);
    this.forgetIfSettled(job);
  }

  /**
   * A finished job that is no longer its session's newest is dropped (its
   * outcomes moved to the newer job); the newest stays as the session's
   * last state until another job replaces it.
   */
  private forgetIfSettled(job: Job): void {
    if (isJobActive(job.summary)) return;
    const newest = this.latest.get(job.summary.sessionId);
    if (newest !== job.summary.jobId) {
      // Outcomes it produced after the newer job started (sites that were
      // still stopping) stay available to a window that attaches later.
      const heir = newest != null ? this.jobs.get(newest) : undefined;
      if (heir)
        for (const [id, outcome] of job.outcomes)
          if (!heir.outcomes.has(id)) heir.outcomes.set(id, outcome);
      this.jobs.delete(job.summary.jobId);
    }
  }

  private emit(job: Job, outcome?: AnalysisSiteOutcome): void {
    try {
      this.listener({
        job: this.copy(job.summary),
        ...(outcome ? { outcome } : {}),
      });
    } catch (error) {
      console.error("Sending analysis progress failed:", error);
    }
  }

  private copy(summary: AnalysisJobSummary): AnalysisJobSummary {
    return { ...summary, running: [...summary.running] };
  }
}

/** The sites of a start request: new inputs first, then re-analyses. */
function queuedSites(request: AnalysisJobStart): QueuedSite[] {
  return [
    ...request.inputs.map((input) => ({ input })),
    ...(request.reanalyze ?? []).map(({ input, keep }) => ({ input, keep })),
  ];
}
