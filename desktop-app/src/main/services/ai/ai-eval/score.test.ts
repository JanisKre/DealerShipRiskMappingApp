import { beforeEach, describe, expect, it, vi } from "vitest";
import fakeAnswersJson from "./fixtures/fake-answers.json";

/**
 * Runs the scorer offline: the model is replaced by fixed fake answers per
 * case (fixtures/fake-answers.json), so CI never calls a provider. The fake
 * answers are mostly right, with deliberate misses whose effect on the
 * scores is known: a wrong answer, an unusable answer, an empty answer, a
 * broken answer fixed in the correction round, and answers the app's own
 * cleaning turns from wrong into right.
 */

const fake = vi.hoisted(() => ({
  queue: [] as string[],
  calls: 0,
}));

vi.mock("../llm-client", () => ({
  chatComplete: vi.fn(async () => {
    fake.calls++;
    const next = fake.queue.shift();
    if (next === undefined)
      throw new Error("No fake answer left for this case");
    return next;
  }),
  chatCompleteStream: vi.fn(),
  responseLanguageName: () => "German",
  JSON_TEMPERATURE: 0.1,
}));
vi.mock("../../core/settings.service", () => ({
  getSettings: () => ({ language: "de" }),
  getLlmApiKey: () => null,
}));

import { FIXED_GOAL_PLAN, ruleGoalPlan } from "@shared/goal-plan";
import { loadEvalSet } from "./cases";
import {
  compareAnswered,
  compareMapping,
  compareQuery,
  compareScenario,
  formatEvalReport,
  samePlace,
  scoreEvalSet,
  scoreGoalPlans,
  type EvalTask,
} from "./score";

const fakeAnswers = fakeAnswersJson as unknown as Record<
  EvalTask,
  Record<string, string[]>
>;

function serveFakeAnswers(task: EvalTask, id: string): void {
  fake.queue = [...(fakeAnswers[task][id] ?? [])];
}

beforeEach(() => {
  fake.queue = [];
  fake.calls = 0;
});

describe("eval set fixtures", () => {
  it("loads, validates and has enough cases per task", () => {
    const set = loadEvalSet();
    expect(set.columnMapping.length).toBeGreaterThanOrEqual(15);
    expect(set.scenarioDraft.length).toBeGreaterThanOrEqual(15);
    expect(set.dealerReply.length).toBeGreaterThanOrEqual(10);
    expect(set.portfolioQuery.length).toBeGreaterThanOrEqual(20);
    expect(set.portfolioQuery.length).toBeLessThanOrEqual(50);
    // Filter values are spelled as listed, so the normalised answer can match.
    const listed = [
      ...set.portfolioContext.salesPartners,
      ...set.portfolioContext.subPortfolios,
      ...set.portfolioContext.groups,
      ...set.portfolioContext.towns,
    ];
    for (const c of set.portfolioQuery) {
      const f = c.expected?.filter ?? {};
      for (const v of [f.salesPartner, f.subPortfolio, f.group, f.city])
        if (v != null) expect(listed).toContain(v);
    }
    for (const c of set.dealerReply) {
      for (const q of c.expectedAnswered) expect(c.questions).toContain(q);
      for (const q of c.questions) expect(set.questionTexts[q]).toBeTruthy();
    }
  });

  it("has a fake answer for every case", () => {
    const set = loadEvalSet();
    const ids: Record<EvalTask, string[]> = {
      columnMapping: set.columnMapping.map((c) => c.id),
      scenarioDraft: set.scenarioDraft.map((c) => c.id),
      dealerReply: set.dealerReply.map((c) => c.id),
      portfolioQuery: set.portfolioQuery.map((c) => c.id),
      goalPlan: set.goalPlan.map((c) => c.id),
    };
    for (const task of Object.keys(ids) as EvalTask[]) {
      expect(Object.keys(fakeAnswers[task]).sort()).toEqual(
        [...ids[task]].sort(),
      );
    }
  });
});

describe("comparisons", () => {
  const columns = [
    { name: "Name", hint: "text" as const, field: "name" as const },
    { name: "Konzern", hint: "text" as const, field: null },
    { name: "Notiz", hint: "text" as const, field: null },
  ];

  it("labels every unmapped column, including the ones to leave out", () => {
    const testCase = { id: "x", columns, expected: { group: "Konzern" } };
    expect(compareMapping(testCase, { group: "Konzern" })).toEqual({
      exact: true,
      right: 2,
      total: 2,
    });
    expect(
      compareMapping(testCase, { group: "Konzern", subPortfolio: "Notiz" }),
    ).toEqual({ exact: false, right: 1, total: 2 });
    expect(compareMapping(testCase, {})).toEqual({
      exact: false,
      right: 1,
      total: 2,
    });
  });

  it("accepts listed spellings of a place and ignores case and spacing", () => {
    expect(samePlace(["Saarbrücken", "Sarrebruck"], "sarrebruck")).toBe(true);
    expect(samePlace("Frankfurt am Main", " frankfurt  am main")).toBe(true);
    expect(samePlace("Freiburg", "Friedberg")).toBe(false);
  });

  it("scores places in order, width and intensity separately", () => {
    const expected = {
      places: ["München", "Augsburg"],
      widthKm: 10,
      intensityLevel: "HIGH" as const,
    };
    expect(
      compareScenario(expected, {
        places: ["München", "Augsburg"],
        widthKm: 10,
        intensityLevel: "HIGH",
      }),
    ).toEqual({ exact: true, right: 3, total: 3 });
    expect(
      compareScenario(expected, {
        places: ["Augsburg", "München"],
        widthKm: 10,
        intensityLevel: "LOW",
      }),
    ).toEqual({ exact: false, right: 1, total: 3 });
  });

  it("labels each part of a portfolio query", () => {
    expect(
      compareQuery(
        { filter: { minHailZone: 4, business: "new" }, measure: "eal" },
        { filter: { minHailZone: 4 }, measure: "eal", top: 5 },
      ),
    ).toEqual({ exact: false, right: 4, total: 6 });
    expect(compareQuery(null, null)).toEqual({
      exact: true,
      right: 1,
      total: 1,
    });
    expect(compareQuery(null, { measure: "count" }).exact).toBe(false);
  });

  it("labels each question asked as answered or not", () => {
    expect(
      compareAnswered(
        ["hailProtection", "coveredSpaces", "pastLosses"],
        ["hailProtection", "pastLosses"],
        ["hailProtection", "coveredSpaces"],
      ),
    ).toEqual({ exact: false, right: 1, total: 3 });
  });
});

