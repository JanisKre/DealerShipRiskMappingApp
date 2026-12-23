import type { AnalyzedDealership, BoundaryCandidate } from "./types";

/**
 * What the other outlines of a site would count (`vehicleCount`, cascade
 * v19). The counts are from the analysis; after a recount on another image or
 * at another threshold they no longer compare with the site's count.
 */

/** Vehicles more than the outline holds from which a suggestion is pointed out. */
export const MORE_VEHICLES_MIN = 30;
/** … and at least this share of the outline's own count. */
export const MORE_VEHICLES_SHARE = 0.5;

type Site = Pick<AnalyzedDealership, "boundary" | "detection">;

/**
 * The site's automatic count when the suggestions' counts still compare with
 * it: the outline in use is one of them and holds what it held then.
 */
export function comparableCount({ boundary, detection }: Site): number | null {
  const counted = detection?.vehicleCount;
  if (!boundary || counted == null) return null;
  const current = boundary.candidates?.find(
    (candidate) => Math.abs(candidate.areaSqm - boundary.areaSqm) < 1,
  );
  return current?.vehicleCount === counted ? counted : null;
}

/**
 * How many vehicles more the largest suggestion next to the site holds, when
 * that is a lot; else null. An information, not a reason for review: on the
 * 172 sites checked in December 2026 the rule found 6 of 7 wrong outlines
 * nothing else pointed to, but also spoke up at 20 correct ones.
 */
export function moreVehiclesNearby(site: Site): number | null {
  const own = comparableCount(site);
  if (own == null || site.detection?.manualVehicleCount != null) return null;
  const { boundary } = site;
  if (boundary!.source === "manual" || boundary!.confirmedAt) return null;
  const most = Math.max(
    0,
    ...boundary!.candidates!.map((c: BoundaryCandidate) => c.vehicleCount ?? 0),
  );
  const more = most - own;
  return more >= MORE_VEHICLES_MIN && more >= MORE_VEHICLES_SHARE * own
    ? more
    : null;
}
