import type {
  DetectionResult,
  HailEalDetail,
  HailStockRange,
  VehicleTimeline,
  VehicleTimelineCount,
} from "./types";

/**
 * Vehicle stock across several dated images of a lot. Dealership stock
 * turns over within weeks, so one image is a snapshot; the median and range
 * over the archived images show how representative that snapshot is.
 * Methodology and limitations: docs/imagery-sources.md.
 */

/**
 * Images counted per request; each count is a full detector run. The image
 * history lists up to eight versions per zoom, so this is every suitable
 * image it shows in all but rare cases.
 */
export const VEHICLE_TIMELINE_MAX_DATES = 8;

/**
 * Base confidence thresholds each archived image is counted at: 0.10 to 0.80
 * in steps of 0.01. Below 0.10 the detector mostly adds clutter and the
 * candidates per window multiply; above 0.80 hardly a vehicle is left.
 */
export const SWEEP_MIN_THRESHOLD = 0.1;
export const SWEEP_MAX_THRESHOLD = 0.8;
export const SWEEP_THRESHOLD_STEP = 0.01;

/**
 * The sweep thresholds, ascending, with the analysis's own threshold among
 * them even where it lies off the grid or outside it: the count at that
 * threshold is the one the risk model reads.
 */
export function sweepThresholds(standard: number): number[] {
  const grid: number[] = [];
  const first = Math.round(SWEEP_MIN_THRESHOLD * 100);
  const last = Math.round(SWEEP_MAX_THRESHOLD * 100);
  for (let i = first; i <= last; i++) grid.push(i / 100);
  return grid.includes(standard)
    ? grid
    : [...grid, standard].sort((a, b) => a - b);
}

/** Fewest archived counts that make a stock range. */
export const STOCK_RANGE_MIN_IMAGES = 2;

/**
 * Relative distance from the archived median beyond which the analysed
 * image counts as an unusually full or empty day.
 */
export const STOCK_SNAPSHOT_DEVIATION = 0.3;

const LIMITATION_PREFIX = "Vehicle stock across ";

/** Median, minimum and maximum over the counts. Null without counts. */
export function summarizeVehicleTimeline(
  counts: VehicleTimelineCount[],
  computedAt: string = new Date().toISOString(),
): VehicleTimeline | null {
  if (counts.length === 0) return null;
  const values = counts.map((c) => c.vehicleCount);
  return {
    counts,
    median: medianOf(values),
    min: Math.min(...values),
    max: Math.max(...values),
    computedAt,
  };
}

/** Median of a non-empty list. */
function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Whether the timeline can be recounted at other thresholds: counted at
 * more than one, with a count per threshold on every image.
 */
export function hasThresholdSweep(timeline: VehicleTimeline): boolean {
  const n = timeline.thresholds?.length ?? 0;
  return (
    n > 1 &&
    timeline.threshold != null &&
    timeline.counts.every((c) => c.thresholdCounts?.length === n)
  );
}

/**
 * The timeline as counted at `threshold` (the nearest swept one), with its
 * own median and range. No detector run: every image carries its count per
 * threshold. A timeline without a sweep is returned as it is.
 */
export function timelineAtThreshold(
  timeline: VehicleTimeline,
  threshold: number,
): VehicleTimeline {
  if (!hasThresholdSweep(timeline)) return timeline;
  const thresholds = timeline.thresholds!;
  let index = 0;
  for (let i = 1; i < thresholds.length; i++) {
    if (
      Math.abs(thresholds[i] - threshold) <
      Math.abs(thresholds[index] - threshold)
    ) {
      index = i;
    }
  }
  if (thresholds[index] === timeline.threshold) return timeline;
  return {
    ...timeline,
    ...summarizeVehicleTimeline(
      timeline.counts.map((c) => ({
        ...c,
        vehicleCount: c.thresholdCounts![index],
      })),
      timeline.computedAt,
    )!,
    thresholds,
    threshold: thresholds[index],
  };
}

/** How the counts of one time bucket become its value. */
export type StockStatistic = "median" | "mean";

/** The counts of the images captured in one span of calendar years. */
export interface StockBucket {
  /** First and last calendar year of the bucket. */
  fromYear: number;
  toYear: number;
  /**
   * Mean capture time of the bucket's images (epoch ms), where a chart
   * draws it: a bucket of one image lies on that image, not in the middle
   * of a span it does not cover.
   */
  at: number;
  /** Median or mean of the counts, by the statistic asked for. */
  value: number;
  min: number;
  max: number;
  images: number;
}

/**
 * Groups the dated counts into buckets of `spanYears` calendar years,
 * starting with the year of the oldest image, oldest bucket first. Years
 * without an image give no bucket: a gap is a gap, not a zero. Several
 * years apart is the rule for archived images, so a bucket often holds a
 * single image; `images` says how many.
 */
