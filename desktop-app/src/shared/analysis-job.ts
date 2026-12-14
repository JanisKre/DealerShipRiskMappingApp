import { z } from "zod";
import {
  AnalyzedDealershipSchema,
  DealershipInputSchema,
  RiskParametersSchema,
} from "./types";
import { ReanalysisRequestSchema } from "./reanalysis";

/**
 * A batch analysis runs in the main process as a job (main/services/
 * analysis/analysis-queue.service.ts): a few sites at a time, cancellable, and
 * still running while the window reloads. The window shows its progress
 * from pushed events and writes each finished site into the portfolio
 * through the usual save; after a reload it asks for the job's state and
 * takes over the results it has not stored yet.
 *
 * A job also re-analyses sites already in the portfolio (shared/
 * reanalysis.ts): their outcomes are marked `reanalysis` and keep the
 * manual corrections the request named.
 */

/** Longest batch a job takes (the session's own limit for queued rows). */
export const ANALYSIS_JOB_MAX_SITES = 50_000;

const IdSchema = z.string().min(1).max(200);

export const ANALYSIS_JOB_STATES = [
  "running",
  /** Cancel requested; the sites in flight are being stopped. */
  "cancelling",
  "cancelled",
  "done",
] as const;
export type AnalysisJobStateName = (typeof ANALYSIS_JOB_STATES)[number];

export const AnalysisJobSummarySchema = z.object({
  jobId: z.string().min(1).max(100),
  sessionId: IdSchema,
  state: z.enum(ANALYSIS_JOB_STATES),
  total: z.number().int().nonnegative(),
  /** Sites finished, failed ones included. */
  done: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  /** Sites being analysed now. */
  running: z.array(IdSchema).max(64),
  /** Epoch ms; drives the remaining-time estimate. */
  startedAt: z.number().int().nonnegative(),
});
export type AnalysisJobSummary = z.infer<typeof AnalysisJobSummarySchema>;

/**
 * What became of one site: its result, or the error with which it failed.
 * A site stopped by a cancel has no outcome; it stays queued.
 */
export const AnalysisSiteOutcomeSchema = z.discriminatedUnion("status", [
  z.object({
    id: IdSchema,
    status: z.literal("done"),
    result: AnalyzedDealershipSchema,
    /** A re-analysis of a stored site, not a new input. */
    reanalysis: z.literal(true).optional(),
    /**
     * Re-analysis only: counting or scoring on the kept boundary or count
     * failed; the window keeps the site's previous count and risk.
     */
    recountError: z.string().max(2_000).optional(),
  }),
  z.object({
    id: IdSchema,
    status: z.literal("failed"),
    error: z.string().max(2_000),
    reanalysis: z.literal(true).optional(),
  }),
]);
export type AnalysisSiteOutcome = z.infer<typeof AnalysisSiteOutcomeSchema>;

/** Pushed on `analysisJob:event` whenever a job changes. */
export const AnalysisJobEventSchema = z.object({
  job: AnalysisJobSummarySchema,
  outcome: AnalysisSiteOutcomeSchema.optional(),
});
export type AnalysisJobEvent = z.infer<typeof AnalysisJobEventSchema>;

/**
 * A session's job as the window finds it after a (re)load: the job (null
 * when none ran in this app run) and every outcome the window has not
 * acknowledged yet.
 */
export const AnalysisJobStateSchema = z.object({
  job: AnalysisJobSummarySchema.nullable(),
  outcomes: z.array(AnalysisSiteOutcomeSchema).max(ANALYSIS_JOB_MAX_SITES),
});
export type AnalysisJobState = z.infer<typeof AnalysisJobStateSchema>;

export const AnalysisJobStartSchema = z.object({
  sessionId: IdSchema,
  inputs: z.array(DealershipInputSchema).max(ANALYSIS_JOB_MAX_SITES),
  /** Stored sites to analyse again, with what each run keeps. */
  reanalyze: z
    .array(ReanalysisRequestSchema)
    .max(ANALYSIS_JOB_MAX_SITES)
    .optional(),
  parameters: RiskParametersSchema,
});
export type AnalysisJobStart = z.infer<typeof AnalysisJobStartSchema>;

export const AnalysisJobIdSchema = z.object({
  jobId: z.string().min(1).max(100),
});

export const AnalysisJobParametersSchema = AnalysisJobIdSchema.extend({
  parameters: RiskParametersSchema,
});

export const AnalysisJobAckSchema = AnalysisJobIdSchema.extend({
  ids: z.array(IdSchema).max(ANALYSIS_JOB_MAX_SITES),
});

export const AnalysisJobStateRequestSchema = z.object({ sessionId: IdSchema });

/** True while the job still analyses or stops sites. */
export function isJobActive(job: { state: AnalysisJobStateName }): boolean {
  return job.state === "running" || job.state === "cancelling";
}
