// Opt-in run of the AI evaluation set against a configured provider
// (docs/ai-features.md, "Evaluation set"). Never part of `npm test` or CI.
//
//   npm run eval:ai -- --provider local --model qwen3:1.7b
//   DRM_EVAL_API_KEY=sk-... npm run eval:ai -- --provider openai --model gpt-5-mini
//   npm run eval:ai -- --provider custom --model m --base-url https://llm.example/v1 \
//     [--tasks columnMapping,scenarioDraft,dealerReply,portfolioQuery,goalPlan] [--out scores.json] [--language de]
//
// The API key is read from DRM_EVAL_API_KEY, never from a flag (shell
// history). With --from-app the run uses provider, model and key saved in the
// app instead (macOS, app started from the repository; see
// ai-eval/stored-key.main.ts). --check then only shows what would be used.
//
//   npm run eval:ai -- --from-app [--check] [--tasks goalPlan] [--out scores.json]
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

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
      "       npm run eval:ai -- --from-app [--check] [--tasks <list>] [--out <file>]\n" +
      "The API key comes from the environment variable DRM_EVAL_API_KEY, or from the app with --from-app.",
  );
  process.exit(2);
}

const flags = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === "--help" || arg === "-h") usage();
  if (arg === "--from-app" || arg === "--check") {
    flags[arg.slice(2)] = true;
    continue;
  }
  const match =
    /^--(provider|model|base-url|tasks|out|language)(?:=(.*))?$/.exec(arg);
  if (!match) usage(`unknown argument ${arg}`);
  const value = match[2] ?? argv[++i];
  if (value === undefined || value.startsWith("--"))
    usage(`--${match[1]} needs a value`);
  flags[match[1]] = value;
}

if (flags.check && !flags["from-app"]) usage("--check needs --from-app");
if (flags["from-app"]) {
  checkTasks();
  for (const name of ["provider", "model", "base-url", "language"])
    if (flags[name]) usage(`--${name} comes from the app with --from-app`);
  process.exit(await runFromApp());
}

if (!flags.provider || !flags.model)
  usage("--provider and --model are required");
if (!PROVIDERS.includes(flags.provider))
  usage(`--provider must be one of ${PROVIDERS.join(", ")}`);
if (flags.provider === "custom" && !flags["base-url"])
  usage("--provider custom needs --base-url");
checkTasks();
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

function checkTasks() {
  if (!flags.tasks) return;
  const unknown = flags.tasks
    .split(",")
    .filter((t) => !TASKS.includes(t.trim()));
  if (unknown.length) usage(`unknown task ${unknown.join(", ")}`);
}

/**
 * Builds the evaluation as its own small Electron program and starts it. The
 * bundle takes the app's code as it is, only the database module is replaced
 * by a read-only one.
 */
async function runFromApp() {
  if (process.platform !== "darwin") usage("--from-app works on macOS only");
  const { productName } = JSON.parse(readFileSync("package.json", "utf-8"));
  const database = join(
    homedir(),
    "Library/Application Support",
    productName,
    "dealership-risk.db",
  );
  if (!existsSync(database))
    usage("the app has no database yet: start it once");
  const { build } = await import("vite");
  const evalDir = resolve("src/main/services/ai/ai-eval");
  // Below node_modules: git-ignored, outside the packaged files, and the
  // bundle still finds better-sqlite3.
  const outDir = resolve("node_modules/.cache/ai-eval");
  await build({
    configFile: false,
    logLevel: "error",
    resolve: { alias: { "@shared": resolve("src/shared") } },
    plugins: [
      {
        name: "read-only-database",
        enforce: "pre",
        resolveId: (id) =>
          id.endsWith("/db/database")
            ? join(evalDir, "read-only-db.ts")
            : undefined,
      },
    ],
    ssr: { external: ["electron", "better-sqlite3"] },
    build: {
      ssr: join(evalDir, "stored-key.main.ts"),
      outDir,
      emptyOutDir: true,
      minify: false,
      rollupOptions: {
        output: { format: "cjs", entryFileNames: "stored-key.cjs" },
      },
    },
  });
  const profile = mkdtempSync(join(tmpdir(), "drm-eval-"));
  const childEnv = {
    ...process.env,
    DRM_EVAL_APP_DB: database,
    DRM_EVAL_PROFILE: profile,
    DRM_EVAL_CHECK: flags.check ? "1" : "",
    DRM_EVAL_TASKS: flags.tasks ?? "",
    DRM_EVAL_OUT: flags.out ? resolve(flags.out) : "",
  };
  // Set inside other Electron apps; Electron would then start as plain Node.
  delete childEnv.ELECTRON_RUN_AS_NODE;
  const electron = createRequire(import.meta.url)("electron");
  try {
    return await new Promise((done) => {
      spawn(electron, [join(outDir, "stored-key.cjs")], {
        stdio: "inherit",
        env: childEnv,
      }).on("exit", (code) => done(code ?? 1));
    });
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
