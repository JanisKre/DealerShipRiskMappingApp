import {
  nearestIndex,
  sceneBandAt,
  sceneComparability,
  sceneFamily,
  type Comparability,
  type StockSeriesScene,
} from "./stock-series";

/**
 * Validation of the series' counts against counts by hand
 * (docs/stock-over-time.md, "Validation"). The truth is the user's hand
 * count of an image (`review.correctedCount`), made in the image table of a
 * site: the vehicles on the lot inside the outline valid at the capture
 * date, the same population the detector counts. Every hand-counted image
 * of every scanned site is a sample; nothing here changes a figure or the
 * risk model, it only says how far the detector's counts can be trusted
 * per class of image.
 */

/** Where an image comes from, as far as counting quality goes. */
export type ValidationSource = "state" | "esriSurvey" | "satellite";

export function validationSource(
  image: StockSeriesScene["image"],
): ValidationSource {
  if (image.kind === "state-dop") return "state";
  return sceneFamily(image).startsWith("survey") ? "esriSurvey" : "satellite";
}

/** One hand-counted image with the detector's own count beside it. */
export interface ValidationSample {
  siteId: string;
  key: string;
  /** The image's class by its capture alone (not by a review or a copy). */
  comparability: Comparability;
  source: ValidationSource;
  /** Detector count at the image's standard threshold. */
  detector: number;
  /** The user's hand count. */
  truth: number;
  /** The detector's band at the standard threshold, where it has one. */
  band: { low: number; high: number } | null;
}

/**
 * The samples of one site: images counted by hand and by the current
 * detector. Excluded images are no sample (the user said the count does
 * not describe the lot); stale counts are skipped (another model).
 */
export function validationSamples(
  siteId: string,
  scenes: readonly StockSeriesScene[],
): ValidationSample[] {
  return scenes.flatMap((scene): ValidationSample[] => {
    const truth = scene.review?.correctedCount;
    if (
      truth == null ||
      scene.review?.excluded ||
      scene.status !== "done" ||
      scene.stale ||
      !scene.counts ||
      !scene.thresholds ||
      scene.standard == null
    ) {
      return [];
    }
    const own = { ...scene, review: undefined, duplicateOf: undefined };
    const comparability = sceneComparability(own);
    if (!comparability) return [];
    return [
      {
        siteId,
        key: scene.key,
        comparability,
        source: validationSource(scene.image),
        detector: scene.counts[nearestIndex(scene.thresholds, scene.standard)],
        truth,
        band: sceneBandAt(own, null),
      },
    ];
  });
}

/** Sites a class needs before its result counts (plan: 12 sites). */
export const VALIDATION_MIN_SITES = 12;
/** Largest relative bias a class may have to enter the figures. */
export const VALIDATION_MAX_BIAS = 0.1;
/** Share of images a class must count within 20 % of the truth. */
export const VALIDATION_MIN_WITHIN = 0.8;
/** "Within" means within this share of the hand count. */
export const VALIDATION_TOLERANCE = 0.2;

export type ValidationVerdict = "fewSites" | "passes" | "fails";

export interface ValidationStats {
  images: number;
  sites: number;
  /** Σ(detector − truth) / Σ truth; null when the truth sums to 0. */
  bias: number | null;
  /** Mean |detector − truth| in vehicles. */
  meanAbsError: number;
  /** Share of images counted within 20 % of the hand count. */
  within: number;
  /** Share of images with a band whose band holds the hand count. */
  bandHolds: number | null;
  verdict: ValidationVerdict;
}

function within(sample: ValidationSample): boolean {
  const error = Math.abs(sample.detector - sample.truth);
  return sample.truth === 0
    ? sample.detector === 0
    : error <= VALIDATION_TOLERANCE * sample.truth;
}

/** Bias, error and the gate of one group of samples; null when empty. */
export function validationStats(
  samples: readonly ValidationSample[],
): ValidationStats | null {
  if (samples.length === 0) return null;
  const truthSum = samples.reduce((s, x) => s + x.truth, 0);
  const errorSum = samples.reduce((s, x) => s + (x.detector - x.truth), 0);
  const banded = samples.filter((x) => x.band != null);
  const bias = truthSum > 0 ? errorSum / truthSum : null;
  const share = samples.filter(within).length / samples.length;
  const sites = new Set(samples.map((x) => x.siteId)).size;
  const verdict: ValidationVerdict =
    sites < VALIDATION_MIN_SITES
      ? "fewSites"
      : bias != null &&
          Math.abs(bias) <= VALIDATION_MAX_BIAS &&
          share >= VALIDATION_MIN_WITHIN
        ? "passes"
        : "fails";
  return {
    images: samples.length,
    sites,
    bias,
    meanAbsError:
      samples.reduce((s, x) => s + Math.abs(x.detector - x.truth), 0) /
      samples.length,
    within: share,
    bandHolds:
      banded.length > 0
        ? banded.filter(
            (x) => x.band!.low <= x.truth && x.truth <= x.band!.high,
          ).length / banded.length
        : null,
    verdict,
  };
}

/** Statistics per value of `keyOf`, in the order of `keys`; empty ones left out. */
export function validationBy<K extends string>(
  samples: readonly ValidationSample[],
  keys: readonly K[],
  keyOf: (sample: ValidationSample) => K,
): Array<{ key: K; stats: ValidationStats }> {
  return keys.flatMap((key) => {
    const stats = validationStats(samples.filter((x) => keyOf(x) === key));
    return stats ? [{ key, stats }] : [];
  });
}

/**
 * The free check: one flight published twice (the state's own image and
 * Esri's copy, `surveyCopyOf`) must give the same count. Pairs of current
 * detector counts at each image's standard threshold.
 */
export interface CopyPair {
  siteId: string;
  key: string;
  copyOf: string;
  original: number;
  copy: number;
}

export function copyPairs(
  siteId: string,
  scenes: readonly StockSeriesScene[],
): CopyPair[] {
  const count = (scene: StockSeriesScene | undefined): number | null =>
    scene &&
    scene.status === "done" &&
    !scene.stale &&
    scene.counts &&
    scene.thresholds &&
    scene.standard != null
      ? scene.counts[nearestIndex(scene.thresholds, scene.standard)]
      : null;
  const byKey = new Map(scenes.map((s) => [s.key, s]));
  return scenes.flatMap((scene): CopyPair[] => {
    // Only Esri's copy of a state flight: the other duplicates are marked
    // because their counts match, so they would agree by construction.
    if (!scene.duplicateOf?.includes("|survey:")) return [];
    const copy = count(scene);
    const original = count(byKey.get(scene.duplicateOf));
    return copy == null || original == null
      ? []
      : [{ siteId, key: scene.key, copyOf: scene.duplicateOf, original, copy }];
  });
}

/** How far copies of one flight agree: pairs, mean |difference|, within 20 %. */
export function copyAgreement(
  pairs: readonly CopyPair[],
): { pairs: number; meanAbsDiff: number; within: number } | null {
  if (pairs.length === 0) return null;
  const diffs = pairs.map((p) => Math.abs(p.copy - p.original));
  return {
    pairs: pairs.length,
    meanAbsDiff: diffs.reduce((s, d) => s + d, 0) / pairs.length,
    within:
      pairs.filter((p) =>
        p.original === 0
          ? p.copy === 0
          : Math.abs(p.copy - p.original) <= VALIDATION_TOLERANCE * p.original,
      ).length / pairs.length,
  };
}
