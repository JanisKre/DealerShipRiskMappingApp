/**
 * Entry point of `npm run eval:ai -- --from-app`: the evaluation set with
 * the provider, model and key saved in the app. A separate Electron start
 * that is built on demand (scripts/eval-ai.mjs) and is not part of the app
 * build, so no release contains it.
 *
 * The key is decrypted here and goes only to the endpoint it was saved for
 * (the app's own rules in settings.service.ts). It is never printed or
 * written. The database is opened read-only (read-only-db.ts), and nothing
 * is written to the AI record book.
 */
import { app, net } from "electron";
import { writeFileSync } from "node:fs";
import { configuredEgressHosts } from "@shared/egress-hosts";
import { setConfiguredEgressHosts } from "../../core/egress";
import {
  electronNetTransport,
  setHttpTransport,
} from "../../core/http.service";
import {
  applyProxyPolicy,
  getPolicy,
  loadPolicy,
  policyWindowHosts,
} from "../../core/policy.service";
import { getSettings } from "../../core/settings.service";
import { resolveProvider } from "../llm-client";
import { loadEvalSet } from "./cases";
import { EVAL_TASKS, formatEvalReport, type EvalTask } from "./score";
import { scoreInLanes } from "./shards";

const LANES = 4;

// As in main/index.ts: an app started from the repository stores its keys
// with the mock keychain, so only this switch can read them. Keys saved by
// an installed app stay unreadable here.
app.commandLine.appendSwitch("use-mock-keychain");
app.dock?.hide();

// Chromium's own files go to a throw-away folder, not to the app's profile.
const profile = process.env["DRM_EVAL_PROFILE"];
if (profile) app.setPath("userData", profile);

// "From the app" means the stored key: no fallback to the environment.
for (const name of Object.keys(process.env)) {
  if (name.endsWith("_API_KEY")) delete process.env[name];
}

loadPolicy();
applyProxyPolicy((name, value) => app.commandLine.appendSwitch(name, value));

async function run(): Promise<void> {
  setHttpTransport(
    electronNetTransport((input, init) => net.fetch(input, init)),
  );
  setConfiguredEgressHosts(() =>
    configuredEgressHosts(getSettings(), getPolicy(), policyWindowHosts()),
  );
  const { provider, model, baseUrl, apiKey } = resolveProvider();
  const hidden = (text: string): string =>
    apiKey ? text.replaceAll(apiKey, "[key]") : text;
  console.log(
    `Provider ${provider}, model ${model}, ${new URL(baseUrl).origin}, stored key: ${apiKey ? "yes" : "no"}`,
  );
  if (process.env["DRM_EVAL_CHECK"] === "1") {
    console.log("Check only: nothing was sent.");
    return;
  }
  const wanted = (process.env["DRM_EVAL_TASKS"] ?? "")
    .split(",")
    .map((t) => t.trim());
  const picked = EVAL_TASKS.filter((t: EvalTask) => wanted.includes(t));
  const startedAt = Date.now();
  const scores = await scoreInLanes(
    loadEvalSet(),
    picked.length > 0 ? picked : EVAL_TASKS,
    LANES,
  );
  const header = `AI evaluation set — provider ${provider}, model ${model} (saved in the app), ${Math.round((Date.now() - startedAt) / 1000)} s`;
  console.log(hidden(formatEvalReport(scores, header)));
  const out = process.env["DRM_EVAL_OUT"];
  if (out) {
    writeFileSync(
      out,
      hidden(
        JSON.stringify(
          { provider, model, ranAt: new Date().toISOString(), scores },
          null,
          2,
        ),
      ),
    );
  }
}

void app
  .whenReady()
  .then(run)
  .then(
    () => app.exit(0),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      app.exit(1);
    },
  );
