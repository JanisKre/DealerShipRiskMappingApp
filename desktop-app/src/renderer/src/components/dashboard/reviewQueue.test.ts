import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import type { AnalyzedDealership } from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import {
  buildReviewQueue,
  isReviewCurrent,
  nextInReview,
  recommendedActions,
  reviewPlanItems,
  reviewReasonTitle,
  reviewReasons,
} from "./reviewQueue";

const t = ((key: string) => key) as unknown as TFunction;

function site(
  id: string,
  patch: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return {
    id,
    name: `Autohaus ${id}`,
    lat: 51 + Number.parseInt(id, 36) * 0.5,
    lon: 10,
    risk: {
      overallScore: 30,
      perils: [{ peril: "hail", score: 30, hazardValue: 0, unit: "score" }],
      eal: 1_000,
      computedAt: "2026-11-13T00:00:00Z",
    },
    ...patch,
  } as AnalyzedDealership;
}

const boundary = {
  source: "alkis" as const,
  polygon: { type: "Polygon" as const, coordinates: [] },
  areaSqm: 1_000,
  confidence: 0.4,
  reviewRequired: true,
};

describe("review queue", () => {
  it("names the open points of a location", () => {
    expect(
      reviewReasons(t, site("a"), [site("a")], DEFAULT_RISK_PARAMETERS),
    ).toEqual([]);
    const flagged = site("b", {
      boundary,
      detection: {
        vehicleCount: 3,
        confidence: 0.8,
        model: "yolo",
        imagery: {
          chosen: {
            id: "esri:z19",
            kind: "esri",
            label: "Esri",
            capturedAt: "2015-05-01",
            dateSource: "esri-metadata",
            resolutionM: 0.3,
            zoom: 19,
            attribution: "Esri",
          },
          alternatives: [],
          reason: "test",
        },
      } as unknown as AnalyzedDealership["detection"],
    });
    expect(
      reviewReasons(t, flagged, [flagged], DEFAULT_RISK_PARAMETERS),
    ).toEqual(["boundary", "imagery"]);
  });

  it("drops reviewed locations until their result changes", () => {
    const reviewed = site("c", {
      boundary,
      history: [
        { at: "2026-11-01T00:00:00Z", kind: "analyzed" },
        { at: "2026-11-02T00:00:00Z", kind: "reviewed" },
        {
          at: "2026-11-03T00:00:00Z",
          kind: "businessTypeChanged",
          value: "new",
        },
      ],
    });
    expect(isReviewCurrent(reviewed)).toBe(true);
    const reanalyzed = {
      ...reviewed,
      history: [
        ...(reviewed.history ?? []),
        { at: "2026-11-04T00:00:00Z", kind: "analyzed" as const },
      ],
    };
    expect(isReviewCurrent(reanalyzed)).toBe(false);
    expect(isReviewCurrent(site("d"))).toBe(false);
  });

  it("orders the queue by hail EAL and skips done locations", () => {
    const low = site("e", { boundary });
    const high = site("f", {
      boundary,
      risk: { ...site("f").risk!, eal: 9_000 },
    });
    const done = site("g", {
      boundary,
      history: [{ at: "2026-11-02T00:00:00Z", kind: "reviewed" }],
    });
    const clean = site("h");
    const all = [low, high, done, clean];
    expect(buildReviewQueue(t, all, DEFAULT_RISK_PARAMETERS)).toEqual([
      "f",
      "e",
    ]);
  });

  it("finds the next open stop of a run", () => {
    const open = new Set(["b", "d"]);
    expect(nextInReview(["a", "b", "c", "d"], "a", (id) => open.has(id))).toBe(
      "b",
    );
    expect(nextInReview(["a", "b", "c", "d"], "b", (id) => open.has(id))).toBe(
      "d",
    );
    expect(
      nextInReview(["a", "b", "c", "d"], "d", (id) => open.has(id)),
    ).toBeNull();
  });
});

