import { z } from "zod";
import { FilterSchema } from "./a2ui";
import {
  normalisePortfolioQuery,
  type PortfolioQueryContext,
} from "./portfolio-query";

/**
 * "Goal in one sentence" (docs/agentic-workflows.md, "Measured before
 * trusted"): an underwriter's sentence becomes a choice from the steps the
 * app already has, for the locations a filter names. The model picks from
 * this list and does nothing else; every step stays the user's.
 *
 * Not in the app yet. Without a sentence, the work status already offers
 * every open step of the whole portfolio (`FIXED_GOAL_PLAN`). A translation
 * is worth showing only if it does better than that and than the keyword
 * rules below, which need no AI. The evaluation set measures all three
 * (`npm run eval:ai -- --tasks goalPlan`).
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
