import { describe, expect, it } from "vitest";
import { RISK_MODEL_VERSION } from "@shared/constants";
import type { AnalyzedDealership } from "@shared/types";
import {
  hasOldRiskModel,
  isRiskOutdated,
  missesHailModel,
} from "./riskOutdated";

const scored = (
  hailModelVersion?: string,
  modelVersion = RISK_MODEL_VERSION,
): AnalyzedDealership =>
  ({
    id: "a",
    name: "A",
    risk: { modelVersion, ealBreakdown: { hailDetail: { hailModelVersion } } },
  }) as unknown as AnalyzedDealership;
const unscored = { id: "b", name: "B" } as unknown as AnalyzedDealership;

describe("outdated results", () => {
  it("finds results of an older risk model", () => {
    expect(hasOldRiskModel(scored(undefined, "screening-0.5.3"))).toBe(true);
    expect(hasOldRiskModel(scored())).toBe(false);
    expect(hasOldRiskModel(unscored)).toBe(false);
  });

  it("asks for a recalculation after a hail model was installed or replaced", () => {
    expect(missesHailModel(scored(), "m-1")).toBe(true);
    expect(missesHailModel(scored("m-0"), "m-1")).toBe(true);
    expect(missesHailModel(scored("m-1"), "m-1")).toBe(false);
  });

  it("asks for a recalculation after the hail model was removed", () => {
    expect(missesHailModel(scored("m-1"), null)).toBe(true);
    expect(missesHailModel(scored(), null)).toBe(false);
  });

  it("does not ask without a result or while the model's state is unknown", () => {
    expect(missesHailModel(unscored, "m-1")).toBe(false);
    expect(missesHailModel(unscored, null)).toBe(false);
    expect(missesHailModel(scored("m-1"), undefined)).toBe(false);
    expect(missesHailModel(scored(), undefined)).toBe(false);
  });

  it("asks for a recalculation when the deductible of a hail result changed", () => {
    const d = scored("m-1");
    Object.assign(d.risk!.ealBreakdown!.hailDetail!, {
      hailModel: {
        terms: { deductibleEur: 500, limitEur: 100_000, ownLimit: false },
      },
    });
    expect(isRiskOutdated({ ...d, deductibleEur: 500 }, "m-1")).toBe(false);
    expect(isRiskOutdated({ ...d, deductibleEur: 900 }, "m-1")).toBe(true);
    expect(isRiskOutdated(scored("m-1"), "m-1")).toBe(false);
    expect(isRiskOutdated(scored("m-0"), "m-1")).toBe(true);
  });
});
