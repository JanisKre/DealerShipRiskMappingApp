import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { GOAL_PLAN_SCORES } from "@shared/goal-plan";
import goalPlanJson from "./ai-eval/fixtures/goal-plan.json";
import { AGENT_PROMPT_IDS, goalPlanSystemPrompt } from "./llm-agents.service";

describe("models offered for a goal in one sentence", () => {
  it("were scored with this prompt and this evaluation set", () => {
    for (const score of GOAL_PLAN_SCORES) {
      expect(score.promptId).toBe(AGENT_PROMPT_IDS.goalPlan);
      expect(score.setVersion).toBe(goalPlanJson.version);
      expect(score.cases).toBe(goalPlanJson.cases.length);
    }
    // Changed wording: raise the prompt version, measure again
    // (`npm run eval:ai -- --tasks goalPlan`), then update the scores.
    expect(
      createHash("sha256").update(goalPlanSystemPrompt()).digest("hex"),
    ).toBe("0df09ad27c1492b2d3edbdab700a25d8da673049664c9e1da49019bd7d0c3613");
  });
});
