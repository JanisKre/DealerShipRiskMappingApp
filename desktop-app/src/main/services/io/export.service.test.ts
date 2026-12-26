import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership, Session } from "@shared/types";
import { PORTFOLIO_FILE_TOO_LARGE } from "@shared/constants";
import { SessionSchema } from "@shared/types";

const dir = mkdtempSync(join(tmpdir(), "drm-export-"));
const mocks = vi.hoisted(() => ({ next: "" }));

vi.mock("electron", () => ({
  dialog: {
    showSaveDialog: async () => ({ canceled: false, filePath: mocks.next }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [mocks.next] }),
  },
  BrowserWindow: { getAllWindows: () => [] },
  clipboard: {},
  ClipboardItem: class {},
}));

// The CommonJS build Electron's main process loads: `autoTable` is a named
// export, and the module object itself (what a default import yields after
// bundling) is not callable. A default import made every PDF export fail
// with "autoTable is not a function".
vi.mock("jspdf-autotable", async (importOriginal) => {
  const real = await importOriginal<typeof import("jspdf-autotable")>();
  return { autoTable: real.autoTable, default: { notCallable: true } };
});

import {
  exportPortfolioFile,
  exportReadonlyView,
  READONLY_VIEW_CSP,
  exportReport,
  importPortfolioFile,
  PORTFOLIO_FILE_MAX_BYTES,
  toCsv,
  buildComparisonWorkbook,
  buildReportPdf,
  buildReportWorkbook,
  buildReadonlyHtml,
  selectSites,
} from "./export.service";
import { diffPortfolios } from "@shared/portfolio-diff";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { NO_IMAGE_METHOD } from "@shared/risk-math";
import ExcelJS from "exceljs";

function site(id: string, vehicles: number, zone: number): AnalyzedDealership {
  return {
    id,
    name: `Autohaus ${id}`,
    address: `Industriestraße 1, 01219 Dresden`,
    lat: 51.02,
    lon: 13.78,
    hailZone: zone,
    detection: { vehicleCount: vehicles, confidence: 0.8, model: "test" },
    risk: {
      overallScore: 40,
      perils: [],
      eal: vehicles * 24,
      exposureEur: vehicles * 25_000,
      computedAt: "2026-11-11T00:00:00Z",
    },
  } as AnalyzedDealership;
}

const session: Session = SessionSchema.parse({
  id: "s1",
  name: "Testportfolio",
  createdAt: "2026-11-11T00:00:00Z",
  updatedAt: "2026-11-11T00:00:00Z",
  dealerships: [site("A", 886, 2), site("B", 42, 5)],
});

function target(name: string): string {
  mocks.next = join(dir, name);
  return mocks.next;
}

