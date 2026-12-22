import { version as APP_VERSION } from "../../../../package.json";
import { describe, expect, it, vi } from "vitest";
import { SessionSchema, type Session } from "@shared/types";

vi.mock("electron", () => ({
  dialog: {},
  BrowserWindow: { getAllWindows: () => [] },
  clipboard: {},
  ClipboardItem: class {},
}));

import { parseCsvWithReport } from "./csv.service";
import { toCsv } from "./export.service";

/** A portfolio exported from the app reads back with its contract data. */

const session: Session = SessionSchema.parse({
  id: "s1",
  name: "Testportfolio",
  createdAt: "2026-12-22T00:00:00Z",
  updatedAt: "2026-12-22T00:00:00Z",
  dealerships: [
    {
      id: "a",
      name: "Autohaus Beispiel",
      address: "Musterweg 1, 01219 Dresden",
      lat: 51.02,
      lon: 13.78,
      assetValue: 3_600_000,
      productLimitEur: 1_000_000,
      deductibleText: "10 % des Schadens, min. 2.500 €",
      declaredVehicles: 45,
      vehicleValueEur: 40_000,
      contractId: "V-1",
      insured: true,
      group: "Gruppe Nord",
      siteAnswers: [
        {
          question: "hailNet",
          value: "yes",
          source: "import",
          at: "2026-12-22T00:00:00Z",
        },
        {
          question: "parkingStructure",
          value: "no",
          source: "dealer",
          at: "2026-12-22T00:00:00Z",
        },
      ],
      detection: { vehicleCount: 17, confidence: 0.8, model: "test" },
    },
    {
      id: "b",
      name: "Autohaus Zwei",
      address: "Musterweg 2, 01219 Dresden",
      lat: 51.03,
      lon: 13.79,
      deductibleEur: 5_000,
    },
  ],
});

describe("CSV export read back by the import", () => {
  it.each(["de", "en", "fr"] as const)(
    "keeps the contract data (%s)",
    (locale) => {
      const { rows, report } = parseCsvWithReport(toCsv(session, locale));
      expect(rows[0]).toMatchObject({
        name: "Autohaus Beispiel",
        address: "Musterweg 1, 01219 Dresden",
        assetValue: 3_600_000,
        productLimitEur: 1_000_000,
        deductibleText: "10 % des Schadens, min. 2.500 €",
        // The broker's number, not the 17 vehicles counted on the image.
        declaredVehicles: 45,
        vehicleValueEur: 40_000,
        contractId: "V-1",
        insured: true,
        group: "Gruppe Nord",
      });
      expect(rows[0].deductibleEur).toBeUndefined();
      expect(rows[0].siteAnswers?.map((a) => [a.question, a.value])).toEqual([
        ["hailNet", "yes"],
        ["parkingStructure", "no"],
      ]);
      expect(rows[1].deductibleEur).toBe(5_000);
      expect(rows[1].deductibleText).toBeUndefined();
      // The portfolio's default value is no value of the site.
      expect(rows[1].vehicleValueEur).toBeUndefined();
      expect(rows[1].declaredVehicles).toBeUndefined();
      expect(report.issues).toEqual([]);
      // The version columns fill no field of the import.
      expect(JSON.stringify(rows)).not.toContain(APP_VERSION);
    },
  );

  it("keeps the new fields in the portfolio file format", () => {
    const again = SessionSchema.parse(JSON.parse(JSON.stringify(session)));
    expect(again).toEqual(session);
    expect(again.dealerships[0].deductibleText).toMatch(/^10 %/);
    // Rows still waiting for their analysis keep their answers too.
    const pending = SessionSchema.parse({
      ...session,
      pendingAnalysis: [session.dealerships[0]],
    });
    expect(pending.pendingAnalysis?.[0].siteAnswers).toHaveLength(2);
  });
});
