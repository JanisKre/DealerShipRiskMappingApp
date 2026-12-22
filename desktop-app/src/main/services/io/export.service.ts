import { BrowserWindow, ClipboardItem, clipboard, dialog } from "electron";
import { chmod, readFile, writeFile } from "fs/promises";
import { withPdfSafeText } from "./pdf-text";
import { jsPDF } from "jspdf";
// Named import: the CJS build Electron loads exports `autoTable` and a
// `default` property, so a default import calls the module object itself.
import { autoTable } from "jspdf-autotable";
import ExcelJS from "exceljs";
import type { AnalyzedDealership, Session } from "@shared/types";
import type { ThresholdTable } from "@shared/site-questions";
import { SessionSchema } from "@shared/types";
import { PORTFOLIO_FILE_INVALID } from "@shared/constants";
import {
  ELEVATED_HAIL_ZONE,
  computeAccumulationClusters,
  dealershipHailZone,
  effectiveVehicleCount,
  estimateHailZoneFromScore,
} from "@shared/risk-math";
import { sessionParameters } from "@shared/parameters";
import { ealCoverage, estimatedExposure, hasEalBasis } from "@shared/estimates";
import { declinedCount, withoutDeclined } from "@shared/review-scope";
import {
  exportLabels,
  methodFacts,
  siteAnswerCells,
  siteAnswerHeadings,
  siteNetCells,
  siteProvenance,
  sourceName,
  type ExportLocale,
} from "./export-content";
import { safeFileName } from "./location-report.service";
import {
  historyCells,
  parameterLogLabels,
  parameterLogRows,
  workflowLabels,
} from "./workflow-export-labels";
import { diffPortfolios, type PortfolioDiff } from "@shared/portfolio-diff";

/**
 * Assigns each location its accumulation cluster ID (only clusters with ≥ 2
 * locations). Locations without coordinates or in single-member clusters remain empty.
 */
function clusterAssignment(
  session: Session,
  /** The whole portfolio when `session` holds a selection. */
  portfolio: AnalyzedDealership[] = session.dealerships,
): Map<string, string> {
  const parameters = sessionParameters(session);
  const withCoords = portfolio.filter((d) => d.lat != null && d.lon != null);
  const map = new Map<string, string>();
  for (const c of computeAccumulationClusters(
    withCoords,
    parameters.accumulationRadiusKm,
    parameters,
  )) {
    if (c.count < 2) continue;
    for (const id of c.memberIds) map.set(id, c.clusterId);
  }
  return map;
}

/**
 * File-based export/import of a portfolio (replaces the share-token links).
 * Format: .drm (JSON). Sharing happens by passing along the file.
 */

/** What a portfolio file carries, as the export menu chose it. */
export interface PortfolioFileOptions {
  /**
   * Keep notes, review reasons, editors, the change history and the
   * parameter log. Off by default, as in the reports: notes are working
   * material and leave the app only on request.
   */
  includeNotes?: boolean;
  /** A filtered selection: only these sites (default: all). */
  siteIds?: readonly string[];
}

/** A site without notes, review reason, editor and change history. */
function withoutNotes<
  T extends Pick<
    AnalyzedDealership,
    "notes" | "notesUpdatedAt" | "review" | "history"
  >,
>(site: T): T {
  const {
    notes: _notes,
    notesUpdatedAt: _at,
    history: _history,
    ...rest
  } = site;
  if (!site.review) return rest as T;
  // The review status stays, as in the reports; the reason and who
  // decided are notes.
  const { reason: _reason, editor: _editor, ...review } = site.review;
  return { ...rest, review } as T;
}

/**
 * The session as a portfolio file holds it: the selected sites only (with
 * their boundary edits and pending inputs), and without notes unless
 * `includeNotes`. A file with fewer sites is still a complete portfolio and
 * imports like any other.
 */
export function portfolioFileContent(
  session: Session,
  options: PortfolioFileOptions = {},
): Session {
  let out = session;
  if (options.siteIds) {
    const wanted = new Set(options.siteIds);
    const keep = (id: string): boolean => wanted.has(id);
    out = {
      ...out,
      dealerships: out.dealerships.filter((d) => keep(d.id)),
      ...(out.pendingAnalysis
        ? { pendingAnalysis: out.pendingAnalysis.filter((d) => keep(d.id)) }
        : {}),
      ...(out.pendingErrors
        ? {
            pendingErrors: Object.fromEntries(
              Object.entries(out.pendingErrors).filter(([id]) => keep(id)),
            ),
          }
        : {}),
      ...(out.boundaryEdits
        ? {
            boundaryEdits: Object.fromEntries(
              Object.entries(out.boundaryEdits).filter(([id]) => keep(id)),
            ),
          }
        : {}),
    };
  }
  if (!options.includeNotes) {
    const { parameterLog: _log, ...rest } = out;
    out = {
      ...rest,
      dealerships: out.dealerships.map(withoutNotes),
      ...(out.pendingAnalysis
        ? { pendingAnalysis: out.pendingAnalysis.map(withoutNotes) }
        : {}),
    };
  }
  return out;
}

export async function exportPortfolioFile(
  session: Session,
  locale: ExportLocale = "en",
  options: PortfolioFileOptions = {},
): Promise<string | null> {
  const L = exportLabels(locale);
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: L.dialog.portfolioExport,
    defaultPath: `${safeFileName(session.name || "portfolio")}.drm`,
    filters: [{ name: L.dialog.portfolioFilter, extensions: ["drm", "json"] }],
  });
  if (canceled || !filePath) return null;
  const content = JSON.stringify(
    portfolioFileContent(session, options),
    null,
    2,
  );
  // Readable by this account only, like a backup: the file holds the whole
  // portfolio. `mode` applies to a new file; chmod covers an overwritten one.
  await writeFile(filePath, content, { encoding: "utf-8", mode: 0o600 });
  if (process.platform !== "win32") await chmod(filePath, 0o600);
  return filePath;
}

export async function importPortfolioFile(
  locale: ExportLocale = "en",
): Promise<Session | null> {
  const L = exportLabels(locale);
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: L.dialog.portfolioImport,
    properties: ["openFile"],
    filters: [{ name: L.dialog.portfolioFilter, extensions: ["drm", "json"] }],
  });
  if (canceled || filePaths.length === 0) return null;
  const raw = await readFile(filePaths[0], "utf-8");
  let session: Session;
  try {
    // Editors on Windows may save the file with a byte order mark.
    session = SessionSchema.parse(JSON.parse(raw.replace(/^\uFEFF/, "")));
  } catch (error) {
    // The details (a JSON position, a schema path) go to the log; the
    // window shows a readable sentence for this code.
    console.warn("Portfolio file could not be read:", error);
    throw new Error(PORTFOLIO_FILE_INVALID, { cause: error });
  }
  // A file is foreign input: each location once, and only where it can be
  // on a map. (Stored portfolios are not filtered, they open as saved.)
  const seen = new Set<string>();
  const dealerships = session.dealerships.filter((d) => {
    if (Math.abs(d.lat) > 90 || Math.abs(d.lon) > 180) return false;
    if (seen.has(d.id)) return false;
    seen.add(d.id);
    return true;
  });
  return { ...session, name: session.name.trim().slice(0, 200), dealerships };
}