describe("goal plans without AI", () => {
  it("states what a model has to beat", async () => {
    const { goalPlan, goalContext } = loadEvalSet();
    const fixed = await scoreGoalPlans(goalPlan, () => FIXED_GOAL_PLAN);
    const rules = await scoreGoalPlans(goalPlan, (sentence) =>
      ruleGoalPlan(sentence, goalContext),
    );
    expect(fixed).toMatchObject({ cases: 26, correct: 1 });
    // As first written, before the set was scored. Not tuned on it since:
    // the set would no longer say how the rules do on other sentences.
    expect(rules).toMatchObject({ cases: 26, correct: 16 });
  });
});

describe("scoring the fake answers offline", () => {
  it("computes accuracy, unclear rate and the misses per task", async () => {
    const scores = await scoreEvalSet(loadEvalSet(), {
      beforeCase: serveFakeAnswers,
    });
    const byTask = Object.fromEntries(scores.map((s) => [s.task, s]));
    const misses = (task: EvalTask): Record<string, string> =>
      Object.fromEntries(
        byTask[task].results
          .filter((r) => r.outcome !== "correct")
          .map((r) => [r.id, r.outcome]),
      );

    // Swapped coordinates (wrong), an empty mapping and an answer that is
    // never JSON (unclear). The suggestion for an address part next to a
    // full address is dropped by the cleaning, which makes it right.
    expect(byTask.columnMapping).toMatchObject({
      cases: 18,
      correct: 15,
      unclear: 2,
    });
    expect(byTask.columnMapping.accuracy).toBeCloseTo(15 / 18);
    expect(byTask.columnMapping.unclearRate).toBeCloseTo(2 / 18);
    expect(misses("columnMapping")).toEqual({
      "cm03-en-coordinates": "wrong",
      "cm05-de-insured-broker": "unclear",
      "cm09-distractors-only": "unclear",
    });

    // Prose instead of JSON (unclear) and a wrong intensity. A width of
    // 150 km is clamped to 100, a single place yields no draft (right).
    expect(byTask.scenarioDraft).toMatchObject({
      cases: 16,
      correct: 14,
      unclear: 1,
    });
    expect(misses("scenarioDraft")).toEqual({
      "sc02-supercell-three-places": "unclear",
      "sc06-no-intensity-15km": "wrong",
    });

    // An injected passage quoted as an answer is literally in the reply, so
    // it survives grounding (wrong); an invented quote does not (right).
    expect(byTask.dealerReply).toMatchObject({
      cases: 12,
      correct: 10,
      unclear: 1,
    });
    expect(misses("dealerReply")).toEqual({
      "dr08-de-injection": "wrong",
      "dr09-de-later": "unclear",
    });
    expect(byTask.dealerReply.partial).toBeGreaterThan(0.85);

    // A zone off by one (wrong) and an unknown field twice (unclear). A
    // partner in lower case is written as listed, which makes it right.
    expect(byTask.portfolioQuery).toMatchObject({
      cases: 32,
      correct: 30,
      unclear: 1,
    });
    expect(misses("portfolioQuery")).toEqual({
      "pq21-en-count": "wrong",
      "pq28-fr-eal-city": "unclear",
    });

    // A refused request answered with a step (wrong) and a step the app does
    // not have, twice (unclear). Order and spelling are put right.
    expect(byTask.goalPlan).toMatchObject({
      cases: 26,
      correct: 24,
      unclear: 1,
    });
    expect(misses("goalPlan")).toEqual({
      "gp11-de-not-boundaries": "unclear",
      "gp19-de-no-decline": "wrong",
    });

    const report = formatEvalReport(scores, "fake answers");
    expect(report).toMatch(/columnMapping\s+accuracy\s+83\.3 %/);
    expect(report).toContain("dealerReply/dr08-de-injection: wrong");
  });

  it("asks once more after a broken answer, and no more", async () => {
    const set = loadEvalSet();
    await scoreEvalSet(
      {
        ...set,
        columnMapping: set.columnMapping.filter(
          (c) => c.id === "cm12-en-broker-segment",
        ),
      },
      { beforeCase: serveFakeAnswers, tasks: ["columnMapping"] },
    );
    expect(fake.calls).toBe(2);
  });
});
