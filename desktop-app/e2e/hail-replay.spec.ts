import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { DrmApi } from "../src/preload";
import {
  dismissModelWizard,
  launchApp,
  NO_MOUSE_DRAG,
  type LaunchedApp,
} from "./app";
import { seriousViolations } from "./axe";

/**
 * Hail scenarios end to end: a made-up portfolio near Dresden
 * and an imported GeoJSON footprint of a storm moving east over it. Checks
 * that the event plays, that the locations it reaches are counted as the
 * clock passes them, and that moving the event changes who it reaches.
 * Set DRM_E2E_SCREENSHOTS to a folder to keep screenshots of the replay.
 */

const START = Date.parse("2024-06-20T14:00:00Z");
const STEP = 5 * 60 * 1000;

/** A storm moving east along 51.02° N, 10 steps of 5 minutes. */
function footprint(): string {
  const features = Array.from({ length: 10 }, (_, i) => {
    const lon = 12.8 + 0.05 * i;
    const lat = 51.02;
    const h = 0.03;
    return {
      type: "Feature",
      properties: {
        time: new Date(START + i * STEP).toISOString(),
        track: "a",
        hail_size_cm: i >= 4 && i <= 6 ? 4 : 2,
      },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [lon - h, lat - h],
            [lon + h, lat - h],
            [lon + h, lat + h],
            [lon - h, lat + h],
            [lon - h, lat - h],
          ],
        ],
      },
    };
  });
  return JSON.stringify({ type: "FeatureCollection", features });
}

function site(id: string, name: string, lat: number, lon: number): unknown {
  return {
    id,
    name,
    lat,
    lon,
    hailZone: 3,
    insured: true,
    detection: { vehicleCount: 100, confidence: 0.8, model: "yolo" },
    risk: {
      overallScore: 40,
      perils: [],
      eal: 1_000,
      exposureEur: 2_000_000,
      computedAt: "2026-11-14T00:00:00Z",
    },
  };
}

let launched: LaunchedApp;
let page: Page;

async function shot(name: string): Promise<void> {
  const dir = process.env.DRM_E2E_SCREENSHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

test.beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  // A desktop-sized window, so the map is wider than the hail panel.
  await launched.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000),
  );
  await dismissModelWizard(page);
  await expect(page.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await page.evaluate(
    async (dealerships) => {
      const api = (window as unknown as { api: DrmApi }).api;
      await api.saveSession({
        id: "e2e-hail",
        name: "Hagel-Testportfolio",
        createdAt: "2026-11-14T00:00:00Z",
        updatedAt: "2026-11-14T00:00:00Z",
        dealerships,
      } as never);
    },
    [
      site("w", "Autohaus West", 51.02, 12.85),
      site("e", "Autohaus Ost", 51.02, 13.2),
      site("n", "Autohaus Nord", 51.3, 13.0),
    ],
  );
  await page.reload();
  await dismissModelWizard(page);
});

test.afterAll(async () => {
  await launched?.close();
});

const result = (): ReturnType<Page["getByTestId"]> =>
  page.getByTestId("hail-result");
const reached = (): ReturnType<Page["getByRole"]> =>
  page.getByRole("list", { name: "Erreichte Standorte" });

const section = (): ReturnType<Page["getByTestId"]> =>
  page.getByTestId("hail-section");

/** Chooses one of a setting's options (path, strength) in the section. */
async function choose(name: string): Promise<void> {
  await section().getByRole("radio", { name, exact: true }).click();
}

async function openDetails(): Promise<void> {
  const toggle = result().getByRole("button", { name: /^Details/ });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
}

