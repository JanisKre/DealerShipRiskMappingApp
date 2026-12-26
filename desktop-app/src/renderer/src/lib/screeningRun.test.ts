import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import type { ScreeningDeps } from "@shared/screening-run";
import {
  aiStepAllowed,
  analyseOpen,
  screeningState,
  startScreeningRun,
  stopScreeningRun,
  useScreeningRunStore,
} from "./screeningRun";
import { useAppStore } from "@renderer/store/appStore";

const llm = { provider: "openai" as const, model: "gpt-test", hasApiKey: true };

describe("aiStepAllowed", () => {
  const base = {
    engine: "llm" as const,
    local: false,
    settings: { llm },
    policy: {},
  };

  it("needs an engine, the policy and, for the app's AI, a model that reads images", () => {
    expect(aiStepAllowed(base)).toEqual({ ok: true });
    expect(aiStepAllowed({ ...base, engine: null })).toEqual({
      ok: false,
      reason: "noEngine",
    });
    expect(aiStepAllowed({ ...base, settings: {} })).toEqual({
      ok: false,
      reason: "notSetUp",
    });
    expect(
      aiStepAllowed({
        ...base,
        settings: {
          llm,
          llmCapabilities: {
            provider: "openai",
            model: "gpt-test",
            vision: "no",
          },
        } as never,
      }),
    ).toEqual({ ok: false, reason: "notCapable" });
  });

  it("follows the AI policy: off blocks, local-only lets only a local engine through", () => {
    expect(aiStepAllowed({ ...base, policy: { ai: { mode: "off" } } })).toEqual(
      { ok: false, reason: "policy" },
    );
    expect(
      aiStepAllowed({ ...base, policy: { ai: { mode: "local-only" } } }),
    ).toEqual({ ok: false, reason: "policy" });
    expect(
      aiStepAllowed({
        ...base,
        engine: "ollama",
        local: true,
        policy: { ai: { mode: "local-only" } },
      }),
    ).toEqual({ ok: true });
  });
});

describe("analyseOpen", () => {
  const site = (id: string, analysed: boolean): AnalyzedDealership =>
    ({
      id,
      name: id,
      lat: 51,
      lon: 13,
      ...(analysed
        ? {
            risk: {
              overallScore: 1,
              perils: [],
              eal: 1,
              computedAt: "2026-11-01T00:00:00Z",
            },
          }
        : {}),
    }) as AnalyzedDealership;

  it("continues an interrupted import, then analyses sites without a result; failed ones stay with the human", async () => {
    const state = {
      dealerships: [site("a", true), site("b", false), site("c", false)],
      analyzing: false,
      pendingAnalysis: [{ id: "p", name: "p", address: "x" }],
      analysisErrors: { c: "HTTP 500" },
      resumeAnalysis: vi.fn(async () => {
        state.pendingAnalysis = [];
      }),
      reanalyzeDealerships: vi.fn(async () => undefined),
    };
    const started = await analyseOpen(() => state as never);
    expect(state.resumeAnalysis).toHaveBeenCalled();
    expect(state.reanalyzeDealerships).toHaveBeenCalledWith(["b"]);
    expect(started).toBe(2);
  });
});

describe("one run at a time", () => {
  it("starts in the background, refuses a second run and reports counts only", async () => {
    useAppStore.setState({
      dealerships: [{ id: "a", name: "Autohaus A" } as AnalyzedDealership],
      analyzing: false,
    });
    let release: () => void = () => undefined;
    const deps: ScreeningDeps = {
      analyse: () =>
        new Promise<number>((resolve) => {
          release = () => resolve(1);
        }),
      analysisState: () => ({ analysed: 1, failed: 0, waiting: 0, total: 1 }),
      aiPlan: async () => ({ ok: false, reason: "noEngine" }),
      askSite: async () => undefined,
      reviewQueue: () => ({
        ids: ["a"],
        byReason: {
          boundary: 1,
          sharedLot: 0,
          noImage: 0,
          imagery: 0,
          underwriting: 0,
          boundaryAi: 0,
          imageUnusableAi: 0,
          handCount: 0,
        },
      }),
      stopRequested: () => useScreeningRunStore.getState().stopRequested,
    };
    expect(startScreeningRun({ ai: true }, deps)).toBe(true);
    expect(startScreeningRun({ ai: true }, deps)).toBe(false);
    expect(screeningState().running).toBe(true);
    stopScreeningRun();
    expect(useScreeningRunStore.getState().stopRequested).toBe(true);
    release();
    await vi.waitFor(() =>
      expect(useScreeningRunStore.getState().running).toBe(false),
    );
    expect(screeningState().last).toMatchObject({
      stopped: true,
      analysed: 1,
      needsReview: 1,
    });
    expect(useScreeningRunStore.getState().unseen).toBe(true);
    expect(JSON.stringify(screeningState())).not.toContain("Autohaus");
  });
});

describe("a run kept with the portfolio", () => {
  const deps = (patch: Partial<ScreeningDeps> = {}): ScreeningDeps => ({
    analyse: async () => 0,
    analysisState: () => ({ analysed: 2, failed: 0, waiting: 0, total: 2 }),
    aiPlan: async () => ({ ok: true, ids: ["a", "b"] }),
    askSite: async () => undefined,
    reviewQueue: () => ({ ids: [], byReason: {} as never }),
    stopRequested: () => useScreeningRunStore.getState().stopRequested,
    ...patch,
  });
  const done = (): Promise<void> =>
    vi.waitFor(() =>
      expect(useScreeningRunStore.getState().running).toBe(false),
    );

  beforeEach(() => {
    useAppStore.setState({
      dealerships: [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ] as AnalyzedDealership[],
      analyzing: false,
      runs: [],
      saveSession: async () => undefined,
    });
  });

  it("is paused by a stop and goes on under its own id, attempts included", async () => {
    const asked: string[] = [];
    startScreeningRun(
      { ai: true, startedBy: "agent" },
      deps({
        askSite: async (id) => {
          asked.push(id);
          stopScreeningRun();
          throw new Error("No usable answer");
        },
      }),
    );
    await done();
    const [paused] = useAppStore.getState().runs;
    expect(paused).toMatchObject({
      status: "paused",
      startedBy: "agent",
      failures: { a: { tries: 1, cause: "content" } },
    });

    startScreeningRun({ ai: true, resume: paused }, deps());
    await done();
    const { runs } = useAppStore.getState();
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      id: paused.id,
      status: "finished",
      result: { aiAnswered: 2 },
      failures: { a: { tries: 1 } },
    });
  });

  it("is marked as failed when it breaks", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    startScreeningRun(
      { ai: false },
      deps({
        analyse: async () => {
          throw new Error("broken");
        },
      }),
    );
    await done();
    expect(useAppStore.getState().runs[0].status).toBe("failed");
  });
});
