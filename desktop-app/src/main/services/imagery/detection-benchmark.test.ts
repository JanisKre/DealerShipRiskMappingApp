import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import {
  bootstrapMaeInterval,
  countMosaicLabels,
  evaluateDetectionBenchmark,
  groupMosaicLabels,
  type TileLabel,
} from "./detection-benchmark";

describe("detection benchmark", () => {
  it("calculates count error, bias, tolerance, and class MAE", () => {
    const result = evaluateDetectionBenchmark([
      {
        id: "a",
        expectedCount: 10,
        predictedCount: 11,
        expectedClassCounts: { car: 10 },
        predictedClassCounts: { car: 11 },
      },
      {
        id: "b",
        expectedCount: 20,
        predictedCount: 17,
        expectedClassCounts: { car: 18, van: 2 },
        predictedClassCounts: { car: 15, van: 2 },
      },
    ]);

    expect(result.countMae).toBe(2);
    expect(result.countBias).toBe(-1);
    expect(result.within10PctRate).toBe(0.5);
    expect(result.classMae.car).toBe(2);
    expect(result.classMae.van).toBeUndefined();
  });

  it("handles an empty benchmark explicitly", () => {
    expect(evaluateDetectionBenchmark([]).evaluatedSamples).toBe(0);
  });
});

/** An axis-aligned box as OBB corners, in tile coordinates. */
function box(
  row: number,
  col: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): TileLabel {
  return { row, col, corners: [x0, y0, x1, y0, x1, y1, x0, y1] };
}

describe("ground truth of a tile mosaic", () => {
  it("counts a vehicle cut by a vertical seam once", () => {
    expect(
      countMosaicLabels([
        box(0, 0, 0.97, 0.4, 1, 0.45),
        box(0, 1, 0, 0.4, 0.02, 0.45),
      ]),
    ).toBe(1);
  });

  it("counts a vehicle cut by a horizontal seam once", () => {
    expect(
      countMosaicLabels([
        box(0, 2, 0.3, 0.98, 0.34, 1),
        box(1, 2, 0.3, 0, 0.34, 0.05),
      ]),
    ).toBe(1);
  });

  it("keeps vehicles that only sit near the same seam apart", () => {
    expect(
      countMosaicLabels([
        // Different rows along the seam: two vehicles.
        box(0, 0, 0.97, 0.1, 1, 0.15),
        box(0, 1, 0, 0.6, 0.02, 0.65),
        // Not at the seam at all.
        box(0, 1, 0.5, 0.5, 0.55, 0.55),
        // Same place in a tile that is not a neighbour.
        box(2, 2, 0, 0.1, 0.02, 0.15),
      ]),
    ).toBe(4);
  });

  it("joins a vehicle split over four tiles at a corner", () => {
    expect(
      countMosaicLabels([
        box(0, 0, 0.98, 0.98, 1, 1),
        box(0, 1, 0, 0.98, 0.02, 1),
        box(1, 0, 0.98, 0, 1, 0.02),
        box(1, 1, 0, 0, 0.02, 0.02),
      ]),
    ).toBe(1);
  });

  it("keeps the vehicles of a slanted row along a seam apart", () => {
    // Three cars at 45 degrees across the seam. Every half also overlaps the
    // next car's half along it; they used to chain into one vehicle.
    const half = 0.021; // half a car's width along the seam
    const slanted = [0.2, 0.25, 0.3].flatMap((y): TileLabel[] => [
      {
        row: 0,
        col: 0,
        corners: [1, y - half, 1, y + half, 0.97, y - 0.03 + half].concat([
          0.97,
          y - 0.03 - half,
        ]),
      },
      {
        row: 0,
        col: 1,
        corners: [0, y - half, 0.03, y + 0.03 - half].concat([
          0.03,
          y + 0.03 + half,
          0,
          y + half,
        ]),
      },
    ]);
    expect(countMosaicLabels(slanted)).toBe(3);
  });

  it("joins a half with the best fitting half, not with a whole neighbour", () => {
    expect(
      groupMosaicLabels([
        box(0, 0, 0.95, 0.4, 1, 0.44),
        box(0, 1, 0, 0.4, 0.02, 0.44),
        // A car parked beside it that only touches the seam.
        box(0, 1, 0, 0.42, 0.06, 0.47),
      ]),
    ).toEqual([[0, 1], [2]]);
  });

  it("does not join two whole cars parked bumper to bumper at a seam", () => {
    expect(
      countMosaicLabels([
        box(0, 0, 0.92, 0.4, 0.992, 0.43),
        box(0, 1, 0.008, 0.4, 0.08, 0.43),
      ]),
    ).toBe(2);
  });

  // The same made-up lots are checked in training/tests/test_geometry.py, so
  // the training tools and this benchmark count alike.
  const fixture = JSON.parse(
    readFileSync(
      resolve(
        __dirname,
        "../../../../../training/tests/fixtures/seam-cases.json",
      ),
      "utf8",
    ),
  ) as {
    cases: Array<{
      name: string;
      vehicles: number;
      groups: number[][];
      labels: TileLabel[];
    }>;
  };

  it.each(fixture.cases)(
    "finds the same vehicles as the training tools: $name",
    ({ vehicles, groups, labels }) => {
      const sorted = (value: number[][]): number[][] =>
        [...value].sort((a, b) => a[0] - b[0]);
      const found = groupMosaicLabels(labels);
      expect(sorted(found)).toEqual(sorted(groups));
      // Only vehicles near a seam are in these cases, the hard ones.
      expect(Math.abs(found.length - vehicles)).toBeLessThanOrEqual(2);
    },
  );
});

describe("bootstrap interval of the MAE", () => {
  const samples = Array.from({ length: 20 }, (_, i) => ({
    id: `s${i}`,
    expectedCount: 50,
    predictedCount: 50 + (i % 5) * 2 - 4,
  }));

  it("is reproducible and contains the point estimate", () => {
    const first = bootstrapMaeInterval(samples);
    expect(bootstrapMaeInterval(samples)).toEqual(first);
    const mae = evaluateDetectionBenchmark(samples).countMae;
    expect(first.low).toBeLessThanOrEqual(mae);
    expect(first.high).toBeGreaterThanOrEqual(mae);
    expect(first.high).toBeGreaterThan(first.low);
  });

  it("is a point when every site has the same error", () => {
    const same = samples.map((s) => ({ ...s, predictedCount: 53 }));
    expect(bootstrapMaeInterval(same)).toEqual({ low: 3, high: 3 });
  });
});
