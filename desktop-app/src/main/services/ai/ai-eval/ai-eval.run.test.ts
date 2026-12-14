/**
 * Opt-in run of the AI evaluation set against a real provider.
 *
 * Skipped by default: it sends the frozen (invented) cases to an AI
 * provider, which costs quota and depends on the network, so it must never
 * gate CI. Start it through the wrapper, which sets the variables below:
 *
 *   npm run eval:ai -- --provider local --model qwen3:1.7b
 *   DRM_EVAL_API_KEY=sk-... npm run eval:ai -- --provider openai --model gpt-5-mini
 *   npm run eval:ai -- --provider custom --model m --base-url https://llm.example/v1
 *
 * The app's settings and keychain are not read: the provider comes from
 * DRM_EVAL_PROVIDER, DRM_EVAL_MODEL and DRM_EVAL_BASE_URL, the key from
 * DRM_EVAL_API_KEY. Requests go through the app's own client
 * (`llm-client.ts`) and agent functions, so the score describes the app.
 * Nothing is written to the AI record book.
 */
import { writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { Settings } from "@shared/types";

const env = vi.hoisted(() => ({
  provider: process.env.DRM_EVAL_PROVIDER ?? "",
  model: process.env.DRM_EVAL_MODEL ?? "",
  baseUrl: process.env.DRM_EVAL_BASE_URL || undefined,
  apiKey: process.env.DRM_EVAL_API_KEY || null,
  language: process.env.DRM_EVAL_LANGUAGE ?? "de",
}));

vi.mock("../../core/settings.service", () => ({
  getSettings: (): Partial<Settings> => ({
    language: env.language as Settings["language"],
    llm: {
      provider: env.provider as NonNullable<Settings["llm"]>["provider"],
      model: env.model,
      ...(env.baseUrl ? { baseUrl: env.baseUrl } : {}),
    },
  }),
  getLlmApiKey: () => env.apiKey,
}));

import { loadEvalSet } from "./cases";
import {
  EVAL_TASKS,
  formatEvalReport,
  scoreEvalSet,
  type EvalTask,
} from "./score";

const configured = env.provider !== "" && env.model !== "";

describe.skipIf(!configured)("AI evaluation set (live provider)", () => {
  it(
    "scores the agents against the frozen cases",
    async () => {
      const tasks = (process.env.DRM_EVAL_TASKS ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter((t): t is EvalTask =>
          (EVAL_TASKS as readonly string[]).includes(t),
        );
      const scores = await scoreEvalSet(loadEvalSet(), {
        tasks: tasks.length > 0 ? tasks : EVAL_TASKS,
      });
      const header = `AI evaluation set — provider ${env.provider}, model ${env.model}${env.baseUrl ? `, ${env.baseUrl}` : ""}`;
      console.log(formatEvalReport(scores, header));
      if (process.env.DRM_EVAL_OUT) {
        writeFileSync(
          process.env.DRM_EVAL_OUT,
          JSON.stringify(
            {
              provider: env.provider,
              model: env.model,
              ranAt: new Date().toISOString(),
              scores,
            },
            null,
            2,
          ),
        );
      }
      // A score is a measurement, not a gate: the run only fails when it
      // could not score at all.
      expect(scores.length).toBeGreaterThan(0);
    },
    30 * 60 * 1000,
  );
});