/**
 * Report export (CSV/PDF/Excel) in the UI language. Every format carries
 * per-site provenance (vehicle source, estimated exposure, boundary source
 * and confidence, model version) and — except the plain CSV table — the
 * methodology and limitations block (UW-11).
 */
/** Options of a report export beyond format and language. */
export interface ReportOptions {
  /**
   * Include notes, review reasons, editors and the change history. Off by
   * default: notes are working material and leave the app only on request.
   */
  includeNotes?: boolean;
  /**
   * Size of the whole portfolio when `session` holds a filtered selection;
   * the report then says "n of m sites". Implied by `portfolio`.
   */
  portfolioSites?: number;
  /**
   * The whole portfolio when `session` holds a filtered selection: the
   * accumulations are computed over it and shown for the selected sites
   * (a cluster reaches beyond any filter), and the notes say so.
   */
  portfolio?: AnalyzedDealership[];
}

/**
 * The sites an export covers: all, or the selection `siteIds` (in the
 * portfolio's order) with the whole portfolio kept for the accumulations.
 */
export function selectSites(
  session: Session,
  siteIds?: readonly string[],
): { session: Session; portfolio?: AnalyzedDealership[] } {
  if (!siteIds) return { session };
  const wanted = new Set(siteIds);
  const selected = session.dealerships.filter((d) => wanted.has(d.id));
  if (selected.length === session.dealerships.length) return { session };
  return {
    session: { ...session, dealerships: selected },
    portfolio: session.dealerships,
  };
}

/** Size of the whole portfolio when the export holds a selection. */
function selectionTotal(
  session: Session,
  options: ReportOptions,
): number | null {
  const total = options.portfolio?.length ?? options.portfolioSites;
  return total != null && total !== session.dealerships.length ? total : null;
}

/** The note that accumulations reach beyond a selection. */
function selectionNotes(
  session: Session,
  options: ReportOptions,
  locale: ExportLocale,
): string[] {
  const total = options.portfolio ? selectionTotal(session, options) : null;
  return total == null
    ? []
    : [workflowLabels(locale).pdf.selectionAccumulation(total)];
}

export async function exportReport(
  session: Session,
  format: "csv" | "pdf" | "excel",
  locale: ExportLocale = "en",
  /** Measured thresholds of the site-question engines (settings). */
  thresholds?: ThresholdTable,
  options: ReportOptions = {},
): Promise<string | null> {
  const L = exportLabels(locale);
  const meta: Record<typeof format, { ext: string; name: string }> = {
    csv: { ext: "csv", name: "CSV" },
    pdf: { ext: "pdf", name: "PDF" },
    excel: { ext: "xlsx", name: "Excel" },
  };
  const { ext, name: filterName } = meta[format];
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: L.dialog.report,
    defaultPath: `${safeFileName(session.name || "report")}.${ext}`,
    filters: [{ name: filterName, extensions: [ext] }],
  });
  if (canceled || !filePath) return null;

  if (format === "csv") {
    await writeFile(
      filePath,
      toCsv(session, locale, thresholds, options),
      "utf-8",
    );
  } else if (format === "pdf") {
    await writeFile(
      filePath,
      Buffer.from(buildReportPdf(session, locale, options)),
    );
  } else {
    await writeExcel(session, filePath, locale, thresholds, options);
  }
  return filePath;
}

// --- Aggregate metrics for the summary ----------------------------------

interface PortfolioTotals {
  count: number;
  /** Declined sites: in `count`, left out of every sum below. */
  declined: number;
  totalExposure: number;
  /** 0..100, rounded: share of the exposure that is an estimate. */
  exposureEstimatedPct: number;
  totalEal: number;
  /** Analysed sites and those with a vehicle count (EAL basis). */
  coverage: { withBasis: number; analyzed: number };
  /** Locations in hail zone 4 or higher. */
  elevatedZoneCount: number;
}

function portfolioTotals(session: Session): PortfolioTotals {
  // The sums cover the sites that are not declined (shared/review-scope.ts).
  const ds = withoutDeclined(session.dealerships);
  const exposure = estimatedExposure(ds);
  const totalEal = ds.reduce(
    (s, d) => s + (hasEalBasis(d) ? (d.risk?.eal ?? 0) : 0),
    0,
  );
  const elevatedZoneCount = ds.filter(
    (d) => (dealershipHailZone(d)?.zone ?? 0) >= ELEVATED_HAIL_ZONE,
  ).length;
  return {
    count: session.dealerships.length,
    declined: declinedCount(session.dealerships),
    totalExposure: exposure.totalEur,
    exposureEstimatedPct: Math.round(exposure.share * 100),
    totalEal,
    coverage: ealCoverage(ds),
    elevatedZoneCount,
  };
}

/** RGB color per hail zone (1 = green … 6 = red), lighter than the map's so text stays readable. */
const ZONE_RGB: Array<[number, number, number]> = [
  [52, 211, 153], // 1
  [163, 230, 53], // 2
  [251, 191, 36], // 3
  [251, 146, 60], // 4
  [248, 113, 113], // 5
  [225, 29, 72], // 6
];

function zoneRgb(zone: number): [number, number, number] {
  return ZONE_RGB[Math.min(6, Math.max(1, Math.round(zone))) - 1];
}

/** Hail zone as display text; "—" when the location has no zone yet, "≈" when estimated. */
function zoneText(d: AnalyzedDealership): string {
  const zone = dealershipHailZone(d);
  if (zone == null) return "—";
  return zone.source === "estimated" ? `≈${zone.zone}` : String(zone.zone);
}

function formatters(locale: ExportLocale): {
  eur: (n: number) => string;
  num: (n: number, digits?: number) => string;
  pct: (n: number) => string;
} {
  const intl = exportLabels(locale).intl;
  return {
    eur: (n) =>
      new Intl.NumberFormat(intl, {
        style: "currency",
        currency: "EUR",
        maximumFractionDigits: 0,
      }).format(n),
    num: (n, digits = 0) =>
      new Intl.NumberFormat(intl, { maximumFractionDigits: digits }).format(n),
    pct: (n) =>
      new Intl.NumberFormat(intl, {
        style: "percent",
        maximumFractionDigits: 0,
      }).format(n),
  };
}

/** Summary lines shared by PDF and HTML. */
function summaryLines(
  session: Session,
  locale: ExportLocale,
): Array<{ label: string; value: string; hint?: string }> {
  const L = exportLabels(locale);
  const f = formatters(locale);
  const t = portfolioTotals(session);
  return [
    {
      label: L.locations,
      value: f.num(t.count),
      hint: t.declined > 0 ? L.declinedNotCounted(t.declined) : undefined,
    },
    {
      label: L.totalExposure,
      value: `${t.exposureEstimatedPct > 0 ? "≈" : ""}${f.eur(t.totalExposure)}`,
      hint:
        t.exposureEstimatedPct > 0
          ? L.estimatedShare(t.exposureEstimatedPct)
          : undefined,
    },
    {
      label: L.totalEal,
      value:
        t.coverage.analyzed > 0 && t.coverage.withBasis === 0
          ? "–"
          : f.eur(t.totalEal),
      hint: L.ealCoverage(t.coverage.withBasis, t.coverage.analyzed),
    },
    {
      label: L.elevated(ELEVATED_HAIL_ZONE),
      value: f.num(t.elevatedZoneCount),
    },
  ];
}

