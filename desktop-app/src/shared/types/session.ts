/** Session (portfolio) and the boundary edit state kept with it. */
import { z } from "zod";
import { AnalyzedDealershipSchema } from "./analysis";
import { BoundaryResultSchema } from "./boundary";
import { DealershipInputSchema } from "./dealership";
import { RUNS_MAX, RunRecordSchema } from "../agent-runs";
import { PROPOSALS_MAX, ProposalSchema } from "../proposals";
import {
  ParameterLogEntrySchema,
  RiskParametersSchema,
} from "./risk-parameters";

// --- Session / Portfolio ---------------------------------------------------

/** Undo steps kept per location; older steps are dropped. */
export const BOUNDARY_UNDO_LIMIT = 20;

export const BoundaryEditStateSchema = z.object({
  history: z.array(BoundaryResultSchema).max(BOUNDARY_UNDO_LIMIT),
  unsaved: z.boolean(),
});
export type BoundaryEditState = z.infer<typeof BoundaryEditStateSchema>;

export const SessionSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(1_000),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
  dealerships: z.array(AnalyzedDealershipSchema),
  /** Optional for backwards compatibility with older saved sessions. */
  parameters: RiskParametersSchema.optional(),
  /**
   * Revision of the parameter defaults the session was saved under (see
   * `PARAMETERS_REVISION`); absent on sessions from before the retune.
   */
  parametersRevision: z.number().int().nonnegative().max(1000).optional(),
  /**
   * Inputs of a batch analysis that had not finished when the session was
   * last saved (app closed or crashed mid-import); offered for resuming.
   */
  pendingAnalysis: z.array(DealershipInputSchema).max(50_000).optional(),
  /**
   * Why queued inputs failed (address not found, …), by input id, so a
   * failed row is shown as failed after a restart, not as "queued".
   */
  pendingErrors: z.record(z.string().max(200), z.string().max(500)).optional(),
  /**
   * Manual boundary edits per location id: the undo steps (oldest first)
   * and whether the edit still waits for "Save & update car detection".
   * Kept with the session so both survive closing the app.
   */
  boundaryEdits: z.record(z.string(), BoundaryEditStateSchema).optional(),
  /**
   * Set on a saved state ("Stand speichern"): the id of the portfolio it
   * was taken from. Such a session is a comparison point; it is never
   * opened as the active portfolio at start-up (UW-09).
   */
  snapshotOf: z.string().min(1).max(200).optional(),
  /** Portfolio-wide parameter changes, oldest first (see ParameterLogEntry). */
  parameterLog: z.array(ParameterLogEntrySchema).max(500).optional(),
  /** Runs started in this portfolio, oldest first (shared/agent-runs.ts). */
  runs: z.array(RunRecordSchema).max(RUNS_MAX).optional(),
  /** Proposed changes, open and decided (shared/proposals.ts). */
  proposals: z.array(ProposalSchema).max(PROPOSALS_MAX).optional(),
});
export type Session = z.infer<typeof SessionSchema>;
