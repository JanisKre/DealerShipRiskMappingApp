import { describe, expect, it, vi } from "vitest";
import {
  SCREENING_DEFAULT_BUDGET,
  aiStopBeforeCall,
  countReviewReasons,
  failureCause,
  isPolicyBlock,
  runScreening,
  screeningTodos,
  type ScreeningDeps,
} from "./screening-run";

function deps(overrides: Partial<ScreeningDeps> = {}): ScreeningDeps & {
  asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    analyse: vi.fn(async () => 4),
    analysisState: () => ({ analysed: 9, failed: 1, waiting: 0, total: 10 }),
    aiPlan: async () => ({ ok: true, ids: ["a", "b", "c"] }),
    askSite: async (id) => {
      asked.push(id);
    },
    reviewQueue: () => ({
      ids: ["b", "x"],
      byReason: countReviewReasons([["boundary"], ["boundary", "imagery"]]),
    }),
    stopRequested: () => false,
    now: () => 1_000,
    ...overrides,
  };
}

describe("stop rules", () => {
  const counter = {
    calls: 0,
    images: 0,
    answered: 0,
    consecutiveFailures: 0,
  };

  it("stops at the call and image budget and after failures in a row", () => {
    const budget = { maxAiCalls: 2, maxImages: 5, maxConsecutiveFailures: 3 };
    expect(aiStopBeforeCall(counter, budget)).toBeNull();
    expect(aiStopBeforeCall({ ...counter, calls: 2 }, budget)).toBe(
      "budgetCalls",
    );
    expect(
      aiStopBeforeCall(
        { ...counter, images: 5 },
        { ...budget, maxAiCalls: 10 },
      ),
    ).toBe("budgetImages");
    expect(
      aiStopBeforeCall({ ...counter, consecutiveFailures: 3 }, budget),
    ).toBe("failures");
  });

  it("recognises a policy block", () => {
    expect(
      isPolicyBlock(new Error("AI_BLOCKED_BY_POLICY: The AI policy is off.")),
    ).toBe(true);
    expect(isPolicyBlock(new Error("HTTP 500"))).toBe(false);
  });
});

describe("runScreening", () => {
  it("runs analysis, the AI step and the review queue in this order", async () => {
    const order: string[] = [];
    const d = deps({
      analyse: async () => {
        order.push("analyse");
        return 4;
      },
      aiPlan: async () => {
        order.push("plan");
        return { ok: true, ids: ["a", "b"] };
      },
      reviewQueue: () => {
        order.push("review");
        return { ids: [], byReason: countReviewReasons([]) };
      },
    });
    const report = await runScreening(d, { ai: true });
    expect(order).toEqual(["analyse", "plan", "review"]);
    expect(d.asked).toEqual(["a", "b"]);
    expect(report.ai).toEqual({
      ran: true,
      stopReason: "done",
      asked: 2,
      answered: 2,
      failed: 0,
      calls: 2,
      images: 2,
      notAsked: 0,
    });
  });

  it("without AI: analysis and review queue only", async () => {
    const d = deps();
    const aiPlan = vi.fn(d.aiPlan);
    const report = await runScreening({ ...d, aiPlan }, { ai: false });
    expect(aiPlan).not.toHaveBeenCalled();
    expect(d.asked).toEqual([]);
    expect(report).toMatchObject({
      stopped: false,
      analysis: { started: 4, analysed: 9, failed: 1, total: 10 },
      ai: { ran: false, skipReason: "notWanted" },
      review: { ids: ["b", "x"] },
    });
    expect(report.review.byReason).toMatchObject({ boundary: 2, imagery: 1 });
    expect(screeningTodos(report)).toEqual([
      { kind: "review", count: 2 },
      { kind: "analysisFailed", count: 1 },
    ]);
  });

  it("skips the AI step when the plan says why", async () => {
    const report = await runScreening(
      deps({ aiPlan: async () => ({ ok: false, reason: "policy" }) }),
      { ai: true },
    );
    expect(report.ai).toEqual({ ran: false, skipReason: "policy" });
  });

  it("keeps to the budget of AI calls", async () => {
    const d = deps({
      aiPlan: async () => ({ ok: true, ids: ["a", "b", "c", "d"] }),
    });
    const report = await runScreening(d, {
      ai: true,
      budget: { ...SCREENING_DEFAULT_BUDGET, maxAiCalls: 2 },
    });
    expect(d.asked).toEqual(["a", "b"]);
    expect(report.ai).toMatchObject({
      stopReason: "budgetCalls",
      notAsked: 2,
    });
    expect(screeningTodos(report)).toContainEqual({
      kind: "aiNotAsked",
      count: 2,
      reason: "budgetCalls",
    });
  });

  it("uses the budget of the plan (settings and policy) unless the run has its own", async () => {
    const plan = {
      ok: true as const,
      ids: ["a", "b", "c", "d"],
      budget: { ...SCREENING_DEFAULT_BUDGET, maxImages: 1 },
    };
    const d = deps({ aiPlan: async () => plan });
    const report = await runScreening(d, { ai: true });
    expect(d.asked).toEqual(["a"]);
    expect(report.ai).toMatchObject({ stopReason: "budgetImages", images: 1 });

    const own = deps({ aiPlan: async () => plan });
    await runScreening(own, { ai: true, budget: SCREENING_DEFAULT_BUDGET });
    expect(own.asked).toEqual(["a", "b", "c", "d"]);
  });

  it("stops on a policy block at once", async () => {
    const d = deps({
      askSite: async () => {
        throw new Error("AI_BLOCKED_BY_POLICY: not allowed");
      },
    });
    const report = await runScreening(d, { ai: true });
    expect(report.ai).toMatchObject({
      stopReason: "policyBlocked",
      asked: 1,
      failed: 1,
      notAsked: 2,
    });
    expect(screeningTodos(report)).toContainEqual({ kind: "aiPolicy" });
  });

  it("stops after N failures in a row; a success resets the count", async () => {
    const results = [false, false, true, false, false, false, true];
    let i = 0;
    const d = deps({
      aiPlan: async () => ({
        ok: true,
        ids: results.map((_, n) => `s${n}`),
      }),
      askSite: async () => {
        if (!results[i++]) throw new Error("HTTP 500");
      },
    });
    const report = await runScreening(d, {
      ai: true,
      budget: { maxAiCalls: 50, maxImages: 50, maxConsecutiveFailures: 3 },
    });
    expect(report.ai).toMatchObject({
      stopReason: "failures",
      asked: 6,
      answered: 1,
      failed: 5,
      notAsked: 1,
    });
  });

  it("stops between locations when asked to, and after a stopped analysis", async () => {
    let stop = false;
    const d = deps({
      askSite: async () => {
        stop = true;
      },
      stopRequested: () => stop,
    });
    const report = await runScreening(d, { ai: true });
    expect(report.stopped).toBe(true);
    expect(report.ai).toMatchObject({ stopReason: "stopped", asked: 1 });

    const plan = vi.fn();
    const afterAnalysis = await runScreening(
      deps({ stopRequested: () => true, aiPlan: plan }),
      { ai: true },
    );
    expect(plan).not.toHaveBeenCalled();
    expect(afterAnalysis.stopped).toBe(true);
  });
});

