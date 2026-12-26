import { z } from "zod";
import { DETECTION_ZOOM } from "./constants";
import {
  DETECTION_MAX_RESOLUTION_M,
  ImageryCandidateSchema,
  type ImageryCandidate,
} from "./imagery-sources";
import {
  BoundaryGeometrySchema,
  BoundaryPeriodSchema,
  BOUNDARY_PERIODS_MAX,
  type BoundaryPeriod,
  type BoundaryResult,
  VehicleSweepBoxSchema,
} from "./types";

/**
 * The image series of a site: every archived image of the lot, each counted
 * once by the detector, with all vehicles it found kept per image. Counts
 * at a threshold, inside an outline and with roofs masked are derived from
 * the stored vehicles, so a threshold or outline change needs no detector
 * run. The series is a view for the underwriter; the risk model reads only
 * the site's own count and the stock range it always read
 * (`detection.timeline`). Methodology: docs/stock-over-time.md.
 */

/** How a scene's scan ended. `queued`: found, not counted yet. */
export const STOCK_SCENE_STATUSES = ["queued", "done", "failed"] as const;
export type StockSceneStatus = (typeof STOCK_SCENE_STATUSES)[number];

/** Longest scene key: capture date, provider family and resolution. */
export const STOCK_SCENE_KEY_MAX = 200;
export const StockSceneKeySchema = z.string().min(1).max(STOCK_SCENE_KEY_MAX);

/** One captured image of the site, as stored (without its vehicles). */
export const StockSceneSchema = z.object({
  /** Scene identity (`sceneKey`): one row per capture, not per version. */
  key: StockSceneKeySchema,
  /** The image as the tile sources capture it. */
  image: ImageryCandidateSchema,
  status: z.enum(STOCK_SCENE_STATUSES),
  /** Why the last scan of this image failed, for the logs and a retry. */
  error: z.string().max(500).optional(),
  /** When the image was counted. */
  scannedAt: z.string().optional(),
  /** Detector that counted it (`activeModelId`); another one makes it stale. */
  model: z.string().max(200).optional(),
  /**
   * Smoothing the image was counted with (Gaussian sigma, metres; absent:
   * none). Another one than the detector would use now makes it stale.
   */
  smoothingM: z.number().positive().optional(),
  /** Half side of the capture around the site point, metres. */
  radiusM: z.number().positive().optional(),
  /** Zoom the capture was made at (below the image's own: tiles failed). */
  captureZoom: z.number().int().optional(),
  /** Share of tiles that loaded. */
  tileCoverage: z.number().min(0).max(1).optional(),
  /**
   * Building footprints the roof mask used (sources line); null: none were
   * at hand, so the count is not masked.
   */
  roofMask: z.string().max(200).nullable().optional(),
  /** Vehicles the detector found anywhere in the capture, lowest threshold. */
  candidates: z.number().int().nonnegative().optional(),
  /** Base thresholds the image was counted at, ascending. */
  thresholds: z.array(z.number().min(0).max(1)).max(256).optional(),
  /** The analysis's own threshold at scan time; one of `thresholds`. */
  standard: z.number().min(0).max(1).optional(),
});
export type StockScene = z.infer<typeof StockSceneSchema>;

/** Which outline a scene is counted inside. */
export const StockOutlineSchema = z.object({
  /** `period`: an outline the user drew for older images; `current`: today's. */
  kind: z.enum(["current", "period", "none"]),
  /** For `period`: the outline applies to images taken before this date. */
  until: z.string().optional(),
});
export type StockOutline = z.infer<typeof StockOutlineSchema>;

/** A scene with its counts, as the renderer reads the series. */
/**
 * Why the user took an image out of the figures: the capture shows
 * another place or a shifted lot, clouds, shadows or snow hide the cars,
 * the lot is a building site, the detector miscounted it, or another
 * reason in the note.
 */
export const SCENE_EXCLUSION_REASONS = [
  "not-the-lot",
  "obstructed",
  "construction",
  "miscounted",
  "other",
] as const;
export type SceneExclusionReason = (typeof SCENE_EXCLUSION_REASONS)[number];