function methodLines(session: Session, locale: ExportLocale): string[] {
  const parameters = sessionParameters(session);
  return exportLabels(locale).method(methodFacts(session, parameters, locale));
}

/** Vehicles as shown in a report cell: "≈2.896" for an area estimate. */
function vehiclesText(d: AnalyzedDealership, locale: ExportLocale): string {
  if (!d.detection) return "—";
  const f = formatters(locale);
  const value = f.num(effectiveVehicleCount(d.detection));
  return siteProvenance(d).vehicleSource === "areaEstimate"
    ? `≈${value}`
    : value;
}

function ealText(d: AnalyzedDealership, locale: ExportLocale): string {
  const L = exportLabels(locale);
  const p = siteProvenance(d);
  if (p.ealStatus === "pending") return "—";
  if (p.ealStatus === "noCount") return L.noEal;
  return formatters(locale).eur(d.risk?.eal ?? 0);
}

/** The EAL cell of the PDF: gross, and net below it when terms are set. */
function ealWithNetText(
  d: AnalyzedDealership,
  locale: ExportLocale,
  session: Session,
): string {
  const gross = ealText(d, locale);
  const { ealNet } = siteNetCells(d, sessionParameters(session));
  const termsSet = d.deductibleEur != null || d.productLimitEur != null;
  return ealNet == null || !termsSet
    ? gross
    : `${gross}\n${exportLabels(locale).net} ${formatters(locale).eur(ealNet)}`;
}

function exposureText(d: AnalyzedDealership, locale: ExportLocale): string {
  if (!d.risk) return "—";
  const value = formatters(locale).eur(d.risk.exposureEur ?? 0);
  return siteProvenance(d).exposureEstimated ? `≈${value}` : value;
}

function boundaryText(d: AnalyzedDealership, locale: ExportLocale): string {
  const p = siteProvenance(d);
  if (!p.boundarySource) return "—";
  const source = sourceName(locale, p.boundarySource);
  return p.boundaryConfidence != null
    ? `${source} · ${formatters(locale).pct(p.boundaryConfidence)}`
    : source;
}

