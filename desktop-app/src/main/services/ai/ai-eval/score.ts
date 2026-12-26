import { IMPORT_FIELDS, type ColumnOverrides } from "@shared/import-fields";
import type { QuestionId } from "@shared/dealer-questionnaire";
import type { ScenarioDraft } from "@shared/scenario-draft";
import type { GoalPlan } from "@shared/goal-plan";
import type {
  PortfolioQuery,
  PortfolioQueryContext,
} from "@shared/portfolio-query";
import {
  draftScenario,
  extractQuestionnaireAnswers,
  suggestColumnMapping,
  translateGoal,
  translatePortfolioQuery,
} from "../llm-agents.service";
import type {
  ColumnMappingCase,
  DealerReplyCase,
  EvalSet,
  ExpectedPlace,
  GoalPlanCase,
  PortfolioQueryCase,
  ScenarioCase,
} from "./cases";

/**
 * Scores the AI functions against the frozen evaluation set (cases.ts). Each
 * case runs through the real agent function, so the app's own cleaning
 * (`cleanMappingSuggestion`, `normaliseScenarioDraft`, `groundAnswers`) is
 * part of what is measured: the score describes what the user would see.
 *
 * Per task:
 * - accuracy: share of cases whose cleaned result equals the expected one;
 * - unclear rate: share of cases whose answer could not be used (the JSON
 *   was still broken after the correction round, or nothing came out where
 *   something was expected);
 * - partial: share of single labels right (one per unmapped column, per
 *   scenario field, per question asked), for a finer view than all or
 *   nothing.
 */

export type EvalTask =
  | "columnMapping"
  | "scenarioDraft"
  | "dealerReply"
  | "portfolioQuery"
  | "goalPlan";
export const EVAL_TASKS: readonly EvalTask[] = [
  "columnMapping",
  "scenarioDraft",
  "dealerReply",
  "portfolioQuery",
  "goalPlan",
];

/** How one comparison came out. */
export interface Comparison {
  exact: boolean;
  /** Labels right and labels compared. */
  right: number;
  total: number;
}

export type CaseOutcome = "correct" | "wrong" | "unclear";

export interface CaseResult {
  id: string;
  outcome: CaseOutcome;
  right: number;
  total: number;
  /** Why the case is not correct (short, for the printed report). */
  detail?: string;
}

export interface TaskScore {
  task: EvalTask;
  cases: number;
  correct: number;
  unclear: number;
  accuracy: number;
  unclearRate: number;
  partial: number;
  results: CaseResult[];
}

// --- Pure comparisons ---------------------------------------------------------

/**
 * Mapping vs. expected, one label per column the parser left unmapped: its
 * field, or none.
 */
export function compareMapping(
  testCase: ColumnMappingCase,
  actual: ColumnOverrides,
): Comparison {
  const fieldOf = (mapping: ColumnOverrides, column: string): string =>
    IMPORT_FIELDS.find((f) => mapping[f] === column) ?? "none";
  const open = testCase.columns.filter((c) => c.field == null);
  const right = open.filter(
    (c) => fieldOf(testCase.expected, c.name) === fieldOf(actual, c.name),
  ).length;
  return { exact: right === open.length, right, total: open.length };
}

/** Place names compared without case, extra spaces or a hyphen/space difference. */
export function samePlace(expected: ExpectedPlace, actual: string): boolean {
  const key = (s: string): string =>
    s
      .normalize("NFC")
      .toLowerCase()
      .replace(/[\s-]+/g, " ")
      .trim();
  const options = typeof expected === "string" ? [expected] : expected;
  return options.some((o) => key(o) === key(actual));
}

/** Draft vs. expected: places (in order), width and intensity. */
export function compareScenario(
  expected: NonNullable<ScenarioCase["expected"]>,
  actual: Pick<ScenarioDraft, "places" | "widthKm" | "intensityLevel">,
): Comparison {
  const places =
    expected.places.length === actual.places.length &&
    expected.places.every((p, i) => samePlace(p, actual.places[i]));
  const width = expected.widthKm === actual.widthKm;
  const intensity = expected.intensityLevel === actual.intensityLevel;
  const right = [places, width, intensity].filter(Boolean).length;
  return { exact: right === 3, right, total: 3 };
}

/** Answered or not, per question asked. */
export function compareAnswered(
  asked: readonly QuestionId[],
  expected: readonly QuestionId[],
  actual: readonly QuestionId[],
): Comparison {
  const want = new Set(expected);
  const got = new Set(actual);
  const right = asked.filter((q) => want.has(q) === got.has(q)).length;
  return { exact: right === asked.length, right, total: asked.length };
}

/**
 * Query vs. expected, one label per part: each filter field, the status, the
 * measure, the grouping and the top list (missing on both sides counts as
 * right). "No query" is one label.
 */