/**
 * The user's review of one image, kept apart from the scan (table
 * `stock_scene_reviews`), so it survives a recount: the image left out of
 * the figures with a reason, or its count replaced by one made by hand.
 * The stock range of the risk model does not read reviews.
 */
export const StockSceneReviewSchema = z.object({
  excluded: z.enum(SCENE_EXCLUSION_REASONS).optional(),
  /** Vehicles counted by hand on the lot in this image. */
  correctedCount: z.number().int().min(0).max(100_000).optional(),
  note: z.string().max(500).optional(),
  reviewedAt: z.string().max(40),
});
export type StockSceneReview = z.infer<typeof StockSceneReviewSchema>;

/** Whether a review says anything (an empty one is deleted). */
export function reviewIsEmpty(review: Partial<StockSceneReview>): boolean {
  return review.excluded == null && review.correctedCount == null;
}

export const StockSeriesSceneSchema = StockSceneSchema.extend({
  /** Count on the lot at each of `thresholds` (absent: not counted). */
  counts: z.array(z.number().int().nonnegative()).optional(),
  /**
   * Counts with the outline shrunk and grown by `edgeM` (the image's
   * stated positional accuracy): vehicles that a shift of the image by its
   * accuracy could move out of or into the lot. Per threshold, like
   * `counts`; absent without an outline.
   */
  edgeLow: z.array(z.number().int().nonnegative()).optional(),
  edgeHigh: z.array(z.number().int().nonnegative()).optional(),
  /** The edge margin used, metres. */
  edgeM: z.number().nonnegative().optional(),
  /**
   * Another listed image this one repeats (same vehicles at every
   * threshold): Esri published one picture under two dates. Counted once.
   */
  duplicateOf: StockSceneKeySchema.optional(),
  outline: StockOutlineSchema.optional(),
  /** Counted with another detector or smoothing, or on too small a capture. */
  stale: z.boolean().optional(),
  review: StockSceneReviewSchema.optional(),
});
export type StockSeriesScene = z.infer<typeof StockSeriesSceneSchema>;

/** States of a running or finished scan of one site. */
export const STOCK_SCAN_STATES = [
  "discovering",
  "scanning",
  "done",
  "cancelled",
  "failed",
] as const;
export type StockScanState = (typeof STOCK_SCAN_STATES)[number];

const IdSchema = z.string().min(1).max(200);

/** Progress of a scan, pushed to the renderer on every step. */
export const StockScanProgressSchema = z.object({
  sessionId: IdSchema,
  siteId: IdSchema,
  state: z.enum(STOCK_SCAN_STATES),
  /** Images counted in this run, and how many it set out to count. */
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  /** The image being counted now. */
  current: StockSceneKeySchema.optional(),
  /** Why the run stopped (state `failed`): a code, then English detail. */
  error: z.string().max(500).optional(),
});
export type StockScanProgress = z.infer<typeof StockScanProgressSchema>;

/** The site's series with its scan state. */
export const StockSeriesSchema = z.object({
  /** Newest capture first. */
  scenes: z.array(StockSeriesSceneSchema),
  /** When the images were last looked up. */
  discoveredAt: z.string().nullable(),
  /** The scan of this site, while it runs or as it ended in this app run. */
  job: StockScanProgressSchema.nullable(),
});
export type StockSeries = z.infer<typeof StockSeriesSchema>;

/** The vehicles of one scene on the lot, per threshold, for the map. */
export const StockSceneBoxesSchema = z.object({
  key: StockSceneKeySchema,
  thresholds: z.array(z.number().min(0).max(1)).min(1).max(256),
  threshold: z.number().min(0).max(1),
  boxes: z.array(VehicleSweepBoxSchema),
  counts: z.array(z.number().int().nonnegative()),
  image: ImageryCandidateSchema,
});
export type StockSceneBoxes = z.infer<typeof StockSceneBoxesSchema>;

/**
 * Codes that start the error of a refused scan, so the renderer can say in
 * the UI language why nothing was counted ("CODE: English detail").
 */
