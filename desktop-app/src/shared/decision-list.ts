import { renewedAfterReview } from "./renewal";
import type { AnalyzedDealership } from "./types";

/**
 * Locations that wait for the underwriter's decision: ready
 * (shared/readiness.ts) and undecided, or decided before a renewal changed
 * the contract data. The app lists them and says nothing about how to
 * decide.
 */
export function awaitsDecision(d: AnalyzedDealership): boolean {
  if (!d.review || d.review.status === "open") return true;
  return renewedAfterReview(d) != null;
}

/** In the order of `ready` (highest hail EAL first). */
export function decisionSites(
  ready: readonly string[],
  dealerships: readonly AnalyzedDealership[],
): string[] {
  const byId = new Map(dealerships.map((d) => [d.id, d]));
  return ready.filter((id) => {
    const d = byId.get(id);
    return d != null && awaitsDecision(d);
  });
}
