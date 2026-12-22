import { describe, expect, it, vi } from "vitest";
import { SessionSchema, type Session } from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { siteParametersId } from "@shared/risk-parameters-id";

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
  selectSites,
  toCsv,
} from "./export.service";
import { buildLocationReportPdf } from "./location-report.service";

/** The underwriting file: values, contract data and what is missing. */

const at = "2026-12-01T10:00:00Z";
const P = DEFAULT_RISK_PARAMETERS;

const risk = (
  exposureEur: number,
  eal: number,
  vehicles: number,
  id?: string,
): Record<string, unknown> => ({
  overallScore: 40,
  perils: [],
  eal,
  exposureEur,
  confidence: 0.6,
  modelVersion: "screening-test",
  parametersId: id,
  ealBreakdown: {
    hail: eal,
    total: eal,
    hailDetail: {
      vehicles,
      exposedVehicles: vehicles,
      vehicleSource: vehicles > 0 ? "detected" : "none",
      zone: 3,
      zoneSource: "postcode",
      frequency: 0.04,
      frequencySource: "postcode",
      meanSeverityEur: 2080,
    },
  },
  computedAt: at,
});
const counted = (vehicleCount: number): Record<string, unknown> => ({
  vehicleCount,
  confidence: 0.8,
  model: "test",
  imagery: {
    mode: "auto",
    reason: "newest",
    candidates: [],
    toleranceDays: 365,
    resolvedAt: at,
    chosen: {
      id: "x",
      label: "DOP",
      kind: "state-dop",
      dateSource: "state-flight-index",
      resolutionM: 0.2,
      zoom: 19,
      attribution: "test",
      capturedAt: "2026-04-10",
    },
  },
});

const session: Session = SessionSchema.parse({
  id: "s1",
  name: "Testportfolio",
  createdAt: at,
  updatedAt: at,
  dealerships: [
    {
      id: "own",
      name: "Autohaus Eigenwert",
      lat: 51,
      lon: 13,
      vehicleValueEur: 45_000,
      assetValue: 3_000_000,
      contractId: "V-1",
      insured: true,
      deductibleText: "10 % des Schadens",
      declaredVehicles: 117,
      siteAnswers: [
        { question: "hailNet", value: "yes", source: "underwriter", at },
      ],
      detection: counted(100),
      risk: risk(
        4_500_000,
        8320.4,
        100,
        siteParametersId({ vehicleValueEur: 45_000 }, P),
      ),
    },
    {
      id: "sum",
      name: "Autohaus Nullzahl",
      lat: 48,
      lon: 9,
      assetValue: 2_000_000,
      detection: counted(0),
      risk: risk(2_000_000, 0, 0, "p1-old"),
    },
    {
      id: "no",
      name: "Autohaus Abgelehnt",
      lat: 53,
      lon: 10,
      assetValue: 9_000_000,
      review: { status: "decline", reason: "x", at },
      detection: counted(10),
      risk: risk(250_000, 832, 10, siteParametersId({}, P)),
    },
  ],
  pendingAnalysis: [
    {
      id: "lost",
      name: "Autohaus Ohneort",
      address: "Nirgendwo 1",
      assetValue: 750_000,
      contractId: "V-9",
    },
  ],
});

const pdfText = (s: Session, options = {}): string =>
  Buffer.from(buildReportPdf(s, "de", options)).toString("latin1");
/** One CSV record as header -> cell; the fixture has no quoted separators. */
const record = (
  csv: string,
  name: string,
  sep: string,
): Record<string, string> => {
  const [head, ...rows] = csv.replace(/^\uFEFF/, "").split("\n");
  const cells = rows.find((r) => r.startsWith(name))!.split(sep);
  return Object.fromEntries(head.split(sep).map((k, i) => [k, cells[i]]));
};