describe("review recommendations", () => {
  it("maps every reason to one fixed action", () => {
    expect(recommendedActions(["boundary", "imagery", "underwriting"])).toEqual(
      ["correctBoundary", "reanalyze", "readUnderwriting"],
    );
    expect(recommendedActions([])).toEqual([]);
  });

  it("does not suggest re-analysing when the newest image was counted", () => {
    const counted = (mode: string, reason: string): AnalyzedDealership =>
      site("i", {
        detection: {
          vehicleCount: 3,
          imagery: { mode, reason },
        } as unknown as AnalyzedDealership["detection"],
      });
    expect(recommendedActions(["imagery"], counted("auto", "newest"))).toEqual([
      "compareImagery",
    ]);
    expect(
      recommendedActions(["imagery"], counted("auto", "only-option")),
    ).toEqual(["compareImagery"]);
    // A fixed provider or a pinned version: a newer image may exist.
    expect(
      recommendedActions(["imagery"], counted("esri", "fixed-provider")),
    ).toEqual(["reanalyze"]);
    expect(
      recommendedActions(["imagery"], counted("auto", "pinned-version")),
    ).toEqual(["reanalyze"]);
  });

  it("treats a count outside the own source's coverage like an automatic one", () => {
    const fellBack = (gap: string): AnalyzedDealership =>
      site("i", {
        detection: {
          vehicleCount: 3,
          imagery: {
            mode: "wms",
            reason: "newest",
            fallbackFrom: { label: "Own", gap },
          },
        } as unknown as AnalyzedDealership["detection"],
      });
    expect(recommendedActions(["imagery"], fellBack("blank"))).toEqual([
      "compareImagery",
    ]);
    // The own source failed that day: a re-analysis may count on it.
    expect(recommendedActions(["imagery"], fellBack("unreachable"))).toEqual([
      "reanalyze",
    ]);
  });

  it("gives the AI order only reasons, ranks and provenance", () => {
    const flagged = site("b", { boundary, notes: "geheime Notiz" });
    const items = reviewPlanItems(
      t,
      ["b", "missing"],
      [flagged],
      DEFAULT_RISK_PARAMETERS,
    );
    expect(items).toEqual([
      {
        id: "b",
        reasons: ["boundary"],
        hailZone: expect.any(Number) as number,
        ealRank: 1,
        imageryAgeYears: null,
        boundarySource: "alkis",
        boundaryConfidence: 0.4,
        vehicleSource: "none",
      },
    ]);
    expect(JSON.stringify(items)).not.toContain("Autohaus");
    expect(JSON.stringify(items)).not.toContain("Notiz");
  });
});

describe("review points from stored observations", () => {
  const counted = {
    vehicleCount: 30,
    confidence: 0.8,
    model: "yolo",
    imagery: { chosen: { capturedAt: "2026-05-01" } },
  } as unknown as AnalyzedDealership["detection"];
  const settled = { ...boundary, reviewRequired: false };
  const mismatch = {
    question: "boundaryFits" as const,
    value: "no",
    source: "model" as const,
    at: "2026-12-01T09:00:00Z",
    engine: "llm" as const,
    model: "gpt-vision-test",
    imageCapturedAt: "2026-05-01",
  };
  const unusable = {
    question: "hailNet" as const,
    value: "unclear",
    source: "model" as const,
    at: "2026-12-02T09:00:00Z",
    engine: "llm" as const,
    model: "llava:13b",
    imageCapturedAt: "2026-05-01",
    imageUsable: false,
  };
  const handCount = {
    key: "k",
    capturedAt: "2023-04-01",
    detector: 12,
    truth: 30,
    countedAt: "2026-12-03T09:00:00Z",
  };

  it("adds the AI and hand-count reasons", () => {
    const d = site("j", {
      boundary: settled,
      detection: counted,
      siteAnswers: [mismatch, unusable],
      handCounts: [handCount],
    });
    expect(reviewReasons(t, d, [d], DEFAULT_RISK_PARAMETERS)).toEqual([
      "boundaryAi",
      "imageUnusableAi",
      "handCount",
    ]);
    expect(buildReviewQueue(t, [d], DEFAULT_RISK_PARAMETERS)).toEqual(["j"]);
    expect(
      recommendedActions(["boundaryAi", "imageUnusableAi", "handCount"], d),
    ).toEqual(["correctBoundary", "reanalyze", "checkHandCount"]);
  });

  it("names model and date of the AI observation, and both counts", () => {
    const echo = ((key: string, options?: Record<string, unknown>) =>
      options
        ? `${key} ${JSON.stringify(options)}`
        : key) as unknown as TFunction;
    const d = site("k", {
      boundary: settled,
      detection: counted,
      siteAnswers: [mismatch],
      handCounts: [handCount],
    });
    const boundaryLine = reviewReasonTitle(echo, "boundaryAi", d);
    expect(boundaryLine).toContain("review.reason.boundaryAi");
    expect(boundaryLine).toContain("review.aiObservation");
    expect(boundaryLine).toContain("gpt-vision-test");
    const handLine = reviewReasonTitle(echo, "handCount", d);
    expect(handLine).toContain('"detector":12');
    expect(handLine).toContain('"truth":30');
    expect(reviewReasonTitle(echo, "imagery", d)).toBe("review.reason.imagery");
  });

  it("reopens a review when a newer observation arrives", () => {
    const reviewedBefore = site("l", {
      boundary: settled,
      siteAnswers: [mismatch],
      history: [{ at: "2026-11-30T00:00:00Z", kind: "reviewed" }],
    });
    expect(isReviewCurrent(reviewedBefore)).toBe(false);
    const reviewedAfter = site("m", {
      boundary: settled,
      siteAnswers: [mismatch],
      history: [{ at: "2026-12-05T00:00:00Z", kind: "reviewed" }],
    });
    expect(isReviewCurrent(reviewedAfter)).toBe(true);
    expect(
      buildReviewQueue(
        t,
        [reviewedBefore, reviewedAfter],
        DEFAULT_RISK_PARAMETERS,
      ),
    ).toEqual(["l"]);
  });

  it("passes the new reasons to the AI order", () => {
    const d = site("n", { boundary: settled, handCounts: [handCount] });
    const [item] = reviewPlanItems(t, ["n"], [d], DEFAULT_RISK_PARAMETERS);
    expect(item.reasons).toEqual(["handCount"]);
  });
});