/** Open review points of a site as short words (boundary, count, analysis). */
function reviewPointsText(d: AnalyzedDealership, locale: ExportLocale): string {
  const W = workflowLabels(locale);
  const p = siteProvenance(d);
  return [
    p.ealStatus === "pending" ? W.reviewPoints.notAnalyzed : null,
    p.boundaryReview === "open" ? W.reviewPoints.boundary : null,
    p.ealStatus === "noCount" ? W.reviewPoints.noCount : null,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The underwriter's review status; an unset status reads "open". */
function reviewStatusText(d: AnalyzedDealership, locale: ExportLocale): string {
  return workflowLabels(locale).reviewStatus[d.review?.status ?? "open"];
}

/** Accumulations of two or more sites with their capacity figures. */
function accumulationRows(
  session: Session,
  /** The whole portfolio when `session` holds a selection. */
  portfolio: AnalyzedDealership[] = session.dealerships,
): Array<{
  clusterId: string;
  count: number;
  vehicles: number;
  exposure: number;
  estimatedShare: number;
  zone: number;
  limits: number;
  withLimit: number;
  share: number;
}> {
  const parameters = sessionParameters(session);
  const byId = new Map(portfolio.map((d) => [d.id, d]));
  const selected = new Set(session.dealerships.map((d) => d.id));
  const total = estimatedExposure(withoutDeclined(portfolio)).totalEur;
  return computeAccumulationClusters(
    portfolio.filter((d) => d.lat != null && d.lon != null),
    parameters.accumulationRadiusKm,
    parameters,
  )
    .filter((c) => c.count >= 2 && c.memberIds.some((id) => selected.has(id)))
    .map((c) => {
      const members = c.memberIds
        .map((id) => byId.get(id))
        .filter((d): d is AnalyzedDealership => d != null);
      const limited = members.filter((d) => d.productLimitEur != null);
      return {
        clusterId: c.clusterId,
        count: c.count,
        vehicles: c.totalVehicles,
        exposure: c.totalExposureEur,
        estimatedShare: Math.round(estimatedExposure(members).share * 100),
        zone: estimateHailZoneFromScore(c.maxHailScore),
        limits: limited.reduce((sum, d) => sum + (d.productLimitEur ?? 0), 0),
        withLimit: limited.length,
        share: total > 0 ? c.totalExposureEur / total : 0,
      };
    })
    .sort((a, b) => b.exposure - a.exposure);
}

/**
 * Portfolio PDF: summary, one row per site (with address, limit, review
 * points and the underwriter's review status), the accumulations with
 * their capacity, optionally the notes and decisions, and the methodology.
 * Every page carries the screening qualification and its page number.
 * Pure apart from jsPDF, so it is unit-tested directly.
 */
export function buildReportPdf(
  session: Session,
  locale: ExportLocale,
  options: ReportOptions = {},
): ArrayBuffer {
  const L = exportLabels(locale);
  const W = workflowLabels(locale);
  const f = formatters(locale);
  const doc = withPdfSafeText(
    new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" }),
  );
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const tableMargin = { left: margin, right: margin, top: 40, bottom: 52 };
  const method = methodLines(session, locale);
  const finalY = (fallback: number): number =>
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? fallback;

  doc.setFontSize(18);
  doc.text(L.reportTitle, margin, 46);
  doc.setFontSize(11);
  doc.setTextColor(90);
  doc.text(`${L.portfolio}: ${session.name || "—"}`, margin, 66);
  doc.text(`${L.created}: ${new Date().toLocaleString(L.intl)}`, margin, 82);
  let y = 98;
  const portfolioSites = selectionTotal(session, options);
  if (portfolioSites != null) {
    doc.text(
      W.pdf.selection(session.dealerships.length, portfolioSites),
      margin,
      y,
    );
    y += 16;
  }

  doc.setTextColor(20);
  doc.setFontSize(12);
  y += 10;
  for (const line of summaryLines(session, locale)) {
    doc.text(
      `${line.label}: ${line.value}${line.hint ? ` (${line.hint})` : ""}`,
      margin,
      y,
    );
    y += 18;
  }

  const c = L.headings;
  const clusters = clusterAssignment(session, options.portfolio);
  autoTable(doc, {
    head: [
      [
        W.headings.nameAddress,
        c.hailZone,
        c.vehicles,
        c.boundarySource,
        c.exposure,
        c.eal,
        W.headings.limit,
        c.clusterId,
        W.headings.reviewPoints,
        W.headings.reviewStatus,
      ],
    ],
    body: session.dealerships.map((d) => [
      d.address ? `${d.name}\n${d.address}` : d.name,
      zoneText(d),
      `${vehiclesText(d, locale)}\n${L.vehicleSource[siteProvenance(d).vehicleSource]}`,
      boundaryText(d, locale),
      exposureText(d, locale),
      ealWithNetText(d, locale, session),
      d.productLimitEur != null ? f.eur(d.productLimitEur) : "—",
      clusters.get(d.id) ?? "",
      reviewPointsText(d, locale),
      reviewStatusText(d, locale),
    ]),
    startY: y + 6,
    margin: tableMargin,
    styles: { fontSize: 7.5, cellPadding: 3, overflow: "linebreak" },
    headStyles: { fillColor: [30, 41, 59], textColor: 255 },
    columnStyles: {
      0: { cellWidth: 150 },
      1: { cellWidth: 38 },
      2: { cellWidth: 70 },
      4: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right" },
    },
    didParseCell: (data) => {
      // Color the hail zone column (cell index 1, body only)
      if (data.section === "body" && data.column.index === 1) {
        const zone = Number(String(data.cell.raw).replace("≈", ""));
        if (zone >= 1) data.cell.styles.fillColor = zoneRgb(zone);
        data.cell.styles.textColor = 20;
      }
    },
  });

  // Accumulations: where one hailstorm hits several sites, and how much
  // limit sits there (capacity).
  y = finalY(y) + 24;
  if (y > pageHeight - 120) {
    doc.addPage();
    y = 46;
  }
  doc.setFontSize(13);
  doc.setTextColor(20);
  doc.text(W.pdf.accumulationTitle, margin, y);
  const accumulations = accumulationRows(session, options.portfolio);
  if (accumulations.length === 0) {
    doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text(W.pdf.accumulationNone, margin, y + 18);
  } else {
    autoTable(doc, {
      head: [[...W.pdf.accumulationHead]],
      body: accumulations.map((a) => [
        a.clusterId,
        f.num(a.count),
        f.num(a.vehicles),
        `${a.estimatedShare > 0 ? "≈" : ""}${f.eur(a.exposure)}`,
        String(a.zone),
        a.withLimit > 0
          ? `${f.eur(a.limits)}${a.withLimit < a.count ? ` (${a.withLimit}/${a.count})` : ""}`
          : "—",
        f.pct(a.share),
      ]),
      startY: y + 8,
      margin: tableMargin,
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [30, 41, 59], textColor: 255 },
      columnStyles: {
        1: { halign: "right" },
        2: { halign: "right" },
        3: { halign: "right" },
        5: { halign: "right" },
        6: { halign: "right" },
      },
    });
  }

  if (options.includeNotes) {
    const noted = session.dealerships.filter(
      (d) => d.notes?.trim() || d.review,
    );
    if (noted.length > 0) {
      doc.addPage();
      doc.setFontSize(14);
      doc.setTextColor(20);
      doc.text(W.notesAppendix, margin, 46);
      autoTable(doc, {
        head: [
          [
            c.name,
            W.headings.reviewStatus,
            W.headings.reviewReason,
            W.headings.reviewEditor,
            W.headings.notes,
          ],
        ],
        body: noted.map((d) => [
          d.name,
          `${reviewStatusText(d, locale)}${d.review?.at ? `\n${d.review.at.slice(0, 10)}` : ""}`,
          d.review?.reason ?? "",
          d.review?.editor ?? "",
          d.notes ?? "",
        ]),
        startY: 58,
        margin: tableMargin,
        styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak" },
        headStyles: { fillColor: [30, 41, 59], textColor: 255 },
        columnStyles: {
          0: { cellWidth: 140 },
          1: { cellWidth: 80 },
          3: { cellWidth: 50 },
        },
      });
      doc.setFontSize(8);
      doc.setTextColor(90);
      const noteY = finalY(58) + 14;
      if (noteY < pageHeight - 60) doc.text(W.reviewStatusNote, margin, noteY);
    }
  }

  const parameterRows = options.includeNotes
    ? parameterLogRows(locale, session.parameterLog)
    : [];
  if (parameterRows.length > 0) {
    const P = parameterLogLabels(locale);
    doc.addPage();
    doc.setFontSize(14);
    doc.setTextColor(20);
    doc.text(P.title, margin, 46);
    autoTable(doc, {
      head: [[...P.headings]],
      body: parameterRows,
      startY: 58,
      margin: tableMargin,
      styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak" },
      headStyles: { fillColor: [30, 41, 59], textColor: 255 },
    });
  }

  // Methodology and limitations on their own page.
  doc.addPage();
  doc.setFontSize(14);
  doc.setTextColor(20);
  doc.text(L.methodTitle, margin, 46);
  doc.setFontSize(10);
  y = 72;
  for (const line of [
    ...method,
    ...selectionNotes(session, options, locale),
    W.reviewStatusNote,
  ]) {
    const wrapped = doc.splitTextToSize(`• ${line}`, contentWidth) as string[];
    if (y + wrapped.length * 13 > pageHeight - 60) {
      doc.addPage();
      y = 46;
    }
    doc.text(wrapped, margin, y);
    y += wrapped.length * 13 + 6;
  }

  // Footer on every page: the screening qualification and the page.
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFontSize(7.5);
    doc.setTextColor(110);
    doc.text(
      doc.splitTextToSize(method[0] ?? "", contentWidth - 80) as string[],
      margin,
      pageHeight - 30,
    );
    doc.text(
      `${W.pdf.page} ${page}/${pages}`,
      pageWidth - margin,
      pageHeight - 30,
      {
        align: "right",
      },
    );
  }
  return doc.output("arraybuffer");
}

async function writeExcel(
  session: Session,
  filePath: string,
  locale: ExportLocale,
  thresholds?: ThresholdTable,
  options: ReportOptions = {},
): Promise<void> {
  const wb = buildReportWorkbook(session, locale, thresholds, options);
  await wb.xlsx.writeFile(filePath);
}

