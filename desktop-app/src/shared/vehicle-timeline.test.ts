import { describe, expect, it } from "vitest";
import type {
  DetectionResult,
  VehicleTimeline,
  VehicleTimelineCount,
} from "./types";
import {
  attachVehicleTimeline,
  bucketVehicleCounts,
  describeVehicleTimeline,
  hasThresholdSweep,
  keptAtIndex,
  portfolioStockTrend,
  summarizeVehicleTimeline,
  sweepIndex,
  sweepThresholds,
  timelineAtThreshold,
} from "./vehicle-timeline";

function count(
  vehicleCount: number,
  capturedAt: string | null,
): VehicleTimelineCount {
  return {
    candidateId: `wayback:${vehicleCount}:z20`,
    capturedAt,
    resolutionM: 0.2,
    vehicleCount,
  };
}

const AT = "2026-10-13T00:00:00.000Z";

describe("summarizeVehicleTimeline", () => {
  it("takes the middle value for an odd number of counts", () => {
    expect(
      summarizeVehicleTimeline(
        [
          count(40, "2024-06-01"),
          count(12, "2020-07-01"),
          count(31, "2017-01-15"),
        ],
        AT,
      ),
    ).toMatchObject({ median: 31, min: 12, max: 40, computedAt: AT });
  });

  it("averages the two middle values for an even number of counts", () => {
    expect(
      summarizeVehicleTimeline(
        [count(10, null), count(20, null), count(31, null), count(50, null)],
        AT,
      )?.median,
    ).toBe(25.5);
  });

  it("returns null without counts", () => {
    expect(summarizeVehicleTimeline([], AT)).toBeNull();
  });
});

describe("describeVehicleTimeline", () => {
  it("states the date span, median and range", () => {
    const timeline = summarizeVehicleTimeline(
      [
        count(40, "2024-06-01"),
        count(12, "2020-07-01"),
        count(31, "2017-01-15"),
      ],
      AT,
    )!;
    expect(describeVehicleTimeline(timeline)).toBe(
      "Vehicle stock across 3 archived images (2017-01-15 to 2024-06-01): median 31, range 12–40. The exposure and the point EAL use the current count; the hail EAL detail shows the range.",
    );
  });

  it("handles a single or undated image", () => {
    expect(
      describeVehicleTimeline(
        summarizeVehicleTimeline([count(7, "2020-07-01")], AT)!,
      ),
    ).toContain("1 archived image (2020-07-01)");
    expect(
      describeVehicleTimeline(summarizeVehicleTimeline([count(7, null)], AT)!),
    ).toContain("(undated images)");
  });
});

describe("attachVehicleTimeline", () => {
  const detection: DetectionResult = {
    vehicleCount: 35,
    confidence: 0.8,
    model: "yolo",
    evidence: {
      source: "model",
      retrievedAt: AT,
      method: "yolo",
      confidence: 0.8,
      fallbackUsed: false,
      limitations: [
        "Vehicles counted on X",
        "Vehicle stock across 2 archived images (old): median 1, range 1–1. The exposure and the point EAL use the current count; the hail EAL detail shows the range.",
      ],
    },
  };

  it("stores the timeline, replaces the old summary line and keeps the count", () => {
    const timeline = summarizeVehicleTimeline([count(12, "2020-07-01")], AT)!;
    const next = attachVehicleTimeline(detection, timeline);
    expect(next.vehicleCount).toBe(35);
    expect(next.timeline).toBe(timeline);
    expect(next.evidence?.limitations).toEqual([
      "Vehicles counted on X",
      describeVehicleTimeline(timeline),
    ]);
  });
});

describe("sweepThresholds", () => {
  it("runs from 0.10 to 0.80 in steps of 0.01", () => {
    const thresholds = sweepThresholds(0.22);
    expect(thresholds).toHaveLength(71);
    expect(thresholds[0]).toBe(0.1);
    expect(thresholds.at(-1)).toBe(0.8);
    // Plain two-decimal values, so the standard is found by equality.
    expect(thresholds).toContain(0.22);
    expect(thresholds).toContain(0.3);
  });

  it("adds a standard threshold off the grid or outside it, in order", () => {
    expect(sweepThresholds(0.225).slice(12, 15)).toEqual([0.22, 0.225, 0.23]);
    expect(sweepThresholds(0.05)[0]).toBe(0.05);
    expect(sweepThresholds(0.9).at(-1)).toBe(0.9);
  });
});

