import { describe, expect, it } from "vitest";
import {
  boundaryNeedsReview,
  boundaryReviewReasons,
  MAX_UNEXPLAINED_OUTSIDE_VEHICLES,
} from "./boundary-review";
import { DEFAULT_RISK_PARAMETERS } from "./parameters";
import type { BoundaryQuality, BoundaryResult } from "./types";

const SQUARE: BoundaryResult["polygon"] = {
  type: "Polygon",
  coordinates: [
    [
      [13.0, 52.0],
      [13.001, 52.0],
      [13.001, 52.001],
      [13.0, 52.001],
      [13.0, 52.0],
    ],
  ],
};

/** A result that passes every clause, so each case can fail exactly one. */
function cleanQuality(patch: Partial<BoundaryQuality> = {}): BoundaryQuality {
  return {
    geometryValid: true,
    pointRelation: "inside",
    sourceAgreement: 0.8,
    areaPlausibility: 0.9,
    boundaryFit: 1,
    top2Margin: 0.5,
    reasons: [],
    ...patch,
  };
}

function clean(patch: Partial<BoundaryResult> = {}): BoundaryResult {
  return {
    source: "osm",
    role: "operationalLot",
    polygon: SQUARE,
    areaSqm: 8_000,
    confidence: 0.9,
    quality: cleanQuality(),
    ...patch,
  };
}

describe("boundaryNeedsReview", () => {
  it("accepts a well-supported operational lot", () => {
    expect(boundaryNeedsReview(clean(), DEFAULT_RISK_PARAMETERS)).toBe(false);
  });

  const cases: Array<[string, BoundaryResult]> = [
    ["synthetic fallback", clean({ source: "synthetic" })],
    ["role is not an operational lot", clean({ role: "parcel" })],
    ["confidence below threshold", clean({ confidence: 0.5 })],
    [
      "top-2 margin too narrow",
      clean({ quality: cleanQuality({ top2Margin: 0.01 }) }),
    ],
    [
      "reference point outside the ring",
      clean({ quality: cleanQuality({ pointRelation: "outside" }) }),
    ],
    [
      "no corroborating source",
      clean({ quality: cleanQuality({ sourceAgreement: 0 }) }),
    ],
    [
      "implausible area",
      clean({ quality: cleanQuality({ areaPlausibility: 0.1 }) }),
    ],
    [
      "outline barely backed by physical edges",
      clean({ quality: cleanQuality({ barrierSupport: 0.05 }) }),
    ],
    [
      "growth truncated by the area cap",
      clean({ quality: cleanQuality({ stoppedBy: "areaCap" }) }),
    ],
    [
      "growth truncated by the radius cap",
      clean({ quality: cleanQuality({ stoppedBy: "radiusCap" }) }),
    ],
    [
      "a row of vehicles sits outside the ring",
      clean({
        quality: cleanQuality({
          vehiclesOutsideNearby: MAX_UNEXPLAINED_OUTSIDE_VEHICLES + 1,
        }),
      }),
    ],
  ];

  it.each(cases)("flags %s", (_label, boundary) => {
    expect(boundaryNeedsReview(boundary, DEFAULT_RISK_PARAMETERS)).toBe(true);
  });

  it("treats absent fusion signals as neutral, not as failures", () => {
    // A boundary from the legacy chain carries no barrierSupport/stoppedBy.
    // Reading a missing field as a failing one would flag every legacy result.
    const legacy = clean();
    expect(legacy.quality?.barrierSupport).toBeUndefined();
    expect(legacy.quality?.stoppedBy).toBeUndefined();
    expect(boundaryNeedsReview(legacy, DEFAULT_RISK_PARAMETERS)).toBe(false);
  });

  it("tolerates a boundary with no quality block at all", () => {
    const bare = clean({ quality: undefined });
    // Only the missing sourceAgreement/areaPlausibility should fire.
    expect(boundaryNeedsReview(bare, DEFAULT_RISK_PARAMETERS)).toBe(true);
    expect(() =>
      boundaryNeedsReview(bare, DEFAULT_RISK_PARAMETERS),
    ).not.toThrow();
  });

  it("honours a relaxed threshold from session parameters", () => {
    const weak = clean({ confidence: 0.5 });
    expect(boundaryNeedsReview(weak, DEFAULT_RISK_PARAMETERS)).toBe(true);
    expect(
      boundaryNeedsReview(weak, {
        ...DEFAULT_RISK_PARAMETERS,
        boundaryReviewConfidence: 0.4,
      }),
    ).toBe(false);
  });

  it("growth that exhausted its evidence is not a review trigger", () => {
    expect(
      boundaryNeedsReview(
        clean({ quality: cleanQuality({ stoppedBy: "exhausted" }) }),
        DEFAULT_RISK_PARAMETERS,
      ),
    ).toBe(false);
  });

  it("never asks again once a human confirmed or drew the boundary", () => {
    const weak = clean({
      role: "parcel",
      confidence: 0.2,
      quality: cleanQuality({ pointRelation: "outside", sourceAgreement: 0 }),
    });
    expect(boundaryNeedsReview(weak, DEFAULT_RISK_PARAMETERS)).toBe(true);
    expect(
      boundaryNeedsReview(
        { ...weak, confirmedAt: "2026-10-04T10:00:00.000Z" },
        DEFAULT_RISK_PARAMETERS,
      ),
    ).toBe(false);
    expect(
      boundaryNeedsReview(
        { ...weak, source: "manual" },
        DEFAULT_RISK_PARAMETERS,
      ),
    ).toBe(false);
  });
});