/** The Excel report as a workbook (pure, unit-tested). */
export function buildReportWorkbook(
  session: Session,
  locale: ExportLocale,
  thresholds?: ThresholdTable,
  options: ReportOptions = {},
): ExcelJS.Workbook {
  const L = exportLabels(locale);
  const W = workflowLabels(locale);
  const c = L.headings;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Dealership Risk Mapping";
  wb.created = new Date();

  const ws = wb.addWorksheet(L.portfolio, {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  ws.columns = [
    { header: c.name, key: "name", width: 30 },
    { header: c.address, key: "address", width: 30 },
    { header: c.lat, key: "lat", width: 12 },
    { header: c.lon, key: "lon", width: 12 },
    { header: c.machineVehicles, key: "machineVehicles", width: 16 },
    { header: c.manualVehicles, key: "manualVehicles", width: 16 },
    { header: c.vehicles, key: "vehicles", width: 14 },
    { header: c.vehicleSource, key: "vehicleSource", width: 24 },
    { header: c.hailZone, key: "hailZone", width: 10 },
    { header: c.hailZoneSource, key: "hailZoneSource", width: 14 },
    { header: c.exposure, key: "exposure", width: 16 },
    { header: c.exposureEstimated, key: "exposureEstimated", width: 12 },
    { header: c.eal, key: "eal", width: 14 },
    { header: c.ealStatus, key: "ealStatus", width: 18 },
    { header: c.ealLow, key: "ealLow", width: 18 },
    { header: c.ealHigh, key: "ealHigh", width: 18 },
    { header: c.ealNet, key: "ealNet", width: 16 },
    { header: c.scenarioGross, key: "scenarioGross", width: 18 },
    { header: c.scenarioNet, key: "scenarioNet", width: 18 },
    { header: c.boundarySource, key: "boundarySource", width: 14 },
    { header: c.boundaryConfidence, key: "boundaryConfidence", width: 12 },
    { header: c.confidence, key: "confidence", width: 12 },
    { header: c.modelVersion, key: "modelVersion", width: 16 },
    { header: c.imageDate, key: "imageDate", width: 12 },
    { header: c.analysedAt, key: "analysedAt", width: 12 },
    { header: c.boundaryReview, key: "boundaryReview", width: 14 },
    { header: c.fallbackUsed, key: "fallbackUsed", width: 12 },
    { header: c.insured, key: "insured", width: 12 },
    { header: c.salesPartner, key: "salesPartner", width: 20 },
    { header: c.subPortfolio, key: "subPortfolio", width: 18 },
    { header: c.group, key: "group", width: 18 },
    { header: c.contractId, key: "contractId", width: 18 },
    { header: c.assetValue, key: "assetValue", width: 18 },
    { header: c.productLimit, key: "productLimit", width: 18 },
    { header: c.deductible, key: "deductible", width: 16 },
    { header: c.clusterId, key: "clusterId", width: 16 },
    ...siteAnswerHeadings(locale, false).map((header, i) => ({
      header,
      key: `site${i}`,
      width: i === 0 ? 16 : 14,
    })),
    { header: W.headings.reviewStatus, key: "reviewStatus", width: 18 },
    ...(options.includeNotes
      ? [
          { header: W.headings.reviewReason, key: "reviewReason", width: 40 },
          { header: W.headings.reviewEditor, key: "reviewEditor", width: 10 },
          { header: W.headings.reviewAt, key: "reviewAt", width: 12 },
          { header: W.headings.notes, key: "notes", width: 60 },
        ]
      : []),
  ];

  const clusters = clusterAssignment(session, options.portfolio);

  for (const d of session.dealerships) {
    const p = siteProvenance(d);
    const zone = dealershipHailZone(d);
    const row = ws.addRow({
      name: d.name,
      address: d.address ?? "",
      lat: d.lat,
      lon: d.lon,
      machineVehicles: d.detection?.vehicleCount ?? null,
      manualVehicles: d.detection?.manualVehicleCount ?? null,
      vehicles: d.detection ? effectiveVehicleCount(d.detection) : null,
      vehicleSource: L.vehicleSource[p.vehicleSource],
      hailZone: zone?.zone ?? null,
      hailZoneSource: sourceName(locale, zone?.source),
      exposure: d.risk?.exposureEur ?? null,
      exposureEstimated: d.risk ? (p.exposureEstimated ? L.yes : L.no) : "",
      // No vehicle count, no EAL: an empty cell, not 0 €.
      eal: p.ealStatus === "ok" ? (d.risk?.eal ?? null) : null,
      ealStatus: L.ealStatus[p.ealStatus],
      ealLow: d.risk?.ealBreakdown?.hailDetail?.stockRange?.ealLow ?? null,
      ealHigh: d.risk?.ealBreakdown?.hailDetail?.stockRange?.ealHigh ?? null,
      // Net of deductible and maximum indemnity (ealNet, scenarioNet).
      ...siteNetCells(d, sessionParameters(session)),
      boundarySource: sourceName(locale, p.boundarySource),
      boundaryConfidence: p.boundaryConfidence ?? null,
      confidence: p.confidence ?? null,
      modelVersion: p.modelVersion ?? "",
      imageDate: p.imageDate ?? "",
      analysedAt: p.analysedAt ?? "",
      boundaryReview: L.boundaryReview[p.boundaryReview],
      fallbackUsed: d.risk ? (p.fallbackUsed ? L.yes : L.no) : "",
      insured: d.insured == null ? "" : d.insured ? L.yes : L.no,
      salesPartner: d.salesPartner ?? "",
      subPortfolio: d.subPortfolio ?? "",
      group: d.group ?? "",
      contractId: d.contractId ?? "",
      assetValue: d.assetValue ?? null,
      productLimit: d.productLimitEur ?? null,
      deductible: d.deductibleEur ?? null,
      clusterId: clusters.get(d.id) ?? "",
      ...Object.fromEntries(
        siteAnswerCells(d, locale, false, thresholds).map((v, i) => [
          `site${i}`,
          v,
        ]),
      ),
      reviewStatus: reviewStatusText(d, locale),
      ...(options.includeNotes
        ? {
            reviewReason: d.review?.reason ?? "",
            reviewEditor: d.review?.editor ?? "",
            reviewAt: d.review?.at.slice(0, 10) ?? "",
            notes: d.notes ?? "",
          }
        : {}),
    });
    // Color the hail zone cell
    if (zone != null) {
      const hex = `FF${zoneRgb(zone.zone)
        .map((n) => n.toString(16).padStart(2, "0"))
        .join("")}`.toUpperCase();
      row.getCell("hailZone").fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: hex },
      };
    }
  }

  // Bold header row + AutoFilter
  ws.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E293B" },
  };
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: session.dealerships.length + 1, column: ws.columnCount },
  };

  const currencyCols = [
    "exposure",
    "eal",
    "ealLow",
    "ealHigh",
    "ealNet",
    "scenarioGross",
    "scenarioNet",
    "assetValue",
    "productLimit",
    "deductible",
  ];
  for (const key of currencyCols) {
    ws.getColumn(key).numFmt = "#,##0 €";
  }
  for (const key of ["boundaryConfidence", "confidence"]) {
    ws.getColumn(key).numFmt = "0%";
  }

  // Methodology, sources and limitations travel with the numbers.
  const notes = wb.addWorksheet(L.methodTitle.slice(0, 31));
  notes.columns = [{ header: L.methodTitle, key: "text", width: 140 }];
  notes.getRow(1).font = { bold: true };
  for (const line of summaryLines(session, locale)) {
    notes.addRow({
      text: `${line.label}: ${line.value}${line.hint ? ` (${line.hint})` : ""}`,
    });
  }
  notes.addRow({ text: "" });
  for (const line of [
    ...methodLines(session, locale),
    ...selectionNotes(session, options, locale),
    W.reviewStatusNote,
  ]) {
    const row = notes.addRow({ text: line });
    row.alignment = { wrapText: true, vertical: "top" };
  }

  if (options.includeNotes) addHistorySheet(wb, session, locale);
  return wb;
}

