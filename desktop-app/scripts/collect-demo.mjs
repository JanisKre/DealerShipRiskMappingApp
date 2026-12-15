// Lists the recorded files the website's demo scenes use, so that
// scripts/pack-demo.mjs ships only those (see src/demo/README.md).
//
// Needs the demo's dev server with an unfiltered pack (no keep.json):
//   rm -f src/demo/data/keep.json && npm run demo:pack && npm run demo:dev
//   DRM_DEMO_CHANNEL=chrome node scripts/collect-demo.mjs
//
// It opens every scene for every sample site, selects each site on the map
// scene by its marker and by its row (the map shows them at different
// zoom levels), and loads the map tiles around each site at the zoom levels
// the map shows it. Output: src/demo/data/keep.json.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEMO = process.env.DRM_DEMO_URL ?? "http://localhost:5288/";
/** Metres around the lot loaded at each zoom level of the map scene. */
const MARGIN = {
  9: 20000,
  10: 12000,
  11: 8000,
  12: 5000,
  13: 3000,
  14: 2000,
  15: 1500,
  16: 800,
  17: 400,
  18: 150,
  19: 40,
};

const browser = await chromium.launch({
  headless: process.env.DRM_DEMO_HEADED !== "1",
  ...(process.env.DRM_DEMO_CHANNEL
    ? { channel: process.env.DRM_DEMO_CHANNEL }
    : {}),
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const used = new Set();
page.on("requestfinished", (request) => {
  const match = /\/(tiles|answers)\/([^/?]+)$/.exec(
    new URL(request.url()).pathname,
  );
  if (!match) return;
  used.add(match[1] === "tiles" ? match[2].replace(/\.\w+$/, "") : match[2]);
});

const open = async (query) => {
  await page.goto(`${DEMO}?collect=1&${query}`);
  await page.waitForTimeout(3000);
};

/** Each tile of the map's layers within MARGIN of the box, at zoom 9–19. */
async function sweep(box) {
  await page.evaluate(
    async ({ box, margin }) => {
      const L = window.__drmLeaflet;
      const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
      const lat2y = (lat, z) => {
        const r = (lat * Math.PI) / 180;
        return Math.floor(
          ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) *
            2 ** z,
        );
      };
      // Also the layers the map swapped out at this zoom (the overview map
      // below the state image): a visitor zooming out sees them.
      const layers = [...new Set(window.__drmLayers)];
      const jobs = [];
      for (const layer of layers) {
        const max = Math.min(
          19,
          layer.options.maxNativeZoom ?? layer.options.maxZoom ?? 19,
        );
        for (let z = Math.max(9, layer.options.minZoom ?? 0); z <= max; z++) {
          const m = margin[z] / 1000;
          const dLat = m / 111.32;
          const dLon = m / (111.32 * Math.cos((box.s * Math.PI) / 180));
          for (
            let x = lon2x(box.w - dLon, z);
            x <= lon2x(box.e + dLon, z);
            x++
          ) {
            for (
              let y = lat2y(box.n + dLat, z);
              y <= lat2y(box.s - dLat, z);
              y++
            ) {
              jobs.push([layer, x, y, z]);
            }
          }
        }
      }
      const one = ([layer, x, y, z]) =>
        new Promise((resolve) => {
          const timer = setTimeout(resolve, 15000);
          const previous = layer._tileZoom;
          layer._tileZoom = z;
          try {
            const coords = L.point(x, y);
            coords.z = z;
            layer.createTile(coords, () => {
              clearTimeout(timer);
              resolve();
            });
          } catch {
            clearTimeout(timer);
            resolve();
          } finally {
            layer._tileZoom = previous;
          }
        });
      let i = 0;
      await Promise.all(
        Array.from({ length: 8 }, async () => {
          while (i < jobs.length) await one(jobs[i++]);
        }),
      );
    },
    { box, margin: MARGIN },
  );
}

await open("scene=map");
const sites = await page.evaluate(async () => {
  const [first] = await window.api.listSessions();
  const session = await window.api.loadSession(first.id);
  return session.dealerships.map((d) => {
    const points = (
      JSON.stringify(d.boundary?.polygon ?? {}).match(/-?\d+\.\d+/g) ?? []
    ).map(Number);
    const lons = points.filter((_, i) => i % 2 === 0);
    const lats = points.filter((_, i) => i % 2 === 1);
    return {
      name: d.name,
      box: lons.length
        ? {
            w: Math.min(...lons),
            e: Math.max(...lons),
            s: Math.min(...lats),
            n: Math.max(...lats),
          }
        : { w: d.lon, e: d.lon, s: d.lat, n: d.lat },
    };
  });
});

for (const site of sites) {
  // From the country view: the marker (its card), then the row.
  await open("scene=map");
  await page.locator(`.leaflet-marker-pane [title="${site.name}"]`).click();
  await page.waitForTimeout(4000);
  await page.getByText(site.name, { exact: true }).first().click();
  await page.waitForTimeout(4000);
  await sweep(site.box);
  console.log(site.name, used.size);
}
// The map scene's layers, each switched on once, at the last site.
await page.getByRole("button", { name: /^Layers/ }).click();
for (const box of await page.getByRole("checkbox").all()) {
  if ((await box.getAttribute("aria-checked")) === "false") {
    await box.click().catch(() => {});
    await page.waitForTimeout(2500);
  }
}

for (const scene of ["boundary", "vehicles", "hail"]) {
  await open(`scene=${scene}`);
  for (const tab of await page.getByRole("tab").all()) {
    await tab.click();
    await page.waitForTimeout(2500);
    for (const disclosure of await page
      .locator('button[aria-expanded="false"]')
      .all()) {
      await disclosure.click().catch(() => {});
      await page.waitForTimeout(800);
    }
  }
}

await browser.close();
writeFileSync(
  join(root, "src/demo/data/keep.json"),
  JSON.stringify([...used].sort()),
);
console.log(`${used.size} files used by the scenes.`);