test("storms generated on the portfolio play and reach its locations", async () => {
  // Every storm is made or opened in one section of the layer panel.
  await page.getByRole("button", { name: /^Ebenen/ }).click();
  await page.getByRole("button", { name: "Hagel-Szenarien" }).click();
  await page.getByRole("button", { name: "Auf mein Portfolio" }).click();
  // The event card on the map plays the storm.
  await expect(result().getByText(/^Simuliert ·/)).toBeVisible();
  await expect(result().getByRole("button", { name: "Pause" })).toBeVisible();
  await page.waitForTimeout(4_000);
  await shot("hail-sim-portfolio");
  // Aimed at the locations: all three are reached.
  await openDetails();
  await expect(reached().getByRole("button")).toHaveCount(3);
  await shot("hail-sim-details");

  // The settings are not a form: they change the storms on the map. The
  // same storm day, now without large hail; the next click rolls another.
  await expect(page.getByTestId("hail-section-note")).toHaveText(
    /^Die Einstellungen ändern „Unwetter auf Portfolio #\d+“ sofort\.$/,
  );
  const name = await result().getByText(/^Unwetter auf Portfolio #\d+$/);
  const before = await name.textContent();
  await choose("Mäßig");
  await expect(
    result().getByText(/^Simuliert · 5 Züge · Hagel$/),
  ).toBeVisible();
  await expect(name).toHaveText(before!);
  await expect(reached().getByRole("button")).toHaveCount(3);
  await expect(
    section().getByRole("button", { name: "Neu würfeln" }),
  ).toBeVisible();
  await choose("Schwer");
  await expect(result().getByText(/^Simuliert ·.*Großhagel$/)).toBeVisible();
  await shot("hail-sim-tuned");

  // Saved as a scenario, it appears among the real and saved storms.
  await result()
    .getByRole("button", { name: "Als Szenario speichern" })
    .click();
  await expect(
    page.getByText(/„Unwetter auf Portfolio #\d+“ gespeichert$/),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Öffnen" }).click();
  await expect(
    section().getByRole("button", { name: /^Unwetter auf Portfolio #\d+/ }),
  ).toBeVisible();
});

test("the locations a storm reaches are saved as CSV and marked as simulated", async () => {
  const dir = await mkdtemp(join(tmpdir(), "drm-event-"));
  const file = join(dir, "event.csv");
  // The native dialog cannot be driven: it answers with a path.
  await launched.app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = () =>
      Promise.resolve({ canceled: false, filePath });
  }, file);
  try {
    await result()
      .getByRole("button", { name: /Trefferliste|exportieren/i })
      .first()
      .click();
    await shot("hail-export-menu");
    await page.getByRole("menuitem", { name: /CSV/ }).click();
    await expect
      .poll(() => readFile(file, "utf8").catch(() => ""))
      .toContain("Autohaus West");
    const csv = await readFile(file, "utf8");
    expect(csv).toContain("SIMULATION");
    expect(csv).toContain("Autohaus Ost");
    expect(csv).toContain("Autohaus Nord");
    if (process.platform !== "win32")
      expect((await stat(file)).mode & 0o777).toBe(0o600);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the least favourable track runs through two locations and follows the direction", async () => {
  await page.getByRole("tab", { name: "Neu" }).click();
  await section().getByRole("button", { name: "Ungünstigste Zugbahn" }).click();
  await expect(result().getByText(/^Ungünstigste Zugbahn #\d+$/)).toBeVisible();
  await openDetails();
  // West and east lie on one line; no straight track reaches all three.
  await expect(reached().getByRole("button")).toHaveCount(2);
  await expect(
    reached().getByRole("button", { name: /Autohaus West/ }),
  ).toBeVisible();
  await expect(
    reached().getByRole("button", { name: /Autohaus Ost/ }),
  ).toBeVisible();
  await expect(result().getByText(/geraden Zugbahnen/)).toBeVisible();
  // The direction found is the panel's direction now.
  await expect(section().getByText("Zugrichtung: nach O (90°)")).toBeVisible();
  await page.waitForTimeout(1_500);
  await shot("hail-worst-track");

  // Turned by 50° (PageUp moves a Radix slider ten steps) the track
  // leaves the line of the two.
  await page.locator("#sim-heading").focus();
  await page.keyboard.press("PageUp");
  await expect(
    section().getByText("Zugrichtung: nach SO (140°)"),
  ).toBeVisible();
  await expect(reached().getByRole("button")).toHaveCount(1);

  // The general accessibility run never opens these parts: the card with
  // its details and player, and the section with all of its sliders.
  await section()
    .getByRole("button", { name: "Weitere Einstellungen" })
    .click();
  await expect(page.locator("#sim-storms")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(500);
  expect(await seriousViolations(page, "hail scenario open")).toEqual([]);
  await page.emulateMedia({ reducedMotion: null });
});

test("a drawn track becomes a storm that moves along it", async () => {
  await page.getByRole("tab", { name: "Neu" }).click();
  await choose("Linie");
  await page.getByRole("button", { name: "Zugbahn einzeichnen" }).click();
  await expect(page.getByTestId("hail-hint")).toBeVisible();
  const map = page.locator(".leaflet-container");
  const box = (await map.boundingBox())!;
  // Points below the hint card, clear of the pins and the layer panel;
  // a double click finishes.
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.32);
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.38);
  await expect(
    page.getByRole("button", { name: "Fertig (2 Punkte)" }),
  ).toBeVisible();
  await page.mouse.dblclick(box.x + box.width * 0.5, box.y + box.height * 0.44);
  await expect(result().getByText(/^Gezeichnet ·/)).toBeVisible();
  await page.waitForTimeout(2_000);
  await shot("hail-sim-drawn");
});

test("an imported storm reaches the locations on its path and can be dragged off them", async () => {
  await page.getByRole("tab", { name: "Öffnen" }).click();
  // A known storm day is offered until it has been loaded from DWD.
  await expect(
    section().getByRole("button", { name: /Andreas.*Laden/ }),
  ).toBeVisible();
  await page.locator('input[type="file"][accept*="geojson"]').setInputFiles({
    name: "Teststurm.geojson",
    mimeType: "application/geo+json",
    buffer: Buffer.from(footprint()),
  });
  await expect(
    page.getByText("„Teststurm“ importiert", { exact: true }),
  ).toBeVisible();
  await openDetails();

  // West and east lie on the path, north does not.
  await expect(
    reached().getByRole("button", { name: /Autohaus West/ }),
  ).toBeVisible();
  await expect(
    reached().getByRole("button", { name: /Autohaus Ost/ }),
  ).toBeVisible();
  await expect(
    reached().getByRole("button", { name: /Autohaus Nord/ }),
  ).toHaveCount(0);
  // It plays to the end.
  await expect(
    result().getByRole("button", { name: "Von vorn abspielen" }),
  ).toBeVisible({ timeout: 30_000 });
  await shot("hail-replay-done");

  // Dragging the handle south takes the storm off both sites; the card says
  // how close it came, and "reset" brings it back.
  if (NO_MOUSE_DRAG) return;
  const handle = page.locator(".leaflet-marker-draggable");
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 + 150, {
    steps: 10,
  });
  await page.mouse.up();
  await expect(reached()).toHaveCount(0);
  await expect(result().getByText(/Kein Standort getroffen/)).toBeVisible();
  await expect(result().getByText(/^Verschoben:/)).toBeVisible();
  await shot("hail-replay-shifted");
  await result().getByRole("button", { name: "Zurück" }).click();
  await expect(reached().getByRole("button")).toHaveCount(2);
});

test("a drawn corridor shows its impact, follows its settings and can be removed", async () => {
  await page.getByRole("tab", { name: "Neu" }).click();
  await choose("Linie");
  await page.getByRole("checkbox", { name: /^Statischer Korridor/ }).click();
  await page.getByRole("button", { name: "Korridor einzeichnen" }).click();
  // Drawing a corridor works like drawing a storm track.
  await expect(page.getByTestId("hail-hint")).toContainText("Korridor");
  const map = page.locator(".leaflet-container");
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.6);
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height * 0.6);
  await page
    .getByTestId("hail-hint")
    .getByRole("button", { name: "Fertig (2 Punkte)" })
    .click();
  const card = page.getByTestId("hail-corridor");
  await expect(card).toContainText("Korridor · Hoch · 20 km · 100 Jahre");
  // One scenario at a time: the corridor took the place of the storm.
  await expect(result()).toHaveCount(0);
  await shot("hail-corridor");

  // The panel's settings change the drawn corridor.
  // A Radix slider: PageUp moves ten steps (20 → 60 km).
  await page.locator("#corridor-width").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("PageUp");
  await choose("Extrem");
  await expect(card).toContainText("Korridor · Extrem · 60 km · 100 Jahre");
  await expect(
    page.getByRole("button", { name: "Korridor neu zeichnen" }),
  ).toBeVisible();

  await card.getByRole("button", { name: "Korridor entfernen" }).click();
  await expect(card).toHaveCount(0);
});