describe("timelineAtThreshold", () => {
  const swept = {
    ...summarizeVehicleTimeline(
      [
        { ...count(40, "2024-06-01"), thresholdCounts: [55, 40, 22] },
        { ...count(12, "2020-07-01"), thresholdCounts: [30, 12, 3] },
        { ...count(31, "2017-01-15"), thresholdCounts: [33, 31, 30] },
      ],
      AT,
    )!,
    thresholds: [0.1, 0.22, 0.5],
    threshold: 0.22,
  };

  it("recounts every image at the nearest swept threshold", () => {
    const strict = timelineAtThreshold(swept, 0.48);
    expect(strict.threshold).toBe(0.5);
    expect(strict.counts.map((c) => c.vehicleCount)).toEqual([22, 3, 30]);
    expect(strict).toMatchObject({ median: 22, min: 3, max: 30 });
    // The stored timeline, which the risk model reads, is left alone.
    expect(swept.counts.map((c) => c.vehicleCount)).toEqual([40, 12, 31]);
    expect(swept.median).toBe(31);
  });

  it("returns the stored timeline at its own threshold", () => {
    expect(timelineAtThreshold(swept, 0.22)).toBe(swept);
    expect(timelineAtThreshold(swept, 0.25)).toBe(swept);
  });

  it("leaves a timeline counted before the sweep as it is", () => {
    const old = summarizeVehicleTimeline([count(40, "2024-06-01")], AT)!;
    expect(hasThresholdSweep(old)).toBe(false);
    expect(timelineAtThreshold(old, 0.5)).toBe(old);
    // One image without its counts per threshold: no recount for any.
    const partial = {
      ...swept,
      counts: [swept.counts[0], count(12, "2020-07-01")],
    };
    expect(hasThresholdSweep(partial)).toBe(false);
    expect(hasThresholdSweep(swept)).toBe(true);
  });
});

describe("bucketVehicleCounts", () => {
  const counts = [
    count(40, "2024-06-01"),
    count(20, "2024-09-15"),
    count(90, "2024-11-02"),
    count(12, "2020-07-01"),
    count(31, "2017-01-15"),
    count(99, null),
  ];

  it("groups by calendar year, oldest first, without empty years", () => {
    const buckets = bucketVehicleCounts(counts, 1, "median");
    expect(
      buckets.map((b) => [b.fromYear, b.toYear, b.value, b.images]),
    ).toEqual([
      [2017, 2017, 31, 1],
      [2020, 2020, 12, 1],
      [2024, 2024, 40, 3],
    ]);
    expect(buckets[2]).toMatchObject({ min: 20, max: 90 });
    // Drawn at the mean capture time of its images: one image, its date.
    expect(new Date(buckets[0].at).toISOString().slice(0, 10)).toBe(
      "2017-01-15",
    );
    expect(new Date(buckets[2].at).toISOString().slice(0, 10)).toBe(
      "2024-08-26",
    );
  });

  it("takes the mean when asked for it", () => {
    expect(bucketVehicleCounts(counts, 1, "mean").at(-1)?.value).toBe(50);
  });

  it("spans several years from the year of the oldest image", () => {
    expect(
      bucketVehicleCounts(counts, 2, "median").map((b) => [
        b.fromYear,
        b.toYear,
        b.images,
      ]),
    ).toEqual([
      [2017, 2018, 1],
      [2019, 2020, 1],
      [2023, 2024, 3],
    ]);
  });

  it("has no bucket without a dated image", () => {
    expect(bucketVehicleCounts([count(5, null)], 1, "median")).toEqual([]);
  });
});

describe("sweepIndex and keptAtIndex", () => {
  it("finds the nearest swept threshold, the lower one on a tie", () => {
    const thresholds = [0.1, 0.2, 0.225, 0.3];
    expect(sweepIndex(thresholds, 0.21)).toBe(1);
    expect(sweepIndex(thresholds, 0.22)).toBe(2);
    expect(sweepIndex(thresholds, 0.15)).toBe(0);
    expect(sweepIndex(thresholds, 0.05)).toBe(0);
    expect(sweepIndex(thresholds, 0.9)).toBe(3);
  });

  it("reads one bit of a bitset, also past the first word", () => {
    expect(keptAtIndex([0b101], 0)).toBe(true);
    expect(keptAtIndex([0b101], 1)).toBe(false);
    expect(keptAtIndex([0, 0b10], 33)).toBe(true);
    expect(keptAtIndex([0xffffffff], 31)).toBe(true);
    // A shorter bitset holds nothing beyond its words.
    expect(keptAtIndex([0xffffffff], 40)).toBe(false);
  });
});

