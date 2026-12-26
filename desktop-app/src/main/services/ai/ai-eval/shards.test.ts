import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ruleGoalPlan } from "@shared/goal-plan";
import type { PortfolioQueryContext } from "@shared/portfolio-query";

const asked = vi.hoisted((): string[] => []);
vi.mock("../llm-agents.service", async (original) => ({
  ...(await original<typeof import("../llm-agents.service")>()),
  translateGoal: async (sentence: string, context: PortfolioQueryContext) => {
    asked.push(sentence);
    return ruleGoalPlan(sentence, context);
  },
}));

import { loadEvalSet } from "./cases";
import { scoreEvalSet } from "./score";
import { evalShard, scoreInLanes } from "./shards";

describe("evaluation in lanes", () => {
  const set = loadEvalSet();

  it("asks every case exactly once and scores like the single run", async () => {
    const lanes = await scoreInLanes(set, ["goalPlan"], 4);
    expect([...asked].sort()).toEqual(
      set.goalPlan.map((c) => c.sentence).sort(),
    );
    expect(lanes).toEqual(await scoreEvalSet(set, { tasks: ["goalPlan"] }));
  });

  it("splits every task without losing or repeating a case", () => {
    const shards = [0, 1, 2, 3].map((i) => evalShard(set, i, 4));
    for (const task of [
      "columnMapping",
      "scenarioDraft",
      "dealerReply",
      "portfolioQuery",
      "goalPlan",
    ] as const) {
      const ids = shards.flatMap((s) => s[task].map((c) => c.id));
      expect(ids.sort()).toEqual(set[task].map((c) => c.id).sort());
    }
  });
});

describe("read-only database of the evaluation", () => {
  const dir = mkdtempSync(join(tmpdir(), "drm-eval-test-"));
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads settings and refuses every change", async () => {
    const path = join(dir, "app.db");
    const source = new Database(path);
    source.exec(
      "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); INSERT INTO settings VALUES ('a', '1')",
    );
    source.close();
    vi.stubEnv("DRM_EVAL_APP_DB", path);
    const { getDb } = await import("./read-only-db");
    const db = getDb();
    expect(db.prepare("SELECT value FROM settings").get()).toEqual({
      value: "1",
    });
    expect(() => db.exec("DELETE FROM settings")).toThrow(/readonly/);
    db.close();
  });
});
