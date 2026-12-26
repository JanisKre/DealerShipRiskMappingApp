import { describe, expect, it } from "vitest";
import {
  CALIBRATION_MIN_LABELS,
  DEFAULT_THRESHOLD,
  calibrate,
  clearAnswer,
  engineKey,
  likelierYesNo,
  mergeAnswers,
  modelValue,
  protectionState,
  resolveAnswer,
  shownProbability,
  toRun,
  type SiteAnswer,
  type ThresholdTable,
} from "./site-questions";
import { answersFromSiteCheck } from "./site-check";

const person = (
  question: SiteAnswer["question"],
  value: string,
  source: "underwriter" | "dealer",
  at = "2026-11-20T10:00:00Z",
): SiteAnswer => ({ question, value, source, at });

const model = (
  question: SiteAnswer["question"],
  yes: number,
  at = "2026-11-21T10:00:00Z",
  engine: SiteAnswer["engine"] = "openai",
): SiteAnswer => ({
  question,
  value: yes >= 0.5 ? "yes" : "no",
  source: "model",
  at,
  engine,
  model: "gpt-6-luna",
  probabilities: { yes, no: 1 - yes },
  probabilityKind: "decision",
  imageCapturedAt: "2024-05-01",
  imageLabel: "Esri World Imagery",
});

describe("site answers", () => {
  it("keeps one answer per question, source and engine", () => {
    const merged = mergeAnswers(
      [person("hailNet", "no", "dealer"), model("hailNet", 0.9)],
      [
        person("hailNet", "yes", "dealer", "2026-11-22T00:00:00Z"),
        model("hailNet", 0.1, "2026-11-22T00:00:00Z"),
        model("hailNet", 0.7, "2026-11-22T00:00:00Z", "ollama"),
        // Not an answer this question can have: dropped.
        { ...person("hailNet", "most", "underwriter") },
      ],
    );
    expect(merged).toHaveLength(3);
    expect(merged.find((a) => a.source === "dealer")?.value).toBe("yes");
    expect(
      merged.filter((a) => a.engine === "openai")[0].probabilities?.yes,
    ).toBe(0.1);
    expect(
      clearAnswer(merged, "hailNet", "dealer").some(
        (a) => a.source === "dealer",
      ),
    ).toBe(false);
  });

  it("remembers the objection when the same engine answers differently later", () => {
    const no = model("boundaryFits", 0.05);
    const yes = model("boundaryFits", 0.95, "2026-12-01T00:00:00Z");
    const [again] = mergeAnswers([no], [yes]);
    expect(again.earlier).toMatchObject({ value: "no", at: no.at });
    // Asked a third time, it still remembers the first objection.
    const [third] = mergeAnswers(
      [again],
      [model("boundaryFits", 0.9, "2026-12-02T00:00:00Z")],
    );
    expect(third.earlier).toMatchObject({ value: "no", at: no.at });
    // Nothing to remember about an ordinary answer.
    expect(
      mergeAnswers(
        [model("canopy", 0.05)],
        [model("canopy", 0.95, "2026-12-01T00:00:00Z")],
      )[0].earlier,
    ).toBeUndefined();
  });

  it("shows the underwriter before the dealer before the newest model answer", () => {
    const answers = [
      model("canopy", 0.95),
      person("canopy", "no", "dealer"),
      person("canopy", "unclear", "underwriter", "2026-01-01T00:00:00Z"),
    ];
    const resolved = resolveAnswer(answers, "canopy");
    expect(resolved).toMatchObject({
      value: "unclear",
      answer: { source: "underwriter" },
    });
    expect(resolved.others.map((a) => a.source)).toEqual(["dealer", "model"]);
    expect(resolveAnswer([], "canopy").value).toBe("unanswered");
    expect(resolveAnswer([model("canopy", 0.95)], "canopy").value).toBe("yes");
  });

  it("reads a probability against the measured threshold, else the wide default", () => {
    const a = model("hailNet", 0.7);
    expect(modelValue(a, undefined)).toBe("unclear");
    expect(modelValue(model("hailNet", DEFAULT_THRESHOLD.yes), undefined)).toBe(
      "yes",
    );
    expect(modelValue(model("hailNet", 0.15), undefined)).toBe("no");
    const table: ThresholdTable = {
      [engineKey("openai", "gpt-6-luna")]: {
        hailNet: { yes: 0.65, no: 0.3, n: 40, measuredAt: "2026-11-21" },
      },
    };
    expect(modelValue(a, table)).toBe("yes");
    // An answer in words keeps its word.
    expect(
      modelValue(
        {
          ...a,
          probabilities: undefined,
          probabilityKind: undefined,
          value: "no",
        },
        table,
      ),
    ).toBe("no");
  });

  it("applies a measured threshold only to the wording it was measured on", () => {
    const old = model("hailNet", 0.7);
    const current = { ...old, questionSet: "2" };
    const measured = { hailNet: { yes: 0.65, no: 0.3, n: 40 } };
    const table: ThresholdTable = {
      [engineKey("openai", "gpt-6-luna")]: measured,
    };
    expect(modelValue(old, table)).toBe("yes");
    expect(modelValue(current, table)).toBe("unclear");
    expect(shownProbability(current, table)).toBeNull();
    const withNew: ThresholdTable = {
      ...table,
      [engineKey("openai", "gpt-6-luna", "2")]: measured,
    };
    expect(modelValue(current, withNew)).toBe("yes");
    // Another example image is another wording.
    expect(modelValue({ ...old, questionSet: "2+abcd1234" }, withNew)).toBe(
      "unclear",
    );
  });

  it("keeps the wording in the key of a very long model name", () => {
    const long = "m".repeat(300);
    expect(engineKey("ollama", long, "2")).toHaveLength(240);
    expect(engineKey("ollama", long, "2")).not.toBe(engineKey("ollama", long));
  });

  it("shows a probability only once it is backed by a measurement", () => {
    const a = model("hailNet", 0.9);
    expect(shownProbability(a, undefined)).toBeNull();
    const table: ThresholdTable = {
      [engineKey("openai", "gpt-6-luna")]: {
        hailNet: { yes: 0.8, no: 0.2, n: 30 },
      },
    };
    expect(shownProbability(a, table)).toBe(0.9);
    // An unmeasured entry (no n) is a default, not a measurement.
    expect(
      shownProbability(a, {
        [engineKey("openai", "gpt-6-luna")]: { hailNet: { yes: 0.8, no: 0.2 } },
      }),
    ).toBeNull();
  });

  it("sums hail protection up in one word", () => {
    expect(protectionState(undefined)).toBe("unanswered");
    expect(
      protectionState([
        person("hailNet", "no", "underwriter"),
        person("canopy", "no", "underwriter"),
        person("parkingStructure", "no", "underwriter"),
      ]),
    ).toBe("notSeen");
    expect(
      protectionState([
        person("hailNet", "no", "underwriter"),
        model("parkingStructure", 0.97),
      ]),
    ).toBe("seen");
    expect(protectionState([person("hailNet", "no", "underwriter")])).toBe(
      "unclear",
    );
  });
});

