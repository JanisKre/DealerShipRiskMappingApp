import { describe, expect, it } from "vitest";
import {
  SCREENING_DEFAULT_BUDGET,
  ScreeningBudgetSettingsSchema,
  effectiveScreeningBudget,
} from "./screening-budget";
import { SettingsSchema } from "./types";

describe("effectiveScreeningBudget", () => {
  it("uses the defaults without settings or policy", () => {
    expect(effectiveScreeningBudget(undefined, undefined)).toEqual({
      budget: SCREENING_DEFAULT_BUDGET,
      capped: [],
    });
  });

  it("takes the user's values", () => {
    expect(
      effectiveScreeningBudget(
        { maxAiCalls: 200, maxConsecutiveFailures: 5 },
        undefined,
      ).budget,
    ).toEqual({ maxAiCalls: 200, maxImages: 50, maxConsecutiveFailures: 5 });
  });

  it("lets the policy lower a value but never raise it", () => {
    const result = effectiveScreeningBudget(
      { maxAiCalls: 200, maxImages: 10 },
      { maxAiCalls: 20, maxImages: 100, maxConsecutiveFailures: 2 },
    );
    expect(result.budget).toEqual({
      maxAiCalls: 20,
      maxImages: 10,
      maxConsecutiveFailures: 2,
    });
    expect(result.capped).toEqual(["maxAiCalls", "maxConsecutiveFailures"]);
  });

  it("falls back to the default for a stored value out of range", () => {
    const tampered = { maxAiCalls: 100_000 } as never;
    expect(
      effectiveScreeningBudget(tampered, undefined).budget.maxAiCalls,
    ).toBe(SCREENING_DEFAULT_BUDGET.maxAiCalls);
  });
});

describe("budget settings", () => {
  it("rejects values outside the limits in the settings schema", () => {
    expect(
      ScreeningBudgetSettingsSchema.safeParse({ maxAiCalls: 0 }).success,
    ).toBe(false);
    expect(
      ScreeningBudgetSettingsSchema.safeParse({ maxImages: 501 }).success,
    ).toBe(false);
    expect(
      SettingsSchema.safeParse({
        screeningBudget: { maxConsecutiveFailures: 21 },
      }).success,
    ).toBe(false);
    expect(
      SettingsSchema.parse({ screeningBudget: { maxAiCalls: 10 } })
        .screeningBudget,
    ).toEqual({ maxAiCalls: 10 });
  });
});
