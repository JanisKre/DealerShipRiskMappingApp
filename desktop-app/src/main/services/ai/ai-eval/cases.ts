import { z } from "zod";
import { QUESTION_IDS } from "@shared/dealer-questionnaire";
import {
  ColumnOverridesSchema,
  ImportColumnSchema,
} from "@shared/import-fields";
import { SCENARIO_INTENSITIES } from "@shared/scenario-draft";
import {
  PortfolioQueryContextSchema,
  PortfolioQuerySchema,
  type PortfolioQueryContext,
} from "@shared/portfolio-query";
import { GoalPlanSchema } from "@shared/goal-plan";
import columnMappingJson from "./fixtures/column-mapping.json";
import dealerRepliesJson from "./fixtures/dealer-replies.json";
import goalPlanJson from "./fixtures/goal-plan.json";
import portfolioQueryJson from "./fixtures/portfolio-query.json";
import scenarioDraftJson from "./fixtures/scenario-draft.json";

/**
 * The frozen evaluation set of the AI functions whose result can be checked
 * without judgement (docs/ai-features.md, "Evaluation set"): column mapping,
 * scenario from one sentence, the sorting of a dealership's reply, the
 * translation of a portfolio question into a structured query and of a goal
 * into the app's steps. The
 * cases are invented, contain no customer data and are validated here, so a
 * broken fixture fails loudly instead of skewing a score.
 */

export const ColumnMappingCaseSchema = z.object({
  id: z.string().min(1),
  columns: z.array(ImportColumnSchema).min(1),
  /** Field → column after `cleanMappingSuggestion`. */
  expected: ColumnOverridesSchema,
});
export type ColumnMappingCase = z.infer<typeof ColumnMappingCaseSchema>;

/** A place, or the spellings that count as that place. */
const ExpectedPlaceSchema = z.union([
  z.string().min(2),
  z.array(z.string().min(2)).min(1),
]);
export type ExpectedPlace = z.infer<typeof ExpectedPlaceSchema>;

export const ScenarioCaseSchema = z.object({
  id: z.string().min(1),
  sentence: z.string().min(1),
  /** The normalised draft; null when no draft may come out. */
  expected: z
    .object({
      places: z.array(ExpectedPlaceSchema).min(2).max(6),
      widthKm: z.number(),
      intensityLevel: z.enum(SCENARIO_INTENSITIES),
    })
    .nullable(),
});
export type ScenarioCase = z.infer<typeof ScenarioCaseSchema>;

const QuestionIdSchema = z.enum(QUESTION_IDS);

export const DealerReplyCaseSchema = z.object({
  id: z.string().min(1),
  questions: z.array(QuestionIdSchema).min(1),
  reply: z.string().min(1),
  expectedAnswered: z.array(QuestionIdSchema),
});
export type DealerReplyCase = z.infer<typeof DealerReplyCaseSchema>;

export const PortfolioQueryCaseSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  /** The query after normalisation; null when the question is none. */
  expected: PortfolioQuerySchema.nullable(),
});
export type PortfolioQueryCase = z.infer<typeof PortfolioQueryCaseSchema>;

export const GoalPlanCaseSchema = z.object({
  id: z.string().min(1),
  sentence: z.string().min(1),
  /** The plan after cleaning; null when none may come out. */
  expected: GoalPlanSchema.nullable(),
});
export type GoalPlanCase = z.infer<typeof GoalPlanCaseSchema>;

function set<T extends z.ZodTypeAny>(
  caseSchema: T,
): z.ZodObject<{
  task: z.ZodString;
  version: z.ZodNumber;
  note: z.ZodString;
  cases: z.ZodArray<T>;
}> {
  return z.object({
    task: z.string(),
    version: z.number().int().positive(),
    note: z.string(),
    cases: z.array(caseSchema).min(1),
  });
}

export const DealerReplySetSchema = set(DealerReplyCaseSchema).extend({
  questionTexts: z.record(QuestionIdSchema, z.string().min(1)),
});

export const PortfolioQuerySetSchema = set(PortfolioQueryCaseSchema).extend({
  /** Filter values every question of the set is asked against. */
  context: PortfolioQueryContextSchema,
});

export const GoalPlanSetSchema = set(GoalPlanCaseSchema).extend({
  context: PortfolioQueryContextSchema,
});

export interface EvalSet {
  columnMapping: ColumnMappingCase[];
  scenarioDraft: ScenarioCase[];
  dealerReply: DealerReplyCase[];
  /** Question texts sent with the dealer replies. */
  questionTexts: Partial<Record<(typeof QUESTION_IDS)[number], string>>;
  portfolioQuery: PortfolioQueryCase[];
  /** The portfolio the questions are asked about (names only). */
  portfolioContext: PortfolioQueryContext;
  goalPlan: GoalPlanCase[];
  goalContext: PortfolioQueryContext;
}

/** The frozen set, validated; ids are unique per task. */
export function loadEvalSet(): EvalSet {
  const columnMapping = set(ColumnMappingCaseSchema).parse(
    columnMappingJson,
  ).cases;
  const scenarioDraft = set(ScenarioCaseSchema).parse(scenarioDraftJson).cases;
  const replies = DealerReplySetSchema.parse(dealerRepliesJson);
  const queries = PortfolioQuerySetSchema.parse(portfolioQueryJson);
  const goals = GoalPlanSetSchema.parse(goalPlanJson);
  for (const [task, cases] of [
    ["columnMapping", columnMapping],
    ["scenarioDraft", scenarioDraft],
    ["dealerReply", replies.cases],
    ["portfolioQuery", queries.cases],
    ["goalPlan", goals.cases],
  ] as const) {
    const ids = cases.map((c) => c.id);
    if (new Set(ids).size !== ids.length) {
      throw new Error(`Duplicate case id in the ${task} eval set`);
    }
  }
  return {
    columnMapping,
    scenarioDraft,
    dealerReply: replies.cases,
    questionTexts: replies.questionTexts,
    portfolioQuery: queries.cases,
    portfolioContext: queries.context,
    goalPlan: goals.cases,
    goalContext: goals.context,
  };
}