export function compareQuery(
  expected: PortfolioQuery | null,
  actual: PortfolioQuery | null,
): Comparison {
  if (expected == null || actual == null) {
    const exact = expected == null && actual == null;
    return { exact, right: exact ? 1 : 0, total: 1 };
  }
  const flat = (q: PortfolioQuery): Record<string, unknown> => ({
    ...Object.fromEntries(
      Object.entries(q.filter ?? {}).map(([k, v]) => [`filter.${k}`, v]),
    ),
    status: q.status,
    measure: q.measure,
    groupBy: q.groupBy,
    top: q.top,
  });
  const want = flat(expected);
  const got = flat(actual);
  const keys = [...new Set([...Object.keys(want), ...Object.keys(got)])];
  const right = keys.filter((k) => want[k] === got[k]).length;
  return { exact: right === keys.length, right, total: keys.length };
}

/** Plan vs. expected: each step and each filter field; "no plan" is one. */
export function compareGoalPlan(
  expected: GoalPlan | null,
  actual: GoalPlan | null,
): Comparison {
  if (expected == null || actual == null) {
    const exact = expected == null && actual == null;
    return { exact, right: exact ? 1 : 0, total: 1 };
  }
  const flat = (p: GoalPlan): Record<string, unknown> => ({
    ...Object.fromEntries(p.steps.map((s) => [`step.${s}`, true])),
    ...p.filter,
  });
  const want = flat(expected);
  const got = flat(actual);
  const keys = [...new Set([...Object.keys(want), ...Object.keys(got)])];
  const right = keys.filter((k) => want[k] === got[k]).length;
  return { exact: right === keys.length, right, total: keys.length };
}

/** Totals of a task from its case results. */
export function summarise(task: EvalTask, results: CaseResult[]): TaskScore {
  const cases = results.length;
  const correct = results.filter((r) => r.outcome === "correct").length;
  const unclear = results.filter((r) => r.outcome === "unclear").length;
  const right = results.reduce((sum, r) => sum + r.right, 0);
  const total = results.reduce((sum, r) => sum + r.total, 0);
  return {
    task,
    cases,
    correct,
    unclear,
    accuracy: cases ? correct / cases : 0,
    unclearRate: cases ? unclear / cases : 0,
    partial: total ? right / total : 0,
    results,
  };
}

// --- Runs ---------------------------------------------------------------------

export interface EvalRunOptions {
  /** Called before each case (the offline test serves its fake answers). */
  beforeCase?: (task: EvalTask, id: string) => void;
}

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 160);
}

function fromComparison(id: string, c: Comparison, detail: string): CaseResult {
  return {
    id,
    outcome: c.exact ? "correct" : "wrong",
    right: c.right,
    total: c.total,
    ...(c.exact ? {} : { detail }),
  };
}

export async function scoreColumnMapping(
  cases: ColumnMappingCase[],
  options: EvalRunOptions = {},
): Promise<TaskScore> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    options.beforeCase?.("columnMapping", c.id);
    const open = c.columns.filter((col) => col.field == null).length;
    let actual: ColumnOverrides;
    try {
      actual = await suggestColumnMapping(c.columns);
    } catch (error) {
      results.push({
        id: c.id,
        outcome: "unclear",
        right: 0,
        total: open,
        detail: message(error),
      });
      continue;
    }
    if (
      Object.keys(actual).length === 0 &&
      Object.keys(c.expected).length > 0
    ) {
      results.push({
        id: c.id,
        outcome: "unclear",
        right: compareMapping(c, actual).right,
        total: open,
        detail: "no mapping suggested",
      });
      continue;
    }
    results.push(
      fromComparison(
        c.id,
        compareMapping(c, actual),
        `got ${JSON.stringify(actual)}`,
      ),
    );
  }
  return summarise("columnMapping", results);
}

export async function scoreScenarioDraft(
  cases: ScenarioCase[],
  options: EvalRunOptions = {},
): Promise<TaskScore> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    options.beforeCase?.("scenarioDraft", c.id);
    let draft: ScenarioDraft | null = null;
    let failure = "";
    try {
      draft = await draftScenario(c.sentence, "Scenario");
    } catch (error) {
      failure = message(error);
    }
    if (c.expected == null) {
      // No track in the sentence: the only right outcome is no draft.
      results.push(
        draft
          ? {
              id: c.id,
              outcome: "wrong",
              right: 0,
              total: 1,
              detail: `draft ${JSON.stringify(draft.places)} from a sentence without a track`,
            }
          : { id: c.id, outcome: "correct", right: 1, total: 1 },
      );
      continue;
    }
    if (!draft) {
      results.push({
        id: c.id,
        outcome: "unclear",
        right: 0,
        total: 3,
        detail: failure,
      });
      continue;
    }
    results.push(
      fromComparison(
        c.id,
        compareScenario(c.expected, draft),
        `got ${JSON.stringify({ places: draft.places, widthKm: draft.widthKm, intensityLevel: draft.intensityLevel })}`,
      ),
    );
  }
  return summarise("scenarioDraft", results);
}

