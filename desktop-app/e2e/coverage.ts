import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ElectronApplication, Page } from "@playwright/test";

/**
 * Records which code of the built app the end-to-end tests run, when
 * DRM_E2E_COVERAGE names a folder (job `e2e` of ci.yml).
 * scripts/e2e-coverage.mjs turns the recordings into source lines. Without the
 * variable nothing here runs, and the tests start the app as before.
 */
const folder = process.env["DRM_E2E_COVERAGE"]
  ? resolve(process.env["DRM_E2E_COVERAGE"])
  : null;

/** Makes the main process and its worker processes record themselves. */
export function coverageEnv(): Record<string, string> {
  return folder ? { NODE_V8_COVERAGE: join(folder, "main") } : {};
}

/**
 * Records the window. It opens before a recording can start, so it is loaded
 * once more: otherwise the code of the start would be missing.
 */
export async function startCoverage(page: Page): Promise<void> {
  if (!folder) return;
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  await page.reload();
  await page.waitForLoadState("domcontentloaded");
}

/** Writes the recordings; call it before the app is closed. */
export async function saveCoverage(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  if (!folder) return;
  const scripts = await page.coverage.stopJSCoverage();
  const out = join(folder, "renderer");
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, `${randomUUID()}.json`),
    JSON.stringify({
      result: scripts.map(({ url, functions }) => ({ url, functions })),
    }),
  );
  await app.evaluate(() => process.getBuiltinModule("node:v8").takeCoverage());
}