describe("dashboard exports", () => {
  beforeEach(() => {
    mocks.next = "";
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("writes a PDF report", async () => {
    const path = target("report.pdf");
    expect(await exportReport(session, "pdf")).toBe(path);
    const pdf = readFileSync(path);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(2_000);
  });

  it("writes an Excel workbook", async () => {
    const path = target("report.xlsx");
    expect(await exportReport(session, "excel")).toBe(path);
    expect(readFileSync(path).subarray(0, 2).toString("latin1")).toBe("PK");
  });

  it("writes a CSV with one row per location", async () => {
    const path = target("report.csv");
    expect(await exportReport(session, "csv")).toBe(path);
    const lines = readFileSync(path, "utf-8").trim().split("\n");
    expect(lines[0]).toMatch(/^name,address,/);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^Autohaus A,/);
  });

  it("keeps cells that look like formulas as text in the CSV", async () => {
    const path = target("formula.csv");
    const risky = SessionSchema.parse({
      ...session,
      dealerships: [{ ...site("C", 886, 1), name: "=HYPERLINK(1)" }],
    });
    expect(await exportReport(risky, "csv")).toBe(path);
    const lines = readFileSync(path, "utf-8").trim().split("\n");
    expect(lines[1]).toMatch(/^'=HYPERLINK\(1\),/);
  });

  it("writes the read-only HTML view", async () => {
    const path = target("view.html");
    expect(await exportReadonlyView(session)).toBe(path);
    const html = readFileSync(path, "utf-8");
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toContain("Autohaus B");
    // Opened outside the app: no script may run, nothing may be fetched.
    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${READONLY_VIEW_CSP}" />`,
    );
    expect(READONLY_VIEW_CSP).toContain("default-src 'none'");
    expect(READONLY_VIEW_CSP).not.toMatch(/script-src|connect-src|https:/);
  });

  it("writes a portfolio file that imports back unchanged", async () => {
    const path = target("portfolio.drm");
    expect(await exportPortfolioFile(session)).toBe(path);
    expect(await importPortfolioFile()).toEqual(session);
  });

  it("writes the portfolio file readable by its owner only", async () => {
    if (process.platform === "win32") return;
    const path = target("private.drm");
    // An existing, world-readable file is tightened when overwritten.
    writeFileSync(path, "{}", { mode: 0o644 });
    await exportPortfolioFile(session);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("keeps the filtered sites and leaves notes out unless asked", async () => {
    const noted = SessionSchema.parse({
      ...session,
      dealerships: session.dealerships.map((d) => ({
        ...d,
        notes: `Interne Notiz ${d.id}`,
        notesUpdatedAt: "2026-12-01T00:00:00Z",
        review: {
          status: "conditions",
          reason: "Makler unzuverlässig",
          editor: "JK",
          at: "2026-12-01T00:00:00Z",
        },
        history: [{ at: "2026-12-01T00:00:00Z", kind: "boundaryConfirmed" }],
        dealerCases: [
          {
            id: "c",
            topic: "questionnaire",
            status: "answered",
            createdAt: "2026-12-01T00:00:00Z",
            createdBy: "person",
            contact: "info@autohaus.example",
            reply: "Hagelnetze vorhanden",
          },
        ],
      })),
      boundaryEdits: {
        A: { history: [], unsaved: false },
        B: { history: [], unsaved: true },
      },
      parameterLog: [
        {
          at: "2026-12-01T00:00:00Z",
          editor: "JK",
          changes: [
            { key: "vehicleValueCarEur", before: 25_000, after: 30_000 },
          ],
          calibrationStatus: "placeholder",
        },
      ],
    });
    const path = target("selection.drm");
    expect(await exportPortfolioFile(noted, "de", { siteIds: ["B"] })).toBe(
      path,
    );
    const raw = readFileSync(path, "utf-8");
    expect(raw).not.toContain("Autohaus A");
    expect(raw).not.toMatch(
      /Interne Notiz|Makler|"JK"|boundaryConfirmed|autohaus\.example|Hagelnetze/,
    );
    const imported = await importPortfolioFile();
    expect(imported?.dealerships.map((d) => d.id)).toEqual(["B"]);
    expect(imported?.dealerships[0].review).toEqual({
      status: "conditions",
      at: "2026-12-01T00:00:00Z",
    });
    expect(Object.keys(imported?.boundaryEdits ?? {})).toEqual(["B"]);
    expect(imported?.parameterLog).toBeUndefined();

    await exportPortfolioFile(noted, "de", { includeNotes: true });
    expect(await importPortfolioFile()).toEqual(noted);
  });

  it("imports a portfolio file saved with a byte order mark", async () => {
    const path = target("portfolio.drm");
    await exportPortfolioFile(session);
    writeFileSync(path, `\uFEFF${readFileSync(path, "utf-8")}`);
    expect(await importPortfolioFile()).toEqual(session);
  });

  it("refuses a portfolio file over the size limit unread", async () => {
    mocks.next = join(dir, "huge.drm");
    writeFileSync(mocks.next, "");
    // A sparse file: the size is there, the blocks are not.
    truncateSync(mocks.next, PORTFOLIO_FILE_MAX_BYTES + 1);
    await expect(importPortfolioFile()).rejects.toThrow(
      PORTFOLIO_FILE_TOO_LARGE,
    );
  });

  it("does nothing when the save dialog is cancelled", async () => {
    mocks.next = "";
    expect(await exportReport(session, "pdf")).toBeNull();
  });
});

/** A site without a detection model: area estimate on a fallback circle. */
const estimatedSite = {
  id: "E",
  name: "Egon Senger",
  address: "Spandauer Damm 1, 14059 Berlin",
  lat: 52.52,
  lon: 13.29,
  hailZone: 3,
  boundary: {
    source: "synthetic",
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [13.29, 52.52],
          [13.291, 52.52],
          [13.291, 52.521],
          [13.29, 52.52],
        ],
      ],
    },
    areaSqm: 72_408,
    confidence: 0.2,
  },
  detection: {
    vehicleCount: 2896,
    confidence: 0.3,
    model: "stub-area-heuristic",
  },
  risk: {
    overallScore: 40,
    perils: [],
    eal: 0,
    exposureEur: 72_400_000,
    modelVersion: "screening-0.5.1",
    confidence: 0.4,
    evidence: [
      {
        source: "Postcode hail zones",
        retrievedAt: "2026-11-11T00:00:00Z",
        method: "postcode hail-zone lookup",
        confidence: 0.7,
      },
    ],
    computedAt: "2026-11-11T00:00:00Z",
  },
};