describe("portfolio PDF", () => {
  const pdf = pdfText(session, { author: "JK" });

  it("names value per vehicle with origin and the image date (UW-7)", () => {
    expect(pdf).toContain("(Standortwert)");
    expect(pdf).toContain("(Portfoliowert)");
    expect(pdf).toContain("(Bild vom 10.04.2026)");
    expect(pdf).toContain("Portfoliowert 25.000");
  });

  it("carries contract data, protection and the comparison (UW-8)", () => {
    for (const text of [
      "V-1",
      "Vertragsdaten",
      "Hagelnetz",
      "117",
      "verwendet: 100",
    ])
      expect(pdf).toContain(text);
    expect(pdf).toContain("10 % des Schadens");
    expect(pdf).toMatch(/Netto-EAL\\\)/);
    expect(pdf).toContain("Versicherungssumme und gez");
    expect(pdf).toContain("Erstellt von: JK");
    expect(pdf).toContain("nicht kalibriert");
  });

  it("leaves declined sites out of the total sum insured", () => {
    expect(pdf).toContain("Versicherungssumme gesamt: 5.000.000");
  });

  it("names rows without a location with their sum insured (UW-17)", () => {
    expect(pdf).toContain("(Autohaus Ohneort)");
    expect(pdf).toContain("Versicherungssumme 750.000");
  });

  it("explains an exposure from the sum insured (UW-21)", () => {
    expect(pdf).toContain("(aus Vers.-Summe)");
    expect(pdf).toContain("keine EAL: 0");
  });

  it("warns about results of other parameters (KR-5)", () => {
    const current: Session = {
      ...session,
      dealerships: session.dealerships.filter((d) => d.id !== "sum"),
    };
    // A site value of its own changes the id but is no other parameter set.
    expect(pdfText(current)).not.toContain("Achtung");
    expect(pdf).toContain("Achtung");
  });
});

describe("a report made while the analysis runs (T5-1)", () => {
  const running: Session = {
    ...session,
    dealerships: session.dealerships.map((d) =>
      d.id === "sum" ? { ...d, risk: undefined } : d,
    ),
  };
  // The declined site is in no sum, so it is not counted here either.
  const line = "1 von 2 Standorten analysiert";

  it("says so first in every format", () => {
    expect(pdfText(running)).toContain(line);
    expect(buildReadonlyHtml(running, "", "de")).toContain(line);
    const cells = buildReportWorkbook(running, "de").worksheets.flatMap((ws) =>
      ws.getSheetValues().flatMap((r) => (r as unknown[] | null) ?? []),
    );
    expect(cells.some((c) => String(c).includes(line))).toBe(true);
  });

  it("says nothing once every site is analyzed", () => {
    expect(pdfText(session)).not.toContain("Vorläufig");
    expect(buildReadonlyHtml(session, "", "de")).not.toContain("Vorläufig");
  });
});

describe("hail protection (RA-4)", () => {
  const line = "ist erfasst, aber nicht in der Hagel-EAL";

  it("is named as not considered in the EAL", () => {
    expect(buildReadonlyHtml(session, "", "de")).toContain(line);
    const without = {
      ...session,
      dealerships: session.dealerships.map((d) => ({
        ...d,
        siteAnswers: undefined,
      })),
    };
    expect(buildReadonlyHtml(without, "", "de")).not.toContain(line);
  });
});

