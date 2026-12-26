import { describe, expect, it } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "./parameters";
import { portfolioWork, siteStep } from "./readiness";
import type { AnalyzedDealership } from "./types";

const site = (
  id: string,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership =>
  ({
    id,
    name: id,
    lat: 48 + Number(id.length) / 10,
    lon: 11,
    detection: { vehicleCount: 5, confidence: 0.9, model: "yolo" },
    risk: {
      overallScore: 10,
      perils: [],
      eal: 100,
      exposureEur: 1000,
      evidence: [],
      limitations: [],
      computedAt: "2026-12-01T00:00:00Z",
    },
    ...extra,
  }) as AnalyzedDealership;

const inDoubt = {
  reviewRequired: true,
  polygon: { type: "Polygon", coordinates: [] },
} as unknown as AnalyzedDealership["boundary"];

describe("portfolioWork", () => {
  it("counts every location once, so the steps and the ready ones add up", () => {
    const work = portfolioWork(
      {
        dealerships: [
          site("a", { assetValue: 1, deductibleEur: 500 }),
          site("bb", { boundary: inDoubt }),
          site("ccc", { risk: undefined }),
          site("dddd", {
            detection: undefined,
            boundary: inDoubt,
          }),
        ],
        pendingAnalysis: [
          { id: "lost", name: "lost", address: "x" },
          { id: "waits", name: "waits", address: "y" },
        ],
        pendingErrors: {
          lost: 'GEOCODE_NOT_FOUND {"address":"x"}: Address could not be resolved: x',
        },
      },
      DEFAULT_RISK_PARAMETERS,
    );
    expect(work.total).toBe(6);
    expect(work.ready).toEqual(["a"]);
    expect(work.open.locate).toEqual(["lost"]);
    expect(work.open.analyse.sort()).toEqual(["ccc", "waits"]);
    // Two points at one location: the outline comes first.
    expect(work.open.boundaries.sort()).toEqual(["bb", "dddd"]);
    expect(work.open.review).toEqual([]);
    expect(work.contractDataMissing).toEqual([]);
  });

  it("names missing contract data without holding the location back", () => {
    const work = portfolioWork(
      { dealerships: [site("a")] },
      DEFAULT_RISK_PARAMETERS,
    );
    expect(work.ready).toEqual(["a"]);
    expect(work.contractDataMissing).toEqual(["a"]);
  });
});

describe("siteStep", () => {
  it("holds a location with an unsaved outline back", () => {
    const d = site("a");
    expect(siteStep(d, [d], DEFAULT_RISK_PARAMETERS)).toBeNull();
    expect(siteStep(d, [d], DEFAULT_RISK_PARAMETERS, true)).toBe("boundaries");
  });

  it("is settled by a review after the analysis", () => {
    const d = site("a", {
      boundary: inDoubt,
      history: [
        { at: "2026-12-02T00:00:00Z", kind: "reviewed" },
      ] as AnalyzedDealership["history"],
    });
    expect(siteStep(d, [d], DEFAULT_RISK_PARAMETERS)).toBeNull();
  });
});
