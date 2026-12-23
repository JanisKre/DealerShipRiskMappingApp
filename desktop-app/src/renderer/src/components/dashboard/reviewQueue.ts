import type { TFunction } from "i18next";
import type {
  AnalyzedDealership,
  DealershipChangeKind,
  RiskParameters,
} from "@shared/types";
import {
  IMAGERY_STALE_AFTER_YEARS,
  imageryAgeYears,
} from "@shared/imagery-metadata";
import {
  countedImageDate,
  dealershipHailZone,
  isCountUnavailable,
} from "@shared/risk-math";
import type { ReviewPlanItem, ReviewReason } from "@shared/review-plan";
import {
  boundaryMismatchObservation,
  handCountDeviations,
  imageUnusableObservation,
  newestSignalAt,
  type AiObservation,
} from "@shared/review-signals";
import { sharedLots } from "@shared/shared-lots";
import { isoDate } from "@renderer/lib/format";
import { buildUnderwritingMessages } from "./UnderwritingMessages";
import { estimateReasons } from "./estimates";

/**
 * The underwriter's review queue: locations with an open point that needs
 * a human look (boundary to check, a lot shared with another site, no aerial image to count on, outdated
 * aerial image, a warning or
 * critical underwriting notice, a stored AI observation that the boundary
 * does not fit or the image cannot be judged, a detector count off the
 * user's hand count), in order of hail EAL. A location leaves the queue
 * once it is marked as reviewed and comes back when its result changes
 * afterwards (re-analysis, new boundary, new vehicle count) or when a new
 * observation arrives (shared/review-signals.ts).
 *
 * The placeholder detection model is deliberately not a reason: it is a
 * set-up issue of the whole app, not of one location, and would put every
 * location in the queue.
 */
export type { ReviewReason };

/** Changes that invalidate an earlier review. */
const REOPENING_CHANGES: ReadonlySet<DealershipChangeKind> = new Set([
  "analyzed",
  "boundaryChanged",
  "vehicleCountChanged",
  "locationChanged",
  "reviewUndone",
]);

/** Why this location needs a look; empty when nothing is open. */
export function reviewReasons(
  t: TFunction,
  d: AnalyzedDealership,
  dealerships: AnalyzedDealership[],
  parameters: RiskParameters,
): ReviewReason[] {
  const reasons: ReviewReason[] = [];
  if (d.boundary?.reviewRequired) reasons.push("boundary");
  if (sharedLots(dealerships).has(d.id)) reasons.push("sharedLot");
  if (isCountUnavailable(d.detection)) reasons.push("noImage");
  const capturedAt = countedImageDate(d.detection);
  const age = capturedAt ? imageryAgeYears(capturedAt) : null;
  if (age != null && age >= IMAGERY_STALE_AFTER_YEARS) reasons.push("imagery");
  if (
    buildUnderwritingMessages(t, d, dealerships, parameters).some(
      (m) => m.severity === "danger",
    )
  ) {
    reasons.push("underwriting");
  }
  // Stored observations, turned into review points by fixed rules.
  if (boundaryMismatchObservation(d)) reasons.push("boundaryAi");
  if (imageUnusableObservation(d)) reasons.push("imageUnusableAi");
  if (handCountDeviations(d.handCounts).length > 0) reasons.push("handCount");
  return reasons;
}

function observationText(t: TFunction, o: AiObservation): string {
  return t("review.aiObservation", {
    model: o.model || t("review.unknownModel"),
    date: isoDate(o.at),
  });
}

/**
 * The line a review reason is shown with. The AI-backed ones say that they
 * rest on an AI observation and name its model and date; the hand count
 * names the image and both counts (computed here, never by a model).
 */
export function reviewReasonTitle(
  t: TFunction,
  reason: ReviewReason,
  d: AnalyzedDealership,
): string {
  const title = t(`review.reason.${reason}`);
  if (reason === "boundaryAi") {
    const o = boundaryMismatchObservation(d);
    return o ? `${title} (${observationText(t, o)})` : title;
  }
  if (reason === "imageUnusableAi") {
    const o = imageUnusableObservation(d);
    return o ? `${title} (${observationText(t, o)})` : title;
  }
  if (reason === "handCount") {
    const deviations = handCountDeviations(d.handCounts);
    const first = deviations[0];
    if (!first) return title;
    return `${title} (${t("review.handCountDetail", {
      date: first.capturedAt ? isoDate(first.capturedAt) : "–",
      detector: first.detector,
      truth: first.truth,
      count: deviations.length,
    })})`;
  }
  return title;
}

/**
 * True when the location was marked as reviewed and nothing that changes
 * its result happened since, and no observation behind an open review
 * point (AI answer, hand count) is newer than the review.
 */
