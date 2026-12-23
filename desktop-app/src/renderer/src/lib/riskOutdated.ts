import { RISK_MODEL_VERSION } from "@shared/constants";
import type { AnalyzedDealership } from "@shared/types";

/** Scored with an older version of the app's risk model. */
export function hasOldRiskModel(d: AnalyzedDealership): boolean {
  return d.risk != null && d.risk.modelVersion !== RISK_MODEL_VERSION;
}

/**
 * Scored with another state of the hail model than the one installed now:
 * without it, with another version, or with a model that was removed since.
 * `installed`: the installed model's version, null for none, undefined when
 * it is not known (nothing is asked then).
 */
export function missesHailModel(
  d: AnalyzedDealership,
  installed: string | null | undefined,
): boolean {
  if (installed === undefined || d.risk == null) return false;
  const used = d.risk.ealBreakdown?.hailDetail?.hailModelVersion ?? null;
  return used !== installed;
}