describe("failures and real use", () => {
  const roomy = { maxAiCalls: 50, maxImages: 50, maxConsecutiveFailures: 10 };

  it("tells causes apart by the message", () => {
    expect(failureCause(new Error("AI_BLOCKED_BY_POLICY: off"))).toBe("policy");
    expect(failureCause(new Error("HTTP 503"))).toBe("temporary");
    expect(failureCause(new Error("Request timed out"))).toBe("temporary");
    expect(failureCause(new Error("HTTP 401 invalid key"))).toBe("setup");
    expect(failureCause(new Error("connect ECONNREFUSED"))).toBe("setup");
    expect(failureCause(new Error("The image shows no lot"))).toBe("content");
  });

  it("tries a passing failure once more, after the others, and nothing else", async () => {
    const asked: string[] = [];
    const seen: Array<[string, number, string]> = [];
    const report = await runScreening(
      deps({
        askSite: async (id) => {
          asked.push(id);
          if (id === "a" && asked.filter((x) => x === "a").length === 1)
            throw new Error("HTTP 503");
          if (id === "b") throw new Error("No usable answer");
        },
        onFailure: (id, f) => seen.push([id, f.tries, f.cause]),
      }),
      { ai: true, budget: roomy },
    );
    expect(asked).toEqual(["a", "b", "c", "a"]);
    expect(seen).toEqual([
      ["a", 1, "temporary"],
      ["b", 1, "content"],
    ]);
    expect(report.ai).toMatchObject({ asked: 3, answered: 2, failed: 1 });
  });

  it("ends at once when the key or the address does not work", async () => {
    const report = await runScreening(
      deps({
        askSite: async () => {
          throw new Error("HTTP 401");
        },
      }),
      { ai: true, budget: roomy },
    );
    expect(report.ai).toMatchObject({
      stopReason: "setup",
      asked: 1,
      notAsked: 2,
    });
  });

  it("counts the budget on what was really sent, earlier parts included", async () => {
    let requests = 6;
    const report = await runScreening(
      deps({
        askSite: async () => {
          requests += 2;
        },
        usage: async () => ({
          requests,
          images: requests,
          inputTokens: 100,
          outputTokens: 10,
        }),
      }),
      { ai: true, budget: { ...roomy, maxAiCalls: 9 } },
    );
    expect(report.ai).toMatchObject({
      stopReason: "budgetCalls",
      asked: 2,
      calls: 10,
      tokens: 110,
      notAsked: 1,
    });
  });

  it("does not try a location again that used up its attempts before", async () => {
    const d = deps();
    const report = await runScreening(d, {
      ai: true,
      budget: roomy,
      failures: { b: { tries: 2, cause: "temporary" } },
    });
    expect(d.asked).toEqual(["a", "c"]);
    expect(report.ai).toMatchObject({ asked: 2, notAsked: 1 });
  });

  it("reports a portfolio of 500 completely within the budget", async () => {
    const d = deps({
      aiPlan: async () => ({
        ok: true,
        ids: Array.from({ length: 500 }, (_, i) => `s${i}`),
      }),
    });
    const report = await runScreening(d, { ai: true });
    if (!report.ai.ran) throw new Error("expected an AI step");
    expect(report.ai.calls).toBe(SCREENING_DEFAULT_BUDGET.maxAiCalls);
    expect(report.ai.asked + report.ai.notAsked).toBe(500);
  });
});
