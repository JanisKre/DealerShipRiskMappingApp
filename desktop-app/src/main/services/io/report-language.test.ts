import { describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import { SessionSchema } from "@shared/types";
import type { ExportLocale } from "./export-content";

vi.mock("electron", () => ({
  dialog: {},
  BrowserWindow: { getAllWindows: () => [] },
  clipboard: {},
  ClipboardItem: class {},
}));

import {
  buildReadonlyHtml,
  buildReportPdf,
  buildReportWorkbook,
  toCsv,
} from "./export.service";
import {
  buildLocationReportPdf,
  evidenceLines,
} from "./location-report.service";

/**
 * A German or French report is entirely in that language (VB-2, UW-10):
 * one site with the lines the services store, through every format.
 */

/** Not in the table: the line of an older or foreign file. */
const UNKNOWN = "Zebra line of an old file";

const evidence = (
  source: string,
  method: string,
  limitations: string[],
): NonNullable<
  NonNullable<AnalyzedDealership["risk"]>["evidence"]
>[number] => ({
  source,
  method,
  retrievedAt: "2026-12-01T00:00:00Z",
  confidence: 0.7,
  fallbackUsed: false,
  limitations,
});

const manualBoundary = evidence("MANUAL", "geospatial boundary lookup", [
  "Boundary sources do not sufficiently agree",
]);

const site = {
  id: "a",
  name: "Autohaus Test",
  address: "Industriestraße 1, 01219 Dresden",
  lat: 51.02,
  lon: 13.78,
  hailZone: 5,
  boundary: {
    source: "manual",
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [13.779, 51.0195],
          [13.781, 51.0195],
          [13.781, 51.0205],
          [13.779, 51.0195],
        ],
      ],
    },
    areaSqm: 5_668,
    confidence: 0.9,
    quality: {
      geometryValid: true,
      pointRelation: "inside",
      sourceAgreement: 1,
      areaPlausibility: 1,
      boundaryFit: 1,
      reasons: ["stage 1: parcel at the point, 5668 m² with 25 vehicles"],
    },
    evidence: manualBoundary,
  },
  detection: {
    vehicleCount: 25,
    confidence: 0.8,
    model: "dealer_vehicles",
  },
  risk: {
    overallScore: 40,
    perils: [],
    eal: 5_200,
    exposureEur: 625_000,
    modelVersion: "screening-0.5.1",
    computedAt: "2026-12-01T00:00:00Z",
    evidence: [
      manualBoundary,
      evidence("Postcode hail zones", "postcode hail-zone lookup", [UNKNOWN]),
      evidence(
        "dealer_vehicles ONNX",
        "sliding-window oriented aerial vehicle detection at 0.1 m/px, hard NMS, base confidence 0.35",
        [
          "Vehicles counted on DOP20 Bayern (2026-05-23, 0.2 m, z19; selection: only-option)",
        ],
      ),
    ],
  },
} as unknown as AnalyzedDealership;

const session = SessionSchema.parse({
  id: "s1",
  name: "Testportfolio",
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  dealerships: [site],
});

const INTERNAL =
  /stage \d|only-option|selection:|dealer_vehicles|\bMANUAL\b|Postcode hail|sliding-window|geospatial boundary lookup|sufficiently agree/;
/** How the PDF's fonts used to spell the symbols they lack. */
const SPELLED = /lambda|\bsum p|~|>=|<=/;

/** The text a PDF draws, with its line breaks undone. */
function pdfText(pdf: ArrayBuffer): string {
  return [
    ...Buffer.from(pdf)
      .toString("latin1")
      .matchAll(/\((.*)\) Tj/g),
  ]
    .map((m) => m[1].replace(/\\([()\\])/g, "$1"))
    .join(" ");
}

async function reports(locale: ExportLocale): Promise<Record<string, string>> {
  const workbook = await buildReportWorkbook(session, locale);
  const cells: string[] = [];
  workbook.eachSheet((sheet) =>
    sheet.eachRow((row) => row.eachCell((cell) => cells.push(cell.text))),
  );
  return {
    pdf: pdfText(buildReportPdf(session, locale)),
    excel: cells.join("\n"),
    csv: toCsv(session, locale),
    html: buildReadonlyHtml(session, "", locale),
    site: pdfText(
      buildLocationReportPdf(
        { dealership: site, locale, reviewNotes: [] },
        null,
        null,
        new Date("2026-12-02T00:00:00Z"),
      ),
    ),
  };
}

describe("language of the reports", () => {
  it.each(["de", "fr"] as const)(
    "leaves no internal name or English line in any %s format",
    async (locale) => {
      for (const [format, text] of Object.entries(await reports(locale))) {
        expect(text.length, format).toBeGreaterThan(100);
        expect(text.match(INTERNAL)?.[0], format).toBeUndefined();
      }
    },
  );

  it.each(["de", "en", "fr"] as const)(
    "writes symbols as %s words in the PDFs only",
    async (locale) => {
      const { pdf, site: single, excel, html } = await reports(locale);
      expect(pdf.match(SPELLED)?.[0]).toBeUndefined();
      expect(single.match(SPELLED)?.[0]).toBeUndefined();
      for (const text of [excel, html]) {
        expect(text).toContain("× Σ p·S");
        expect(text).toMatch(/≥ ?4/);
      }
    },
  );

  it("names the sources in the portfolio's method lines", async () => {
    const { excel, html, pdf } = await reports("de");
    for (const text of [excel, html, pdf]) {
      expect(text).toContain("Manuell gezeichnet");
      expect(text).toContain("PLZ-Hagelzonen");
    }
  });

  it("prints a line it does not know as stored", () => {
    for (const locale of ["de", "fr"] as const)
      expect(evidenceLines(site, locale)).toContain(UNKNOWN);
  });
});
