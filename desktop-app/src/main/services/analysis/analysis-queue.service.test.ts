import { describe, expect, it, vi, type Mock } from "vitest";
import type { AnalysisJobEvent } from "@shared/analysis-job";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type { AnalyzedDealership, DealershipInput } from "@shared/types";
import { AnalysisJobQueue } from "./analysis-queue.service";
import {
  currentAbortSignal,
  throwIfJobAborted,
  withAbortSignal,
} from "./job-signal";

const site = (id: string): DealershipInput => ({
  id,
  name: `Site ${id}`,
  lat: 51,
  lon: 7,
});
const sites = (n: number): DealershipInput[] =>
  Array.from({ length: n }, (_, i) => site(`s${i}`));

/** An analysis that waits until released or aborted, like a real one. */
function controllableAnalysis(): {
  analyze: Mock<
    (
      input: DealershipInput,
      parameters: unknown,
      signal: AbortSignal,
    ) => Promise<AnalyzedDealership>
  >;
  started: string[];
  release: Map<string, () => void>;
} {
  const started: string[] = [];
  const release = new Map<string, () => void>();
  const analyze = vi.fn(
    (input: DealershipInput, _p: unknown, signal: AbortSignal) =>
      new Promise<AnalyzedDealership>((resolve, reject) => {
        started.push(input.id);
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
        release.set(input.id, () =>
          resolve({ ...input, risk: undefined } as AnalyzedDealership),
        );
      }),
  );
  return { analyze, started, release };
}