/** Every site's change history, oldest first, one row per entry. */
function addHistorySheet(
  wb: ExcelJS.Workbook,
  session: Session,
  locale: ExportLocale,
): void {
  const W = workflowLabels(locale);
  const ws = wb.addWorksheet(W.history.sheet, {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  ws.columns = W.history.headings.map((header, i) => ({
    header,
    key: `h${i}`,
    width: [30, 22, 30, 18, 18, 18, 10, 40][i],
  }));
  ws.getRow(1).font = { bold: true };
  for (const d of session.dealerships) {
    for (const change of d.history ?? []) {
      ws.addRow([d.name, ...historyCells(locale, change)]);
    }
  }
  // Portfolio-wide parameter changes: who, when, old → new, calibration.
  const rows = parameterLogRows(locale, session.parameterLog);
  if (rows.length > 0) {
    const P = parameterLogLabels(locale);
    const sheet = wb.addWorksheet(P.sheet, {
      views: [{ state: "frozen", ySplit: 1 }],
    });
    sheet.columns = P.headings.map((header, i) => ({
      header,
      key: `p${i}`,
      width: [22, 10, 32, 16, 16, 18, 40][i],
    }));
    sheet.getRow(1).font = { bold: true };
    for (const row of rows) sheet.addRow(row);
  }
}

/**
 * CSV report — one row per site with provenance columns. English keeps the
 * machine-readable header and `,`; German and French use their headers,
 * `;`, decimal commas and a UTF-8 BOM so Excel opens them correctly.
 */
export function toCsv(
  session: Session,
  locale: ExportLocale = "en",
  thresholds?: ThresholdTable,
  options: ReportOptions = {},
): string {
  const L = exportLabels(locale);
  const W = workflowLabels(locale);
  // English keeps machine-readable keys, as for the other columns.
  const review =
    locale === "en"
      ? {
          reviewStatus: "reviewStatus",
          reviewReason: "reviewReason",
          reviewEditor: "reviewEditor",
          reviewAt: "reviewAt",
          notes: "notes",
        }
      : W.headings;
  const c = L.columns;
  const sep = L.csvSeparator;
  const decimal = (v: number | undefined | null): string =>
    v == null ? "" : sep === ";" ? String(v).replace(".", ",") : String(v);
  const clusters = clusterAssignment(session, options.portfolio);
  const header = [
    c.name,
    c.address,
    c.lat,
    c.lon,
    c.assetValue,
    c.machineVehicles,
    c.manualVehicles,
    c.vehicles,
    c.vehicleSource,
    c.hailZone,
    c.hailZoneSource,
    c.exposure,
    c.exposureEstimated,
    c.eal,
    c.ealStatus,
    c.ealLow,
    c.ealHigh,
    c.ealNet,
    c.scenarioGross,
    c.scenarioNet,
    c.boundarySource,
    c.boundaryConfidence,
    c.confidence,
    c.modelVersion,
    c.imageDate,
    c.analysedAt,
    c.boundaryReview,
    c.fallbackUsed,
    c.insured,
    c.salesPartner,
    c.subPortfolio,
    c.group,
    c.contractId,
    c.productLimit,
    c.deductible,
    c.clusterId,
    ...siteAnswerHeadings(locale, true),
    review.reviewStatus,
    ...(options.includeNotes
      ? [
          review.reviewReason,
          review.reviewEditor,
          review.reviewAt,
          review.notes,
        ]
      : []),
  ];
  const cell = (v: string): string => csv(v, sep);
  const lines = [header.map(cell).join(sep)];
  for (const d of session.dealerships) {
    const p = siteProvenance(d);
    const zone = dealershipHailZone(d);
    const net = siteNetCells(d, sessionParameters(session));
    lines.push(
      [
        cell(d.name),
        cell(d.address ?? ""),
        decimal(d.lat),
        decimal(d.lon),
        decimal(d.assetValue),
        d.detection?.vehicleCount ?? "",
        d.detection?.manualVehicleCount ?? "",
        d.detection ? effectiveVehicleCount(d.detection) : "",
        locale === "en"
          ? p.vehicleSource
          : cell(L.vehicleSource[p.vehicleSource]),
        zone?.zone ?? "",
        locale === "en"
          ? (zone?.source ?? "")
          : cell(sourceName(locale, zone?.source)),
        decimal(d.risk?.exposureEur),
        d.risk ? (p.exposureEstimated ? L.yes : L.no) : "",
        // No vehicle count, no EAL: empty, with the reason in ealStatus.
        p.ealStatus === "ok" ? decimal(d.risk?.eal) : "",
        locale === "en" ? p.ealStatus : cell(L.ealStatus[p.ealStatus]),
        decimal(d.risk?.ealBreakdown?.hailDetail?.stockRange?.ealLow),
        decimal(d.risk?.ealBreakdown?.hailDetail?.stockRange?.ealHigh),
        // Net of deductible and maximum indemnity, as in the Excel export.
        decimal(net.ealNet),
        decimal(net.scenarioGross),
        decimal(net.scenarioNet),
        locale === "en"
          ? (p.boundarySource ?? "")
          : cell(sourceName(locale, p.boundarySource)),
        decimal(p.boundaryConfidence),
        decimal(p.confidence),
        cell(p.modelVersion ?? ""),
        p.imageDate ?? "",
        p.analysedAt ?? "",
        locale === "en"
          ? p.boundaryReview === "none"
            ? ""
            : p.boundaryReview
          : cell(L.boundaryReview[p.boundaryReview]),
        d.risk ? (p.fallbackUsed ? L.yes : L.no) : "",
        d.insured == null ? "" : d.insured ? L.yes : L.no,
        cell(d.salesPartner ?? ""),
        cell(d.subPortfolio ?? ""),
        cell(d.group ?? ""),
        cell(d.contractId ?? ""),
        decimal(d.productLimitEur),
        decimal(d.deductibleEur),
        clusters.get(d.id) ?? "",
        ...siteAnswerCells(d, locale, true, thresholds).map(cell),
        locale === "en"
          ? (d.review?.status ?? "open")
          : cell(reviewStatusText(d, locale)),
        ...(options.includeNotes
          ? [
              cell(d.review?.reason ?? ""),
              cell(d.review?.editor ?? ""),
              d.review?.at.slice(0, 10) ?? "",
              cell(d.notes ?? ""),
            ]
          : []),
      ].join(sep),
    );
  }
  const body = lines.join("\n");
  return sep === ";" ? `\uFEFF${body}` : body;
}

function csv(s: string, sep = ","): string {
  // A cell starting like a formula is run by Excel/LibreOffice on opening
  // (CSV injection); the leading apostrophe keeps it text.
  const text = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  const special = sep === ";" ? /[";\n\r]/ : /[",\n\r]/;
  return special.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// --- Portfolio comparison (Excel) ---------------------------------------------

/**
 * The comparison of the active portfolio with a baseline (last year's
 * state, a snapshot) as a workbook: one row per site with every figure
 * before and after, and the portfolio totals. Computed in the main process
 * from both sessions with the same pure diff the dialog shows.
 */
export function buildComparisonWorkbook(
  diff: PortfolioDiff,
  names: { current: string; baseline: string },
  locale: ExportLocale,
  /** The screening qualification printed under the totals. */
  qualification = "",
): ExcelJS.Workbook {
  const W = workflowLabels(locale);
  const C = W.comparison;
  const L = exportLabels(locale);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Dealership Risk Mapping";
  wb.created = new Date();

  const pairs = [
    ["vehicles", C.figures.vehicles],
    ["exposure", C.figures.exposure],
    ["eal", C.figures.eal],
    ["hailZone", C.figures.hailZone],
    ["assetValue", C.figures.assetValue],
    ["limit", C.figures.limit],
    ["deductible", C.figures.deductible],
    ["accumulation", C.figures.accumulation],
  ] as const;
  const ws = wb.addWorksheet(C.sheet, {
    views: [{ state: "frozen", ySplit: 1, xSplit: 1 }],
  });
  ws.columns = [
    { header: L.headings.name, key: "name", width: 30 },
    { header: L.headings.address, key: "address", width: 30 },
    { header: C.status, key: "status", width: 12 },
    ...pairs.flatMap(([key, label]) => [
      { header: `${label} ${C.before}`, key: `${key}From`, width: 16 },
      { header: `${label} ${C.after}`, key: `${key}To`, width: 16 },
      ...(key === "hailZone" || key === "accumulation"
        ? []
        : [{ header: `${label} ${C.delta}`, key: `${key}Delta`, width: 14 }]),
    ]),
  ];
  for (const row of diff.rows) {
    const cells: Record<string, string | number | null> = {
      name: row.name,
      address: row.address ?? "",
      status: C.statuses[row.status],
    };
    for (const [key] of pairs) {
      const value = row[key];
      cells[`${key}From`] = value.from;
      cells[`${key}To`] = value.to;
      if ("delta" in value) cells[`${key}Delta`] = value.delta;
    }
    ws.addRow(cells);
  }
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E293B" },
  };
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: diff.rows.length + 1, column: ws.columnCount },
  };
  for (const key of [
    "exposure",
    "eal",
    "assetValue",
    "limit",
    "deductible",
    "accumulation",
  ]) {
    for (const part of ["From", "To", "Delta"]) {
      if (ws.columns.some((col) => col.key === `${key}${part}`))
        ws.getColumn(`${key}${part}`).numFmt = "#,##0 €";
    }
  }

  const totals = wb.addWorksheet(C.totalsSheet);
  totals.columns = [
    { header: "", key: "label", width: 40 },
    { header: `${C.baseline}: ${names.baseline}`, key: "before", width: 24 },
    { header: `${C.current}: ${names.current}`, key: "after", width: 24 },
    { header: C.delta, key: "delta", width: 18 },
  ];
  totals.getRow(1).font = { bold: true };
  const figures = [
    ["sites", C.figures.sites, false],
    ["vehicles", C.figures.vehicles, false],
    ["exposure", C.figures.exposure, true],
    ["eal", C.figures.eal, true],
    ["assetValue", C.figures.assetValue, true],
    ["limit", C.figures.limit, true],
    ["accumulations", C.figures.accumulations, false],
    ["largestAccumulation", C.figures.largestAccumulation, true],
  ] as const;
  for (const [key, label, money] of figures) {
    const before = diff.before[key];
    const after = diff.after[key];
    const row = totals.addRow({
      label,
      before,
      after,
      delta: before != null && after != null ? after - before : null,
    });
    if (money) for (const col of [2, 3, 4]) row.getCell(col).numFmt = "#,##0 €";
  }
  totals.addRow({});
  totals.addRow({
    label: L.headings.name,
    before: `${C.statuses.added}: ${diff.totals.added}`,
    after: `${C.statuses.removed}: ${diff.totals.removed}`,
    delta: `${C.statuses.changed}: ${diff.totals.changed}`,
  });
  if (qualification) {
    totals.addRow({});
    totals.addRow({ label: qualification }).alignment = { wrapText: true };
  }
  return wb;
}

