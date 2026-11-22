import { expect, test, type Page } from "@playwright/test";
import type { DrmApi } from "../src/preload";
import { dismissModelWizard, launchApp, type LaunchedApp } from "./app";

/**
 * Site questions against a real decision model in a local Ollama. Skipped
 * unless DRM_E2E_DECISION_MODEL names an installed model (for example
 * `d1:2b`); DRM_E2E_OLLAMA_URL defaults to http://127.0.0.1:11434. The
 * aerial images need internet access. The assertions check what the app
 * guarantees whatever the model answers; the answers are printed for
 * review, since a small model may well be wrong about a lot.
 */

const MODEL = process.env.DRM_E2E_DECISION_MODEL;
const OLLAMA = process.env.DRM_E2E_OLLAMA_URL ?? "http://127.0.0.1:11434";

test.skip(!MODEL, "no local decision model configured");
// One app for all tests: the record book check needs the earlier requests.
// Keep the computer awake; a Mac that sleeps mid-answer makes Ollama fail.
test.describe.configure({ mode: "serial", timeout: 900_000 });

/**
 * Two car dealerships from the boundary benchmark and the default place of
 * `ai-live.spec.ts`, which is not a dealership. Override with
 * DRM_E2E_SITE_LAT / DRM_E2E_SITE_LON.
 */
const SITES: Array<{ name: string; lat: number; lon: number }> =
  process.env.DRM_E2E_SITE_LAT && process.env.DRM_E2E_SITE_LON
    ? [
        {
          name: "Autohaus",
          lat: Number(process.env.DRM_E2E_SITE_LAT),
          lon: Number(process.env.DRM_E2E_SITE_LON),
        },
      ]
    : [
        { name: "Mercedes-Benz Potsdam", lat: 52.36897, lon: 13.13132 },
        { name: "Autoland Berlin", lat: 52.51088, lon: 13.54076 },
        { name: "Dresden, no dealership", lat: 51.0123, lon: 13.7903 },
      ];

let launched: LaunchedApp;
let page: Page;

test.beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await dismissModelWizard(page);
  await expect(page.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await page.evaluate(
    async ({ model, url }) => {
      const api = (window as unknown as { api: DrmApi }).api;
      await api.setSettings({
        language: "de",
        decisions: { engine: "ollama", ollamaModel: model, ollamaBaseUrl: url },
      });
    },
    { model: MODEL!, url: OLLAMA },
  );
});

test.afterAll(async () => {
  await launched?.close();
});

test("the model is listed and answers the connection test", async () => {
  const result = await page.evaluate(async () => {
    const api = (window as unknown as { api: DrmApi }).api;
    return {
      engine: await api.decisionEngine(),
      models: await api.localDecisionModels(),
      test: await api.testDecisionEngine("ollama"),
    };
  });
  console.log("ENGINE", JSON.stringify(result, null, 2));
  expect(result.engine).toMatchObject({ engine: "ollama", local: true });
  expect(JSON.stringify(result.models)).toContain(MODEL!.split(":")[0]);
  expect(result.test.ok, result.test.error).toBe(true);
  expect(result.test.probability).not.toBeNull();
});

for (const site of SITES) {
  test(`site questions on the aerial image: ${site.name}`, async () => {
    const run = await page.evaluate(async ({ lat, lon }) => {
      const api = (window as unknown as { api: DrmApi }).api;
      const boundary = await api
        .detectBoundary(lat, lon, "Autohaus", undefined)
        .catch(() => undefined);
      const started = Date.now();
      const answer = await api.answerSiteQuestions({
        lat,
        lon,
        boundary: boundary ?? undefined,
      });
      return {
        boundarySource: boundary?.source ?? null,
        ms: Date.now() - started,
        answer,
      };
    }, site);
    console.log(
      `SITE ${site.name} (${run.ms} ms, boundary ${run.boundarySource})`,
      JSON.stringify(run.answer, null, 2),
    );
    const { answer } = run;
    expect(answer.engine).toBe("ollama");
    expect(answer.model).toBe(MODEL);
    expect(answer.answers.length).toBeGreaterThan(0);
    for (const a of answer.answers) {
      expect(a.source).toBe("model");
      if (a.question === "openAirShare") {
        expect(["few", "aboutHalf", "most", "unclear"]).toContain(a.value);
      } else {
        expect(["yes", "no", "unclear"]).toContain(a.value);
      }
      // Every model answer keeps its probabilities from the engine.
      for (const p of Object.values(a.probabilities ?? {})) {
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
      }
    }
    if (!answer.imageUsable) {
      expect(answer.answers.every((a) => a.value === "unclear")).toBe(true);
    }
    // An even score is filed as no answer, never as "yes".
    for (const a of answer.answers) {
      if (a.probabilities?.yes === 0.5) expect(a.value).toBe("unclear");
    }
  });
}

test("every request is in the record book and stayed on this computer", async () => {
  const entries = await page.evaluate(async () => {
    const api = (window as unknown as { api: DrmApi }).api;
    return (await api.listAiLog(0)).entries;
  });
  // The feature is the IPC channel, the engine is the provider.
  const decisions = entries.filter((e) => e.provider === "decisions:ollama");
  console.log(
    "LOG",
    decisions
      .map(
        (e) => `${e.feature} ${e.status} ${e.durationMs}ms img=${e.imageCount}`,
      )
      .join("\n"),
  );
  expect(decisions.map((e) => e.feature)).toEqual(
    expect.arrayContaining(["decisions:test", "decisions:answer"]),
  );
  expect(decisions.length).toBeGreaterThanOrEqual(1 + SITES.length);
  expect(decisions.every((e) => e.local)).toBe(true);
});
