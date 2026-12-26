import { describe, expect, it } from "vitest";
import type { ImageryCandidate } from "./imagery-sources";
import type { StockSeriesScene } from "./stock-series";
import type { AnalyzedDealership } from "./types";
import type { SiteAnswer } from "./site-questions";
import { mergeAnswers, toRun } from "./site-questions";
import { VALIDATION_TOLERANCE } from "./stock-validation";
import {
  HAND_COUNT_TOLERANCE,
  deviatesFromHandCount,
  type HandCount,
} from "./hand-count";
import {
  answerFromBoundaryOpinion,
  answersFromSiteCheck,
  type BoundaryOpinion,
  type SiteCheck,
} from "./site-check";
import {
  boundaryMismatchObservation,
  handCountDeviations,
  handCountsFromScenes,
  imageUnusableObservation,
  newestSignalAt,
  sameHandCounts,
} from "./review-signals";

type Site = Pick<
  AnalyzedDealership,
  "boundary" | "detection" | "history" | "siteAnswers" | "handCounts"
>;

const boundary = {
  source: "alkis" as const,
  polygon: { type: "Polygon" as const, coordinates: [] },
  areaSqm: 1_000,
  confidence: 0.8,
  reviewRequired: false,
};

function counted(capturedAt: string): AnalyzedDealership["detection"] {
  return {
    vehicleCount: 40,
    confidence: 0.8,
    model: "yolo",
    imagery: { chosen: { capturedAt } },
  } as unknown as AnalyzedDealership["detection"];
}

const opinion = (verdict: BoundaryOpinion["verdict"]): BoundaryOpinion => ({
  checkedAt: "2026-12-01T09:00:00Z",
  model: "gpt-vision-test",
  imageCapturedAt: "2024-05-01",
  imageLabel: "Esri World Imagery",
  verdict,
  note: "",
});

function check(imageUsable: boolean, checkedAt: string): SiteCheck {
  return {
    checkedAt,
    model: "llava:13b",
    imageCapturedAt: "2024-05-01",
    imageLabel: "Esri World Imagery",
    findings: {
      imageUsable,
      hailNet: "unclear",
      canopy: "unclear",
      parkingStructure: "unclear",
      openAirShare: "unclear",
      note: "",
    },
  };
}

describe("boundary mismatch from the image check", () => {
  it("turns a model's 'no' on boundaryFits into an observation", () => {
    for (const verdict of ["tooLarge", "tooSmall", "wrongPlace"] as const) {
      const site: Site = {
        boundary,
        siteAnswers: [answerFromBoundaryOpinion(opinion(verdict))],
      };
      expect(boundaryMismatchObservation(site)).toEqual({
        at: "2026-12-01T09:00:00Z",
        model: "gpt-vision-test",
        engine: "llm",
        imageCapturedAt: "2024-05-01",
      });
    }
  });

  it("ignores a plausible or unclear verdict", () => {
    for (const verdict of ["plausible", "unclear"] as const) {
      expect(
        boundaryMismatchObservation({
          boundary,
          siteAnswers: [answerFromBoundaryOpinion(opinion(verdict))],
        }),
      ).toBeNull();
    }
  });

  it("lets the underwriter's answer win over the model", () => {
    const site: Site = {
      boundary,
      siteAnswers: [
        answerFromBoundaryOpinion(opinion("tooLarge")),
        {
          question: "boundaryFits",
          value: "yes",
          source: "underwriter",
          at: "2026-11-01T00:00:00Z",
        },
      ],
    };
    expect(boundaryMismatchObservation(site)).toBeNull();
  });

  it("drops the observation once the boundary changed or was confirmed", () => {
    const answers = [answerFromBoundaryOpinion(opinion("tooSmall"))];
    for (const kind of ["boundaryChanged", "boundaryConfirmed"] as const) {
      expect(
        boundaryMismatchObservation({
          boundary,
          siteAnswers: answers,
          history: [{ at: "2026-12-02T00:00:00Z", kind }],
        }),
      ).toBeNull();
    }
    // A confirmation taken back settles nothing.
    expect(
      boundaryMismatchObservation({
        boundary,
        siteAnswers: answers,
        history: [
          { at: "2026-12-02T00:00:00Z", kind: "boundaryConfirmed" },
          { at: "2026-12-02T00:00:05Z", kind: "reviewUndone" },
        ],
      }),
    ).not.toBeNull();
    // A change before the answer leaves it standing.
    expect(
      boundaryMismatchObservation({
        boundary,
        siteAnswers: answers,
        history: [{ at: "2026-11-30T00:00:00Z", kind: "boundaryChanged" }],
      }),
    ).not.toBeNull();
    // No boundary, nothing to check.
    expect(boundaryMismatchObservation({ siteAnswers: answers })).toBeNull();
  });

  it("reads a decision engine's probability with the default thresholds", () => {
    const answer = (yes: number): SiteAnswer => ({
      question: "boundaryFits",
      value: yes > 0.5 ? "yes" : "no",
      source: "model",
      at: "2026-12-01T00:00:00Z",
      engine: "openai",
      model: "gpt-6-luna",
      probabilities: { yes, no: 1 - yes },
      probabilityKind: "decision",
    });
    // 0.35 is the likelier "no" but inside the unclear band.
    expect(
      boundaryMismatchObservation({ boundary, siteAnswers: [answer(0.35)] }),
    ).toBeNull();
    expect(
      boundaryMismatchObservation({ boundary, siteAnswers: [answer(0.1)] }),
    ).not.toBeNull();
  });
});

