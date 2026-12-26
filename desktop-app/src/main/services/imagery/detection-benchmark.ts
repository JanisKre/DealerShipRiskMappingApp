import type {
  ClassCounts,
  DetectionEvaluation,
  DetectionResult,
} from "@shared/types";

export interface DetectionBenchmarkSample {
  id: string;
  expectedCount: number;
  predictedCount: number;
  expectedClassCounts?: Partial<ClassCounts>;
  predictedClassCounts?: Partial<ClassCounts>;
}

export interface DetectionBenchmarkResult extends DetectionEvaluation {
  samples: number;
  classMae: Partial<ClassCounts>;
}

/**
 * Evaluates count quality on a small, hand-labelled dealership set. The
 * benchmark is deliberately independent from ONNX so it can compare models,
 * thresholds, and imagery providers using the same samples.
 */
export function evaluateDetectionBenchmark(
  samples: DetectionBenchmarkSample[],
  dataset = "dealership-aerial-v1",
): DetectionBenchmarkResult {
  if (samples.length === 0) {
    return {
      dataset,
      evaluatedSamples: 0,
      countMae: 0,
      countBias: 0,
      within10PctRate: 0,
      evaluatedAt: new Date().toISOString(),
      samples: 0,
      classMae: {},
    };
  }

  const absoluteErrors = samples.map((s) =>
    Math.abs(s.predictedCount - s.expectedCount),
  );
  const relativeMatches = samples.filter((s) => {
    if (s.expectedCount === 0) return s.predictedCount === 0;
    return (
      Math.abs(s.predictedCount - s.expectedCount) / s.expectedCount <= 0.1
    );
  });
  // The product counts all supported detector classes as cars. Keep the
  // legacy shape readable, but benchmark only the user-facing category.
  const classes = ["car"] as const;
  const classMae = Object.fromEntries(
    classes.flatMap((vehicleClass) => {
      const values = samples
        .filter((s) => s.expectedClassCounts && s.predictedClassCounts)
        .map((s) =>
          Math.abs(
            (s.predictedClassCounts?.[vehicleClass] ?? 0) -
              (s.expectedClassCounts?.[vehicleClass] ?? 0),
          ),
        );
      return values.length > 0 ? [[vehicleClass, round(mean(values))]] : [];
    }),
  ) as Partial<ClassCounts>;

  return {
    dataset,
    evaluatedSamples: samples.length,
    countMae: round(mean(absoluteErrors)),
    countBias: round(
      mean(samples.map((s) => s.predictedCount - s.expectedCount)),
    ),
    within10PctRate: round(relativeMatches.length / samples.length),
    evaluatedAt: new Date().toISOString(),
    samples: samples.length,
    classMae,
  };
}

