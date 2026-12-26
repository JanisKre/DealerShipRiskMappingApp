// Opt-in run of the AI evaluation set against a configured provider
// (docs/ai-features.md, "Evaluation set"). Never part of `npm test` or CI.
//
//   npm run eval:ai -- --provider local --model qwen3:1.7b
//   DRM_EVAL_API_KEY=sk-... npm run eval:ai -- --provider openai --model gpt-5-mini
//   npm run eval:ai -- --provider custom --model m --base-url https://llm.example/v1 \
//     [--tasks columnMapping,scenarioDraft,dealerReply,portfolioQuery,goalPlan] [--out scores.json] [--language de]
//
// The API key is read from DRM_EVAL_API_KEY only, never from a flag (shell
// history) and never from the app's keychain.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const PROVIDERS = ["openai", "claude", "gemini", "custom", "local"];
const TASKS = [
  "columnMapping",
  "scenarioDraft",
  "dealerReply",
  "portfolioQuery",
  "goalPlan",
];
const LANGUAGES = ["de", "en", "fr"];

function usage(message) {
  if (message) console.error(`eval:ai: ${message}\n`);
  console.error(
    "Usage: npm run eval:ai -- --provider <openai|claude|gemini|custom|local> --model <id> [--base-url <url>] [--tasks <list>] [--out <file>] [--language <de|en|fr>]\n" +
      "The API key comes from the environment variable DRM_EVAL_API_KEY.",
  );
  process.exit(2);
}

const flags = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === "--help" || arg === "-h") usage();
  const match =
    /^--(provider|model|base-url|tasks|out|language)(?:=(.*))?$/.exec(arg);
  if (!match) usage(`unknown argument ${arg}`);
  const value = match[2] ?? argv[++i];
  if (value === undefined || value.startsWith("--"))
    usage(`--${match[1]} needs a value`);
  flags[match[1]] = value;
}

if (!flags.provider || !flags.model)
  usage("--provider and --model are required");
if (!PROVIDERS.includes(flags.provider))
  usage(`--provider must be one of ${PROVIDERS.join(", ")}`);
if (flags.provider === "custom" && !flags["base-url"])
  usage("--provider custom needs --base-url");
if (flags.tasks) {
  const unknown = flags.tasks
    .split(",")
    .filter((t) => !TASKS.includes(t.trim()));
  if (unknown.length) usage(`unknown task ${unknown.join(", ")}`);
}
if (flags.language && !LANGUAGES.includes(flags.language))
  usage(`--language must be one of ${LANGUAGES.join(", ")}`);
if (
  ["openai", "claude", "gemini"].includes(flags.provider) &&
  !flags["base-url"] &&
  !process.env.DRM_EVAL_API_KEY
) {
  usage(`--provider ${flags.provider} needs DRM_EVAL_API_KEY`);
}

const vitest = resolve("node_modules/vitest/vitest.mjs");
if (!existsSync(vitest)) usage("run it from desktop-app/ after npm ci");

const child = spawn(
  process.execPath,
  [
    vitest,
    "run",
    "src/main/services/ai/ai-eval/ai-eval.run.test.ts",
    "--reporter=verbose",
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      DRM_EVAL_PROVIDER: flags.provider,
      DRM_EVAL_MODEL: flags.model,
      DRM_EVAL_BASE_URL: flags["base-url"] ?? "",
      DRM_EVAL_TASKS: flags.tasks ?? "",
      DRM_EVAL_OUT: flags.out ? resolve(flags.out) : "",
      DRM_EVAL_LANGUAGE: flags.language ?? "de",
    },
  },
);
child.on("exit", (code) => process.exit(code ?? 1));