describe("tables", () => {
  it("CSV: value, origin, parameter id and the unlocated row", () => {
    const csv = toCsv(session, "en");
    expect(record(csv, "Autohaus Eigenwert", ",")).toMatchObject({
      vehicleValueEur: "45000",
      vehicleValueSource: "site",
      declaredVehicles: "117",
      deductibleText: "10 % des Schadens",
      parametersId: siteParametersId({ vehicleValueEur: 45_000 }, P),
      parametersCurrent: "yes",
    });
    expect(record(csv, "Autohaus Nullzahl", ",")).toMatchObject({
      vehicleValueSource: "portfolio",
      exposureSource: "declared",
      parametersCurrent: "no",
    });
    expect(record(csv, "Autohaus Ohneort", ",")).toMatchObject({
      assetValue: "750000",
      ealStatus: "notLocated",
      contractId: "V-9",
    });
  });

  it("CSV and Excel: each site's own hail frequency and its source (UW-3)", () => {
    expect(
      record(toCsv(session, "en"), "Autohaus Eigenwert", ","),
    ).toMatchObject({ hailFrequency: "0.04", hailFrequencySource: "postcode" });
    const sheet = buildReportWorkbook(session, "de").worksheets[0];
    const cell = (header: string): unknown => {
      const at = (sheet.getRow(1).values as string[]).indexOf(header);
      return sheet.getRow(2).getCell(at).value;
    };
    expect(cell("λ (Hagelschäden je Fahrzeug und Jahr)")).toBe(0.04);
    expect(cell("Quelle λ")).toBe("PLZ-Schadentabelle");
  });

  it("omits empty EAL range columns outside the machine format", () => {
    expect(toCsv(session, "en").split("\n")[0]).toMatch(/ealLow|ealRange/i);
    const header = buildReportWorkbook(session, "de").worksheets[0].getRow(1)
      .values as string[];
    expect(
      header.filter((h) => /EAL.*(von|bis|unter|ober)/i.test(h ?? "")),
    ).toEqual([]);
  });

  it.each(["de", "en", "fr"] as const)(
    "Excel: date cells, whole euros and every sheet (%s)",
    (locale) => {
      const wb = buildReportWorkbook(session, locale, undefined, {
        includeNotes: true,
      });
      const row = wb.worksheets[0].getRow(2).values as unknown[];
      expect(row.some((v) => v instanceof Date)).toBe(true);
      expect(row).toContain(8320);
      const all = wb.worksheets.flatMap((ws) =>
        ws.getSheetValues().flatMap((r) => (r as unknown[] | null) ?? []),
      );
      expect(all).toContain("Autohaus Ohneort");
      expect(all).toContain(750_000);
    },
  );

  it("HTML view carries the same facts", () => {
    const html = buildReadonlyHtml(session, "", "de");
    for (const text of [
      "Standortwert",
      "Vertragsdaten",
      "Autohaus Ohneort",
      "aus Vers.-Summe",
    ])
      expect(html).toContain(text);
  });
});

describe("scope and old files", () => {
  it("keeps only the selected rows without a location", () => {
    expect(selectSites(session, ["own"]).session.pendingAnalysis ?? []).toEqual(
      [],
    );
    expect(
      selectSites(session, ["own", "lost"]).session.pendingAnalysis?.map(
        (p) => p.id,
      ),
    ).toEqual(["lost"]);
  });

  it("exports a stored portfolio without the new fields", () => {
    const old = SessionSchema.parse({
      id: "old",
      name: "Alt",
      createdAt: at,
      updatedAt: at,
      dealerships: [{ id: "a", name: "Autohaus Alt", lat: 51, lon: 13 }],
    });
    expect(pdfText(old)).toContain("(Autohaus Alt)");
    expect(toCsv(old, "de")).toContain("Autohaus Alt");
    expect(
      buildReportWorkbook(old, "de").worksheets[0].rowCount,
    ).toBeGreaterThan(1);
    expect(buildReadonlyHtml(old, "", "de")).toContain("Autohaus Alt");
  });
});

describe("site report", () => {
  const history = { searchRadiusKm: 30, stations: [], evidence: {} } as never;
  const build = (i: number): string =>
    Buffer.from(
      buildLocationReportPdf(
        {
          dealership: session.dealerships[i],
          locale: "de",
          reviewNotes: [],
          parameters: P,
        },
        null,
        history,
        new Date(),
      ),
    ).toString("latin1");

  it("has the contract data, value origin and image date (UW-9)", () => {
    const pdf = build(0);
    for (const text of [
      "3.000.000",
      "45.000 EUR",
      "Standortwert",
      "10.04.2026",
      "V-1",
      "Hagelnetz",
      "Hagel-EAL netto",
    ])
      expect(pdf).toContain(text);
    expect(pdf.replace(/\) Tj[^(]*\(/g, " ")).toMatch(/nicht in der EAL\s+ber/);
  });

  it("warns when the result used other parameters", () => {
    const stale = "Achtung: Dieses Ergebnis";
    expect(build(1)).toContain("p1-old");
    expect(build(1)).toContain(stale);
    expect(build(0)).not.toContain(stale);
  });
});
