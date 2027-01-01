// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api, ApiError, type Evaluation, type Round } from "./api";
import {
  appEvaluation,
  atSweepEdge,
  bestThreshold,
  currentRun,
  errorText,
  jobTitle,
  OFFLINE_EVENT,
  roundBlocked,
  setupStep,
  showError,
  stageName,
  stageNames,
  startStep,
  suggestedThreshold,
  suggestionSource,
  ultralyticsEvaluation,
} from "./lib";
import { makeJob, makeStatus, renderStudio } from "./test/renderStudio";

const evaluation = (more: Partial<Evaluation> = {}): Evaluation => ({
  file: "eval.json",
  pipeline: "app-inferWindow",
  run: "round-01",
  thresholds: [
    { conf: 0.3, mae: 4, bias: 0.05, within10: 0.5 },
    { conf: 0.4, mae: 3, bias: 0.03, within10: 0.6 },
    { conf: 0.5, mae: 3.5, bias: -0.01, within10: 0.6 },
    { conf: 0.6, mae: 6, bias: 0, within10: 0.3 },
  ],
  ...more,
});
const none = { tiles: 0, doneTiles: 0, questions: 0, sites: 0, openSites: 0 };
const fresh = {
  review: { ...none, weights: null },
  audit: { ...none, weights: null },
};
const sites = (
  n: number,
  tiles: number,
): ReturnType<typeof makeStatus>["sites"] => ({
  ...makeStatus().sites,
  sites: n,
  tiles,
});

describe("texts from the server", () => {
  it("says a refusal in the interface language, with its values", () => {
    const e = new ApiError("roh", "out_of_range", 400, {
      key: "epochs",
      lo: 1,
      hi: 300,
    });
    expect(errorText(e)).toBe("„epochs“ muss zwischen 1 und 300 liegen.");
    expect(errorText(new ApiError("roh", "http", 502))).toBe("Fehler 502.");
    expect(errorText(new ApiError("roh", "brandneu", 400))).toBe("roh");
    expect(errorText(new Error("kaputt"))).toBe("kaputt");
    expect(errorText("Text")).toBe("Text");
  });

  it("translates jobs and stages it knows and keeps the others", () => {
    expect(
      jobTitle({
        title: "alt",
        titleKey: "evaluate",
        titleParams: { run: "x" },
      }),
    ).toBe("Auswerten: x");
    expect(jobTitle({ title: "alt", titleKey: "brandneu" })).toBe("alt");
    expect(jobTitle({ title: "alt" })).toBe("alt");
    expect(stageName("train", "x")).toBe("Training");
    expect(stageName("brandneu", "Neues")).toBe("Neues");
    expect(stageName(null, null)).toBe("");
    expect(stageNames(["evaluate", "brandneu"])).toBe("Auswerten, brandneu");
    expect(stageNames()).toBe("");
  });

  it("tells the page about a lost studio instead of raising a toast", async () => {
    renderStudio(<p />);
    const offline = vi.fn();
    window.addEventListener(OFFLINE_EVENT, offline);
    showError(new ApiError("", "offline", 0));
    window.removeEventListener(OFFLINE_EVENT, offline);
    expect(offline).toHaveBeenCalledOnce();
    showError(new Error("kaputt"));
    await screen.findByText("kaputt");
    expect(screen.queryByText(/nicht erreichbar/)).toBeNull();
  });
});

