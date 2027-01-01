import type { AnalyzedDealership } from "@shared/types";
import { scoreStoredSite } from "./recompute";
import { portfolioGeneration, sameScoringInputs } from "./runtime";
import { type AppState } from "./types";

/** How often a score is computed again when its inputs changed while it ran. */
export const SCORE_COMMIT_ATTEMPTS = 3;

export type ScoreCommit =
  | {
      status: "committed";
      /** The site as written. */
      site: AnalyzedDealership;
      /** The stored site the written result was computed from. */
      before: AnalyzedDealership;
    }
  /** The site was removed (or another portfolio opened) meanwhile. */
  | { status: "removed" }
  /** `change` answered null: the change no longer applies to the site. */
  | { status: "declined" }
  /** The inputs kept changing while the score ran; nothing was written. */
  | { status: "changed" };

/**
 * The one rule for asynchronous single-site writes (DEV-5, DEV-6): a risk
 * is written only while the inputs it was computed from (count, boundary,
 * values, hazard) and the parameters are still the stored ones. When any of
 * them changed during the score, it is computed again on the newest stored
 * site, at most `SCORE_COMMIT_ATTEMPTS` times; the change that overtook it
 * scores and writes itself.
 *
 * `change(latest)` gives the inputs to set on top of the newest stored site
 * (e.g. a detection built from its current manual count), or null when the
 * change no longer applies (e.g. the boundary it was counted on is gone).
 * `finish` may add history entries to the site before it is written. A
 * failing score rejects; nothing is written then.
 */
export async function scoreAndCommit(
  get: () => AppState,
  id: string,
  change: (latest: AnalyzedDealership) => Partial<AnalyzedDealership> | null,
  finish: (
    site: AnalyzedDealership,
    before: AnalyzedDealership,
  ) => AnalyzedDealership = (site) => site,
): Promise<ScoreCommit> {
  const generation = portfolioGeneration();
  for (let attempt = 0; attempt < SCORE_COMMIT_ATTEMPTS; attempt++) {
    const latest = get().dealerships.find((d) => d.id === id);
    if (!latest) return { status: "removed" };
    const patch = change(latest);
    if (!patch) return { status: "declined" };
    const parameters = get().parameters;
    const risk = await scoreStoredSite({ ...latest, ...patch }, parameters);
    if (generation !== portfolioGeneration()) return { status: "removed" };
    const now = get().dealerships.find((d) => d.id === id);
    if (!now) return { status: "removed" };
    if (
      !sameScoringInputs(latest, now, risk) ||
      get().parameters !== parameters
    )
      continue;
    const site = finish({ ...now, ...patch, risk }, latest);
    get().upsertDealership(site);
    return { status: "committed", site, before: latest };
  }
  return { status: "changed" };
}