describe("portfolioStockTrend", () => {
  /** A site's counts per capture date, at thresholds [0.2, 0.3] if swept. */
  function site(
    counts: Array<[string, number] | [string, number, number[]]>,
  ): VehicleTimeline {
    const swept = counts.every((c) => c.length === 3);
    const timeline = summarizeVehicleTimeline(
      counts.map(([at, n, perThreshold]) => ({
        ...count(n, at),
        ...(perThreshold ? { thresholdCounts: perThreshold } : {}),
      })),
      AT,
    )!;
    return swept
      ? { ...timeline, thresholds: [0.2, 0.3], threshold: 0.2 }
      : { ...timeline, threshold: 0.2 };
  }

  // Site A: usual stock 100; site B: usual stock 10. A sum per year would
  // be A's size; the index shows both lots were fuller in 2020.
  const a = site([
    ["2016-05-01", 100, [100, 90]],
    ["2018-05-01", 100, [100, 80]],
    ["2020-05-01", 120, [120, 60]],
  ]);
  const b = site([
    ["2018-07-01", 10, [10, 10]],
    ["2020-07-01", 15, [15, 15]],
    ["2021-07-01", 5, [5, 5]],
  ]);

  it("compares each site with its own usual stock, per year", () => {
    const trend = portfolioStockTrend([a, b], null, 1, "median");
    expect(trend).toMatchObject({ sites: 2, withoutSweep: 0, withoutStock: 0 });
    expect(
      trend.buckets.map((bucket) => [
        bucket.fromYear,
        bucket.sites,
        Math.round(bucket.index * 100),
        bucket.vehicles,
      ]),
    ).toEqual([
      [2016, 1, 100, 100],
      [2018, 2, 100, 110],
      // A at 120 % and B at 150 % of their usual stock: median 135 %.
      [2020, 2, 135, 135],
      [2021, 1, 50, 5],
    ]);
    expect(trend.buckets[2]).toMatchObject({ minIndex: 1.2, maxIndex: 1.5 });
  });

  it("lines the sites' buckets up from the oldest image of all", () => {
    // From 2016 in steps of two years: 2016–17, 2018–19, 2020–21.
    const trend = portfolioStockTrend([a, b], null, 2, "mean");
    expect(
      trend.buckets.map((bucket) => [
        bucket.fromYear,
        bucket.toYear,
        bucket.sites,
        bucket.images,
      ]),
    ).toEqual([
      [2016, 2017, 1, 1],
      [2018, 2019, 2, 2],
      [2020, 2021, 2, 3],
    ]);
    // A 120 %, B (15 + 5) / 2 = 10 against 10: 100 %; mean 110 %.
    expect(trend.buckets[2].index).toBeCloseTo(1.1, 10);
  });

  it("recounts every site at the threshold, against its usual stock there", () => {
    const trend = portfolioStockTrend([a, b], 0.3, 1, "median");
    // A at 0.3: 90, 80, 60, median 80; 2020 is 75 % of that.
    const of2020 = trend.buckets.find((bucket) => bucket.fromYear === 2020)!;
    expect(of2020.minIndex).toBeCloseTo(0.75, 10);
  });

  it("leaves out what cannot be recounted or has no stock", () => {
    const old = site([
      ["2019-01-01", 30],
      ["2020-01-01", 40],
    ]);
    const empty = site([
      ["2019-01-01", 0, [0, 0]],
      ["2020-01-01", 0, [0, 0]],
    ]);
    // At its own threshold a site counted before the sweep still counts.
    expect(portfolioStockTrend([old], 0.2, 1, "median").sites).toBe(1);
    expect(
      portfolioStockTrend([old, empty, a], 0.3, 1, "median"),
    ).toMatchObject({ sites: 1, withoutSweep: 1, withoutStock: 1 });
    expect(portfolioStockTrend([], null, 1, "median").buckets).toEqual([]);
  });
});
