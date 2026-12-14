// Re-shoots the app screenshots of the homepage (src/assets/screenshots).
//
// The pictures show the desktop app on the public sample portfolio
// (datasets/data/car_dealerships_germany_10), never on real customer data.
// Before running:
//   1. Build the app (`npm run build` in desktop-app/) and start it on a
//      profile whose only portfolio is that sample, analysed, with AI keys
//      removed, and with a debugging port:
//        DRM_E2E_USER_DATA=<profile> DRM_E2E_HIDDEN=1 \
//          node_modules/.bin/electron out/main/index.cjs --remote-debugging-port=9412
//   2. node scripts/capture-screenshots.cjs      (in website/)
//
// Environment: DRM_CDP_PORT (default 9412), DRM_SHOT_SITE (default below).
// The site must have an automatically detected boundary and imagery under an
// open licence: the captions in src/components/hero.tsx name the source.
// After a change of site, update those captions, the alt texts in
// src/components/features.tsx, and the sizes, the clickable areas and their
// texts in src/components/screenshot.tsx.
const path = require("node:path");
const { createRequire } = require("node:module");

// Playwright and sharp are dependencies of the desktop app, not of the site.
const appRequire = createRequire(path.join(__dirname, "../../desktop-app/package.json"));
const { chromium } = appRequire("@playwright/test");
const sharp = appRequire("sharp");

const PORT = process.env.DRM_CDP_PORT || "9412";
const SITE = process.env.DRM_SHOT_SITE || "BMW Hakvoort";
const OUT = path.join(__dirname, "../src/assets/screenshots");
const LANGS = ["en", "de", "fr"];
const THEMES = ["light", "dark"];

const pad = (r, x, top, bottom) => ({
  x: r.x - x,
  y: r.y - top,
  width: r.width + 2 * x,
  height: r.height + top + bottom,
});

async function main() {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const page = browser
    .contexts()[0]
    .pages()
    .find((p) => !p.url().startsWith("devtools"));
  const cdp = await page.context().newCDPSession(page);
  const dialog = page.getByRole("dialog");

  const resize = (width, height) =>
    cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: false,
    });
  const save = async (name, clip) => {
    const png = await page.screenshot(clip ? { clip } : {});
    await sharp(png).webp({ quality: 78 }).toFile(path.join(OUT, `${name}.webp`));
  };
  const openDetails = async () => {
    await page.locator("li", { hasText: SITE }).locator("button").last().click();
    await dialog.waitFor();
    await page.waitForTimeout(1200);
  };

  let first = true;
  for (const lang of LANGS) {
    for (const theme of THEMES) {
      const tag = `${lang}-${theme}`;
      await page.evaluate(
        async ({ lang, theme }) => {
          localStorage.setItem("drm-theme", theme);
          const settings = await window.api.getSettings();
          await window.api.setSettings({ ...settings, language: lang });
        },
        { lang, theme },
      );
      await resize(1200, 750);
      await page.reload();
      await page.locator("li", { hasText: SITE }).first().waitFor();
      await page.waitForTimeout(1500);

      // The whole window, with the map on the lot. The dialog's map action
      // centres the site but keeps the zoom, so zoom in on the pin's tip.
      await openDetails();
      await dialog.locator("button:has(svg.lucide-map-pin)").first().click();
      await page.waitForTimeout(2500);
      const pin = await page.locator(".leaflet-marker-icon").first().boundingBox();
      await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height);
      for (let i = 0; i < 4; i++) {
        await page.mouse.wheel(0, -400);
        await page.waitForTimeout(900);
      }
      await page.waitForTimeout(6000);
      await page.mouse.move(600, 20);
      await page.waitForTimeout(300);
      await save(`app-map-${tag}`);

      if (first) {
        // Close-up of the detections, cut from the same view. No interface
        // text in it, so one file serves every language and colour scheme.
        const marker = await page.locator(".leaflet-marker-icon").first().boundingBox();
        const cx = marker.x + marker.width / 2;
        const cy = marker.y + marker.height / 2;
        await save("app-vehicles", { x: cx - 330, y: cy - 80, width: 600, height: 250 });
        first = false;
      }

      // Crops of the location dialog, on a window tall enough not to scroll.
      await resize(1440, 1300);
      await page.waitForTimeout(600);
      await openDetails();
      const risk = await dialog.evaluate((el) => {
        const tabs = el.querySelector("[role=tablist]").getBoundingClientRect();
        const figures = [...el.querySelectorAll("div")]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return e.children.length === 3 && r.bottom <= tabs.top && r.width > 600;
          })
          .pop()
          .getBoundingClientRect();
        const panel = el.querySelector("[role=tabpanel]:not([hidden])");
        const below = panel
          .querySelector("button:has(svg.lucide-chevron-right)")
          .getBoundingClientRect();
        return { x: tabs.x, y: figures.y, width: tabs.width, height: below.top - 6 - figures.y };
      });
      await save(`app-risk-${tag}`, pad(risk, 16, 2, 0));

      await dialog.locator("[role=tab]").nth(1).click();
      await page.waitForTimeout(5000);
      const boundary = await dialog.evaluate((el) => {
        const tabs = el.querySelector("[role=tablist]").getBoundingClientRect();
        const panel = el.querySelector("[role=tabpanel]:not([hidden])");
        const line = panel
          .querySelector("button:has(svg.lucide-info)")
          .parentElement.getBoundingClientRect();
        const top = panel.getBoundingClientRect().top;
        return { x: tabs.x, y: top, width: tabs.width, height: line.bottom - top };
      });
      await save(`app-boundary-${tag}`, pad(boundary, 16, 4, 8));
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      console.log("captured", tag);
    }
  }
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