export function isReviewCurrent(d: AnalyzedDealership): boolean {
  const history = d.history ?? [];
  for (let i = history.length - 1; i >= 0; i--) {
    const entry = history[i];
    if (entry.kind === "reviewed") {
      const newest = newestSignalAt(d);
      return newest == null || newest <= entry.at;
    }
    if (REOPENING_CHANGES.has(entry.kind)) return false;
  }
  return false;
}

/** Ids of the locations with open review points, highest hail EAL first. */
export function buildReviewQueue(
  t: TFunction,
  dealerships: AnalyzedDealership[],
  parameters: RiskParameters,
): string[] {
  return dealerships
    .filter(
      (d) =>
        d.risk != null &&
        d.lat != null &&
        d.lon != null &&
        !isReviewCurrent(d) &&
        reviewReasons(t, d, dealerships, parameters).length > 0,
    )
    .sort((a, b) => (b.risk?.eal ?? 0) - (a.risk?.eal ?? 0))
    .map((d) => d.id);
}

/**
 * Next stop after `currentId` in a review run, skipping locations that were
 * reviewed meanwhile; null at the end of the run.
 */
export function nextInReview(
  ids: string[],
  currentId: string,
  isOpen: (id: string) => boolean,
): string | null {
  const start = ids.indexOf(currentId);
  for (let i = start + 1; i < ids.length; i++) {
    if (isOpen(ids[i])) return ids[i];
  }
  return null;
}

/**
 * The fixed next step per review reason, each backed by a control the
 * review strip already has: correct the boundary on the map, re-analyse on
 * the newest imagery the automatic selection finds (or, when the counted
 * image already is that, compare it in the image history), read the
 * underwriting notices in the dialog, or compare the hand counts with the
 * detector in the image history.
 */
export type ReviewAction =
  | "correctBoundary"
  | "reanalyze"
  | "compareImagery"
  | "readUnderwriting"
  | "checkHandCount";

/** Selections where the automatic choice already took the newest image. */
const NEWEST_AVAILABLE: ReadonlySet<string> = new Set([
  "newest",
  "sharper-within-tolerance",
  "only-option",
]);

/**
 * True when the automatic selection counted on the newest usable image it
 * found: a re-analysis would pick the same image again.
 */
export function countedOnNewestImagery(d: AnalyzedDealership): boolean {
  const selection = d.detection?.imagery;
  // Outside the own source's coverage the automatic selection ran as well.
  // After an error of the own source a re-analysis may count on it instead.
  const automatic =
    selection?.mode === "auto" || selection?.fallbackFrom?.gap === "blank";
  return automatic && NEWEST_AVAILABLE.has(selection.reason);
}

/** Recommended actions for the reasons, in reason order, each once. */
export function recommendedActions(
  reasons: ReviewReason[],
  d?: AnalyzedDealership,
): ReviewAction[] {
  const actionFor = (reason: ReviewReason): ReviewAction => {
    if (
      reason === "boundary" ||
      reason === "boundaryAi" ||
      reason === "sharedLot"
    )
      return "correctBoundary";
    if (reason === "underwriting") return "readUnderwriting";
    if (reason === "handCount") return "checkHandCount";
    if (reason === "noImage") return "reanalyze";
    // An outdated or unusable image: count on a newer one, if there is one.
    return d && countedOnNewestImagery(d) ? "compareImagery" : "reanalyze";
  };
  return [...new Set(reasons.map(actionFor))];
}

function vehicleSourceOf(
  d: AnalyzedDealership,
): ReviewPlanItem["vehicleSource"] {
  if (d.detection?.manualVehicleCount != null) return "manual";
  if (estimateReasons(d).includes("vehicles")) return "estimated";
  return d.detection && !isCountUnavailable(d.detection) ? "detected" : "none";
}

/**
 * What the optional AI review order sees for the queue: reasons, hail zone,
 * EAL rank, image age and boundary provenance. No names, addresses, notes
 * or amounts.
 */
export function reviewPlanItems(
  t: TFunction,
  queue: string[],
  dealerships: AnalyzedDealership[],
  parameters: RiskParameters,
): ReviewPlanItem[] {
  const byId = new Map(dealerships.map((d) => [d.id, d]));
  return queue.flatMap((id, index) => {
    const d = byId.get(id);
    if (!d) return [];
    const reasons = reviewReasons(t, d, dealerships, parameters);
    if (reasons.length === 0) return [];
    const capturedAt = countedImageDate(d.detection);
    return [
      {
        id,
        reasons,
        hailZone: dealershipHailZone(d)?.zone ?? null,
        ealRank: index + 1,
        imageryAgeYears: capturedAt ? imageryAgeYears(capturedAt) : null,
        boundarySource: d.boundary?.source ?? null,
        boundaryConfidence:
          d.boundary?.confidence == null
            ? null
            : Math.round(d.boundary.confidence * 100) / 100,
        vehicleSource: vehicleSourceOf(d),
      },
    ];
  });
}
