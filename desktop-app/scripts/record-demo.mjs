// Records the web demo (src/demo) from a running app.
//
// The demo runs the renderer in a browser with recorded bridge answers. This
// script produces them: it opens the demo's dev server in recording mode,
// forwards every bridge call to a running app over its debugging port, and
// stores the answers and the map tiles the page loads.
//
// Before running:
//   1. Build the app (`npm run build`) and start it on a profile whose only
//      portfolio is the public sample (datasets/data/car_dealerships_germany_10),
//      analysed, with no AI keys, and with Esri unreachable so that every
//      site is counted on the state's open orthophoto:
//        DRM_E2E_USER_DATA=<profile> DRM_E2E_HIDDEN=1 \
//          node_modules/.bin/electron out/main/index.cjs --remote-debugging-port=9431 \
//          "--host-resolver-rules=MAP *.arcgisonline.com ~NOTFOUND, MAP *.arcgis.com ~NOTFOUND"
//   2. npx vite --config vite.demo.config.ts       (dev server, port 5288)
//   3. node scripts/record-demo.mjs                (this script; keeps running)
//   4. Drive the demo page through every view to record (the page listens
//      on debugging port 9432, so a Playwright script can attach to it).
//
// Output: src/demo/data/ (recording.json, tiles.json, tiles/); not committed.
// scripts/pack-demo.mjs turns it into the files the demo ships.
// Tiles from Esri and from the OpenStreetMap tile servers are never stored
// (the demo shows open state imagery and basemap.de only); they are blocked.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { tileKey } from "../src/demo/hash.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP_PORT = process.env.DRM_CDP_PORT ?? "9431";
const DEMO_URL = process.env.DRM_DEMO_URL ?? "http://localhost:5288/?record=1";
const DATA = join(root, "src/demo/data");
const TILES = join(root, "src/demo/data/tiles");
const RECORDING = join(DATA, "recording.json");
const MANIFEST = join(DATA, "tiles.json");

/** Hosts the demo never shows. */
const BLOCKED = [
  /(^|\.)arcgisonline\.com$/,
  /(^|\.)arcgis\.com$/,
  /(^|\.)tile\.openstreetmap\.org$/,
  /(^|\.)opentopomap\.org$/,
];

/** Calls that would open a dialog, write files or change the machine. */
const NOT_FORWARDED = new Set([
  "exportPortfolioFile",
  "importPortfolioFile",
  "showExportedFile",
  "exportReport",
  "exportComparison",
  "exportLocationReports",
  "exportLocationReport",
  "exportReadonlyView",
  "exportDiagnostics",
  "exportAiLog",
  "resetAllData",
  "createBackup",
  "restoreBackup",
  "clearGeocodingCache",
  "checkForUpdates",
  "downloadUpdate",
  "installUpdate",
  "downloadModel",
  "pullOllamaModel",
  "writeClipboardText",
  "copyGatewaySetup",
  "rotateGatewayToken",
  "setLlmApiKey",
  "deleteLlmApiKey",
  "setNatCatApiKey",
  "deleteNatCatApiKey",
  "setWeatherApiKey",
  "setDecisionKey",
  "setMcpServerToken",
]);

mkdirSync(DATA, { recursive: true });
mkdirSync(TILES, { recursive: true });

/** key → { m, a, r } or { m, a, e } */
const recording = new Map(
  existsSync(RECORDING)
    ? JSON.parse(readFileSync(RECORDING, "utf8")).map((entry) => [
        `${entry.m}|${JSON.stringify(entry.a)}`,
        entry,
      ])
    : [],
);
/** tile key → extension */
const tiles = existsSync(MANIFEST)
  ? JSON.parse(readFileSync(MANIFEST, "utf8"))
  : {};

let pending = null;
function save() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    writeFileSync(RECORDING, JSON.stringify([...recording.values()]));
    writeFileSync(MANIFEST, JSON.stringify(tiles));
  }, 1000);
}

const blocked = (url) => {
  try {
    const host = new URL(url).hostname;
    return BLOCKED.some((pattern) => pattern.test(host));
  } catch {
    return false;
  }
};

const app = await chromium.connectOverCDP(`http://127.0.0.1:${APP_PORT}`);
const appPage = app
  .contexts()[0]
  .pages()
  .find((p) => !p.url().startsWith("devtools"));
if (!appPage) throw new Error("No app window on the debugging port");

const browser = await chromium.launch({
  headless: process.env.DRM_DEMO_HEADED !== "1",
  // An installed Chrome (fresh temporary profile) when Playwright's own
  // browsers are not installed: DRM_DEMO_CHANNEL=chrome.
  ...(process.env.DRM_DEMO_CHANNEL
    ? { channel: process.env.DRM_DEMO_CHANNEL }
    : {}),
  args: ["--remote-debugging-port=9432"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
await context.route("**/*", (route) =>
  blocked(route.request().url()) ? route.abort() : route.continue(),
);
const page = await context.newPage();

await page.exposeFunction("__drmForward", async (method, payload) => {
  const { args, undefinedAt } = JSON.parse(payload);
  if (NOT_FORWARDED.has(method)) {
    return JSON.stringify({ error: `${method} is not recorded` });
  }
  const answer = await appPage.evaluate(
    async ([m, a, u]) => {
      for (const i of u) a[i] = undefined;
      try {
        return { result: await window.api[m](...a) };
      } catch (error) {
        return { error: String(error?.message ?? error) };
      }
    },
    [method, args, undefinedAt],
  );
  const entry =
    answer.error !== undefined
      ? { m: method, a: args, e: answer.error }
      : { m: method, a: args, r: answer.result ?? null };
  recording.set(`${method}|${JSON.stringify(args)}`, entry);
  save();
  return JSON.stringify(answer);
});

// Pushed events of the app go to the demo page as they come.
await appPage.exposeFunction("__drmPush", async (name, payload) => {
  await page
    .evaluate(([n, p]) => window.__drmEmit?.(n, p), [name, payload])
    .catch(() => {});
});
await appPage.evaluate(() => {
  for (const name of ["onStockScanProgress", "onAnalysisJobEvent"]) {
    window.api[name]((payload) =>
      window.__drmPush(name, JSON.stringify(payload)),
    );
  }
});

page.on("response", async (response) => {
  const url = response.url();
  if (!/^https?:/.test(url) || url.startsWith("http://localhost")) return;
  if (blocked(url) || !response.ok()) return;
  const type = response.headers()["content-type"] ?? "";
  const ext = type.includes("png")
    ? "png"
    : type.includes("jpeg") || type.includes("jpg")
      ? "jpg"
      : type.includes("webp")
        ? "webp"
        : null;
  if (!ext) return;
  const key = tileKey(url);
  if (tiles[key]) return;
  try {
    const body = await response.body();
    writeFileSync(join(TILES, `${key}.${ext}`), body);
    tiles[key] = ext;
    save();
  } catch {
    // The page navigated away; the tile is fetched again next time.
  }
});

await page.goto(DEMO_URL);
console.log(
  `Recording. Demo page on debugging port 9432; ${recording.size} answers and ${Object.keys(tiles).length} tiles so far.`,
);
process.on("SIGTERM", () => {
  writeFileSync(RECORDING, JSON.stringify([...recording.values()]));
  writeFileSync(MANIFEST, JSON.stringify(tiles));
  process.exit(0);
});