export const STOCK_SCAN_NEEDS_MODEL = "STOCK_SCAN_NEEDS_MODEL";
export const STOCK_SCAN_NO_IMAGES = "STOCK_SCAN_NO_IMAGES";
export const STOCK_SCAN_BUSY = "STOCK_SCAN_BUSY";

/**
 * A scene's count at `threshold` (the nearest swept one), or null. A count
 * made by hand (`review.correctedCount`) replaces the detector's at every
 * threshold.
 */
export function sceneCountAt(
  scene: Pick<StockSeriesScene, "counts" | "thresholds" | "standard"> & {
    review?: StockSceneReview;
  },
  threshold: number | null,
): number | null {
  if (scene.review?.correctedCount != null) return scene.review.correctedCount;
  const { counts, thresholds } = scene;
  if (!counts || !thresholds || counts.length !== thresholds.length)
    return null;
  const wanted = threshold ?? scene.standard;
  if (wanted == null) return null;
  let index = 0;
  for (let i = 1; i < thresholds.length; i++) {
    if (
      Math.abs(thresholds[i] - wanted) < Math.abs(thresholds[index] - wanted)
    ) {
      index = i;
    }
  }
  return counts[index] ?? null;
}

// --- Scene identity ----------------------------------------------------------

/**
 * Who flew or shot an image, coarsely: one satellite operator under its
 * changing names, a state survey, or the named source. Esri files one
 * satellite pass under several collection names ("Vivid", "Metro") and
 * zooms; the same pass must count once.
 */