/** Adds a benchmark result to a detection without changing its count output. */
export function withDetectionEvaluation(
  detection: DetectionResult,
  evaluation: DetectionEvaluation,
): DetectionResult {
  return { ...detection, evaluation };
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** One ground-truth box of a tile in an n×n grid of abutting tiles. */
export interface TileLabel {
  row: number;
  col: number;
  /**
   * Corner points normalised to the tile: x1 y1 x2 y2 … in drawing order. Four
   * corners, or three to eight where the tile edge cuts the box.
   */
  corners: number[];
}

/** How far a box may end before the seam and still reach it (4 px of a 640 px tile). */
const SEAM_TOLERANCE = 4 / 640;
/** Where a box is measured: this far inside its end (1 px). */
const SEAM_INSET = 1 / 640;
/** Two boxes meet when their cuts share at least this much of the shorter one. */
const SEAM_MIN_SHARED = 0.5;

type Point = readonly [number, number];
type Axis = 0 | 1;

/** The stretch of the line `axis` = `at` inside a convex polygon. */
function cutAt(
  polygon: readonly Point[],
  axis: Axis,
  at: number,
): [number, number] | null {
  const other: Axis = axis === 0 ? 1 : 0;
  const hits: number[] = [];
  polygon.forEach((b, i) => {
    const a = polygon[(i + polygon.length - 1) % polygon.length];
    if ((a[axis] - at) * (b[axis] - at) <= 0 && a[axis] !== b[axis]) {
      const share = (at - a[axis]) / (b[axis] - a[axis]);
      hits.push(a[other] + share * (b[other] - a[other]));
    }
  });
  return hits.length > 1 ? [Math.min(...hits), Math.max(...hits)] : null;
}

/**
 * Where a box meets the seam: its cut just inside the seam, or just inside its
 * own end when it stops short of the seam by no more than SEAM_TOLERANCE.
 */
function seamCut(
  polygon: readonly Point[],
  axis: Axis,
  seam: number,
  before: boolean,
): [number, number] | null {
  const values = polygon.map((p) => p[axis]);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const end = before ? Math.min(hi, seam) : Math.max(lo, seam);
  if (Math.abs(end - seam) > SEAM_TOLERANCE) return null;
  const inset = Math.min(SEAM_INSET, (before ? end - lo : hi - end) / 2);
  if (inset <= 0) return null;
  return cutAt(polygon, axis, before ? end - inset : end + inset);
}

/**
 * Which labels of a grid of abutting tiles are one vehicle: indices into
 * `labels`, grouped per vehicle. Labels are clipped to their tile, so a
 * vehicle on a seam is two boxes (four on a tile corner), while the app's
 * mosaic sees it whole.
 *
 * Two boxes in neighbouring tiles are one vehicle when both cut the seam at
 * the same place: the stretches where they meet it share at least half of the
 * shorter one. A box joins at most one box across each seam, the best fitting
 * pairs first. Comparing the boxes' whole extent instead, without that limit,
 * chained slanted rows into one vehicle (docs/detection-benchmark.md, "Seam
 * rule").
 *
 * training/geometry.py `seam_groups` is the same rule; both are tested on
 * training/tests/fixtures/seam-cases.json.
 */
export function groupMosaicLabels(labels: readonly TileLabel[]): number[][] {
  const ends = new Map<string, Array<{ i: number; cut: [number, number] }>>();
  labels.forEach((label, i) => {
    const polygon: Point[] = [];
    for (let k = 0; k + 1 < label.corners.length; k += 2) {
      polygon.push([
        label.col + label.corners[k],
        label.row + label.corners[k + 1],
      ]);
    }
    for (const axis of [0, 1] as const) {
      const cell = axis === 0 ? label.col : label.row;
      for (const before of [true, false]) {
        const cut = seamCut(polygon, axis, before ? cell + 1 : cell, before);
        if (!cut) continue;
        const key = `${label.row},${label.col},${axis},${before}`;
        ends.set(key, [...(ends.get(key) ?? []), { i, cut }]);
      }
    }
  });

  const pairs: Array<{ i: number; j: number; axis: Axis; fit: number }> = [];
  for (const [key, left] of ends) {
    const [row, col, axisText, before] = key.split(",");
    if (before !== "true") continue;
    const axis: Axis = axisText === "0" ? 0 : 1;
    const across =
      axis === 0
        ? `${row},${Number(col) + 1},0,false`
        : `${Number(row) + 1},${col},1,false`;
    for (const a of left) {
      for (const b of ends.get(across) ?? []) {
        const shared =
          Math.min(a.cut[1], b.cut[1]) - Math.max(a.cut[0], b.cut[0]);
        const shorter = Math.min(a.cut[1] - a.cut[0], b.cut[1] - b.cut[0]);
        if (shared <= 0 || shared < SEAM_MIN_SHARED * shorter) continue;
        const joint =
          Math.max(a.cut[1], b.cut[1]) - Math.min(a.cut[0], b.cut[0]);
        pairs.push({ i: a.i, j: b.i, axis, fit: shared / joint });
      }
    }
  }
  pairs.sort((p, q) => q.fit - p.fit || p.i - q.i || p.j - q.j);

  const parent = labels.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const taken = new Set<string>();
  for (const { i, j, axis } of pairs) {
    const after = `${axis}>${i}`;
    const before = `${axis}<${j}`;
    if (taken.has(after) || taken.has(before)) continue;
    taken.add(after).add(before);
    parent[find(i)] = find(j);
  }
  const groups = new Map<number, number[]>();
  labels.forEach((_, i) => {
    groups.set(find(i), [...(groups.get(find(i)) ?? []), i]);
  });
  return [...groups.values()];
}

/** Vehicles in a grid of abutting tiles; one that a seam cuts counts once. */
export function countMosaicLabels(labels: readonly TileLabel[]): number {
  return groupMosaicLabels(labels).length;
}

/**
 * Percentile bootstrap interval of the count MAE over sites, with a fixed
 * seed so a benchmark run is reproducible. With a few dozen sites the
 * interval is wide, and two models whose intervals overlap are not shown to
 * differ.
 */
export function bootstrapMaeInterval(
  samples: readonly DetectionBenchmarkSample[],
  options: { iterations?: number; seed?: number; level?: number } = {},
): { low: number; high: number } {
  const { iterations = 2000, seed = 20261121, level = 0.9 } = options;
  if (samples.length === 0) return { low: 0, high: 0 };
  const random = mulberry32(seed);
  const errors = samples.map((s) =>
    Math.abs(s.predictedCount - s.expectedCount),
  );
  const maes: number[] = [];
  for (let k = 0; k < iterations; k++) {
    let sum = 0;
    for (let i = 0; i < errors.length; i++) {
      sum += errors[Math.floor(random() * errors.length)];
    }
    maes.push(sum / errors.length);
  }
  maes.sort((a, b) => a - b);
  const at = (q: number): number =>
    maes[Math.min(maes.length - 1, Math.max(0, Math.floor(q * maes.length)))];
  return {
    low: round(at((1 - level) / 2)),
    high: round(at(1 - (1 - level) / 2)),
  };
}

/** Small deterministic PRNG (Mulberry32) for the bootstrap. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
