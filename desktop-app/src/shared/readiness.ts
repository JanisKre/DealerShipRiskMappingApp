import type { ReviewReason } from "./review-plan";
import { isReviewCurrent, reviewReasons } from "./review-queue";
import type { AnalyzedDealership, RiskParameters, Session } from "./types";
import { unlocatedRows } from "./unlocated-rows";

/**
 * How far a portfolio is on its way to the underwriter's decision: one
 * definition for the dashboard, the runs and other agents
 * (docs/agentic-workflows.md). A location is ready when it has a result and
 * no open point; nothing here says whether the risk is a good one.
 *
 * Every location is counted once, under the first step that is still open,
 * so the steps and the ready ones add up to the total.
 */
export const WORK_STEPS = [
  /** The address was not found: the row is not on the map. */
  "locate",
  /** No result yet: waiting, or the analysis failed. */
  "analyse",
  /** The lot boundary is in doubt; everything else depends on it. */
  "boundaries",
  /** Other open review points: image, hand count, underwriting notices. */
  "review",
] as const;
export type WorkStep = (typeof WORK_STEPS)[number];

/** Review points that are settled by looking at the outline. */
export const BOUNDARY_REASONS: ReadonlySet<ReviewReason> = new Set([
  "boundary",
  "boundaryAi",
  "sharedLot",
]);

/** The step a stored location waits for; null when it is ready. */
export function siteStep(
  d: AnalyzedDealership,
  all: AnalyzedDealership[],
  parameters: RiskParameters,
  boundaryEditOpen = false,
): Exclude<WorkStep, "locate"> | null {
  if (d.risk == null) return "analyse";
  // An outline changed but not saved: the count still belongs to the old one.
  if (boundaryEditOpen) return "boundaries";
  if (isReviewCurrent(d)) return null;
  const reasons = reviewReasons(d, all, parameters);
  if (reasons.length === 0) return null;
  return reasons.some((r) => BOUNDARY_REASONS.has(r)) ? "boundaries" : "review";
}

export interface PortfolioWork {
  total: number;
  ready: string[];
  /** Ids per open step, highest hail EAL first where there is one. */
  open: Record<WorkStep, string[]>;
  /**
   * Ready locations without a sum insured or without a deductible. Not a
   * step: the app cannot tell whether the contract has one.
   */
  contractDataMissing: string[];
}

export type WorkInput = Pick<Session, "pendingAnalysis" | "pendingErrors"> & {
  dealerships: AnalyzedDealership[];
  boundaryEdits?: Readonly<Record<string, { unsaved?: boolean }>>;
};

export function portfolioWork(
  input: WorkInput,
  parameters: RiskParameters,
): PortfolioWork {
  const open: Record<WorkStep, string[]> = {
    locate: [],
    analyse: [],
    boundaries: [],
    review: [],
  };
  for (const row of unlocatedRows(input))
    open[row.reason === "notFound" ? "locate" : "analyse"].push(row.input.id);
  const ready: string[] = [];
  const contractDataMissing: string[] = [];
  const byEal = [...input.dealerships].sort(
    (a, b) => (b.risk?.eal ?? 0) - (a.risk?.eal ?? 0),
  );
  for (const d of byEal) {
    const step = siteStep(
      d,
      input.dealerships,
      parameters,
      input.boundaryEdits?.[d.id]?.unsaved,
    );
    if (step) {
      open[step].push(d.id);
      continue;
    }
    ready.push(d.id);
    if (d.assetValue == null || (d.deductibleEur == null && !d.deductibleText))
      contractDataMissing.push(d.id);
  }
  return {
    total: ready.length + WORK_STEPS.reduce((n, s) => n + open[s].length, 0),
    ready,
    open,
    contractDataMissing,
  };
}