export function sceneFamily(image: ImageryCandidate): string {
  // Kept apart from Esri's copy of the same flight ("survey"): the stock
  // range reads the Esri scenes as before, the series marks the copy
  // (`surveyCopyOf`).
  if (image.kind === "state-dop") return `survey:${image.state ?? "de"}`;
  const source = (image.esri?.source ?? "").toLowerCase();
  if (/vantor|maxar|digitalglobe|worldview|geoeye/.test(source)) return "maxar";
  if (/airbus|pleiades|pléiades|spot/.test(source)) return "airbus";
  if (
    /geobasis|landesamt|land |vermessung|lgln|lvermgeo|ldbv|bkg|geoportal|dop/.test(
      source,
    )
  )
    return "survey";
  const first = source
    .replace(/[^a-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)[0];
  return first || "unknown";
}

/**
 * The identity of a captured image: its capture date and family. Two
 * versions or zooms that show the same capture share it; an undated image
 * is only itself (its version and zoom).
 */
export function sceneKey(image: ImageryCandidate): string {
  if (image.capturedAt) return `${image.capturedAt}|${sceneFamily(image)}`;
  if (image.wayback) return `release:${image.wayback.release}:z${image.zoom}`;
  return `id:${image.id}`;
}

/** Whether `a` is the better copy of one capture: finer, then larger zoom. */
function betterCopy(a: ImageryCandidate, b: ImageryCandidate): boolean {
  const ra = a.resolutionM ?? Infinity;
  const rb = b.resolutionM ?? Infinity;
  if (ra !== rb) return ra < rb;
  return a.zoom > b.zoom;
}

/** One image per capture (`sceneKey`), the sharpest copy, in input order. */
export function distinctScenes(
  candidates: readonly ImageryCandidate[],
): ImageryCandidate[] {
  const byKey = new Map<string, ImageryCandidate>();
  for (const c of candidates) {
    const key = sceneKey(c);
    const held = byKey.get(key);
    if (!held || betterCopy(c, held)) byKey.set(key, c);
  }
  const kept = new Set(byKey.values());
  return candidates.filter((c) => kept.has(c));
}

// --- Comparability -----------------------------------------------------------

/**
 * Coarsest images that still count as "coarse" (comparable after
 * validation); beyond this an image is shown only. The detector is trained
 * on 0.10–0.20 m orthophotos; satellite scenes of 0.3–0.5 m lose vehicles.
 */
export const COARSE_MAX_RESOLUTION_M = 0.31;

/**
 * How far an image's count can be compared with the others:
 * - `comparable`: sharp enough for the detector (≤ 0.25 m), every tile
 *   loaded at the image's zoom, roofs masked: enters the figures;
 * - `coarse`: up to 0.31 m, or counted without roof mask or a zoom below
 *   the image's own: drawn, kept out of the figures;
 * - `display`: coarser, undated or with tiles missing: shown only.
 */
export type Comparability = "comparable" | "coarse" | "display";

export function sceneComparability(
  scene: Pick<
    StockScene,
    "image" | "status" | "tileCoverage" | "captureZoom" | "roofMask"
  > & { duplicateOf?: string; review?: StockSceneReview },
): Comparability | null {
  if (scene.status !== "done") return null;
  if (scene.duplicateOf || scene.review?.excluded) return "display";
  const { image } = scene;
  const resolution = image.resolutionM;
  if (
    !image.capturedAt ||
    resolution == null ||
    resolution > COARSE_MAX_RESOLUTION_M ||
    (scene.tileCoverage != null && scene.tileCoverage < 1)
  ) {
    return "display";
  }
  const coarserZoom =
    scene.captureZoom != null &&
    scene.captureZoom < Math.min(DETECTION_ZOOM, image.zoom);
  if (
    resolution > DETECTION_MAX_RESOLUTION_M ||
    scene.roofMask == null ||
    coarserZoom
  ) {
    return "coarse";
  }
  return "comparable";
}

// --- Date precision and positional accuracy ----------------------------------

/** How exact a capture date is. */
export type CapturePrecision = "day" | "month" | "year";

/**
 * How exact an image's capture date is. Survey orthophotos in Esri's
 * archive often carry a nominal date: the first of a month (the flight
 * season) or of the year. Satellite passes and the state flight indexes
 * give the day. Null without a date.
 */
export function capturePrecision(
  image: ImageryCandidate,
): CapturePrecision | null {
  const date = image.capturedAt;
  if (!date) return null;
  // The archives' flight indexes file a flight season as its first day
  // now and then (NRW 2023: "2023-03-01"); the current services' dates
  // are the day.
  const nominalPossible =
    image.kind === "state-dop"
      ? image.archive === true
      : sceneFamily(image) === "survey";
  if (!nominalPossible) return "day";
  if (date.slice(5, 10) === "01-01") return "year";
  if (date.slice(8, 10) === "01") return "month";
  return "day";
}

/**
 * The state archive flight an Esri survey image copies. Esri files the
 * state's aerial under its day or, often, under the first day of a month
 * or year, and that nominal month need not be the flight's (Siegburg:
 * Esri "2023-03-01", the state's index 4 May 2023, the same 57 vehicles).
 * The archive holds one flight per year at a point, so a nominal date
 * matches the flight of its year and a day matches the same day. Counted
 * both, one flight would weigh twice in the series.
 */
export function surveyCopyOf(
  image: ImageryCandidate,
  archive: readonly ImageryCandidate[],
): ImageryCandidate | undefined {
  if (image.kind === "state-dop" || sceneFamily(image) !== "survey") {
    return undefined;
  }
  const precision = capturePrecision(image);
  if (!precision) return undefined;
  const prefix = image.capturedAt!.slice(0, precision === "day" ? 10 : 4);
  return archive.find(
    (a) =>
      a.kind === "state-dop" &&
      a.archive === true &&
      a.capturedAt?.startsWith(prefix) === true,
  );
}

/** Edge margin without a stated accuracy, and its bounds (metres). */
export const EDGE_MARGIN_DEFAULT_M = 3;
export const EDGE_MARGIN_MIN_M = 1;
export const EDGE_MARGIN_MAX_M = 10;
/** Esri files an unknown accuracy as a large sentinel (99999). */
const ACCURACY_UNKNOWN_ABOVE_M = 100;

/** The image's stated positional accuracy in metres, or null. */
export function statedAccuracyM(image: ImageryCandidate): number | null {
  const accuracy = image.esri?.accuracyM;
  return accuracy != null && accuracy > 0 && accuracy < ACCURACY_UNKNOWN_ABOVE_M
    ? accuracy
    : null;
}

/**
 * How far a vehicle near the outline may lie on the wrong side of it: the
 * image's stated positional accuracy, within 1–10 m (3 m without one).
 * Replaces co-registering the images: a shift of the image by its accuracy
 * moves vehicles within this margin in or out of the lot.
 */
export function edgeMarginM(image: ImageryCandidate): number {
  const accuracy = statedAccuracyM(image) ?? EDGE_MARGIN_DEFAULT_M;
  return Math.min(EDGE_MARGIN_MAX_M, Math.max(EDGE_MARGIN_MIN_M, accuracy));
}

// --- Uncertainty band ------------------------------------------------------------

/** Threshold step either side of the shown one for the band. */
export const BAND_THRESHOLD_DELTA = 0.1;

/** Index of the swept threshold nearest `wanted`. */
export function nearestIndex(
  thresholds: readonly number[],
  wanted: number,
): number {
  let index = 0;
  for (let i = 1; i < thresholds.length; i++) {
    if (Math.abs(thresholds[i] - wanted) < Math.abs(thresholds[index] - wanted))
      index = i;
  }
  return index;
}

/**
 * The range a scene's count could plausibly take: from the count at the
 * threshold 0.10 higher inside the shrunk outline, to the count at the
 * threshold 0.10 lower inside the grown outline. It says how much of the
 * count rests on borderline detections and vehicles at the lot edge; it
 * is not a statistical confidence interval.
 */
export function sceneBandAt(
  scene: Pick<
    StockSeriesScene,
    "counts" | "thresholds" | "standard" | "edgeLow" | "edgeHigh"
  > & { review?: StockSceneReview },
  threshold: number | null,
): { low: number; high: number } | null {
  // A count by hand has no detector range.
  if (scene.review?.correctedCount != null) return null;
  const { counts, thresholds } = scene;
  if (!counts || !thresholds || counts.length !== thresholds.length)
    return null;
  const wanted = threshold ?? scene.standard;
  if (wanted == null) return null;
  const lows = scene.edgeLow?.length === counts.length ? scene.edgeLow : counts;
  const highs =
    scene.edgeHigh?.length === counts.length ? scene.edgeHigh : counts;
  const low = lows[nearestIndex(thresholds, wanted + BAND_THRESHOLD_DELTA)];
  const high = highs[nearestIndex(thresholds, wanted - BAND_THRESHOLD_DELTA)];
  const count = counts[nearestIndex(thresholds, wanted)];
  return { low: Math.min(low, count), high: Math.max(high, count) };
}

// --- Outlines over time --------------------------------------------------------

/** The outlines a series is counted with: today's and earlier periods. */
export const StockOutlinesSchema = z.object({
  current: BoundaryGeometrySchema.nullable(),
  periods: z.array(BoundaryPeriodSchema).max(BOUNDARY_PERIODS_MAX),
});
export type StockOutlines = z.infer<typeof StockOutlinesSchema>;

/**
 * The outline an image is counted inside: the earliest period whose end
 * lies after the capture date, else today's. An undated image uses today's.
 */
export function outlineFor(
  capturedAt: string | null,
  current: BoundaryResult["polygon"] | null,
  periods: readonly BoundaryPeriod[],
): { polygon: BoundaryResult["polygon"] | null; outline: StockOutline } {
  if (capturedAt) {
    const day = capturedAt.slice(0, 10);
    const period = [...periods]
      .sort((a, b) => a.until.localeCompare(b.until))
      .find((p) => day < p.until);
    if (period) {
      return {
        polygon: period.polygon,
        outline: { kind: "period", until: period.until },
      };
    }
  }
  return {
    polygon: current,
    outline: { kind: current ? "current" : "none" },
  };
}

// --- Figures -------------------------------------------------------------------

/** One counted image in the figures. */
export interface SeriesPoint {
  key: string;
  capturedAt: string | null;
  count: number;
}

/**
 * How far the comparable images carry a statement about the stock:
 * fewer than 3 not enough for a peak, 3–7 indicative, 8 or more spread
 * over at least 5 years supported.
 */
export type EvidenceGrade = "insufficient" | "indicative" | "supported";
export const EVIDENCE_MIN_IMAGES = 3;
export const EVIDENCE_SUPPORTED_IMAGES = 8;
export const EVIDENCE_SUPPORTED_YEARS = 5;
/** A second image within this share below the highest confirms it. */
export const PEAK_CONFIRM_SHARE = 0.2;

export interface SeriesFigures {
  /** Images found, counted (done), comparable, failed, waiting. */
  images: number;
  counted: number;
  comparable: number;
  failed: number;
  queued: number;
  /** Images the user left out of the figures. */
  excluded: number;
  /** Median count of the comparable images: the typical stock. */
  typical: number | null;
  /** Highest and lowest count among the comparable images. */
  highest: SeriesPoint | null;
  lowest: SeriesPoint | null;
  /**
   * Whether another comparable image comes within 20 % of the highest
   * count: then it is a confirmed peak, otherwise a single observation.
   * Null without a highest count.
   */
  peakConfirmed: boolean | null;
  /** Years between the oldest and the newest comparable image. */
  spanYears: number | null;
  grade: EvidenceGrade;
}

/** The evidence grade of `n` comparable images over `spanYears`. */
export function evidenceGrade(
  n: number,
  spanYears: number | null,
): EvidenceGrade {
  if (n < EVIDENCE_MIN_IMAGES) return "insufficient";
  if (
    n >= EVIDENCE_SUPPORTED_IMAGES &&
    spanYears != null &&
    spanYears >= EVIDENCE_SUPPORTED_YEARS
  ) {
    return "supported";
  }
  return "indicative";
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * The series' figures at `threshold` (null: each image's own standard).
 * Only comparable images enter typical, highest and lowest: a coarse or
 * partial image would set them by how it was captured, not by the stock.
 */
export function seriesFigures(
  scenes: readonly StockSeriesScene[],
  threshold: number | null,
): SeriesFigures {
  const points: SeriesPoint[] = [];
  let counted = 0;
  for (const scene of scenes) {
    if (scene.status !== "done") continue;
    counted++;
    // A count by hand does not go stale with the detector.
    const stale = scene.stale && scene.review?.correctedCount == null;
    if (stale || sceneComparability(scene) !== "comparable") continue;
    const count = sceneCountAt(scene, threshold);
    if (count == null) continue;
    points.push({ key: scene.key, capturedAt: scene.image.capturedAt, count });
  }
  const pick = (
    better: (a: number, b: number) => boolean,
  ): SeriesPoint | null =>
    points.reduce<SeriesPoint | null>(
      (best, p) => (best == null || better(p.count, best.count) ? p : best),
      null,
    );
  const highest = pick((a, b) => a > b);
  const peakConfirmed = highest
    ? points.some(
        (p) =>
          p.key !== highest.key &&
          p.count >= highest.count * (1 - PEAK_CONFIRM_SHARE),
      )
    : null;
  const times = points
    .map((p) => (p.capturedAt ? Date.parse(p.capturedAt) : NaN))
    .filter((t) => Number.isFinite(t));
  const spanYears =
    times.length > 0
      ? (Math.max(...times) - Math.min(...times)) / (365.25 * 86_400_000)
      : null;
  return {
    images: scenes.length,
    counted,
    comparable: points.length,
    failed: scenes.filter((s) => s.status === "failed").length,
    queued: scenes.filter((s) => s.status === "queued").length,
    excluded: scenes.filter((s) => s.review?.excluded).length,
    typical: points.length > 0 ? median(points.map((p) => p.count)) : null,
    highest,
    lowest: pick((a, b) => a < b),
    peakConfirmed,
    spanYears,
    grade: evidenceGrade(points.length, spanYears),
  };
}

/** One calendar year of the series, for the year-by-year view. */
export interface StockYear {
  year: number;
  /** Comparable images of the year, oldest first: they set the figures. */
  comparable: SeriesPoint[];
  /** Other counted images of the year: coarse, partial or outdated. */
  other: SeriesPoint[];
  /** Highest comparable count of the year; null without one. */
  highest: SeriesPoint | null;
}

/**
 * The counted images by year of capture, at `threshold`, with the same
 * rules as `seriesFigures`: every year from the oldest to the newest dated
 * image, years without an image included (empty), so gaps stay visible.
 * Undated images have no year and are left out.
 */
export function stockByYear(
  scenes: readonly StockSeriesScene[],
  threshold: number | null,
): StockYear[] {
  const byYear = new Map<number, StockYear>();
  for (const scene of scenes) {
    if (scene.status !== "done") continue;
    const comparability = sceneComparability(scene);
    const count = sceneCountAt(scene, threshold);
    const capturedAt = scene.image.capturedAt;
    if (comparability == null || count == null || !capturedAt) continue;
    const year = Number(capturedAt.slice(0, 4));
    if (!Number.isInteger(year)) continue;
    const entry = byYear.get(year) ?? {
      year,
      comparable: [],
      other: [],
      highest: null,
    };
    const point = { key: scene.key, capturedAt, count };
    const stale = scene.stale && scene.review?.correctedCount == null;
    if (comparability === "comparable" && !stale) {
      entry.comparable.push(point);
      if (!entry.highest || count > entry.highest.count) entry.highest = point;
    } else {
      entry.other.push(point);
    }
    byYear.set(year, entry);
  }
  if (byYear.size === 0) return [];
  const byDate = (a: SeriesPoint, b: SeriesPoint): number =>
    (a.capturedAt ?? "").localeCompare(b.capturedAt ?? "");
  const years = [...byYear.keys()];
  const out: StockYear[] = [];
  for (let y = Math.min(...years); y <= Math.max(...years); y++) {
    const entry = byYear.get(y);
    out.push(
      entry
        ? {
            ...entry,
            comparable: entry.comparable.sort(byDate),
            other: entry.other.sort(byDate),
          }
        : { year: y, comparable: [], other: [], highest: null },
    );
  }
  return out;
}

/** Within this share either way, the stock counts as unchanged. */
export const TREND_STEADY_SHARE = 0.1;

/** How the highest comparable count of the first year compares with the last. */
export interface StockTrend {
  from: { year: number; count: number };
  to: { year: number; count: number };
  /** Change as a share of the first year (0.25: +25 %); null from zero. */
  change: number | null;
  direction: "up" | "down" | "steady";
}

/**
 * The first and the last year with a comparable image, compared by their
 * highest count. A plain comparison of two years, not a fitted trend: one
 * busy or empty day at either end moves it. Null with fewer than two such
 * years.
 */
export function stockTrend(years: readonly StockYear[]): StockTrend | null {
  const withCount = years.filter((y) => y.highest != null);
  if (withCount.length < 2) return null;
  const first = withCount[0];
  const last = withCount[withCount.length - 1];
  const from = { year: first.year, count: first.highest!.count };
  const to = { year: last.year, count: last.highest!.count };
  const change = from.count > 0 ? (to.count - from.count) / from.count : null;
  const direction =
    change == null
      ? to.count > 0
        ? "up"
        : "steady"
      : Math.abs(change) <= TREND_STEADY_SHARE
        ? "steady"
        : change > 0
          ? "up"
          : "down";
  return { from, to, change, direction };
}

// --- Used area -------------------------------------------------------------------

/** Cell size of the used-area grid (metres): tolerates residual shift. */
export const USED_AREA_CELL_M = 5;

/**
 * How often each 5 m cell of the lot held a vehicle, over the comparable
 * orthophotos of the series. A plausibility check of where vehicles stand,
 * never a capacity: it only sees the days an image exists.
 */
export const UsedAreaSchema = z.object({
  cellM: z.number().positive(),
  /** South-west corner of cell (0, 0): the site point. */
  originLat: z.number().min(-90).max(90),
  originLon: z.number().min(-180).max(180),
  /** Orthophotos the grid counts. */
  images: z.number().int().nonnegative(),
  cells: z
    .array(
      z.object({
        i: z.number().int(),
        j: z.number().int(),
        /** Images with at least one vehicle in the cell. */
        hits: z.number().int().positive(),
      }),
    )
    .max(50_000),
});
export type UsedArea = z.infer<typeof UsedAreaSchema>;

/**
 * Whether a scene enters the used-area grid: a comparable aerial survey
 * (the state's or Esri's copy of one), counted by the detector. Satellite
 * scenes are left out: their positions are too coarse for 5 m cells.
 */
export function usedAreaScene(scene: StockSeriesScene): boolean {
  return (
    sceneComparability(scene) === "comparable" &&
    !scene.stale &&
    scene.review?.correctedCount == null &&
    sceneFamily(scene.image).startsWith("survey")
  );
}

// --- Export and ranking -----------------------------------------------------------

/**
 * Whether an image's count may leave the app (site report): the states' own
 * orthophotos, published under open licences (dl-de/zero-2-0 in NRW, CC BY
 * 4.0 in Bavaria). Esri's terms on automated counting of Wayback imagery and
 * on passing derived counts on are not settled, so counts from Esri images,
 * Esri's copies of state flights included, stay in the app.
 */
export function exportableScene(
  scene: Pick<StockSeriesScene, "image">,
): boolean {
  return scene.image.kind === "state-dop";
}

/** What a site's highest count is set against in the ranking. */
export const SERIES_REFERENCES = ["basis", "declared"] as const;
export type SeriesReference = (typeof SERIES_REFERENCES)[number];

/**
 * Vehicles a declared portfolio value stands for at the given value per
 * vehicle; null without a declared value or a vehicle value.
 */
export function declaredVehicles(
  assetValue: number | undefined,
  vehicleValueEur: number,
): number | null {
  if (assetValue == null || assetValue <= 0 || vehicleValueEur <= 0) {
    return null;
  }
  return assetValue / vehicleValueEur;
}

/** The highest count as a multiple of the reference; null without either. */
export function highestAgainst(
  highest: number | null,
  reference: number | null,
): number | null {
  if (highest == null || reference == null || reference <= 0) return null;
  return highest / reference;
}

/**
 * Orders the ranking: the highest count furthest above its reference first
 * (where the stock seen on archived images most exceeds what the hail EAL
 * or the portfolio states), sites without a ratio last, by name.
 */
export function rankByRatio<T extends { ratio: number | null; name: string }>(
  rows: readonly T[],
): T[] {
  return [...rows].sort((a, b) => {
    if (a.ratio == null || b.ratio == null) {
      if (a.ratio != null) return -1;
      if (b.ratio != null) return 1;
    } else if (a.ratio !== b.ratio) {
      return b.ratio - a.ratio;
    }
    return a.name.localeCompare(b.name);
  });
}

/** One state flight in the site report. */
export interface ExportedSeriesRow {
  capturedAt: string | null;
  label: string;
  resolutionM: number | null;
  comparability: Comparability | null;
  /** At the scene's own standard threshold, or the hand count. */
  count: number | null;
  band: { low: number; high: number } | null;
  byHand: boolean;
  excluded: boolean;
}

/** What the site report prints of a series: the state flights only. */
export interface ExportedSeries {
  rows: ExportedSeriesRow[];
  /** Figures over the exported images alone. */
  figures: SeriesFigures;
  /** Counted images whose counts stay in the app (Esri). */
  withheld: number;
  /** Distinct attributions of the exported images, as their licence asks. */
  attributions: string[];
}

/**
 * The part of a series the site report may carry (`exportableScene`): the
 * counted state flights, newest first, at each image's standard threshold,
 * with figures over these images alone. Null when no state flight is
 * counted.
 */
export function exportedSeries(
  scenes: readonly StockSeriesScene[],
): ExportedSeries | null {
  const done = scenes.filter((s) => s.status === "done");
  const exported = done
    .filter(exportableScene)
    .sort((a, b) =>
      (b.image.capturedAt ?? "").localeCompare(a.image.capturedAt ?? ""),
    );
  if (exported.length === 0) return null;
  return {
    rows: exported.map((scene) => ({
      capturedAt: scene.image.capturedAt,
      label: scene.image.label,
      resolutionM: scene.image.resolutionM,
      comparability: sceneComparability(scene),
      count: sceneCountAt(scene, null),
      band: sceneBandAt(scene, null),
      byHand: scene.review?.correctedCount != null,
      excluded: scene.review?.excluded != null,
    })),
    figures: seriesFigures(exported, null),
    withheld: done.length - exported.length,
    attributions: [
      ...new Set(exported.map((s) => s.image.attribution).filter(Boolean)),
    ],
  };
}