describe("unusable aerial image from the image check", () => {
  it("flags the newest judged run that found the image unusable", () => {
    const site: Site = {
      detection: counted("2024-05-01"),
      siteAnswers: answersFromSiteCheck(check(false, "2026-12-01T00:00:00Z")),
    };
    expect(imageUnusableObservation(site)).toEqual({
      at: "2026-12-01T00:00:00Z",
      model: "llava:13b",
      engine: "llm",
      imageCapturedAt: "2024-05-01",
    });
  });

  it("clears when a newer run judged the image usable", () => {
    const decision = toRun({
      engine: "ollama",
      model: "d1:2b",
      imageCapturedAt: "2024-05-01",
      imageLabel: "Esri",
      imageUsable: 0.9,
      answers: { hailNet: { value: "no", probabilities: { yes: 0.1 } } },
      at: "2026-12-05T00:00:00Z",
    });
    const site: Site = {
      detection: counted("2024-05-01"),
      siteAnswers: [
        ...answersFromSiteCheck(check(false, "2026-12-01T00:00:00Z")),
        ...decision.answers,
      ],
    };
    expect(imageUnusableObservation(site)).toBeNull();
  });

  it("ignores answers that did not judge the image", () => {
    const site: Site = {
      detection: counted("2024-05-01"),
      siteAnswers: [
        ...answersFromSiteCheck(check(false, "2026-12-01T00:00:00Z")),
        // The boundary opinion is newer but says nothing about usability.
        {
          ...answerFromBoundaryOpinion(opinion("plausible")),
          at: "2026-12-03T00:00:00Z",
        },
      ],
    };
    expect(imageUnusableObservation(site)).not.toBeNull();
  });

  it("drops the observation once the count uses an image of another date", () => {
    const site: Site = {
      detection: counted("2025-06-10"),
      siteAnswers: answersFromSiteCheck(check(false, "2026-12-01T00:00:00Z")),
    };
    expect(imageUnusableObservation(site)).toBeNull();
  });

  it("records the usability judgement on decision runs", () => {
    const run = toRun({
      engine: "ollama",
      model: "d1:2b",
      imageCapturedAt: "2024-05-01",
      imageLabel: "Esri",
      imageUsable: 0.2,
      answers: { hailNet: { value: "yes", probabilities: { yes: 0.9 } } },
      at: "2026-12-05T00:00:00Z",
    });
    expect(run.answers[0]).toMatchObject({
      value: "unclear",
      imageUsable: false,
    });
    expect(
      imageUnusableObservation({
        detection: counted("2024-05-01"),
        siteAnswers: run.answers,
      }),
    ).not.toBeNull();
  });
});