/** Saves the comparison workbook; null when the dialog was cancelled. */
export async function exportComparison(
  current: Session,
  baseline: Session,
  locale: ExportLocale = "en",
): Promise<string | null> {
  const W = workflowLabels(locale);
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: W.comparison.dialog,
    defaultPath: `${safeFileName(`${current.name || "portfolio"} – ${baseline.name || "baseline"}`)}.xlsx`,
    filters: [{ name: "Excel", extensions: ["xlsx"] }],
  });
  if (canceled || !filePath) return null;
  const diff = diffPortfolios(current.dealerships, baseline.dealerships, {
    currentParameters: sessionParameters(current),
    baselineParameters: sessionParameters(baseline),
  });
  await buildComparisonWorkbook(
    diff,
    { current: current.name, baseline: baseline.name },
    locale,
    methodLines(current, locale)[0],
  ).xlsx.writeFile(filePath);
  return filePath;
}

// --- Read-only HTML bundle (sharing without the app) -------------------------------

/**
 * The shared file is opened in a browser outside the app: no script, no
 * request anywhere, only the inline styles and the embedded snapshot. Even
 * text that slipped past escaping could then neither run nor phone home.
 */
export const READONLY_VIEW_CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

/** HTML escaping for text content. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Hail zone color (hex) — analogous to zoneRgb. */
function zoneHex(zone: number): string {
  const [r, g, b] = zoneRgb(zone);
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Generates a standalone, read-only HTML snapshot of the portfolio
 * (KPI summary, accumulation cluster table, location table, methodology)
 * including an embedded screenshot of the current view as a data URI. No
 * app, no backend, no external dependencies — a shareable file.
 */
export async function exportReadonlyView(
  session: Session,
  locale: ExportLocale = "en",
  /** The whole portfolio when `session` holds a selection. */
  portfolio?: AnalyzedDealership[],
): Promise<string | null> {
  const L = exportLabels(locale);
  const win = BrowserWindow.getAllWindows()[0];

  // Best-effort screenshot of the current view as an embedded image.
  let snapshotDataUri = "";
  if (win) {
    try {
      const image = await win.webContents.capturePage();
      snapshotDataUri = image.toDataURL();
    } catch {
      // Continue without an image.
    }
  }

  const { canceled, filePath } = await dialog.showSaveDialog(win ?? undefined, {
    title: L.dialog.view,
    defaultPath: `${safeFileName(session.name || "portfolio")}-view.html`,
    filters: [{ name: L.dialog.htmlFilter, extensions: ["html"] }],
  });
  if (canceled || !filePath) return null;

  await writeFile(
    filePath,
    buildReadonlyHtml(session, snapshotDataUri, locale, portfolio),
    "utf-8",
  );
  return filePath;
}

export function buildReadonlyHtml(
  session: Session,
  snapshotDataUri: string,
  locale: ExportLocale = "en",
  /**
   * The whole portfolio when `session` holds a selection: accumulations are
   * computed over it and listed where they include a selected site.
   */
  portfolio?: AnalyzedDealership[],
): string {
  const L = exportLabels(locale);
  const c = L.headings;
  const f = formatters(locale);
  const parameters = sessionParameters(session);
  const all = portfolio ?? session.dealerships;
  const clusterMap = clusterAssignment(session, all);
  const withCoords = all.filter((d) => d.lat != null && d.lon != null);
  const selected = new Set(session.dealerships.map((d) => d.id));
  const clusters = computeAccumulationClusters(
    withCoords,
    parameters.accumulationRadiusKm,
    parameters,
  ).filter((cl) => cl.count > 1 && cl.memberIds.some((id) => selected.has(id)));
  const byId = new Map(all.map((d) => [d.id, d]));

  const kpis = [
    ...summaryLines(session, locale),
    { label: L.clusters, value: f.num(clusters.length), hint: undefined },
  ];

  const kpiCards = kpis
    .map(
      (k) =>
        `<div class="kpi"><div class="kpi-label">${esc(k.label)}</div><div class="kpi-value">${esc(k.value)}</div>${k.hint ? `<div class="kpi-hint">${esc(k.hint)}</div>` : ""}</div>`,
    )
    .join("");

  const clusterRows = clusters
    .map((cl) => {
      const zone = estimateHailZoneFromScore(cl.maxHailScore);
      const members = cl.memberIds
        .map((id) => byId.get(id))
        .filter((d): d is AnalyzedDealership => d != null);
      const share = Math.round(estimatedExposure(members).share * 100);
      return `<tr>
      <td class="mono">${esc(cl.clusterId)}</td>
      <td class="num">${cl.count}</td>
      <td class="num">${f.num(cl.totalVehicles)}</td>
      <td class="num">${share > 0 ? "≈" : ""}${f.eur(cl.totalExposureEur)}${share > 0 ? `<br><small>${esc(L.estimatedShare(share))}</small>` : ""}</td>
      <td><span class="badge" style="background:${zoneHex(zone)}">${zone}</span></td>
      <td class="num">${f.eur(cl.natCatKpiEur)}</td>
      <td>${esc(cl.dominantSalesPartner ?? "–")}</td>
    </tr>`;
    })
    .join("");

  const dealerRows = session.dealerships
    .map((d) => {
      const zone = dealershipHailZone(d)?.zone;
      const p = siteProvenance(d);
      return `<tr>
      <td>${esc(d.name)}</td>
      <td>${esc(d.address ?? "")}</td>
      <td class="num">${esc(vehiclesText(d, locale))}</td>
      <td>${esc(L.vehicleSource[p.vehicleSource])}</td>
      <td>${zone != null ? `<span class="badge" style="background:${zoneHex(zone)}">${esc(zoneText(d))}</span>` : "–"}</td>
      <td class="num">${esc(exposureText(d, locale))}</td>
      <td class="num">${esc(ealText(d, locale))}</td>
      <td>${esc(boundaryText(d, locale))}</td>
      <td>${esc(p.modelVersion ?? "–")}</td>
      <td>${d.insured == null ? "–" : d.insured ? L.yes : L.no}</td>
      <td>${esc(d.salesPartner ?? "")}</td>
      <td class="mono">${esc(clusterMap.get(d.id) ?? "")}</td>
    </tr>`;
    })
    .join("");

  const clusterSection = clusters.length
    ? `<h2>${esc(L.clusters)} (${clusters.length})</h2>
    <table>
      <thead><tr><th>${esc(c.clusterId)}</th><th class="num">${esc(L.locations)}</th><th class="num">${esc(c.vehicles)}</th><th class="num">${esc(c.exposure)}</th><th>${esc(c.hailZone)}</th><th class="num">${esc(L.clusterScenario(f.pct(parameters.scenarioDamageMedium)))}</th><th>${esc(c.salesPartner)}</th></tr></thead>
      <tbody>${clusterRows}</tbody>
    </table>`
    : "";

  const snapshotSection = snapshotDataUri
    ? `<h2>${esc(L.snapshot)}</h2><img class="snapshot" src="${snapshotDataUri}" alt="${esc(L.snapshot)}" />`
    : "";

  const methodSection = `<h2>${esc(L.methodTitle)}</h2>
    <ul class="method">${[
      ...methodLines(session, locale),
      ...selectionNotes(session, { portfolio }, locale),
    ]
      .map((line) => `<li>${esc(line)}</li>`)
      .join("")}</ul>`;

  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${READONLY_VIEW_CSP}" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(session.name || L.portfolio)} — ${esc(L.viewTitle)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #f8fafc; }
  .wrap { max-width: 1100px; margin: 0 auto; padding: 32px 24px 64px; }
  header { border-bottom: 1px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 24px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .meta { color: #64748b; font-size: 13px; }
  h2 { font-size: 16px; margin: 32px 0 12px; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
  .kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; }
  .kpi-label { font-size: 12px; color: #64748b; }
  .kpi-value { font-size: 20px; font-weight: 600; margin-top: 2px; }
  .kpi-hint { font-size: 12px; color: #64748b; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; font-size: 13px; }
  th, td { padding: 8px 10px; text-align: left; border-bottom: 1px solid #f1f5f9; }
  th { background: #1e293b; color: #fff; font-weight: 600; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .badge { display: inline-block; min-width: 28px; text-align: center; color: #0f172a; border-radius: 6px; padding: 1px 6px; font-weight: 600; font-size: 12px; }
  .snapshot { max-width: 100%; border: 1px solid #e2e8f0; border-radius: 10px; margin-top: 8px; }
  .method { font-size: 13px; line-height: 1.5; color: #334155; }
  footer { margin-top: 40px; color: #94a3b8; font-size: 12px; }
</style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>${esc(session.name || L.portfolio)}</h1>
      <div class="meta">${esc(L.viewTitle)} · ${esc(L.created)} ${esc(new Date().toLocaleString(L.intl))}</div>
      <div class="meta">${esc(L.method(methodFacts(session, parameters, locale))[0])}</div>
    </header>

    <h2>${esc(L.reportTitle)}</h2>
    <div class="kpis">${kpiCards}</div>

    ${clusterSection}

    <h2>${esc(L.locations)} (${session.dealerships.length})</h2>
    <table>
      <thead><tr><th>${esc(c.name)}</th><th>${esc(c.address)}</th><th class="num">${esc(c.vehicles)}</th><th>${esc(c.vehicleSource)}</th><th>${esc(c.hailZone)}</th><th class="num">${esc(c.exposure)}</th><th class="num">${esc(c.eal)}</th><th>${esc(c.boundarySource)}</th><th>${esc(c.modelVersion)}</th><th>${esc(c.insured)}</th><th>${esc(c.salesPartner)}</th><th>${esc(c.clusterId)}</th></tr></thead>
      <tbody>${dealerRows}</tbody>
    </table>

    ${methodSection}

    ${snapshotSection}

    <footer>${esc(L.footer)}</footer>
  </div>
</body>
</html>`;
}

/**
 * Takes a screenshot of the renderer window (optionally cropped to `rect`)
 * and saves it as a PNG file or copies it to the clipboard.
 */
export async function captureMap(
  rect: { x: number; y: number; width: number; height: number } | undefined,
  mode: "save" | "clipboard",
  locale: ExportLocale = "en",
): Promise<{ path: string | null; ok: boolean }> {
  const L = exportLabels(locale);
  const win = BrowserWindow.getAllWindows()[0];
  if (!win) return { path: null, ok: false };

  const image = await win.webContents.capturePage(
    rect
      ? {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        }
      : undefined,
  );

  if (mode === "clipboard") {
    await clipboard.write([
      new ClipboardItem({
        "image/png": new Blob([new Uint8Array(image.toPNG())], {
          type: "image/png",
        }),
      }),
    ]);
    return { path: null, ok: true };
  }

  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: L.dialog.screenshot,
    defaultPath: `map-${new Date().toISOString().slice(0, 10)}.png`,
    filters: [{ name: L.dialog.pngFilter, extensions: ["png"] }],
  });
  if (canceled || !filePath) return { path: null, ok: false };
  await writeFile(filePath, image.toPNG());
  return { path: filePath, ok: true };
}
