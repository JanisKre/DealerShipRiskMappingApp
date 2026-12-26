import { expect, test } from "@playwright/test";
import type { DrmApi } from "../src/preload";
import { dismissModelWizard, launchApp, type LaunchedApp } from "./app";
import { seriousViolations } from "./axe";
import { analysedPortfolio } from "./portfolio";

/**
 * The way to "ready for a decision" on the dashboard: the work status, the
 * boundary sheet and the list of proposed changes, on stored data without a
 * network, a model or an AI provider.
 */

let launched: LaunchedApp;

interface Site {
  id: string;
  name: string;
  deductibleEur?: number;
  boundary: Record<string, unknown>;
  dealerCases?: unknown[];
}

function portfolio(): Site[] {
  const sites = analysedPortfolio(6) as Site[];
  for (const d of sites.slice(0, 2)) {
    d.boundary.reviewRequired = true;
    d.boundary.candidates = [
      { ...d.boundary, provider: "osm-landuse", areaSqm: 9_000 },
    ];
  }
  sites[3].deductibleEur = 1_000;
  sites[3].dealerCases = [
    {
      id: "case",
      topic: "hail",
      status: "draft",
      createdAt: "2026-12-01T00:00:00Z",
      createdBy: "rule",
      event: {
        id: "radar-x",
        date: "2026-11-30",
        hailClass: "hail",
        distanceKm: 0.4,
      },
    },
  ];
  return sites;
}

test.beforeAll(async () => {
  launched = await launchApp();
  const { page } = launched;
  await dismissModelWizard(page);
  await page.evaluate(async (dealerships) => {
    const api = (window as unknown as { api: DrmApi }).api;
    await api.saveSession({
      id: "e2e-work",
      name: "Arbeitsstand",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      dealerships,
      pendingAnalysis: [
        { id: "row", name: "Autohaus Ohneort", address: "Nirgendweg 1, Ort" },
      ],
      pendingErrors: {
        row: 'GEOCODE_NOT_FOUND {"address":"Nirgendweg 1, Ort"}: Address could not be resolved: Nirgendweg 1, Ort',
      },
      runs: [
        {
          id: "run",
          kind: "screening",
          status: "running",
          startedAt: "2026-12-01T00:00:00Z",
          updatedAt: "2026-12-01T00:00:00Z",
          startedBy: "person",
          ai: false,
          done: 2,
          total: 6,
          usage: { requests: 0, images: 0, inputTokens: 0, outputTokens: 0 },
        },
      ],
      proposals: [
        {
          id: "prop",
          siteId: "e2e-004",
          at: "2026-12-02T00:00:00Z",
          source: "agent",
          by: "Testwerkzeug",
          reason: "Mail vom Makler",
          change: { kind: "contract", field: "deductibleEur", value: 2_500 },
          basis: "1000",
          status: "open",
        },
      ],
    } as never);
  }, portfolio() as unknown[]);
  await page.reload();
  await page.waitForLoadState("domcontentloaded");
  await page.getByRole("link", { name: "Dashboard" }).click();
});

test.afterAll(async () => {
  await launched?.close();
});

test("names what is ready and what is open, and does not resume a run by itself", async () => {
  const { page } = launched;
  await expect(page.getByText("von 7 Standorten prüffertig")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "1 Adresse klären" }),
  ).toBeVisible();
  await expect(page.getByText(/Prüflauf angehalten am/)).toBeVisible();
  await page.getByRole("button", { name: "Verwerfen" }).click();
  await expect(page.getByText(/Prüflauf angehalten am/)).toBeHidden();
});