describe("deviation from the hand count", () => {
  const count = (
    detector: number,
    truth: number,
    countedAt = "2026-12-01T00:00:00Z",
  ): HandCount => ({
    key: `k${detector}-${truth}`,
    capturedAt: "2023-04-01",
    detector,
    truth,
    countedAt,
  });

  it("uses the tolerance of the series validation", () => {
    expect(HAND_COUNT_TOLERANCE).toBe(VALIDATION_TOLERANCE);
  });

  it("flags counts off by more than 20 % of the hand count", () => {
    expect(deviatesFromHandCount(count(50, 50))).toBe(false);
    expect(deviatesFromHandCount(count(60, 50))).toBe(false); // exactly 20 %
    expect(deviatesFromHandCount(count(61, 50))).toBe(true);
    expect(deviatesFromHandCount(count(39, 50))).toBe(true);
    expect(deviatesFromHandCount(count(0, 0))).toBe(false);
    expect(deviatesFromHandCount(count(2, 0))).toBe(true);
  });

  it("lists the deviating images, newest hand count first", () => {
    const old = count(10, 40, "2026-11-01T00:00:00Z");
    const recent = count(80, 50, "2026-12-01T00:00:00Z");
    expect(handCountDeviations([old, count(50, 50), recent])).toEqual([
      recent,
      old,
    ]);
    expect(handCountDeviations(undefined)).toEqual([]);
  });

  it("copies the samples of the series with date and time of the hand count", () => {
    const image = {
      id: "wayback:1:z20",
      kind: "esri-wayback",
      label: "Wayback",
      capturedAt: "2021-07-14T00:00:00Z",
      dateSource: "esri-wayback-metadata",
      resolutionM: 0.3,
      zoom: 20,
      attribution: "test",
      esri: {
        provider: "esri",
        zoom: 20,
        available: true,
        capturedAt: "2021-07-14",
        source: "Maxar",
        collection: null,
        description: null,
        resolutionM: 0.3,
        mosaicResolutionM: null,
        accuracyM: null,
        minZoom: null,
        maxZoom: null,
        release: null,
      },
      wayback: { release: 1, publishedAt: "2021-08-01" },
    } as ImageryCandidate;
    const scene = (
      key: string,
      extra: Partial<StockSeriesScene>,
    ): StockSeriesScene => ({
      key,
      image,
      status: "done",
      tileCoverage: 1,
      captureZoom: 20,
      roofMask: "OSM",
      thresholds: [0.2, 0.3, 0.4],
      standard: 0.3,
      counts: [70, 60, 50],
      ...extra,
    });
    const scenes = [
      scene("a", {
        review: { correctedCount: 40, reviewedAt: "2026-12-08T10:00:00Z" },
      }),
      // No hand count, excluded, or counted by an older model: no sample.
      scene("b", {}),
      scene("c", {
        review: {
          correctedCount: 40,
          excluded: "obstructed",
          reviewedAt: "2026-12-08T10:00:00Z",
        },
      }),
      scene("d", {
        stale: true,
        review: { correctedCount: 40, reviewedAt: "2026-12-08T10:00:00Z" },
      }),
    ];
    expect(handCountsFromScenes("site-1", scenes)).toEqual([
      {
        key: "a",
        capturedAt: "2021-07-14",
        detector: 60,
        truth: 40,
        countedAt: "2026-12-08T10:00:00Z",
      },
    ]);
  });

  it("compares stored lists field by field", () => {
    const a = [count(1, 2)];
    expect(sameHandCounts(a, [{ ...a[0] }])).toBe(true);
    expect(sameHandCounts(a, [{ ...a[0], detector: 3 }])).toBe(false);
    expect(sameHandCounts(undefined, [])).toBe(true);
  });
});

describe("newest signal", () => {
  it("is the latest observation behind an open signal", () => {
    const site: Site = {
      boundary,
      detection: counted("2024-05-01"),
      siteAnswers: [
        answerFromBoundaryOpinion(opinion("tooLarge")),
        ...answersFromSiteCheck(check(false, "2026-12-04T00:00:00Z")),
      ],
      handCounts: [
        {
          key: "x",
          capturedAt: null,
          detector: 10,
          truth: 30,
          countedAt: "2026-12-02T00:00:00Z",
        },
      ],
    };
    expect(newestSignalAt(site)).toBe("2026-12-04T00:00:00Z");
    expect(newestSignalAt({})).toBeNull();
  });
});

describe("a model that contradicts its own objection", () => {
  const answer = (
    verdict: BoundaryOpinion["verdict"],
    checkedAt: string,
  ): SiteAnswer =>
    answerFromBoundaryOpinion({ ...opinion(verdict), checkedAt });
  const asked = mergeAnswers(
    [answer("tooLarge", "2026-12-01T09:00:00Z")],
    [answer("plausible", "2026-12-05T09:00:00Z")],
  );

  it("does not close the point by itself", () => {
    expect(
      boundaryMismatchObservation({ boundary, siteAnswers: asked }),
    ).toMatchObject({ at: "2026-12-01T09:00:00Z", contradicted: true });
  });

  it("is settled by the person who confirms the outline or answers", () => {
    expect(
      boundaryMismatchObservation({
        boundary,
        history: [{ at: "2026-12-02T00:00:00Z", kind: "boundaryConfirmed" }],
        siteAnswers: asked,
      }),
    ).toBeNull();
    expect(
      boundaryMismatchObservation({
        boundary,
        siteAnswers: mergeAnswers(asked, [
          {
            question: "boundaryFits",
            value: "yes",
            source: "underwriter",
            at: "2026-12-06T00:00:00Z",
          },
        ]),
      }),
    ).toBeNull();
  });

  it("keeps an unusable image open the same way", () => {
    const siteAnswers = mergeAnswers(
      answersFromSiteCheck(check(false, "2026-12-01T00:00:00Z")),
      answersFromSiteCheck(check(true, "2026-12-03T00:00:00Z")),
    );
    expect(
      imageUnusableObservation({
        detection: counted("2024-05-01"),
        siteAnswers,
      }),
    ).toMatchObject({ contradicted: true });
  });
});