function collect(queue: AnalysisJobQueue): AnalysisJobEvent[] {
  const events: AnalysisJobEvent[] = [];
  queue.onEvent((event) => events.push(event));
  return events;
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("analysis job queue", () => {
  it("runs a few sites at once and reports each outcome", async () => {
    let inFlight = 0;
    let peak = 0;
    const queue = new AnalysisJobQueue({
      analyze: async (input) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await tick();
        inFlight--;
        return { ...input } as AnalyzedDealership;
      },
    });
    const events = collect(queue);
    const job = queue.start({
      sessionId: "p",
      inputs: sites(7),
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    await queue.idle();
    expect(peak).toBe(3);
    const outcomes = events.flatMap((e) => (e.outcome ? [e.outcome] : []));
    expect(outcomes.map((o) => o.status)).toEqual(Array(7).fill("done"));
    expect(events.at(-1)?.job).toMatchObject({
      jobId: job.jobId,
      state: "done",
      done: 7,
      total: 7,
      running: [],
    });
  });

  it("keeps a failed site with its error and finishes the others", async () => {
    const queue = new AnalysisJobQueue({
      analyze: async (input) => {
        if (input.id === "s1") throw new Error("Address could not be resolved");
        return { ...input } as AnalyzedDealership;
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const events = collect(queue);
    queue.start({
      sessionId: "p",
      inputs: sites(3),
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    await queue.idle();
    const state = queue.state("p");
    expect(state.job).toMatchObject({ state: "done", done: 3, failed: 1 });
    expect(state.outcomes).toContainEqual({
      id: "s1",
      status: "failed",
      error: "Address could not be resolved",
    });
    expect(
      state.outcomes.filter((o) => o.status === "done").map((o) => o.id),
    ).toEqual(["s0", "s2"]);
    expect(events.filter((e) => e.outcome).length).toBe(3);
  });

  it("aborts the sites in flight on cancel and drops the queue", async () => {
    const { analyze, started, release } = controllableAnalysis();
    const queue = new AnalysisJobQueue({ analyze });
    const events = collect(queue);
    const job = queue.start({
      sessionId: "p",
      inputs: sites(6),
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    expect(started).toEqual(["s0", "s1", "s2"]);
    release.get("s0")!();
    await tick();
    // s0 done, s3 started in its place; then the stop.
    expect(started).toEqual(["s0", "s1", "s2", "s3"]);
    queue.cancel(job.jobId);
    expect(events.at(-1)?.job.state).toBe("cancelling");
    await queue.idle();
    // Nothing else started; the aborted sites have no outcome (they stay
    // queued in the portfolio), the finished one keeps its result.
    expect(analyze).toHaveBeenCalledTimes(4);
    const state = queue.state("p");
    expect(state.job).toMatchObject({
      state: "cancelled",
      done: 1,
      failed: 0,
      total: 6,
      running: [],
    });
    expect(state.outcomes.map((o) => o.id)).toEqual(["s0"]);
  });

  it("passes the job signal to the analysis, also to work it starts", async () => {
    const seen: Array<boolean | undefined> = [];
    const queue = new AnalysisJobQueue({
      // As analyze.service does: the signal becomes the ambient job signal
      // that http.service and the detector read.
      analyze: (input, _p, signal) =>
        withAbortSignal(signal, async () => {
          await tick();
          seen.push(currentAbortSignal()?.aborted);
          throwIfJobAborted();
          return { ...input } as AnalyzedDealership;
        }),
    });
    const job = queue.start({
      sessionId: "p",
      inputs: sites(1),
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    queue.cancel(job.jobId);
    await queue.idle();
    expect(seen).toEqual([true]);
    expect(queue.state("p").outcomes).toEqual([]);
  });

  it("adds sites to the session's running job once each, with new parameters", async () => {
    const { analyze, release } = controllableAnalysis();
    const queue = new AnalysisJobQueue({ analyze });
    const first = queue.start({
      sessionId: "p",
      inputs: sites(4),
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    const changed = { ...DEFAULT_RISK_PARAMETERS, detectionConfidence: 0.5 };
    const second = queue.start({
      sessionId: "p",
      inputs: [site("s3"), site("extra")],
      parameters: changed,
    });
    expect(second.jobId).toBe(first.jobId);
    expect(second.total).toBe(5);
    for (const id of ["s0", "s1", "s2"]) release.get(id)!();
    await tick();
    for (const id of ["s3", "extra"]) release.get(id)!();
    await queue.idle();
    expect(analyze.mock.calls.map(([input]) => input.id)).toEqual([
      "s0",
      "s1",
      "s2",
      "s3",
      "extra",
    ]);
    // Sites started after the second call use its parameters.
    expect(analyze.mock.calls[4][1]).toBe(changed);
  });

  it("replays unacknowledged outcomes to a window that attaches again", async () => {
    const { analyze, release } = controllableAnalysis();
    const queue = new AnalysisJobQueue({ analyze });
    const job = queue.start({
      sessionId: "p",
      inputs: sites(4),
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    release.get("s0")!();
    release.get("s1")!();
    await tick();
    // The window stored s0 and then reloaded.
    queue.acknowledge(job.jobId, ["s0"]);
    const attached = queue.attach("p");
    expect(attached.job).toMatchObject({ state: "running", done: 2 });
    expect(attached.outcomes.map((o) => o.id)).toEqual(["s1"]);
    // The run goes on after the reload.
    for (const id of ["s2", "s3"]) release.get(id)!();
    await queue.idle();
    expect(queue.state("p").outcomes.map((o) => o.id)).toEqual([
      "s1",
      "s2",
      "s3",
    ]);
    queue.acknowledge(job.jobId, ["s1", "s2", "s3"]);
    expect(queue.state("p")).toMatchObject({
      job: { state: "done" },
      outcomes: [],
    });
  });

  it("keeps the outcomes of a job replaced while stopping, and takes their acknowledgement", async () => {
    // Sites that finish although the stop was pressed (the abort came too
    // late for them).
    const release = new Map<string, () => void>();
    const analyze = vi.fn(
      (input: DealershipInput) =>
        new Promise<AnalyzedDealership>((resolve) =>
          release.set(input.id, () =>
            resolve({ ...input, risk: undefined } as AnalyzedDealership),
          ),
        ),
    );
    const queue = new AnalysisJobQueue({ analyze });
    const first = queue.start({
      sessionId: "p",
      inputs: [site("x"), site("y")],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    await tick();
    queue.cancel(first.jobId);
    release.get("x")!();
    await tick();
    const second = queue.start({
      sessionId: "p",
      inputs: [site("z")],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    // y finishes after the new job started; the stopped job is dropped.
    release.get("y")!();
    await tick();
    expect(queue.state("p").job?.jobId).toBe(second.jobId);
    expect(queue.state("p").outcomes.map((o) => o.id)).toEqual(["x", "y"]);
    // The window acknowledges under the id of the job it followed.
    queue.acknowledge(first.jobId, ["x", "y"]);
    expect(queue.state("p").outcomes).toEqual([]);
    release.get("z")!();
    await queue.idle();
  });

  it("cancels the job of another portfolio when a window attaches", async () => {
    const { analyze } = controllableAnalysis();
    const queue = new AnalysisJobQueue({ analyze });
    queue.start({
      sessionId: "old",
      inputs: sites(2),
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    expect(queue.attach("new")).toEqual({ job: null, outcomes: [] });
    await queue.idle();
    expect(queue.state("old").job?.state).toBe("cancelled");
  });

  it("fails a site whose result does not pass the check", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const queue = new AnalysisJobQueue({
      analyze: async (input) => ({ ...input }) as AnalyzedDealership,
      validate: () => {
        throw new Error("invalid result");
      },
    });
    queue.start({
      sessionId: "p",
      inputs: sites(1),
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    await queue.idle();
    expect(queue.state("p").outcomes).toEqual([
      { id: "s0", status: "failed", error: "invalid result" },
    ]);
  });
});

describe("re-analysis jobs", () => {
  const manualBoundary = {
    source: "manual" as const,
    polygon: { type: "Polygon" as const, coordinates: [] },
    areaSqm: 900,
    confidence: 1,
  };

  it("runs stored sites through the analysis and puts the kept corrections back", async () => {
    const keep = vi.fn(
      async (result: AnalyzedDealership, kept: { boundary?: unknown }) => ({
        site: { ...result, boundary: kept.boundary } as AnalyzedDealership,
      }),
    );
    const queue = new AnalysisJobQueue({
      analyze: async (input) => ({ ...input }) as AnalyzedDealership,
      keep,
    });
    queue.start({
      sessionId: "p",
      inputs: [site("new")],
      reanalyze: [
        { input: site("old"), keep: { boundary: manualBoundary } },
        { input: site("plain"), keep: {} },
      ],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    await queue.idle();
    const { outcomes, job } = queue.state("p");
    expect(job).toMatchObject({ state: "done", total: 3, done: 3 });
    // A new input is not marked; re-analyses are, with what they kept.
    expect(outcomes.find((o) => o.id === "new")).not.toHaveProperty(
      "reanalysis",
    );
    expect(outcomes.find((o) => o.id === "old")).toMatchObject({
      status: "done",
      reanalysis: true,
      result: { boundary: manualBoundary },
    });
    expect(outcomes.find((o) => o.id === "plain")).toMatchObject({
      reanalysis: true,
    });
    expect(keep).toHaveBeenCalledTimes(2);
  });

  it("reports a failed recount with the result and a failed run as failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const queue = new AnalysisJobQueue({
      analyze: async (input) => {
        if (input.id === "broken") throw new Error("imagery down");
        return { ...input } as AnalyzedDealership;
      },
      keep: async (result) => ({ site: result, recountError: "no model" }),
    });
    queue.start({
      sessionId: "p",
      inputs: [],
      reanalyze: [
        { input: site("counted"), keep: { boundary: manualBoundary } },
        { input: site("broken"), keep: {} },
      ],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    await queue.idle();
    const { outcomes } = queue.state("p");
    expect(outcomes.find((o) => o.id === "counted")).toMatchObject({
      status: "done",
      reanalysis: true,
      recountError: "no model",
    });
    expect(outcomes.find((o) => o.id === "broken")).toEqual({
      id: "broken",
      status: "failed",
      error: "imagery down",
      reanalysis: true,
    });
  });

  it("stops a re-analysis on cancel, also while it recounts", async () => {
    let recounting = false;
    const queue = new AnalysisJobQueue({
      analyze: async (input) => ({ ...input }) as AnalyzedDealership,
      // A recount that only ends with the cancel, as the detector does.
      keep: (result, _keep, _p, signal) =>
        new Promise((resolve) => {
          recounting = true;
          signal.addEventListener("abort", () =>
            resolve({ site: result, recountError: "aborted" }),
          );
        }),
    });
    const job = queue.start({
      sessionId: "p",
      inputs: [],
      reanalyze: [{ input: site("a"), keep: { boundary: manualBoundary } }],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    await tick();
    expect(recounting).toBe(true);
    queue.cancel(job.jobId);
    await queue.idle();
    // No outcome: the stored site stays as it was.
    expect(queue.state("p")).toMatchObject({
      job: { state: "cancelled", done: 0 },
      outcomes: [],
    });
  });

  it("does not add a site twice when it is queued already", async () => {
    const { analyze, release } = controllableAnalysis();
    const queue = new AnalysisJobQueue({ analyze });
    queue.start({
      sessionId: "p",
      inputs: [],
      reanalyze: [{ input: site("a"), keep: {} }],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    const again = queue.start({
      sessionId: "p",
      inputs: [],
      reanalyze: [
        { input: site("a"), keep: {} },
        { input: site("b"), keep: {} },
      ],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    expect(again.total).toBe(2);
    release.get("a")!();
    await tick();
    release.get("b")!();
    await queue.idle();
    expect(analyze.mock.calls.map(([input]) => input.id)).toEqual(["a", "b"]);
  });
});
