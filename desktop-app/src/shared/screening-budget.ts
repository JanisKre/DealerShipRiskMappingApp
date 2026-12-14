import { z } from "zod";

/**
 * Budget of the screening run's AI step (docs/ai-features.md, "Screening
 * run"). The user sets it in the AI settings; a machine-wide policy can
 * only lower it (docs/admin-guide.md, `screeningRun`). Kept free of other
 * app modules so the settings and policy schemas can import it.
 */

export interface ScreeningBudget {
  /** AI requests one run may send. */
  maxAiCalls: number;
  /** Aerial images one run may send to the AI. */
  maxImages: number;
  /** The AI step stops after this many failed locations in a row. */
  maxConsecutiveFailures: number;
}

export type ScreeningBudgetKey = keyof ScreeningBudget;

export const SCREENING_BUDGET_KEYS: readonly ScreeningBudgetKey[] = [
  "maxAiCalls",
  "maxImages",
  "maxConsecutiveFailures",
];

export const SCREENING_DEFAULT_BUDGET: ScreeningBudget = {
  maxAiCalls: 50,
  maxImages: 50,
  maxConsecutiveFailures: 3,
};

/**
 * What the user (and the policy) may set. One site-question request sends
 * one aerial image, so 500 requests is a long run on a big portfolio, not
 * an unbounded one; 20 failures in a row means the engine is down.
 */
export const SCREENING_BUDGET_LIMITS: Record<
  ScreeningBudgetKey,
  { min: number; max: number }
> = {
  maxAiCalls: { min: 1, max: 500 },
  maxImages: { min: 1, max: 500 },
  maxConsecutiveFailures: { min: 1, max: 20 },
};

const limited = (key: ScreeningBudgetKey): z.ZodNumber =>
  z
    .number()
    .int()
    .min(SCREENING_BUDGET_LIMITS[key].min)
    .max(SCREENING_BUDGET_LIMITS[key].max);

/** The user's budget in the settings; a missing key keeps the default. */
export const ScreeningBudgetSettingsSchema = z.object({
  maxAiCalls: limited("maxAiCalls").optional(),
  maxImages: limited("maxImages").optional(),
  maxConsecutiveFailures: limited("maxConsecutiveFailures").optional(),
});
export type ScreeningBudgetSettings = z.infer<
  typeof ScreeningBudgetSettingsSchema
>;

/** Caps set by IT (`screeningRun` in the policy); unknown keys are errors. */
export const ScreeningBudgetPolicySchema =
  ScreeningBudgetSettingsSchema.strict();
export type ScreeningBudgetPolicy = z.infer<typeof ScreeningBudgetPolicySchema>;

/**
 * The budget a run uses: the user's value (or the default), lowered to the
 * policy's cap where the policy sets one. `capped` names the keys the
 * policy lowered, so the settings can show them as locked.
 */
export function effectiveScreeningBudget(
  user: ScreeningBudgetSettings | undefined,
  cap: ScreeningBudgetPolicy | undefined,
): { budget: ScreeningBudget; capped: ScreeningBudgetKey[] } {
  const budget = { ...SCREENING_DEFAULT_BUDGET };
  const capped: ScreeningBudgetKey[] = [];
  for (const key of SCREENING_BUDGET_KEYS) {
    const own = user?.[key];
    const chosen =
      own != null &&
      ScreeningBudgetSettingsSchema.shape[key].safeParse(own).success
        ? own
        : SCREENING_DEFAULT_BUDGET[key];
    const limit = cap?.[key];
    if (limit != null && limit < chosen) {
      budget[key] = limit;
      capped.push(key);
    } else {
      budget[key] = chosen;
    }
  }
  return { budget, capped };
}
