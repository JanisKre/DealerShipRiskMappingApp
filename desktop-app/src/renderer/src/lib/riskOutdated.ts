import { RISK_MODEL_VERSION } from "@shared/constants";
import type { AnalyzedDealership } from "@shared/types";

/** Scored with an older version of the app's risk model. */
export function hasOldRiskModel(d: AnalyzedDealership): boolean {
  return d.risk != null && d.risk.modelVersion !== RISK_MODEL_VERSION;
}

/**
 * Scored without the hail model that is installed now, or with another
 * version of it. `installed`: the installed model's version, null for none.
 * Results of a model that was removed since stay as they are.
 */
export function missesHailModel(
  d: AnalyzedDealership,
  installed: string | null,
): boolean {
  if (installed == null || d.risk == null) return false;
  return d.risk.ealBreakdown?.hailDetail?.hailModelVersion !== installed;
}