const mixed: Session = SessionSchema.parse({
  ...session,
  dealerships: [site("A", 886, 2), estimatedSite],
});

describe("limitations and provenance in exports (UW-11, UW-03)", () => {
  const ownDir = mkdtempSync(join(tmpdir(), "drm-export-prov-"));
  const target = (name: string): string => {
    mocks.next = join(ownDir, name);
    return mocks.next;
  };
  afterAll(() => rmSync(ownDir, { recursive: true, force: true }));
  it("adds provenance columns and leaves the EAL empty without a count", () => {
    const [header, counted, estimated] = toCsv(mixed).split("\n");
    expect(header).toContain(
      "vehicleSource,hailZone,hailZoneSource,exposureEur,exposureEstimated,eal,ealStatus",
    );
    expect(header).toContain("boundarySource,boundaryConfidence");
    expect(header).toContain(
      "modelVersion,imageDate,analysedAt,boundaryReview,fallbackUsed",
    );
    expect(counted).toContain(",detected,");
    expect(counted).toContain(",ok,");
    // Area estimate: flagged, exposure exported, EAL blank with the reason.
    expect(estimated).toContain(",areaEstimate,");
    expect(estimated).toContain(",72400000,yes,,noCount,");
    expect(estimated).toContain(",synthetic,0.2,0.4,screening-0.5.1,");
  });

  it("leaves the count empty where no aerial image could be loaded", () => {
    const base = site("x", 0, 3);
    const noImage: Session = {
      ...mixed,
      dealerships: [
        {
          ...base,
          detection: {
            ...base.detection!,
            vehicleCount: 0,
            evidence: {
              source: "ONNX",
              retrievedAt: "2026-12-22T00:00:00Z",
              method: NO_IMAGE_METHOD,
              confidence: 0,
              fallbackUsed: true,
              limitations: [],
            },
          },
        },
      ],
    };
    const [header, row] = toCsv(noImage).split("\n");
    const cells = row.split(",");
    const columns = header.split(",");
    // The address is quoted and holds a comma, so count from the end.
    const cell = (name: string): string | undefined =>
      cells.at(columns.indexOf(name) - columns.length);
    expect(cell("vehicleCount")).toBe("");
    expect(row).toContain("noImage");
  });

  it("writes German CSVs with semicolons, decimal commas and a BOM", () => {
    const text = toCsv(mixed, "de");
    expect(text.startsWith("\uFEFF")).toBe(true);
    const [header, , estimated] = text.slice(1).split("\n");
    expect(header).toMatch(/^Name;Adresse;Breite;Länge;/);
    expect(header).toContain("Quelle Fahrzeugzahl");
    expect(estimated).toContain(";52,52;13,29;");
    expect(estimated).toContain("Flächenschätzung (nicht in der EAL)");
    expect(estimated).toContain(";keine Fahrzeugzahl;");
    // Sources in words, not as the internal codes.
    expect(estimated).toContain(";geschätzte Grenze (Kreis);");
    expect(estimated).not.toContain(";synthetic;");
  });

  it("gives English workbooks readable headings, the CSV keeps its keys", async () => {
    const path = target("headings.xlsx");
    expect(await exportReport(mixed, "excel", "en")).toBe(path);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path);
    const header = wb.worksheets[0].getRow(1).values as unknown[];
    expect(header).toContain("Hail zone");
    expect(header).not.toContain("hailZone");
    expect(toCsv(mixed).split("\n")[0]).toContain("hailZone");
  });

  it("puts the methodology and placeholder note into the workbook", async () => {
    const path = target("method.xlsx");
    expect(await exportReport(mixed, "excel", "de")).toBe(path);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path);
    const notes = wb.worksheets[1];
    const text = notes
      .getColumn(1)
      .values.filter((v): v is string => typeof v === "string")
      .join("\n");
    expect(text).toContain("Screening-Schätzung");
    expect(text).toContain("PLZ-Schadentabelle");
    expect(text).toContain("aus 1 von 2 Standorten mit Fahrzeugzahl");
    expect(text).toContain("PLZ-Hagelzonen");
    expect(text).not.toContain("Postcode hail zones");
    // The workbook has the glyphs: the formula keeps its symbols.
    expect(text).toContain("N × λ × Σ p·S");
    expect(text).toContain("screening-0.5.1");
    const header = wb.worksheets[0].getRow(1).values as unknown[];
    expect(header).toContain("Quelle Fahrzeugzahl");
    expect(header).toContain("Konfidenz Grenze");
  });

  it("writes a localised HTML view with the limitations", async () => {
    const path = target("view-de.html");
    expect(await exportReadonlyView(mixed, "de")).toBe(path);
    const html = readFileSync(path, "utf-8");
    expect(html).toContain('<html lang="de">');
    expect(html).toContain("Methodik, Datenquellen und Einschränkungen");
    expect(html).toContain("PLZ-Schadentabelle");
    expect(html).toContain("keine Fahrzeugzahl");
    expect(html).toContain("≈2.896");
    expect(html).not.toContain(">0 €<");
  });

  it("writes a PDF with the methodology page", async () => {
    const path = target("report-de.pdf");
    expect(await exportReport(mixed, "pdf", "de")).toBe(path);
    expect(readFileSync(path).length).toBeGreaterThan(2_000);
  });

  it("writes readable text: symbols outside the PDF font become words (UW-10)", async () => {
    const elevated = {
      de: "Ab Hagelzone 4",
      en: "In hail zone 4 or higher",
      fr: "En zone de grêle 4 ou plus",
    };
    for (const locale of ["de", "en", "fr"] as const) {
      const path = target(`report-${locale}-text.pdf`);
      expect(await exportReport(mixed, "pdf", locale)).toBe(path);
      const pdf = readFileSync(path).toString("latin1");
      // jsPDF writes text outside WinAnsi as UTF-16 with a byte-order mark.
      expect(pdf).not.toContain("\u00fe\u00ff");
      expect(pdf).toContain(elevated[locale]);
      const shown = [...pdf.matchAll(/\((.*)\) Tj/g)].map((m) => m[1]);
      expect(shown.join(" ")).not.toMatch(/lambda|\bsum [a-z]·|~|>=|<=|->/);
      if (locale === "de") {
        // The column header stays in one piece.
        expect(shown).toContain("Hagelzone");
        expect(shown.join(" ")).toContain("Hagelschäden je Fahrzeug und Jahr");
        expect(shown.join(" ")).toContain("Häufigkeiten, Anteile");
      }
    }
  });

  it("adds the site answers as shown in the app", () => {
    const answered = {
      ...session,
      dealerships: [
        {
          ...site("A", 886, 2),
          siteAnswers: [
            {
              question: "hailNet" as const,
              value: "yes",
              source: "underwriter" as const,
              at: "2026-11-20T00:00:00Z",
            },
            {
              question: "openAirShare" as const,
              value: "few",
              source: "model" as const,
              at: "2026-11-21T00:00:00Z",
              engine: "llm" as const,
              model: "claude-fable-5-2",
            },
          ],
        },
        site("B", 100, 1),
      ],
    };
    const [header, first, second] = toCsv(answered).split("\n");
    expect(header).toContain(
      "clusterId,hailProtection,siteHailNet,siteCanopy,siteParkingStructure,siteOpenAirShare,siteBoundaryFits,siteConstruction,siteDealershipVisible,siteAnswerSources",
    );
    // The review status follows the site answers ("open" until decided).
    // Then the versions and the hail frequency, appended last.
    expect(
      header.endsWith(
        ",reviewStatus,detectionModel,appVersion,hailFrequency,hailFrequencySource",
      ),
    ).toBe(true);
    expect(first).toMatch(
      /,seen,yes,,,few,,,,underwriter model,open,[^,]*,\d+\.\d+\.\d+[^,]*,,$/,
    );
    expect(second).toMatch(/,,,,,,,,,,open,[^,]*,\d+\.\d+\.\d+[^,]*,,$/);
    const german = toCsv(answered, "de").slice(1).split("\n");
    expect(german[0]).toContain("Hagelschutz;Hagelnetz;");
    expect(german[1]).toContain(
      ";erkennbar;ja;;;wenige;;;;Underwriter, Bildmodell",
    );
  });
});