describe("model runs", () => {
  it("turns every answer unclear on an image that cannot be judged", () => {
    const run = toRun({
      engine: "ollama",
      model: "d1:2b",
      imageCapturedAt: "2024-05-01",
      imageLabel: "Esri",
      imageUsable: 0.2,
      answers: {
        hailNet: { value: "yes", probabilities: { yes: 0.9, no: 0.1 } },
      },
    });
    expect(run.imageUsable).toBe(false);
    expect(run.answers[0]).toMatchObject({ value: "unclear" });
    expect(run.answers[0].probabilities).toBeUndefined();
  });

  it("keeps probabilities only for the question's options, clamped", () => {
    const run = toRun({
      engine: "google",
      model: "gemini-decision-1",
      imageCapturedAt: null,
      imageLabel: "Esri",
      imageUsable: 0.9,
      answers: {
        openAirShare: {
          value: "most",
          probabilities: { most: 1.2, few: -1, nonsense: 0.5 },
        },
      },
    });
    expect(run.answers[0]).toMatchObject({
      question: "openAirShare",
      value: "most",
      probabilities: { most: 1, few: 0 },
      probabilityKind: "decision",
    });
  });

  it("takes an even score as no answer", () => {
    // d1:2b answered a boundary question it could not judge with exactly 0.5.
    expect(likelierYesNo({ yes: 0.5, no: 0.5 })).toBe("unclear");
    expect(likelierYesNo({ yes: 0.51, no: 0.49 })).toBe("yes");
    expect(likelierYesNo({ yes: 0.49, no: 0.51 })).toBe("no");
    expect(likelierYesNo(undefined)).toBe("unclear");
  });

  it("files the aerial image check's findings as answers without probabilities", () => {
    const answers = answersFromSiteCheck({
      checkedAt: "2026-11-21T00:00:00Z",
      model: "claude-fable-5-2",
      imageCapturedAt: "2024-05-01",
      imageLabel: "Esri",
      findings: {
        imageUsable: true,
        hailNet: "yes",
        canopy: "no",
        parkingStructure: "unclear",
        openAirShare: "few",
        note: "",
      },
    });
    expect(answers.map((a) => [a.question, a.value])).toEqual([
      ["hailNet", "yes"],
      ["canopy", "no"],
      ["parkingStructure", "unclear"],
      ["openAirShare", "few"],
    ]);
    expect(answers.every((a) => a.engine === "llm" && !a.probabilities)).toBe(
      true,
    );
  });
});

