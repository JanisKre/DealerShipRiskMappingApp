import type { TFunction } from "i18next";
import type { AnalyzedDealership, RiskParameters } from "@shared/types";
import { imageryAgeYears } from "@shared/imagery-metadata";
import {
  countedImageDate,
  dealershipHailZone,
  isCountUnavailable,
} from "@shared/risk-math";
import type { ReviewPlanItem, ReviewReason } from "@shared/review-plan";
import { reviewReasons } from "@shared/review-queue";
import {
  boundaryMismatchObservation,
  handCountDeviations,
  imageUnusableObservation,
  type AiObservation,
} from "@shared/review-signals";
import { isoDate } from "@renderer/lib/format";
import { estimateReasons } from "./estimates";

/** The review queue's wording; its rules are in shared/review-queue.ts. */
export * from "@shared/review-queue";
export type { ReviewReason };

function observationText(t: TFunction, o: AiObservation): string {
  return t(
    o.contradicted
      ? "review.aiObservationContradicted"
      : "review.aiObservation",
    { model: o.model || t("review.unknownModel"), date: isoDate(o.at) },
  );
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
  queue: string[],
  dealerships: AnalyzedDealership[],
  parameters: RiskParameters,
): ReviewPlanItem[] {
  const byId = new Map(dealerships.map((d) => [d.id, d]));
  return queue.flatMap((id, index) => {
    const d = byId.get(id);
    if (!d) return [];
    const reasons = reviewReasons(d, dealerships, parameters);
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
