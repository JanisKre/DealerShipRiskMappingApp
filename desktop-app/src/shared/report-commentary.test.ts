import { describe, expect, it } from "vitest";
import type { AnalyzedDealership } from "./types";
import {
  AI_COMMENTARY_MAX_SENTENCES,
  AI_COMMENTARY_SENTENCE_MAX_CHARS,
  AiCommentarySchema,
} from "./ai-commentary";
import { MEMO_MAX_SENTENCES, MEMO_SENTENCE_MAX_CHARS } from "./evidence-memo";
import {
  aiCommentaryStatus,
  commentaryFromMemo,
  reportCommentary,
} from "./report-commentary";

const site = {
  id: "a",
  name: "Autohaus Test",
  lat: 51,
  lon: 13,
  hailZone: 3,
  detection: { vehicleCount: 120, confidence: 0.8, model: "yolo" },
  risk: {
    overallScore: 40,
    perils: [],
    eal: 4_032,
    ealBreakdown: {
      hail: 4_032,
      total: 4_032,
      hailDetail: {
        vehicles: 120,
        exposedVehicles: 120,
        vehicleSource: "detected",
        zone: 3,
        zoneSource: "postcode",
        frequency: 0.07,
        meanSeverityEur: 480,
      },
    },
    computedAt: "2026-11-13T00:00:00Z",
  },
} as unknown as AnalyzedDealership;

const memo = {
  sentences: [
    { text: "Die Hagel-EAL von 4032 EUR ist eine Screening-Schätzung." },
    { text: "Sie beruht auf 120 erkannten Fahrzeugen." },
  ],
  model: "gpt-test-2026",
  promptId: "evidenceMemo@1",
};

describe("report commentary", () => {
  it("uses the memo's limits", () => {
    expect(AI_COMMENTARY_MAX_SENTENCES).toBe(MEMO_MAX_SENTENCES);
    expect(AI_COMMENTARY_SENTENCE_MAX_CHARS).toBe(MEMO_SENTENCE_MAX_CHARS);
  });

  it("stores the checked sentences with model, prompt and dates", () => {
    const commentary = commentaryFromMemo(
      site,
      memo,
      "2026-12-01T09:00:00.000Z",
      new Date("2026-12-01T10:00:00Z"),
    );
    expect(commentary).toEqual({
      sentences: memo.sentences.map((s) => s.text),
      model: "gpt-test-2026",
      promptId: "evidenceMemo@1",
      createdAt: "2026-12-01T09:00:00.000Z",
      basedOn: "2026-11-13T00:00:00Z",
      approvedAt: "2026-12-01T10:00:00.000Z",
    });
    expect(AiCommentarySchema.safeParse(commentary).success).toBe(true);
    expect(commentaryFromMemo(site, { sentences: [] }, "x")).toBeNull();
  });

  it("prints nothing without an approved commentary", () => {
    expect(aiCommentaryStatus(site)).toBe("none");
    expect(reportCommentary(site)).toBeNull();
  });

  it("prints an approved commentary on the current result", () => {
    const aiCommentary = commentaryFromMemo(site, memo, "2026-12-01T09:00Z")!;
    const result = reportCommentary({ ...site, aiCommentary });
    expect(result?.sentences).toEqual(memo.sentences.map((s) => s.text));
  });

  it("leaves it out after a re-analysis", () => {
    const aiCommentary = commentaryFromMemo(site, memo, "2026-12-01T09:00Z")!;
    const reanalysed = {
      ...site,
      aiCommentary,
      risk: { ...site.risk!, computedAt: "2026-12-05T00:00:00Z" },
    };
    expect(aiCommentaryStatus(reanalysed)).toBe("outdated");
    expect(reportCommentary(reanalysed)).toBeNull();
  });

  it("checks the figures again and drops a sentence with an invented one", () => {
    const aiCommentary = {
      ...commentaryFromMemo(site, memo, "2026-12-01T09:00Z")!,
      sentences: [
        "Sie beruht auf 120 erkannten Fahrzeugen.",
        "Ein Selbstbehalt von 2500 EUR wäre angemessen.",
      ],
    };
    expect(reportCommentary({ ...site, aiCommentary })?.sentences).toEqual([
      "Sie beruht auf 120 erkannten Fahrzeugen.",
    ]);
    const onlyInvented = { ...aiCommentary, sentences: ["Prämie 999 EUR."] };
    expect(
      reportCommentary({ ...site, aiCommentary: onlyInvented }),
    ).toBeNull();
  });
});