describe("comparison with labelled locations", () => {
  /** n locations: the model's probability and the underwriter's label. */
  function portfolio(pairs: Array<[number, boolean]>): Array<{
    siteAnswers: SiteAnswer[];
  }> {
    return pairs.map(([p, label]) => ({
      siteAnswers: [
        model("hailNet", p),
        person("hailNet", label ? "yes" : "no", "underwriter"),
      ],
    }));
  }

  it("needs enough labels of both kinds before it suggests thresholds", () => {
    const few = calibrate(
      portfolio([
        [0.9, true],
        [0.1, false],
      ]),
    );
    expect(few).toHaveLength(1);
    expect(few[0]).toMatchObject({ n: 2, positives: 1, suggested: null });
  });

  it("suggests the thresholds at which yes and no are right nine times in ten", () => {
    const pairs: Array<[number, boolean]> = [];
    for (let i = 0; i < 12; i++) pairs.push([0.85 + i * 0.01, true]);
    for (let i = 0; i < 12; i++) pairs.push([0.05 + i * 0.01, false]);
    // Two that a 0.5 cut would get wrong.
    pairs.push([0.55, false], [0.45, true]);
    const rows = calibrate(portfolio(pairs), new Date("2026-11-21T00:00:00Z"));
    expect(rows[0].n).toBeGreaterThanOrEqual(CALIBRATION_MIN_LABELS);
    const s = rows[0].suggested;
    expect(s).not.toBeNull();
    expect(s!.yes).toBeGreaterThan(s!.no);
    expect(s!.yes).toBeLessThanOrEqual(0.85);
    expect(s!.n).toBe(pairs.length);
    expect(rows[0].brier).toBeGreaterThan(0);
    expect(rows[0].brier).toBeLessThan(0.1);
  });

  it("compares answers of different wordings apart", () => {
    const site = (questionSet?: string): { siteAnswers: SiteAnswer[] } => ({
      siteAnswers: [
        { ...model("hailNet", 0.9), ...(questionSet ? { questionSet } : {}) },
        person("hailNet", "yes", "underwriter"),
      ],
    });
    const rows = calibrate([site(), site("2"), site("2")]);
    expect(rows.map((r) => [r.questionSet, r.n])).toEqual(
      expect.arrayContaining([
        [undefined, 1],
        ["2", 2],
      ]),
    );
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
  });

  it("ignores model answers without a decision probability", () => {
    const rows = calibrate([
      {
        siteAnswers: [
          {
            question: "hailNet",
            value: "yes",
            source: "model",
            at: "2026-11-21",
            engine: "llm",
            model: "x",
          },
          person("hailNet", "yes", "underwriter"),
        ],
      },
    ]);
    expect(rows).toEqual([]);
  });
});

describe("answers from an imported file", () => {
  const from = (source: SiteAnswer["source"], value: string): SiteAnswer => ({
    question: "hailNet",
    value,
    source,
    at: "2026-12-01T00:00:00Z",
    ...(source === "model" ? { engine: "openai", model: "m" } : {}),
  });

  it("rank below a person's answer and above a model's", () => {
    expect(
      resolveAnswer([from("model", "no"), from("import", "yes")], "hailNet")
        .answer?.source,
    ).toBe("import");
    expect(
      resolveAnswer([from("import", "yes"), from("dealer", "no")], "hailNet")
        .value,
    ).toBe("no");
  });

  it("are no label for the calibration", () => {
    const decided: SiteAnswer = {
      ...from("model", "yes"),
      probabilities: { yes: 0.9, no: 0.1 },
      probabilityKind: "decision",
    };
    expect(
      calibrate([{ siteAnswers: [decided, from("import", "yes")] }]),
    ).toEqual([]);
  });
});
