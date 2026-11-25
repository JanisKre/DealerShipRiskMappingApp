import { describe, expect, it } from "vitest";
import type { DetectionResult, VehicleTimelineCount } from "./types";
import {
  attachVehicleTimeline,
  bucketVehicleCounts,
  describeVehicleTimeline,
  hasThresholdSweep,
  summarizeVehicleTimeline,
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
