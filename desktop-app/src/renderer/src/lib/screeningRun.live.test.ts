// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_USAGE, type RunRecord } from "@shared/agent-runs";
import type { Settings } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { AT, analysedSite, resetAppStore } from "@renderer/test/coreFixtures";
import { installFakeApi } from "@renderer/test/renderWithProviders";
import {
  screeningState,
  startScreeningRun,
  stopScreeningRun,
  useScreeningRunStore,
} from "./screeningRun";

/** The run with the app's own parts: store, settings, policy and requests. */

type Api = NonNullable<Parameters<typeof installFakeApi>[0]>;
type Answers = Awaited<ReturnType<Window["api"]["answerSiteQuestions"]>>;

const settings: Settings = {
  language: "de",
  llm: { provider: "openai", model: "made-up-model", hasApiKey: true },
};
const answers: Answers = {
  engine: "llm",
  model: "made-up-model",
  at: AT,
  imageCapturedAt: null,
  imageLabel: "Testbild",
  imageUsable: true,
  answers: [
    {
      question: "hailNet",
      value: "no",
      source: "model",
      at: AT,
      engine: "llm",
      model: "made-up-model",
    },
  ],
};

/** An app whose requests are counted per run, as the main process does. */
function install(extra: Api = {}): ReturnType<typeof installFakeApi> {
  let requests = 0;
  return installFakeApi({
    getSettings: async () => settings,
    getPolicy: async () => ({ state: "none", path: "policy.json", policy: {} }),
    decisionEngine: async () => ({
      engine: "llm",
      model: "made-up-model",
      local: false,
    }),
    aiRunUsage: async () => ({ ...NO_USAGE, requests, images: requests }),
    answerSiteQuestions: async () => {
      requests += 1;
      return answers;
    },
    saveSession: async () => ({ ok: true, revision: 1 }),
    ...extra,
  });
}
async function finished(): Promise<RunRecord> {
  await vi.waitFor(() =>
    expect(useScreeningRunStore.getState().running).toBe(false),
  );
  return useAppStore.getState().runs[0];
}

beforeEach(() => {
  resetAppStore({
    dealerships: [
      analysedSite("Klein", { risk: { ...analysedSite("x").risk!, eal: 10 } }),
      analysedSite("Groß", { risk: { ...analysedSite("x").risk!, eal: 900 } }),
    ],
  });
  useScreeningRunStore.setState({
    running: false,
    phase: null,
    report: null,
    unseen: false,
    stopRequested: false,
  });
});
afterEach(() => vi.restoreAllMocks());

describe("a screening run in the app", () => {
  it("asks for the highest EAL first and stores the answers", async () => {
    const api = install();
    expect(startScreeningRun({ ai: true })).toBe(true);
    const run = await finished();
    expect(
      api.answerSiteQuestions.mock.calls.map(([request]) => request.siteId),
    ).toEqual(["Groß", "Klein"]);
    expect(api.answerSiteQuestions).toHaveBeenCalledWith(
      expect.objectContaining({ runId: run.id, lat: 48, lon: 11 }),
    );
    expect(
      useAppStore.getState().dealerships.map((d) => d.siteAnswers?.[0].value),
    ).toEqual(["no", "no"]);
    expect(run).toMatchObject({
      status: "finished",
      usage: { requests: 2, images: 2 },
      result: { analysed: 2, aiAnswered: 2, aiFailed: 0, aiNotAsked: 0 },
    });
    expect(screeningState().last).toMatchObject({
      analysed: 2,
      ai: "done",
      aiAnswered: 2,
    });
  });

  it("stays within the budget of the settings", async () => {
    install({
      getSettings: async () => ({
        ...settings,
        screeningBudget: {
          maxAiCalls: 1,
          maxImages: 5,
          maxConsecutiveFailures: 3,
        },
      }),
    });
    startScreeningRun({ ai: true });
    expect(await finished()).toMatchObject({
      stopReason: "budgetCalls",
      result: { aiAnswered: 1, aiNotAsked: 1 },
    });
  });

  it("sends nothing when the policy forbids the provider", async () => {
    const api = install({
      getPolicy: async () => ({
        state: "active",
        path: "policy.json",
        policy: { ai: { mode: "local-only" } },
      }),
    });
    startScreeningRun({ ai: true });
    expect(await finished()).toMatchObject({
      status: "finished",
      stopReason: "policy",
    });
    expect(api.answerSiteQuestions).not.toHaveBeenCalled();
  });

  it("adds what a resumed run had sent before the restart", async () => {
    install();
    const before: RunRecord = {
      id: "run-1",
      kind: "screening",
      status: "paused",
      startedAt: AT,
      updatedAt: AT,
      startedBy: "person",
      ai: true,
      done: 3,
      total: 5,
      usage: { ...NO_USAGE, requests: 3, images: 3 },
    };
    startScreeningRun({ ai: true, resume: before });
    expect(await finished()).toMatchObject({
      id: "run-1",
      status: "finished",
      usage: { requests: 5, images: 5 },
    });
  });

  it("does without the AI when it was not asked for", async () => {
    const api = install();
    startScreeningRun({ ai: false });
    expect(await finished()).toMatchObject({
      status: "finished",
      stopReason: "notWanted",
    });
    expect(api.answerSiteQuestions).not.toHaveBeenCalled();
  });

  it("stops the running analysis too, and nothing when it is idle", () => {
    const cancelAnalysis = vi.fn();
    useAppStore.setState({ analyzing: true, cancelAnalysis });
    stopScreeningRun();
    expect(cancelAnalysis).not.toHaveBeenCalled();
    useScreeningRunStore.setState({ running: true });
    stopScreeningRun();
    expect(cancelAnalysis).toHaveBeenCalledOnce();
    expect(useScreeningRunStore.getState().stopRequested).toBe(true);
  });

  it("keeps its summary when it could not be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    install();
    useAppStore.setState({
      saveSession: async () => {
        throw new Error("disk full");
      },
    });
    startScreeningRun({ ai: false });
    expect((await finished()).status).toBe("finished");
    expect(useScreeningRunStore.getState()).toMatchObject({ unseen: true });
  });
});