export function bucketVehicleCounts(
  counts: VehicleTimelineCount[],
  spanYears: number,
  statistic: StockStatistic,
): StockBucket[] {
  const dated = counts
    .map((c) => ({
      at: c.capturedAt ? Date.parse(c.capturedAt) : NaN,
      count: c.vehicleCount,
    }))
    .filter((c) => Number.isFinite(c.at))
    .map((c) => ({ ...c, year: new Date(c.at).getUTCFullYear() }));
  if (dated.length === 0) return [];
  const span = Math.max(1, Math.round(spanYears));
  const firstYear = Math.min(...dated.map((c) => c.year));
  const byBucket = new Map<number, typeof dated>();
  for (const image of dated) {
    const start =
      firstYear + Math.floor((image.year - firstYear) / span) * span;
    byBucket.set(start, [...(byBucket.get(start) ?? []), image]);
  }
  const meanOf = (values: number[]): number =>
    values.reduce((sum, v) => sum + v, 0) / values.length;
  return [...byBucket]
    .sort(([a], [b]) => a - b)
    .map(([start, images]) => {
      const values = images.map((image) => image.count);
      return {
        fromYear: start,
        toYear: start + span - 1,
        at: meanOf(images.map((image) => image.at)),
        value: statistic === "median" ? medianOf(values) : meanOf(values),
        min: Math.min(...values),
        max: Math.max(...values),
        images: values.length,
      };
    });
}

/** Machine count on the analysed image, as the hail EAL reads it. */
function machineCount(detection: DetectionResult): number {
  const c = detection.classCounts;
  const classTotal = c ? c.car + c.van + c.truck + c.bus : 0;
  return classTotal > 0 ? classTotal : detection.vehicleCount;
}

/**
 * Vehicles (N) on a low, a median and a high day over the archived images,
 * on the scale of the N the EAL uses. A manually reviewed N is not on the
 * detector's scale, so the archived counts are scaled by manual ÷ machine
 * count on the analysed image; without a machine count there is no range.
 * Null without at least two counts, or for a source other than a count.
 */
export function stockRangeVehicles(
  detection: DetectionResult | undefined,
  vehicles: number,
  source: HailEalDetail["vehicleSource"],
): Pick<
  HailStockRange,
  | "images"
  | "from"
  | "to"
  | "vehiclesLow"
  | "vehiclesMedian"
  | "vehiclesHigh"
  | "scaledToManual"
  | "snapshot"
> | null {
  const timeline = detection?.timeline;
  if (!detection || !timeline) return null;
  if (timeline.counts.length < STOCK_RANGE_MIN_IMAGES) return null;
  if (source !== "manual" && source !== "detected") return null;
  let factor = 1;
  if (source === "manual") {
    const machine = machineCount(detection);
    if (machine <= 0) return null;
    factor = vehicles / machine;
  }
  const scale = (n: number): number => Math.round(n * factor * 10) / 10;
  const vehiclesMedian = scale(timeline.median);
  const dates = timeline.counts
    .map((c) => c.capturedAt)
    .filter((d): d is string => d != null)
    .sort();
  const deviation =
    vehiclesMedian > 0 ? (vehicles - vehiclesMedian) / vehiclesMedian : 0;
  return {
    images: timeline.counts.length,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
    vehiclesLow: scale(timeline.min),
    vehiclesMedian,
    vehiclesHigh: scale(timeline.max),
    scaledToManual: source === "manual",
    snapshot:
      vehiclesMedian === 0
        ? vehicles > 0
          ? "high"
          : "typical"
        : deviation > STOCK_SNAPSHOT_DEVIATION
          ? "high"
          : deviation < -STOCK_SNAPSHOT_DEVIATION
            ? "low"
            : "typical",
  };
}

/** Short English line for evidence limitations, reports and memos. */
export function describeVehicleTimeline(timeline: VehicleTimeline): string {
  const dates = timeline.counts
    .map((c) => c.capturedAt)
    .filter((d): d is string => d != null)
    .sort();
  const span =
    dates.length === 0
      ? "undated images"
      : dates[0] === dates[dates.length - 1]
        ? dates[0]
        : `${dates[0]} to ${dates[dates.length - 1]}`;
  const n = timeline.counts.length;
  return `${LIMITATION_PREFIX}${n} archived image${n === 1 ? "" : "s"} (${span}): median ${timeline.median}, range ${timeline.min}–${timeline.max}. The exposure and the point EAL use the current count; the hail EAL detail shows the range.`;
}

/** Stores the timeline on a detection and replaces an earlier summary line. */
export function attachVehicleTimeline(
  detection: DetectionResult,
  timeline: VehicleTimeline,
): DetectionResult {
  return {
    ...detection,
    timeline,
    evidence: detection.evidence
      ? {
          ...detection.evidence,
          limitations: [
            ...detection.evidence.limitations.filter(
              (l) => !l.startsWith(LIMITATION_PREFIX),
            ),
            describeVehicleTimeline(timeline),
          ],
        }
      : undefined,
  };
}
