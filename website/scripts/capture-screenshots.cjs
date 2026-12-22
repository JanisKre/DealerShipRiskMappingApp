// Re-shoots the pictures that stand in for the homepage's click demos while
// they load (src/assets/screenshots), from the built demo itself:
//
//   npm run build:demo                         (in desktop-app/)
//   npm run build && npm run preview           (in website/, keep it running)
//   node scripts/capture-screenshots.cjs       (in website/)
//
// Environment: DRM_SITE_URL (default http://localhost:4173/),
// DRM_DEMO_CHANNEL (e.g. chrome) uses an installed browser.
const path = require("node:path");
const { createRequire } = require("node:module");

// Playwright and sharp are dependencies of the desktop app, not of the site.
const appRequire = createRequire(path.join(__dirname, "../../desktop-app/package.json"));
const { chromium } = appRequire("@playwright/test");
const sharp = appRequire("sharp");

const SITE = process.env.DRM_SITE_URL || "http://localhost:4173/";
const OUT = path.join(__dirname, "../src/assets/screenshots");
const SCENES = ["map", "boundary", "vehicles", "hail"];

async function main() {
  const browser = await chromium.launch({ channel: process.env.DRM_DEMO_CHANNEL });
  const shoot = async (lang, theme) => {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 2,
      colorScheme: theme,
    });
    await page.goto(`${SITE}?lang=${lang}`);
    for (const scene of SCENES) {
      const frame = page.locator(`iframe[src*="scene=${scene}&"]`);
      await frame.scrollIntoViewIfNeeded();
      await page.waitForFunction(
        (el) => getComputedStyle(el).opacity === "1",
        await frame.elementHandle(),
      );
      await page.waitForTimeout(2500);
      const png = await frame.screenshot();
      await sharp(png)
        .webp({ quality: 78 })
        .toFile(path.join(OUT, `demo-${scene}-${lang}-${theme}.webp`));
    }
    await page.close();
    console.log("captured", lang, theme);
  };
  await Promise.all(
    ["en", "de", "fr"].flatMap((lang) => ["light", "dark"].map((theme) => shoot(lang, theme))),
  );
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