describe("boundaryReviewReasons (cascade v3)", () => {
  const cascade = (
    patch: Partial<BoundaryQuality>,
    confidence = 0.75,
  ): BoundaryResult =>
    clean({
      source: "alkis",
      confidence,
      quality: cleanQuality({ usedEngine: "cascade", ...patch }),
    });

  it("names every reason instead of a bare flag", () => {
    expect(
      boundaryReviewReasons(
        cascade({ reviewFlags: ["cadastreIncomplete", "winterImagery"] }, 0.6),
        DEFAULT_RISK_PARAMETERS,
      ),
    ).toEqual(["lowConfidence", "cadastreIncomplete", "winterImagery"]);
  });

  it("ignores a few kerbside cars next to a large lot", () => {
    const result = cascade({ vehiclesOutsideNearby: 30, lotVehicles: 400 });
    expect(boundaryReviewReasons(result, DEFAULT_RISK_PARAMETERS)).toEqual([]);
  });

  it("ignores a neighbour's forecourt of a third of the lot", () => {
    const result = cascade({ vehiclesOutsideNearby: 40, lotVehicles: 120 });
    expect(boundaryReviewReasons(result, DEFAULT_RISK_PARAMETERS)).toEqual([]);
  });

  it("flags a row outside a small lot", () => {
    const result = cascade({ vehiclesOutsideNearby: 18, lotVehicles: 50 });
    expect(boundaryReviewReasons(result, DEFAULT_RISK_PARAMETERS)).toEqual([
      "vehiclesOutside",
    ]);
  });

  it("flags a few cars beside a lot of few cars", () => {
    const reasons = (outside: number, lot: number): string[] =>
      boundaryReviewReasons(
        cascade({ vehiclesOutsideNearby: outside, lotVehicles: lot }),
        DEFAULT_RISK_PARAMETERS,
      );
    expect(reasons(8, 16)).toEqual(["vehiclesOutside"]);
    expect(reasons(7, 16)).toEqual([]);
    expect(reasons(3, 4)).toEqual([]);
  });

  it("keeps the old absolute rule for results without a lot size", () => {
    const result = cascade({ vehiclesOutsideNearby: 6 });
    expect(boundaryReviewReasons(result, DEFAULT_RISK_PARAMETERS)).toEqual([
      "vehiclesOutside",
    ]);
  });

  it("reports legacy-engine failures as one reason", () => {
    const result = clean({ quality: cleanQuality({ top2Margin: 0 }) });
    expect(boundaryReviewReasons(result, DEFAULT_RISK_PARAMETERS)).toEqual([
      "legacyEngine",
    ]);
    expect(boundaryNeedsReview(result, DEFAULT_RISK_PARAMETERS)).toBe(true);
  });
});

describe("siteBeyondImage", () => {
  it("asks for review when the cascade's site reaches beyond the image", () => {
    const result = clean({
      source: "alkis",
      quality: cleanQuality({
        usedEngine: "cascade",
        possiblyIncomplete: true,
      }),
    });
    expect(boundaryReviewReasons(result, DEFAULT_RISK_PARAMETERS)).toContain(
      "siteBeyondImage",
    );
  });

  it("does not for a site within the image", () => {
    const result = clean({
      source: "alkis",
      quality: cleanQuality({ usedEngine: "cascade" }),
    });
    expect(
      boundaryReviewReasons(result, DEFAULT_RISK_PARAMETERS),
    ).not.toContain("siteBeyondImage");
  });

  it("does not for a confirmed boundary", () => {
    const result = clean({
      source: "alkis",
      confirmedAt: "2026-12-14T10:00:00.000Z",
      quality: cleanQuality({
        usedEngine: "cascade",
        possiblyIncomplete: true,
      }),
    });
    expect(boundaryReviewReasons(result, DEFAULT_RISK_PARAMETERS)).toEqual([]);
  });
});