test("a proposed change takes effect only when accepted, and can be undone", async () => {
  const { page } = launched;
  await page.getByRole("button", { name: "1 Vorschlag entscheiden" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Vorgeschlagene Änderungen",
  });
  await expect(dialog.getByText("Mail vom Makler")).toBeVisible();
  await dialog.getByRole("button", { name: "Übernehmen" }).click();
  await expect(dialog.getByText("Übernommen", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Rückgängig" }).click();
  await expect(dialog.getByText("Rückgängig gemacht")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("the boundary sheet decides one outline at a time", async () => {
  const { page } = launched;
  await page.getByRole("button", { name: "2 Grenzen prüfen" }).click();
  const dialog = page.getByRole("dialog", { name: "Grenzen prüfen" });
  await expect(dialog.getByText("2 von 2 noch offen")).toBeVisible();
  await dialog.getByRole("button", { name: "Grenze passt" }).first().click();
  await expect(dialog.getByText("1 von 2 noch offen")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "1 Grenze prüfen" }),
  ).toBeVisible();
});

test("a dealer message goes from draft to a due day without AI", async () => {
  const { page } = launched;
  await page
    .getByRole("button", { name: "1 Händlervorgang bearbeiten" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Händlervorgänge" });
  await dialog.getByText("Autohaus Hamburg 004").click();
  await dialog
    .getByLabel("E-Mail-Adresse des Händlers")
    .fill("info@autohaus.example");
  await expect(
    dialog.getByRole("link", { name: "Als E-Mail öffnen" }),
  ).toHaveAttribute("href", /^mailto:info@autohaus\.example\?subject=/);
  await dialog.getByRole("button", { name: "Als gesendet markieren" }).click();
  await expect(dialog.getByText("1 wartet auf Antwort")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /Händlervorg/ })).toBeHidden();
});

test("a decision is the user's and leaves the list one shorter", async () => {
  const { page } = launched;
  await page.getByRole("button", { name: /Standorte? entscheiden/ }).click();
  const dialog = page.getByRole("dialog", { name: "Entscheidungen" });
  await expect(dialog.getByRole("radio", { name: "Offen" })).toBeChecked();
  const before = await dialog
    .getByText(/^1 von \d+, noch \d+ offen$/)
    .innerText();
  await dialog.getByRole("radio", { name: "Zeichnen" }).click();
  const left = Number(/noch (\d+)/.exec(before)?.[1]);
  await expect(dialog.getByText(`noch ${left - 1} offen`)).toBeVisible();
  await page.keyboard.press("Escape");
});

test("a goal without AI limits every step to the filtered locations", async () => {
  const { page } = launched;
  const status = page.getByRole("button", { name: "Ziel festlegen" });
  await status.click();
  let dialog = page.getByRole("dialog", { name: /^Arbeitsziel/ });
  // No provider is set up here, and no filter is active. The main process
  // refuses a sentence too, whatever the window asks.
  await expect(
    page.evaluate(() =>
      (window as unknown as { api: DrmApi }).api.translateGoal({
        sentence: "Mach alles fertig",
        context: {
          locationCount: 0,
          salesPartners: [],
          subPortfolios: [],
          groups: [],
          towns: [],
        },
      }),
    ),
  ).rejects.toThrow(/not measured/);
  await expect(
    dialog.getByText("KI-Assistent noch nicht eingerichtet"),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Filter übernehmen" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");

  await page.getByRole("combobox", { name: "Vertriebspartner" }).click();
  await page.getByRole("option", { name: "Agentur Süd" }).click();
  await status.click();
  dialog = page.getByRole("dialog", { name: /^Arbeitsziel/ });
  await dialog.getByRole("button", { name: /gefilterten? Standort/ }).click();
  await expect(dialog.getByText("Dashboard-Filter")).toBeVisible();
  await expect(dialog.getByText(/^\d von 7 Standorten$/)).toBeVisible();
  expect(await seriousViolations(page, "goal")).toEqual([]);

  // The step opens with the locations of the goal (goal.test.tsx checks that
  // others are left out).
  await dialog.getByRole("button", { name: "Öffnen: 1 Grenze prüfen" }).click();
  const sheet = page.getByRole("dialog", { name: "Grenzen prüfen" });
  await expect(sheet.getByText(/^Autohaus /)).toHaveCount(1);
  await page.keyboard.press("Escape");
  // Back at the goal, not at the dashboard.
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Ziel fortsetzen" }),
  ).toBeVisible();
});
