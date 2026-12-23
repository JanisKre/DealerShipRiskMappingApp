import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import type { DrmApi } from "../src/preload";
import { dismissModelWizard, launchApp, type LaunchedApp } from "./app";
import { analysedPortfolio, seedPortfolio } from "./portfolio";

/**
 * AI answers in the built app against a stand-in model server on this
 * computer: the photos of a dealership's reply and the line that shows how
 * long a request has been running. No real model, nothing leaves the machine.
 *
 * Set DRM_E2E_SCREENSHOTS to a folder to keep screenshots.
 */

type Site = { id: string; name: string; risk: { eal: number } };
const SITES = analysedPortfolio(3) as Site[];
const top = [...SITES].sort((a, b) => b.risk.eal - a.risk.eal)[0];

let launched: LaunchedApp;
let page: Page;
let server: Server;
/** Request bodies as the model server received them. */
const requests: string[] = [];
/** Ends the streamed answer the server holds back. */
let finishStream: (() => void) | null = null;

const FINDINGS = {
  findings: [
    {
      photo: 1,
      questionId: "hailProtection",
      answer: "Über der vorderen Reihe sind Hagelnetze gespannt.",
      visible: "Feinmaschige Netze an Masten, links im Bild.",
      certain: true,
    },
    {
      photo: 2,
      questionId: "coveredSpaces",
      answer: "Einige Fahrzeuge stehen unter einem Vordach.",
      visible: "Vordach am Gebäude, teilweise verdeckt.",
      certain: false,
    },
  ],
};

async function shot(name: string): Promise<void> {
  const dir = process.env.DRM_E2E_SCREENSHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

test.beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
    req.on("end", () => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.statusCode = 404;
        res.end();
        return;
      }
      requests.push(raw);
      const body = JSON.parse(raw) as { stream?: boolean };
      if (!body.stream) {
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(FINDINGS) } }],
          }),
        );
        return;
      }
      res.setHeader("Content-Type", "text/event-stream");
      const send = (delta: object): void =>
        void res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
      send({ reasoning: "GEDANKENGANG" });
      finishStream = () => {
        send({ content: "Sehr geehrte Damen und Herren, bitte antworten." });
        res.end("data: [DONE]\n\n");
      };
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  launched = await launchApp();
  page = launched.page;
  await launched.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000),
  );
  await dismissModelWizard(page);
  await expect(page.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await page.evaluate(async (baseUrl) => {
    const api = (window as unknown as { api: DrmApi }).api;
    await api.setSettings({
      ...(await api.getSettings()),
      llm: { provider: "local", model: "mock", baseUrl },
    });
  }, `http://127.0.0.1:${port}/v1`);
  await seedPortfolio(page, SITES);
  await page.getByRole("link", { name: "Dashboard" }).first().click();
  await page
    .getByRole("button", { name: `Details zu ${top.name} öffnen` })
    .click();
});

test.afterAll(async () => {
  await launched?.close();
  await new Promise((resolve) => server?.close(resolve));
});

/** The section of the detail dialog with the questions to the dealership. */
async function questionnaire(): Promise<ReturnType<Page["locator"]>> {
  const dialog = page.getByRole("dialog");
  const trigger = dialog.locator('[data-slot="collapsible-trigger"]', {
    hasText: "Rückfragen an den Händler",
  });
  for (const tab of await dialog.getByRole("tab").all()) {
    if (await trigger.isVisible()) break;
    await tab.click();
  }
  const add = dialog.getByRole("button", { name: "Fotos hinzufügen" });
  if (!(await add.isVisible())) await trigger.click();
  await expect(add).toBeVisible();
  return trigger.locator("xpath=..");
}

test("each finding stands next to its photo and goes into the notes on request", async () => {
  const section = await questionnaire();
  const image = await page.screenshot();
  await section.locator('input[type="file"]').setInputFiles([
    { name: "hof.png", mimeType: "image/png", buffer: image },
    { name: "halle.png", mimeType: "image/png", buffer: image },
  ]);
  await section.getByRole("button", { name: "Fotos auswerten" }).click();
  await expect(section).toContainText("sind Hagelnetze gespannt");
  await expect(section).toContainText("unsicher");
  await section
    .getByRole("button", { name: "Fotos hinzufügen" })
    .scrollIntoViewIfNeeded();
  await shot("reply-photos");

  // Re-encoded as JPEG, only the questions a photo can speak to.
  const sent = requests.at(-1)!;
  expect(sent.match(/data:image\/jpeg;base64/g)).toHaveLength(2);
  expect(sent).not.toContain("outdoorAtNight");

  await section.getByRole("button", { name: /Notiz/ }).last().click();
  await expect
    .poll(() =>
      page.evaluate(async (id) => {
        const api = (window as unknown as { api: DrmApi }).api;
        const session = await api.loadSession("e2e-portfolio");
        return session?.dealerships.find((d) => d.id === id)?.notes ?? "";
      }, top.id),
    )
    .toContain("hof.png: Über der vorderen Reihe");
});

test("a running answer shows that the model thinks, not what it thinks", async () => {
  const section = await questionnaire();
  await section.getByRole("button", { name: /formulieren/i }).click();
  await expect(section).toContainText("Das Modell denkt nach.");
  await expect(section).toContainText(/· \d+ s/);
  await expect(section).not.toContainText("GEDANKENGANG");
  await shot("ai-waiting");
  finishStream?.();
  await expect(section).toContainText("Sehr geehrte Damen und Herren");
  await expect(section).not.toContainText("Das Modell denkt nach.");
});
