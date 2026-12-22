import type { DealershipInput } from "./types";

/**
 * Which sites the portfolio figures count, by the underwriter's review
 * decision. A site set to "decline" stays in the portfolio (list, map,
 * detail, exports per site) but is no longer part of the book: it does not
 * enter accumulations, capacity use, the accumulation review notes or the
 * portfolio sums (exposure, vehicles, hail EAL). Every view says how many
 * declined sites it leaves out. Open, "write" and "with conditions" sites
 * count. Methodology: docs/risk-model.md, "Declined sites".
 */

type WithReview = Pick<DealershipInput, "review">;

/** The underwriter declined the site (review status "decline"). */
export function isDeclined(d: WithReview): boolean {
  return d.review?.status === "decline";
}

/** The sites that count in accumulations, capacity and portfolio sums. */
export function withoutDeclined<T extends WithReview>(
  sites: readonly T[],
): T[] {
  return sites.filter((d) => !isDeclined(d));
}

/** Number of declined sites, for the "n declined sites not counted" notes. */
export function declinedCount(sites: readonly WithReview[]): number {
  return sites.reduce((n, d) => n + (isDeclined(d) ? 1 : 0), 0);
}