describe("which model is meant", () => {
  const round = { run: "round-02" } as Round;
  it("is the last round, else the installed run, else any", () => {
    const run = (weights: string[], rounds: Round[] = []): string =>
      currentRun(makeStatus({ weights, rounds }));
    expect(run(["dealer-obb", "round-02"], [round])).toBe("round-02");
    expect(run(["dealer-obb", "x"], [round])).toBe("dealer-obb");
    expect(run(["x", "y"])).toBe("y");
    expect(run([])).toBe("");
  });

  it("suggests with the start weights until there is a run", () => {
    expect(suggestionSource(makeStatus())).toEqual({ weights: "round-01" });
    const base = (baseModels: string[]): ReturnType<typeof suggestionSource> =>
      suggestionSource(makeStatus({ weights: [], baseModels }));
    expect(base(["a.pt", "yolo11s-obb.pt"])).toEqual({
      base: "yolo11s-obb.pt",
    });
    expect(base(["a.pt"])).toEqual({ base: "a.pt" });
    expect(base([])).toBeNull();
  });

  it("takes the latest measurement of each kind", () => {
    const status = makeStatus({
      evals: [
        evaluation({ file: "alt" }),
        evaluation({ file: "neu" }),
        evaluation({ file: "ultra", pipeline: "ultralytics" }),
      ],
    });
    expect(appEvaluation(status, "round-01")?.file).toBe("neu");
    expect(ultralyticsEvaluation(status, "round-01")?.file).toBe("ultra");
    expect(appEvaluation(status, "x")).toBeNull();
    expect(ultralyticsEvaluation(status, "x")).toBeNull();
  });
});

describe("the threshold for the manifest", () => {
  it("has the smallest bias where the error is about the best", () => {
    const e = evaluation();
    expect(bestThreshold(e).conf).toBe(0.4);
    expect(suggestedThreshold(e).conf).toBe(0.5); // 0.6 has no bias, but is worse
    expect(atSweepEdge(e, suggestedThreshold(e))).toBe(false);
    expect(atSweepEdge(e, e.thresholds[3])).toBe(true);
    const one = evaluation({ thresholds: [e.thresholds[0]] });
    expect(atSweepEdge(one, one.thresholds[0])).toBe(false);
  });
});

describe("the setup of a fresh clone", () => {
  it("leads from the site list to the first suggestions", () => {
    expect(setupStep(makeStatus())).toBeNull();
    expect(setupStep(makeStatus({ ...fresh, sites: sites(0, 0) }))?.kind).toBe(
      "dealers",
    );
    expect(
      setupStep(makeStatus({ ...fresh, sites: sites(8, 0) })),
    ).toMatchObject({ step: "fetch", options: {} });
    const tiles = { ...fresh, sites: sites(8, 72) };
    expect(
      setupStep(makeStatus({ ...tiles, weights: [], baseModels: [] })),
    ).toMatchObject({
      step: "base-weights",
      options: { model: "yolo11s-obb.pt" },
    });
    expect(setupStep(makeStatus({ ...tiles, weights: [] }))).toMatchObject({
      step: "autolabel",
      options: { base: "yolo11s-obb.pt" },
      text: expect.stringContaining("72 Kacheln geladen. Die Startgewichte"),
    });
    expect(setupStep(makeStatus(tiles))).toMatchObject({
      options: { weights: "round-01" },
      text: expect.stringContaining("Jetzt schlägt round-01"),
    });
  });

  it("says why a round cannot start", () => {
    expect(roundBlocked(makeStatus())).toBeNull();
    expect(roundBlocked(makeStatus({ job: makeJob() }))).toMatch(/Es läuft/);
    expect(roundBlocked(makeStatus({ weights: [] }))).toMatch(/Noch kein/);
    expect(roundBlocked(makeStatus({ finishedSites: 2 }))).toMatch(
      /mindestens 5 fertige Standorte, bisher 2/,
    );
  });
});

describe("startStep", () => {
  it("starts a job and says so, or says why not", async () => {
    renderStudio(<p />);
    const run = vi.spyOn(api, "run").mockResolvedValue({ job: makeJob() });
    const started = vi.fn();
    await startStep("fetch", { a: 1 }, started);
    expect(run).toHaveBeenCalledWith("fetch", { a: 1 });
    expect(started).toHaveBeenCalledOnce();
    await screen.findByText(/^Gestartet/);
    run.mockRejectedValue(new ApiError("", "job_running", 409));
    await startStep("fetch", {}, started);
    await screen.findByText(/Es läuft schon ein Schritt/);
    expect(started).toHaveBeenCalledOnce();
  });
});
