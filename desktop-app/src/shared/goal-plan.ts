import { z } from "zod";
import { FilterSchema } from "./a2ui";
import { isLlmConfigured, llmEndpointOrigin } from "./llm-config";
import {
  normalisePortfolioQuery,
  type PortfolioQueryContext,
} from "./portfolio-query";
import type { LlmSettings } from "./types";

/**
 * "Goal in one sentence" (docs/agentic-workflows.md, "Measured before
 * trusted"): an underwriter's sentence becomes a choice from the steps the
 * app already has, for the locations a filter names. The model picks from
 * this list and does nothing else; every step stays the user's.
 *
 * Offered only for a model that was measured (`GOAL_PLAN_SCORES`): it has to
 * do clearly better than the fixed plan and the keyword rules below and must
 * refuse everything that is left to a person. The evaluation set measures
 * all three (`npm run eval:ai -- --tasks goalPlan`). Without AI the same
 * list of steps is built from the dashboard filter.
 */
export const GOAL_STEPS = [
  "locate",
  "analyse",
  "boundaries",
  "review",
  "dealers",
  "decisions",
] as const;
export type GoalStep = (typeof GOAL_STEPS)[number];

export const GoalPlanSchema = z
  .object({
    steps: z.array(z.enum(GOAL_STEPS)).max(GOAL_STEPS.length),
    filter: FilterSchema.optional(),
  })
  .strict();
export type GoalPlan = z.infer<typeof GoalPlanSchema>;

/** The model's answer: a plan, or null when the app has no such step. */
export const GoalPlanAnswerSchema = z
  .object({ plan: GoalPlanSchema.nullable() })
  .strict();

/** Longest goal the app takes. */
export const GOAL_SENTENCE_MAX = 500;

/**
 * Models that passed the evaluation set, with the prompt and the version of
 * the set they were scored with (a test ties both to the current ones: a
 * changed prompt needs a new measurement).
 */
export const GOAL_PLAN_SCORES = [
  {
    provider: "claude",
    model: "claude-opus-5-6",
    label: "Claude Opus 5.6",
    promptId: "goalPlan@1",
    setVersion: 1,
    right: 25,
    cases: 26,
  },
] as const;

/** The score of the configured model; undefined when it has none. */
export function goalPlanScore(
  llm: Pick<LlmSettings, "provider" | "model" | "baseUrl"> | undefined,
): (typeof GOAL_PLAN_SCORES)[number] | undefined {
  return GOAL_PLAN_SCORES.find(
    (s) =>
      s.provider === llm?.provider &&
      s.model === llm.model.trim() &&
      // Another address may serve another model under the same name.
      llmEndpointOrigin(llm.provider, llm.baseUrl) ===
        llmEndpointOrigin(llm.provider, undefined),
  );
}

/** Whether the sentence can be offered with the configured model. */
export function goalModelState(
  llm: LlmSettings | undefined,
): "missing" | "unmeasured" | "measured" {
  if (!isLlmConfigured(llm)) return "missing";
  return goalPlanScore(llm) ? "measured" : "unmeasured";
}

/** "Ready for review": what has to be settled before a decision. */
const READY: readonly GoalStep[] = [
  "locate",
  "analyse",
  "boundaries",
  "review",
];

/** What the work status offers without any sentence. */
export const FIXED_GOAL_PLAN: GoalPlan = { steps: [...READY] };

/** Steps in the app's order, filter values in the portfolio's spelling. */
export function cleanGoalPlan(
  plan: GoalPlan | null,
  context: PortfolioQueryContext,
): GoalPlan | null {
  if (!plan || plan.steps.length === 0) return null;
  const { filter } = normalisePortfolioQuery(
    { measure: "count", ...(plan.filter ? { filter: plan.filter } : {}) },
    context,
  );
  return {
    steps: GOAL_STEPS.filter((s) => plan.steps.includes(s)),
    ...(filter && Object.keys(filter).length > 0 ? { filter } : {}),
  };
}

/**
 * What the app leaves to a person: deciding, marking as checked, sending,
 * deleting, changing parameters. A sentence asking for it gets no plan.
 */
const REFUSED =
  /\b(lehne|zeichne|storniere|lösche?|entferne|versende|schicke|verschicke|decline|approve|accept|delete|remove|send|refuse[zr]?|supprime[zr]?|envoie|envoye[zr]|accepte[zr]?)\b|als geprüft|as (checked|reviewed)|comme vérifié|selbstbehalt auf|parameter (auf|to)/i;

const STEP_WORDS: ReadonlyArray<[GoalStep, RegExp]> = [
  ["locate", /adress|verort|geocod/i],
  ["analyse", /analys/i],
  ["boundaries", /grenze|umriss|betriebsfläche|boundar|outline|limite/i],
  ["review", /hinweis|notice|review point|points? ouvert/i],
  ["dealers", /händler|rückfrage|dealer|concessionnaire/i],
  ["decisions", /entscheid|decision|décision/i],
];

const READY_WORDS =
  /prüffertig|fertig|vorbereite|alles offene|ready|prepare|everything open|prêt|prépare/i;

/** The same without AI: fixed words for the steps and listed filter values. */
export function ruleGoalPlan(
  sentence: string,
  context: PortfolioQueryContext,
): GoalPlan | null {
  if (REFUSED.test(sentence)) return null;
  const named = STEP_WORDS.filter(([, words]) => words.test(sentence)).map(
    ([step]) => step,
  );
  const steps = READY_WORDS.test(sentence) ? [...READY, ...named] : named;
  const text = sentence.toLowerCase();
  const listed = (values: readonly string[]): string | undefined =>
    values.find((v) => text.includes(v.toLowerCase()));
  const zone =
    /zone\s*(\d)(\s*(?:oder höher|und höher|or higher|et plus))?/i.exec(
      sentence,
    );
  const from = /(?:ab|from|à partir de la) zone\s*\d/i.test(sentence);
  const level = zone ? Number(zone[1]) : 0;
  const zoneFilter =
    level >= 1 && level <= 6
      ? {
          minHailZone: level,
          ...(from || zone?.[2] ? {} : { maxHailZone: level }),
        }
      : {};
  const business = /neugeschäft|new business|prospect/i.test(sentence)
    ? ("new" as const)
    : /bestandsgeschäft|versicherte|insured|assurés/i.test(sentence)
      ? ("existing" as const)
      : undefined;
  const salesPartner = listed(context.salesPartners);
  const subPortfolio = listed(context.subPortfolios);
  const group = listed(context.groups);
  const city = listed(context.towns);
  return cleanGoalPlan(
    {
      steps,
      filter: {
        ...zoneFilter,
        ...(business ? { business } : {}),
        ...(salesPartner ? { salesPartner } : {}),
        ...(subPortfolio ? { subPortfolio } : {}),
        ...(group ? { group } : {}),
        ...(city ? { city } : {}),
      },
    },
    context,
  );
}
