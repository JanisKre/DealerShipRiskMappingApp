import { z } from "zod";

/**
 * Runs the app keeps with the portfolio (docs/agentic-workflows.md): what
 * was started, by whom, how far it got and what it used. A run never goes on
 * by itself after a restart: it is shown as paused until the user resumes
 * it, and resuming looks at what is open now instead of at an old list.
 */
export const RUN_KINDS = [
  "screening",
  "locate",
  "boundaries",
  /**
   * The work after a renewal file: opened by the import, kept as paused
   * until the user ends it. Its progress is read from the portfolio.
   */
  "renewal",
] as const;
export const RUN_STATUSES = [
  "running",
  "paused",
  "finished",
  "failed",
] as const;

/** What a run really sent to an AI provider, as the record book counts it. */
export const RunUsageSchema = z.object({
  requests: z.number().int().nonnegative(),
  images: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
});
export type RunUsage = z.infer<typeof RunUsageSchema>;
export const NO_USAGE: RunUsage = {
  requests: 0,
  images: 0,
  inputTokens: 0,
  outputTokens: 0,
};

export function addUsage(a: RunUsage, b: RunUsage): RunUsage {
  return {
    requests: a.requests + b.requests,
    images: a.images + b.images,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
  };
}

export function usageSince(start: RunUsage, now: RunUsage): RunUsage {
  return {
    requests: now.requests - start.requests,
    images: now.images - start.images,
    inputTokens: now.inputTokens - start.inputTokens,
    outputTokens: now.outputTokens - start.outputTokens,
  };
}

/** Why asking about one location failed, and so whether a retry can help. */
export const FAILURE_CAUSES = [
  /** Timeout, rate limit, server or network trouble: worth a second try. */
  "temporary",
  /** Key, address or model: the same for every location. */
  "setup",
  /** Refused by the machine-wide AI policy: the same for every location. */
  "policy",
  /** This location's image or answer: a second try gives the same. */
  "content",
] as const;
export const FailureCauseSchema = z.enum(FAILURE_CAUSES);
export type FailureCause = z.infer<typeof FailureCauseSchema>;

/** Attempts per location in one run, the first one included. */
export const RUN_MAX_TRIES = 2;

export const RunFailureSchema = z.object({
  tries: z.number().int().positive(),
  cause: FailureCauseSchema,
});
export type RunFailure = z.infer<typeof RunFailureSchema>;

export const RunIdSchema = z.string().min(1).max(80);

export const RunRecordSchema = z.object({
  id: RunIdSchema,
  kind: z.enum(RUN_KINDS),
  status: z.enum(RUN_STATUSES),
  startedAt: z.string().max(40),
  updatedAt: z.string().max(40),
  finishedAt: z.string().max(40).optional(),
  /** A person in the app, or another program through the agent gateway. */
  startedBy: z.enum(["person", "agent"]),
  /** Whether the run was allowed to ask the AI. */
  ai: z.boolean(),
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  usage: RunUsageSchema,
  /** Locations that failed, by id. */
  failures: z.record(z.string().max(200), RunFailureSchema).optional(),
  /** Counts of the summary, by name; every number is counted by the app. */
  result: z.record(z.string().max(40), z.number()).optional(),
  renewal: z
    .object({
      /** Last year's state, saved before the file was taken over. */
      baselineId: z.string().max(200),
      /** Locations the file did not name and the user kept. */
      missing: z.array(z.string().max(200)).max(20_000),
    })
    .optional(),
  /** Why it ended, as a code of the run's own list. */
  stopReason: z.string().max(40).optional(),
});
export type RunRecord = z.infer<typeof RunRecordSchema>;

/** Runs kept with a portfolio; the oldest finished ones go first. */
export const RUNS_MAX = 50;

/** Puts a run in the list, or its newer state in place of the older one. */
export function withRun(
  runs: readonly RunRecord[],
  run: RunRecord,
): RunRecord[] {
  const next = runs.some((r) => r.id === run.id)
    ? runs.map((r) => (r.id === run.id ? run : r))
    : [...runs, run];
  while (next.length > RUNS_MAX) {
    const oldest = next.findIndex(
      (r) => r.status !== "running" && r.status !== "paused",
    );
    next.splice(Math.max(0, oldest), 1);
  }
  return next;
}

/** Runs of a portfolio just opened: nothing is running any more. */
export function restoredRuns(runs: readonly RunRecord[]): RunRecord[] {
  return runs.map((r) =>
    r.status === "running" ? { ...r, status: "paused" } : r,
  );
}

/** The newest paused run of a kind, which the user may resume. */
export function pausedRun(
  runs: readonly RunRecord[],
  kind: RunRecord["kind"],
): RunRecord | null {
  return (
    [...runs].reverse().find((r) => r.kind === kind && r.status === "paused") ??
    null
  );
}
