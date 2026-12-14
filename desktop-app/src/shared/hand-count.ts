import { z } from "zod";

/**
 * The user's hand counts of a site's images, each next to the detector's
 * own count of the same image, kept with the site so the review queue can
 * read them without loading the image series (shared/stock-validation.ts
 * picks the samples; `handCountsFromScenes` in shared/review-signals.ts
 * builds this list). A copy for the review only: the series in the
 * database stays the source, and nothing here changes a figure.
 *
 * Zod only on purpose: shared/types.ts imports this file.
 */

export const HAND_COUNTS_MAX = 100;

export const HandCountSchema = z.object({
  /** Key of the image in the site's series. */
  key: z.string().min(1).max(400),
  /** Capture date of the image (YYYY-MM-DD), null when unknown. */
  capturedAt: z.string().max(40).nullable(),
  /** Detector count at the image's standard threshold. */
  detector: z.number().int().nonnegative(),
  /** The user's hand count. */
  truth: z.number().int().nonnegative(),
  /** When the hand count was saved. */
  countedAt: z.string().max(40),
});
export type HandCount = z.infer<typeof HandCountSchema>;

export const HandCountsSchema = z.array(HandCountSchema).max(HAND_COUNTS_MAX);

/**
 * Share of the hand count the detector may miss by before the image counts
 * as a deviation. Equal to VALIDATION_TOLERANCE of the series validation
 * (a test keeps the two in step).
 */
export const HAND_COUNT_TOLERANCE = 0.2;

/**
 * True when the detector's count is off by more than 20 % of the hand
 * count (any difference when the hand count is 0): the same rule the
 * series validation counts as "not within".
 */
export function deviatesFromHandCount(
  count: Pick<HandCount, "detector" | "truth">,
): boolean {
  const error = Math.abs(count.detector - count.truth);
  return count.truth === 0
    ? count.detector !== 0
    : error > HAND_COUNT_TOLERANCE * count.truth;
}
