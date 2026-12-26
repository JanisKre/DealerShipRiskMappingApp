import type { AnalyzedDealership } from "./types";
import type { DecisionEngine, SiteAnswer } from "./site-questions";
import { modelValue, resolveAnswer } from "./site-questions";
import type { StockSeriesScene } from "./stock-series";
import { validationSamples } from "./stock-validation";
import {
  HAND_COUNTS_MAX,
  deviatesFromHandCount,
  type HandCount,
} from "./hand-count";

/**
 * Review signals from stored observations (docs/ai-features.md, "Review
 * queue"). A model only supplies an observation (a site answer with its
 * model, engine, time and image); the rules that turn it into a review
 * point are here, in code, with tests. The hand-count rule needs no model
 * at all. Nothing here changes a figure: a signal only puts a location in
 * the review queue.
 */

/** An AI observation behind a review point, with what the text names. */
export interface AiObservation {
  /** When the model answered (ISO). */
  at: string;
  model: string;
  engine: DecisionEngine | null;
  /** Capture date of the image the model looked at. */
  imageCapturedAt: string | null;
  /** The model answered differently when it was asked again. */
  contradicted?: boolean;
}

type SignalInput = Pick<
  AnalyzedDealership,
  "boundary" | "detection" | "history" | "siteAnswers" | "handCounts"
>;

function observationOf(answer: SiteAnswer): AiObservation {
  return {
    at: answer.at,
    model: answer.model ?? "",
    engine: answer.engine ?? null,
    imageCapturedAt: answer.imageCapturedAt ?? null,
  };
}

/** An objection kept on a later answer of the same engine. */
function earlierObservation(answer: SiteAnswer): AiObservation | null {
  const { earlier } = answer;
  if (!earlier) return null;
  return {
    at: earlier.at,
    model: earlier.model ?? answer.model ?? "",
    engine: answer.engine ?? null,
    imageCapturedAt: earlier.imageCapturedAt ?? null,
    contradicted: true,
  };
}

/**
 * True when the boundary was changed or confirmed after `at`; a
 * confirmation that was taken back settles nothing.
 */
function boundarySettledAfter(d: SignalInput, at: string): boolean {
  let confirmed = false;
  for (const h of d.history ?? []) {
    if (h.at <= at) continue;
    if (h.kind === "boundaryChanged") return true;
    if (h.kind === "boundaryConfirmed") confirmed = true;
    if (h.kind === "reviewUndone") confirmed = false;
  }
  return confirmed;
}

/**
 * "The boundary does not fit according to the image check": the answer
 * shown for `boundaryFits` (the underwriter's, else the dealer's, else the
 * newest model answer) is a model's "no". A person's answer always wins,
 * and so does a boundary changed or confirmed after the model answered:
 * the observation was about an outline that is no longer the open point.
 * A decision engine's probability is read with the default thresholds.
 *
 * A model that says "yes" after it (or another model) said "no" does not
 * settle the point: the observation stays, marked as contradicted.
 */
export function boundaryMismatchObservation(
  d: SignalInput,
): AiObservation | null {
  if (!d.boundary) return null;
  const shown = resolveAnswer(d.siteAnswers, "boundaryFits");
  const answer = shown.answer;
  if (!answer || answer.source !== "model") return null;
  if (shown.value === "no")
    return boundarySettledAfter(d, answer.at) ? null : observationOf(answer);
  const objections = [answer, ...shown.others].flatMap((a) => {
    if (a.source !== "model") return [];
    if (modelValue(a, undefined) === "no")
      return [{ ...observationOf(a), contradicted: true }];
    const earlier = a.earlier?.value === "no" ? earlierObservation(a) : null;
    return earlier ? [earlier] : [];
  });
  return (
    objections
      .filter((o) => !boundarySettledAfter(d, o.at))
      .sort((a, b) => b.at.localeCompare(a.at))[0] ?? null
  );
}

/** YYYY-MM-DD of a date or timestamp; null when absent. */
function day(value: string | null | undefined): string | null {
  return value ? value.slice(0, 10) : null;
}

/**
 * "Aerial image unusable": the newest model answer that judged the image
 * (`imageUsable` set) said it cannot be judged (clouds, snow, shadow,
 * blur). It counts only for the image the vehicles are counted on: once
 * the analysis counts on an image of another date, the observation is
 * about an image no longer in use.
 */
export function imageUnusableObservation(d: SignalInput): AiObservation | null {
  let newest: SiteAnswer | null = null;
  for (const a of d.siteAnswers ?? []) {
    if (a.source !== "model" || a.imageUsable == null) continue;
    if (!newest || a.at > newest.at) newest = a;
  }
  if (!newest) return null;
  const observation =
    newest.imageUsable === false
      ? observationOf(newest)
      : newest.earlier?.imageUsable === false
        ? earlierObservation(newest)
        : null;
  if (!observation) return null;
  const counted = day(d.detection?.imagery?.chosen.capturedAt);
  const judged = day(observation.imageCapturedAt);
  if (counted && judged && counted !== judged) return null;
  return observation;
}

/**
 * Hand-counted images whose detector count is off by more than 20 % of the
 * hand count, newest hand count first. The same tolerance the series
 * validation uses (shared/stock-validation.ts).
 */
export function handCountDeviations(
  counts: readonly HandCount[] | undefined,
): HandCount[] {
  return (counts ?? [])
    .filter(deviatesFromHandCount)
    .sort((a, b) => b.countedAt.localeCompare(a.countedAt));
}

/**
 * The hand counts of a site's series, for storing with the site: every
 * image the user counted by hand that the current detector counted too
 * (the samples of the series validation), with its capture date and the
 * time of the hand count. Newest capture first, at most HAND_COUNTS_MAX.
 */
export function handCountsFromScenes(
  siteId: string,
  scenes: readonly StockSeriesScene[],
): HandCount[] {
  const byKey = new Map(scenes.map((s) => [s.key, s]));
  return validationSamples(siteId, scenes)
    .flatMap((sample): HandCount[] => {
      const scene = byKey.get(sample.key);
      if (!scene?.review) return [];
      return [
        {
          key: sample.key,
          capturedAt: day(scene.image.capturedAt),
          detector: sample.detector,
          truth: sample.truth,
          countedAt: scene.review.reviewedAt,
        },
      ];
    })
    .sort((a, b) => (b.capturedAt ?? "").localeCompare(a.capturedAt ?? ""))
    .slice(0, HAND_COUNTS_MAX);
}

/** True when the two lists hold the same hand counts (order included). */
export function sameHandCounts(
  a: readonly HandCount[] | undefined,
  b: readonly HandCount[] | undefined,
): boolean {
  const x = a ?? [];
  const y = b ?? [];
  return (
    x.length === y.length &&
    x.every(
      (c, i) =>
        c.key === y[i].key &&
        c.capturedAt === y[i].capturedAt &&
        c.detector === y[i].detector &&
        c.truth === y[i].truth &&
        c.countedAt === y[i].countedAt,
    )
  );
}

/**
 * Time of the newest observation behind an open signal, or null without
 * one. A review recorded before it is no longer current: the observation
 * is new to the reviewer.
 */
export function newestSignalAt(d: SignalInput): string | null {
  const times = [
    boundaryMismatchObservation(d)?.at,
    imageUnusableObservation(d)?.at,
    handCountDeviations(d.handCounts)[0]?.countedAt,
  ].filter((t): t is string => t != null);
  return times.length > 0 ? times.sort().at(-1)! : null;
}
