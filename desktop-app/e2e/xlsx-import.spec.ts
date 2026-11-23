import ExcelJS from "exceljs";
import { expect, test } from "@playwright/test";
import { launchApp, type LaunchedApp } from "./app";

/**
 * Spreadsheets are read in their own utility process (xlsx-import.worker):
 * this runs the built app end to end, worker and all.
 */

let launched: LaunchedApp;

test.beforeAll(async () => {
  launched = await launchApp();
});

test.afterAll(async () => {
  await launched?.close();
});

async function workbookBase64(rows: unknown[][]): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Standorte");
  for (const row of rows) ws.addRow(row);
  return Buffer.from(await wb.xlsx.writeBuffer()).toString("base64");
}

test("an XLSX portfolio is read in the worker process", async () => {
  const base64 = await workbookBase64([
    ["Name", "Adresse", "Lat", "Lon", "Wert"],
    [
      "Autohaus Alpha",
      "Hauptstraße 1, 80331 München",
      48.137,
      11.575,
      2_000_000,
    ],
    ["Autohaus Beta", "Ring 2, 10115 Berlin", 52.53, 13.38, 1_500_000],
  ]);
  const result = await launched.page.evaluate(
    (data) =>
      (
        window as unknown as {
          api: {
            parseXlsx: (
              b: string,
            ) => Promise<{ rows: Array<{ name: string; lat?: number }> }>;
          };
        }
      ).api.parseXlsx(data),
    base64,
  );
  expect(result.rows.map((r) => r.name)).toEqual([
    "Autohaus Alpha",
    "Autohaus Beta",
  ]);
  expect(result.rows[0].lat).toBeCloseTo(48.137);
});

test("a damaged workbook ends in an error, not a hanging app", async () => {
  const garbage = Buffer.from("PK\u0003\u0004 not really a workbook").toString(
    "base64",
  );
  const outcome = await launched.page.evaluate(
    (data) =>
      (
        window as unknown as {
          api: { parseXlsx: (b: string) => Promise<unknown> };
        }
      ).api
        .parseXlsx(data)
        .then(
          () => "parsed",
          (error: Error) => error.message,
        ),
    garbage,
  );
  expect(outcome).not.toBe("parsed");
  // The window still answers afterwards.
  await expect(launched.page.locator("#root")).not.toBeEmpty();
});