describe("underwriting file: notes, decision, history, scope", () => {
  const decided: Session = {
    ...session,
    dealerships: [
      {
        ...site("A", 886, 2),
        productLimitEur: 2_000_000,
        notes: "Hagelnetz zugesagt",
        review: {
          status: "conditions",
          reason: "Netz bis Mai",
          editor: "JK",
          at: "2026-12-01T10:00:00Z",
        },
        history: [
          {
            at: "2026-12-01T10:00:00Z",
            kind: "contractChanged",
            field: "productLimitEur",
            value: "renewal",
            before: 1_500_000,
            after: 2_000_000,
            editor: "JK",
          },
          {
            at: "2026-12-01T10:05:00Z",
            kind: "reviewStatusChanged",
            value: "conditions",
            editor: "JK",
            reason: "Netz bis Mai",
          },
        ],
      },
      // Close to A: one accumulation of two sites.
      { ...site("B", 42, 5), lat: 51.021, lon: 13.781 },
    ],
  };

  it("keeps notes, reasons and history out unless asked", () => {
    const wb = buildReportWorkbook(decided, "de");
    const header = wb.worksheets[0].getRow(1).values as unknown[];
    expect(header).toContain("Prüfstatus");
    expect(header).not.toContain("Notizen");
    expect(wb.worksheets.map((ws) => ws.name)).not.toContain("Verlauf");
    const csv = toCsv(decided, "de");
    expect(csv).toContain("Mit Auflagen");
    expect(csv).not.toContain("Hagelnetz zugesagt");
  });

  it("adds notes, reasons, editor and the history sheet when asked", () => {
    const wb = buildReportWorkbook(decided, "de", undefined, {
      includeNotes: true,
    });
    const sheet = wb.worksheets[0];
    const header = sheet.getRow(1).values as unknown[];
    expect(header).toEqual(
      expect.arrayContaining(["Prüfstatus", "Begründung", "Kürzel", "Notizen"]),
    );
    expect(sheet.getRow(2).values).toEqual(
      expect.arrayContaining(["Mit Auflagen", "Netz bis Mai", "JK"]),
    );
    const history = wb.getWorksheet("Verlauf");
    expect(history?.rowCount).toBe(3);
    expect(history?.getRow(2).values).toEqual(
      expect.arrayContaining([
        "Autohaus A",
        "Vertragsdaten geändert (Bestandsaktualisierung)",
        "Höchstentschädigung",
        "JK",
      ]),
    );
    expect(history?.getRow(3).values).toEqual(
      expect.arrayContaining(["Prüfstatus geändert: Mit Auflagen"]),
    );
    expect(toCsv(decided, "en", undefined, { includeNotes: true })).toContain(
      "Hagelnetz zugesagt",
    );
    // "History" is reserved in Excel: the English report threw on it.
    const english = buildReportWorkbook(decided, "en", undefined, {
      includeNotes: true,
    });
    expect(english.getWorksheet("Change history")?.rowCount).toBe(3);
  });

  it("prints the qualification and page number on every PDF page", () => {
    const pdf = Buffer.from(
      buildReportPdf(decided, "de", {
        includeNotes: true,
        portfolioSites: 10,
      }),
    ).toString("latin1");
    const pages = (pdf.match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(3);
    for (let page = 1; page <= pages; page++)
      expect(pdf).toContain(`Seite ${page}/${pages}`);
    expect(pdf).toContain("Gefilterte Auswahl: 2 von 10 Standorten");
    expect(pdf).toContain("Kumulationen und Kapazit");
    expect(pdf).toContain("Notizen und Pr");
    expect(pdf).toContain("Industriestra");
  });

  it("writes the comparison with every figure and the totals", () => {
    const baseline = [
      { ...decided.dealerships[0], productLimitEur: 1_500_000 },
    ];
    const diff = diffPortfolios(decided.dealerships, baseline, {
      currentParameters: DEFAULT_RISK_PARAMETERS,
    });
    const wb = buildComparisonWorkbook(
      diff,
      { current: "2027", baseline: "2026" },
      "de",
      "Screening-Schätzung",
    );
    const sheet = wb.getWorksheet("Vergleich");
    const header = sheet?.getRow(1).values as unknown[];
    expect(header).toEqual(
      expect.arrayContaining([
        "Höchstentschädigung (EUR) vorher",
        "Höchstentschädigung (EUR) nachher",
        "Höchstentschädigung (EUR) Δ",
        "Kumul-Exposure (EUR) nachher",
        "Selbstbehalt (EUR) Δ",
      ]),
    );
    expect(sheet?.getRow(2).values).toEqual(
      expect.arrayContaining(["Autohaus A", "geändert", 1_500_000, 2_000_000]),
    );
    const totals = wb.getWorksheet("Summen");
    expect(totals?.getRow(1).values).toEqual(
      expect.arrayContaining(["Vergleichsstand: 2026", "Aktuell: 2027"]),
    );
    expect(totals?.getRow(2).values).toEqual(
      expect.arrayContaining(["Standorte", 1, 2, 1]),
    );
  });
});

describe("filtered exports: accumulations over the whole portfolio", () => {
  const near = (id: string, dLat: number): AnalyzedDealership => ({
    ...site(id, 100, 3),
    lat: 51.02 + dLat,
  });
  const whole: Session = SessionSchema.parse({
    id: "s2",
    name: "Drei",
    createdAt: "2026-11-11T00:00:00Z",
    updatedAt: "2026-11-11T00:00:00Z",
    dealerships: [
      near("A", 0),
      near("B", 0.001),
      { ...site("C", 10, 1), lat: 48.1, lon: 11.5 },
    ],
  });

  it("selects the sites by id and keeps the whole portfolio", () => {
    const { session: selected, portfolio } = selectSites(whole, ["A"]);
    expect(selected.dealerships.map((d) => d.id)).toEqual(["A"]);
    expect(portfolio?.map((d) => d.id)).toEqual(["A", "B", "C"]);
    expect(selectSites(whole, ["A", "B", "C"]).portfolio).toBeUndefined();
    expect(selectSites(whole).session).toBe(whole);
  });

  it("assigns a selected site the cluster it shares with sites outside the selection", async () => {
    const { session: selected, portfolio } = selectSites(whole, ["A"]);
    const wb = buildReportWorkbook(selected, "en", undefined, { portfolio });
    const buffer = await wb.xlsx.writeBuffer();
    const read = new ExcelJS.Workbook();
    await read.xlsx.load(buffer);
    const sheet = read.worksheets[0];
    const clusterColumn = (sheet.getRow(1).values as string[]).indexOf(
      "Accumulation",
    );
    expect(clusterColumn).toBeGreaterThan(0);
    expect(String(sheet.getRow(2).getCell(clusterColumn).value)).not.toBe("");
    const notes = read.worksheets[1]
      .getColumn(1)
      .values.map((v) => String(v ?? ""));
    expect(notes.join("\n")).toContain(
      "Accumulations are computed over the whole portfolio (3 sites)",
    );
    // Without the whole portfolio, the lone site forms no accumulation.
    const alone = buildReportWorkbook(selected, "en");
    const aloneBuffer = await alone.xlsx.writeBuffer();
    const aloneRead = new ExcelJS.Workbook();
    await aloneRead.xlsx.load(aloneBuffer);
    expect(
      String(
        aloneRead.worksheets[0].getRow(2).getCell(clusterColumn).value ?? "",
      ),
    ).toBe("");
  });

  it("lists the accumulation of a selected site with the whole cluster in the PDF and the view", () => {
    const { session: selected, portfolio } = selectSites(whole, ["A"]);
    const pdf = Buffer.from(
      buildReportPdf(selected, "en", { portfolio }),
    ).toString("latin1");
    expect(pdf).toContain("Filtered selection: 1 of 3 sites");
    expect(pdf).toContain("computed over the whole portfolio");
    const html = buildReadonlyHtml(selected, "", "en", portfolio);
    expect(html).toContain("computed over the whole portfolio (3 sites)");
    // The cluster row counts both members, A and B.
    expect(html).toMatch(/<td class="num">2<\/td>/);
  });
});

describe("declined sites in exports (KR-2)", () => {
  const near = (id: string, dLat: number): AnalyzedDealership => ({
    ...site(id, 100, 3),
    lat: 51.02 + dLat,
  });
  const withDeclined: Session = SessionSchema.parse({
    id: "s3",
    name: "Abgelehnt",
    createdAt: "2026-11-11T00:00:00Z",
    updatedAt: "2026-11-11T00:00:00Z",
    dealerships: [
      near("A", 0),
      {
        ...near("B", 0.001),
        review: { status: "decline", at: "2026-12-01T00:00:00Z" },
      },
    ],
  });

  it("leaves a declined site out of the sums and the accumulations and says so", () => {
    const html = buildReadonlyHtml(withDeclined, "", "en");
    // Both sites are listed; the sums and the accumulations count A only.
    expect(html).toContain("of which 1 declined, not in the sums");
    expect(html).toContain("€2,500,000");
    expect(html).not.toContain("€5,000,000");
    // No accumulation row: the declined neighbour links nothing.
    expect(html).not.toMatch(/<td class="num">2<\/td>/);
    expect(html).toContain("Declined sites");
    expect(html).toContain("here 1");
    const csv = toCsv(withDeclined);
    expect(csv.trim().split("\n")).toHaveLength(3);
  });
});