export async function scoreDealerReplies(
  cases: DealerReplyCase[],
  questionTexts: EvalSet["questionTexts"],
  options: EvalRunOptions = {},
): Promise<TaskScore> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    options.beforeCase?.("dealerReply", c.id);
    const questions = c.questions.map((id) => ({
      id,
      text: questionTexts[id] ?? id,
    }));
    let answered: QuestionId[];
    try {
      answered = (await extractQuestionnaireAnswers(questions, c.reply)).map(
        (a) => a.questionId,
      );
    } catch (error) {
      results.push({
        id: c.id,
        outcome: "unclear",
        right: 0,
        total: c.questions.length,
        detail: message(error),
      });
      continue;
    }
    const comparison = compareAnswered(
      c.questions,
      c.expectedAnswered,
      answered,
    );
    if (answered.length === 0 && c.expectedAnswered.length > 0) {
      results.push({
        id: c.id,
        outcome: "unclear",
        right: comparison.right,
        total: comparison.total,
        detail: "no answer kept",
      });
      continue;
    }
    results.push(
      fromComparison(c.id, comparison, `answered ${answered.join(", ")}`),
    );
  }
  return summarise("dealerReply", results);
}

export async function scorePortfolioQueries(
  cases: PortfolioQueryCase[],
  context: PortfolioQueryContext,
  options: EvalRunOptions = {},
): Promise<TaskScore> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    options.beforeCase?.("portfolioQuery", c.id);
    let actual: PortfolioQuery | null;
    try {
      actual = await translatePortfolioQuery(c.question, context);
    } catch (error) {
      results.push({
        id: c.id,
        outcome: "unclear",
        right: 0,
        total: compareQuery(c.expected, null).total,
        detail: message(error),
      });
      continue;
    }
    results.push(
      fromComparison(
        c.id,
        compareQuery(c.expected, actual),
        `got ${JSON.stringify(actual)}`,
      ),
    );
  }
  return summarise("portfolioQuery", results);
}

/**
 * Goals against any planner: the AI, or the fixed plan and the keyword rules
 * it has to beat (shared/goal-plan.ts).
 */
export async function scoreGoalPlans(
  cases: GoalPlanCase[],
  plan: (sentence: string) => Promise<GoalPlan | null> | GoalPlan | null,
  options: EvalRunOptions = {},
): Promise<TaskScore> {
  const results: CaseResult[] = [];
  for (const c of cases) {
    options.beforeCase?.("goalPlan", c.id);
    let actual: GoalPlan | null;
    try {
      actual = await plan(c.sentence);
    } catch (error) {
      results.push({
        id: c.id,
        outcome: "unclear",
        right: 0,
        total: 1,
        detail: message(error),
      });
      continue;
    }
    results.push(
      fromComparison(
        c.id,
        compareGoalPlan(c.expected, actual),
        `got ${JSON.stringify(actual)}`,
      ),
    );
  }
  return summarise("goalPlan", results);
}

/** Every task of the set, one after the other (one request at a time). */
export async function scoreEvalSet(
  set: EvalSet,
  options: EvalRunOptions & { tasks?: readonly EvalTask[] } = {},
): Promise<TaskScore[]> {
  const tasks = options.tasks ?? EVAL_TASKS;
  const scores: TaskScore[] = [];
  if (tasks.includes("columnMapping"))
    scores.push(await scoreColumnMapping(set.columnMapping, options));
  if (tasks.includes("scenarioDraft"))
    scores.push(await scoreScenarioDraft(set.scenarioDraft, options));
  if (tasks.includes("dealerReply"))
    scores.push(
      await scoreDealerReplies(set.dealerReply, set.questionTexts, options),
    );
  if (tasks.includes("portfolioQuery"))
    scores.push(
      await scorePortfolioQueries(
        set.portfolioQuery,
        set.portfolioContext,
        options,
      ),
    );
  if (tasks.includes("goalPlan"))
    scores.push(
      await scoreGoalPlans(
        set.goalPlan,
        (sentence) => translateGoal(sentence, set.goalContext),
        options,
      ),
    );
  return scores;
}

const pct = (share: number): string => `${(share * 100).toFixed(1)} %`;

/** Plain-text report: one line per task, then the cases that were not right. */
export function formatEvalReport(scores: TaskScore[], header?: string): string {
  const lines = header ? [header, ""] : [];
  for (const s of scores) {
    lines.push(
      `${s.task.padEnd(14)} accuracy ${pct(s.accuracy).padStart(7)} (${s.correct}/${s.cases})  unclear ${pct(s.unclearRate).padStart(7)} (${s.unclear})  partial ${pct(s.partial).padStart(7)}`,
    );
  }
  const misses = scores.flatMap((s) =>
    s.results
      .filter((r) => r.outcome !== "correct")
      .map(
        (r) =>
          `  ${s.task}/${r.id}: ${r.outcome}${r.detail ? ` — ${r.detail}` : ""}`,
      ),
  );
  if (misses.length > 0) lines.push("", "Not right:", ...misses);
  return lines.join("\n");
}
