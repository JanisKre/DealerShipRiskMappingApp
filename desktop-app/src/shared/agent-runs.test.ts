import { describe, expect, it } from "vitest";
import {
  NO_USAGE,
  RUNS_MAX,
  RunRecordSchema,
  addUsage,
  pausedRun,
  restoredRuns,
  usageSince,
  withRun,
  type RunRecord,
} from "./agent-runs";

const run = (id: string, extra: Partial<RunRecord> = {}): RunRecord => ({
  id,
  kind: "screening",
  status: "finished",
  startedAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  startedBy: "person",
  ai: true,
  done: 0,
  total: 0,
  usage: NO_USAGE,
  ...extra,
});

describe("runs kept with a portfolio", () => {
  it("replaces a run by its newer state and keeps the order", () => {
    const runs = withRun([run("a"), run("b")], run("a", { done: 3 }));
    expect(runs.map((r) => [r.id, r.done])).toEqual([
      ["a", 3],
      ["b", 0],
    ]);
  });

  it("drops the oldest finished runs, never a paused one", () => {
    let runs: RunRecord[] = [run("paused", { status: "paused" })];
    for (let i = 0; i < RUNS_MAX + 5; i++) runs = withRun(runs, run(`r${i}`));
    expect(runs).toHaveLength(RUNS_MAX);
    expect(runs[0].id).toBe("paused");
    expect(runs.at(-1)?.id).toBe(`r${RUNS_MAX + 4}`);
  });

  it("shows a run cut off by closing the app as paused", () => {
    const restored = restoredRuns([
      run("a"),
      run("b", { status: "running" }),
      run("c", { kind: "locate", status: "paused" }),
    ]);
    expect(restored.map((r) => r.status)).toEqual([
      "finished",
      "paused",
      "paused",
    ]);
    expect(pausedRun(restored, "screening")?.id).toBe("b");
    expect(pausedRun(restored, "boundaries")).toBeNull();
  });

  it("adds up what the parts of a run used", () => {
    const one = { requests: 2, images: 1, inputTokens: 10, outputTokens: 5 };
    const two = { requests: 5, images: 4, inputTokens: 30, outputTokens: 9 };
    expect(addUsage(one, usageSince(one, two))).toEqual(two);
  });

  it("rejects a record with a made-up status", () => {
    expect(RunRecordSchema.safeParse(run("a")).success).toBe(true);
    expect(
      RunRecordSchema.safeParse({ ...run("a"), status: "approved" }).success,
    ).toBe(false);
  });
});
