import { dialog } from "electron";
import { chmod, writeFile } from "fs/promises";
import ExcelJS from "exceljs";
import type { AsIfHistory } from "@shared/as-if-history";
import {
  HAIL_EVENT_GONE,
  asIfSitesOf,
  buildEventExport,
  isShifted,
  type EventExport,
  type GeneratedStorm,
} from "@shared/event-export";
import {
  classDamageFromParameters,
  summarizeEvent,
  type EventShift,
  type HailEventDetail,
} from "@shared/hail-events";
import { simulationEvidence } from "@shared/hail-sim";
import { sessionParameters } from "@shared/parameters";
import { effectiveVehicleCount } from "@shared/risk-math";
import type { Session } from "@shared/types";
import { extractPostalCode } from "../analysis/analyze.service";
import { asIfHistory } from "../hail/hail-history/as-if-history.service";
import { hailEventDetail } from "../hail/hail-history/hail-events.service";
import { eventExportLabels } from "./event-export-labels";
import {
  exportLabels,
  siteProvenance,
  type ExportLocale,
} from "./export-content";
import { csv } from "./export.service";
import { safeFileName } from "./location-report.service";

/**
 * Hail event results as Excel or CSV: the locations an event reached, and
 * the days of the as-if history. The window names the portfolio and the
 * event; every row is computed here from the stored portfolio. Both formats
 * open with what the event is (real, imported, simulated, moved), and every
 * row repeats it. Methodology: docs/risk-model.md, "Exporting an event".
 */

export type EventExportFormat = "csv" | "excel";

type Cell = string | number | null;

interface Column {
  header: string;
  width: number;
  format?: "eur" | "percent" | "distance";
}

interface Sheet {
  name: string;
  columns: Column[];
  rows: Cell[][];
  /** Same length as `columns`. */
  totals?: Cell[];
}

/** One file, before it becomes a workbook or a CSV text. */
export interface EventDocument {
  /** The qualification shown above everything, and whether to print it red. */
  status: { label: string; value: string; warn: boolean };
  /** Label and value lines above the table. */
  facts: Array<[string, Cell]>;
  table: Sheet;
  /** Further tables; Excel only. */
  extra: Sheet[];
  notesTitle: string;
  notesSheet: string;
  notes: string[];
}

export interface EventExportOptions {
  shift: EventShift;
  radiusKm: number;
  includeNewBusiness: boolean;
}

/** YYYY-MM-DD HH:MM in a time zone: sortable, and one form everywhere. */
export function localStamp(ms: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const part = (type: string): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}

/** The zone the map's replay shows its times in. */
function machineTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** The stored event, or the storm that exists only in the window. */
export function exportedEvent(
  event: { id: string } | GeneratedStorm,
): HailEventDetail {
  if ("id" in event) {
    const detail = hailEventDetail(event.id);
    if (!detail) throw new Error(HAIL_EVENT_GONE);
    return detail;
  }
  const cells = [...event.cells].sort((a, b) => a.t - b.t || a.track - b.track);
  return {
    summary: summarizeEvent("generated", event.source, event.name, true, cells),
    cells,
    evidence: simulationEvidence(event.source, event.searched),
  };
}

/** The hit list as a document (pure, unit-tested). */
export function eventDocument(
  event: HailEventDetail,
  session: Session,
  options: EventExportOptions,
  locale: ExportLocale,
  context: { timeZone: string; now: Date; searched?: number },
): { document: EventDocument; result: EventExport } {
  const L = exportLabels(locale);
  const E = eventExportLabels(locale);
  const h = L.headings;
  const num = (n: number, digits = 0): string =>
    new Intl.NumberFormat(L.intl, { maximumFractionDigits: digits }).format(n);
  const pct = (n: number): string =>
    new Intl.NumberFormat(L.intl, {
      style: "percent",
      maximumFractionDigits: 1,
    }).format(n);
  const { summary, evidence } = event;
  const parameters = sessionParameters(session);
  const result = buildEventExport(
    event,
    session.dealerships,
    parameters,
    options,
  );
  const stamp = (ms: number): string => localStamp(ms, context.timeZone);
  const from = stamp(summary.start);
  const to = stamp(summary.end);
  const damage = classDamageFromParameters(parameters);
  const { eastKm, northKm } = options.shift;
  const shift = [
    northKm === 0
      ? null
      : E.shiftPart[northKm > 0 ? "north" : "south"](num(Math.abs(northKm), 1)),
    eastKm === 0
      ? null
      : E.shiftPart[eastKm > 0 ? "east" : "west"](num(Math.abs(eastKm), 1)),
  ].filter((part) => part != null);
  const modelVersions = [
    ...new Set(result.rows.flatMap((r) => r.site.risk?.modelVersion ?? [])),
  ];

  const facts: EventDocument["facts"] = [
    [
      E.event,
      summary.name ||
        `${E.sheet} ${summary.timed ? from.slice(0, 10) : ""}`.trim(),
    ],
    [E.date, summary.timed ? `${from} – ${to}` : E.untimed],
    [E.timeZone, context.timeZone],
    [E.source, E.sourceNames[summary.source]],
    [E.method, E.methodText[summary.source]],
    ...(evidence.dataVersion
      ? [[E.dataVersion, evidence.dataVersion] as [string, Cell]]
      : []),
    ...(evidence.confidence != null
      ? [[E.confidence, pct(evidence.confidence)] as [string, Cell]]
      : []),
    [E.strongest, E.classes[summary.maxClass]],
    [E.radius, options.radiusKm],
    [E.shift, shift.length > 0 ? shift.join(", ") : E.shiftNone],
    [E.scope, options.includeNewBusiness ? E.scopeAll : E.scopeExisting],
    [
      E.sitesReached,
      E.sitesReachedValue(num(result.totals.sites), num(result.sitesChecked)),
    ],
    ...(result.newBusinessLeftOut > 0
      ? [[E.leftOut, result.newBusinessLeftOut] as [string, Cell]]
      : []),
    [
      E.damageRates,
      (["large", "hail", "mixed"] as const)
        .map((c) => `${E.classes[c]} ${pct(damage[c])}`)
        .join(", "),
    ],
    [E.portfolio, session.name],
    ...(modelVersions.length > 0
      ? [[E.model, modelVersions.join(", ")] as [string, Cell]]
      : []),
    [E.created, stamp(context.now.getTime())],
  ];

  const c = E.columns;
  const columns: Column[] = [
    { header: c.rank, width: 7 },
    { header: c.eventStatus, width: 26 },
    { header: h.name, width: 30 },
    { header: h.address, width: 36 },
    { header: c.postcode, width: 12 },
    { header: h.contractId, width: 20 },
    { header: h.salesPartner, width: 20 },
    { header: c.business, width: 16 },
    { header: c.hailClass, width: 20 },
    { header: c.distance, width: 14, format: "distance" },
    { header: c.localTime, width: 18 },
    { header: h.vehicles, width: 12 },
    { header: h.vehicleSource, width: 24 },
    // The broker's own count: shown, not used in the exposure.
    { header: h.declaredVehicles, width: 12 },
    { header: h.imageDate, width: 12 },
    { header: h.assetValue, width: 18, format: "eur" },
    { header: h.exposure, width: 18, format: "eur" },
    { header: h.exposureEstimated, width: 12 },
    { header: c.damageRate, width: 12, format: "percent" },
    { header: c.gross, width: 20, format: "eur" },
    { header: h.deductible, width: 16, format: "eur" },
    { header: c.deductibleText, width: 26 },
    { header: h.productLimit, width: 18, format: "eur" },
    { header: c.net, width: 20, format: "eur" },
    { header: c.remarks, width: 50 },
  ];
  const rows = result.rows.map((row): Cell[] => {
    const d = row.site;
    const p = siteProvenance(d);
    return [
      row.rank,
      E.realityShort[result.reality],
      d.name,
      d.address ?? "",
      extractPostalCode(d.address, d.lat, d.lon) ?? "",
      d.contractId ?? "",
      d.salesPartner ?? "",
      row.existingBusiness ? E.existing : E.newBusiness,
      E.classes[row.hailClass],
      row.distanceKm,
      row.firstAt == null ? "" : stamp(row.firstAt),
      d.detection ? effectiveVehicleCount(d.detection) : null,
      L.vehicleSource[p.vehicleSource],
      d.declaredVehicles ?? null,
      p.imageDate ?? "",
      d.assetValue ?? null,
      row.exposureEur,
      d.risk ? (p.exposureEstimated ? L.yes : L.no) : "",
      row.damageRate,
      row.grossLossEur,
      d.deductibleEur ?? null,
      d.deductibleText ?? "",
      d.productLimitEur ?? null,
      row.netLossEur,
      row.remarks.map((r) => E.remarks[r]).join("; "),
    ];
  });
  const total = (header: string): Cell => {
    if (header === c.rank) return E.total;
    if (header === c.eventStatus) return E.realityShort[result.reality];
    if (header === h.name)
      return E.sitesReachedValue(
        num(result.totals.sites),
        num(result.sitesChecked),
      );
    if (header === h.exposure) return result.totals.exposureEur;
    if (header === c.gross) return result.totals.grossLossEur;
    if (header === c.net) return result.totals.netLossEur;
    if (header === c.remarks && result.deductibleTextRows > 0)
      return E.remarks.deductibleText;
    return null;
  };

  const document: EventDocument = {
    status: {
      label: E.status,
      value: E.reality[result.reality],
      warn: result.reality !== "real",
    },
    facts,
    table: {
      name: E.sheet,
      columns,
      rows,
      totals: columns.map((column) => total(column.header)),
    },
    extra: [],
    notesTitle: E.notesTitle,
    notesSheet: E.notesSheet,
    notes: [
      ...(isShifted(options.shift) ? [E.movedNote] : []),
      ...E.notes,
      ...(result.deductibleTextRows > 0
        ? [E.deductibleTextNote(num(result.deductibleTextRows))]
        : []),
      ...E.sourceNotes[summary.source],
      ...(context.searched ? [E.searchedNote(num(context.searched))] : []),
    ],
  };
  return { document, result };
}

/** The as-if history of the dashboard tile as a document (pure). */
export function asIfDocument(
  history: AsIfHistory,
  session: Session,
  locale: ExportLocale,
  context: { timeZone: string; now: Date },
): EventDocument {
  const L = exportLabels(locale);
  const E = eventExportLabels(locale);
  const A = E.asIf;
  const num = (n: number, digits = 0): string =>
    new Intl.NumberFormat(L.intl, { maximumFractionDigits: digits }).format(n);
  const eur = (n: number): string =>
    new Intl.NumberFormat(L.intl, {
      style: "currency",
      currency: "EUR",
      maximumFractionDigits: 0,
    }).format(n);
  const pct = (n: number): string =>
    new Intl.NumberFormat(L.intl, {
      style: "percent",
      maximumFractionDigits: 1,
    }).format(n);
  const damage = classDamageFromParameters(sessionParameters(session));
  const names = new Map(session.dealerships.map((d) => [d.id, d.name]));
  // As in the tile: the largest loss first, then the newest day.
  const days = [...history.days].sort(
    (a, b) => b.lossEur - a.lossEur || b.day.localeCompare(a.day),
  );
  return {
    status: { label: A.status, value: A.statusValue, warn: true },
    facts: [
      [E.portfolio, session.name],
      [
        A.checked,
        A.checkedValue(num(history.totals.days), num(history.totals.hitDays)),
      ],
      [
        A.appliedTo,
        A.appliedToValue(
          num(history.totals.sites),
          eur(history.totals.exposureEur),
        ),
      ],
      [E.radius, history.radiusKm],
      [
        E.damageRates,
        (["large", "hail", "mixed"] as const)
          .map((c) => `${E.classes[c]} ${pct(damage[c])}`)
          .join(", "),
      ],
      ...(history.evidence.confidence != null
        ? [[E.confidence, pct(history.evidence.confidence)] as [string, Cell]]
        : []),
      [E.created, localStamp(context.now.getTime(), context.timeZone)],
      [E.timeZone, context.timeZone],
    ],
    table: {
      name: A.sheet,
      columns: [
        { header: A.day, width: 18 },
        { header: E.source, width: 50 },
        { header: E.strongest, width: 24 },
        { header: A.sitesHit, width: 20 },
        { header: A.exposure, width: 24, format: "eur" },
        { header: A.loss, width: 28, format: "eur" },
        { header: A.largest, width: 70 },
      ],
      rows: days.map((day) => [
        day.day,
        day.sources.map((source) => E.sourceNames[source]).join("; "),
        day.maxClass ? E.classes[day.maxClass] : "",
        day.hitCount,
        day.exposureEur,
        day.lossEur,
        day.hits.map((hit) => names.get(hit.id) ?? hit.id).join("; "),
      ]),
      totals: [
        E.total,
        A.checkedValue(num(history.totals.days), num(history.totals.hitDays)),
        null,
        null,
        null,
        history.totals.lossEur,
        null,
      ],
    },
    extra: [
      {
        name: A.yearsSheet,
        columns: [
          { header: A.year, width: 10 },
          { header: A.daysChecked, width: 16 },
          { header: A.hitDays, width: 18 },
          { header: A.loss, width: 30, format: "eur" },
        ],
        rows: history.years.map((year) => [
          year.year,
          year.days,
          year.hitDays,
          year.lossEur,
        ]),
      },
    ],
    notesTitle: E.notesTitle,
    notesSheet: E.notesSheet,
    notes: A.notes,
  };
}

// --- Writers ----------------------------------------------------------------

/** The document as CSV: qualification and facts, the table, the notes. */
export function documentCsv(
  document: EventDocument,
  locale: ExportLocale,
): string {
  const sep = exportLabels(locale).csvSeparator;
  // Numbers as in the other CSV exports: a decimal comma with semicolons.
  const cell = (value: Cell): string =>
    value == null
      ? ""
      : typeof value === "number"
        ? sep === ";"
          ? String(value).replace(".", ",")
          : String(value)
        : csv(value, sep);
  const line = (cells: readonly Cell[]): string => cells.map(cell).join(sep);
  const { table } = document;
  const body = [
    line([document.status.label, document.status.value]),
    ...document.facts.map((fact) => line(fact)),
    "",
    line(table.columns.map((column) => column.header)),
    ...table.rows.map(line),
    ...(table.totals ? [line(table.totals)] : []),
    "",
    line([document.notesTitle]),
    ...document.notes.map((note) => line([note])),
  ].join("\n");
  return sep === ";" ? `\uFEFF${body}` : body;
}

const NUMBER_FORMATS = {
  eur: "#,##0 €",
  percent: "0.0%",
  distance: "0.00",
} as const;

/** Writes a table below what the sheet already holds. */
function addTable(ws: ExcelJS.Worksheet, sheet: Sheet): void {
  const header = ws.addRow(sheet.columns.map((column) => column.header));
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1E293B" },
    };
    cell.alignment = { wrapText: true, vertical: "top" };
  });
  const body = [...sheet.rows, ...(sheet.totals ? [sheet.totals] : [])];
  for (const cells of body) {
    const row = ws.addRow(cells);
    sheet.columns.forEach((column, i) => {
      if (column.format)
        row.getCell(i + 1).numFmt = NUMBER_FORMATS[column.format];
    });
    if (cells === sheet.totals) row.font = { bold: true };
  }
  sheet.columns.forEach((column, i) => {
    ws.getColumn(i + 1).width = column.width;
  });
  if (sheet.rows.length > 0)
    ws.autoFilter = {
      from: { row: header.number, column: 1 },
      to: {
        row: header.number + sheet.rows.length,
        column: sheet.columns.length,
      },
    };
}

export function documentWorkbook(document: EventDocument): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Dealership Risk Mapping";
  wb.created = new Date();
  // The qualification stands on the sheet with the figures, not only on the
  // notes sheet: the sheet is what gets copied and printed.
  const ws = wb.addWorksheet(document.table.name.slice(0, 31));
  // Text starts in column B and runs over the empty cells to its right;
  // column A holds the rank, so labels sit in B and values in C.
  const indent = document.table.columns[0].width < 12 ? 1 : 0;
  const lead = (label: string, value: Cell): ExcelJS.Row =>
    ws.addRow([...Array<null>(indent).fill(null), label, value]);
  const status = lead(document.status.label, document.status.value);
  status.font = {
    bold: true,
    ...(document.status.warn ? { color: { argb: "FFB91C1C" } } : {}),
  };
  for (const [label, value] of document.facts) {
    const row = lead(label, value);
    row.getCell(indent + 1).font = { bold: true };
    row.getCell(indent + 2).alignment = { horizontal: "left" };
  }
  ws.addRow([]);
  addTable(ws, document.table);
  for (const sheet of document.extra)
    addTable(wb.addWorksheet(sheet.name.slice(0, 31)), sheet);
  const notes = wb.addWorksheet(document.notesSheet.slice(0, 31));
  notes.columns = [{ header: document.notesTitle, key: "text", width: 140 }];
  notes.getRow(1).font = { bold: true };
  for (const text of [
    `${document.status.label}: ${document.status.value}`,
    ...document.notes,
  ])
    notes.addRow({ text }).alignment = { wrapText: true, vertical: "top" };
  return wb;
}

async function saveDocument(
  document: EventDocument,
  format: EventExportFormat,
  locale: ExportLocale,
  title: string,
  fileName: string,
): Promise<string | null> {
  const ext = format === "csv" ? "csv" : "xlsx";
  const { canceled, filePath } = await dialog.showSaveDialog({
    title,
    defaultPath: `${safeFileName(fileName)}.${ext}`,
    filters: [{ name: format === "csv" ? "CSV" : "Excel", extensions: [ext] }],
  });
  if (canceled || !filePath) return null;
  const content =
    format === "csv"
      ? documentCsv(document, locale)
      : Buffer.from(await documentWorkbook(document).xlsx.writeBuffer());
  // Readable by this account only: the file holds contract data. `mode`
  // applies to a new file; chmod covers an overwritten one.
  await writeFile(filePath, content, { mode: 0o600 });
  if (process.platform !== "win32") await chmod(filePath, 0o600);
  return filePath;
}

/** Saves the hit list of an event; null when the dialog was cancelled. */
export async function exportHailEvent(
  session: Session,
  event: { id: string } | GeneratedStorm,
  options: EventExportOptions,
  format: EventExportFormat,
  locale: ExportLocale = "en",
): Promise<string | null> {
  const E = eventExportLabels(locale);
  const detail = exportedEvent(event);
  const timeZone = machineTimeZone();
  const { document, result } = eventDocument(detail, session, options, locale, {
    timeZone,
    now: new Date(),
    searched: "id" in event ? undefined : event.searched,
  });
  const { summary } = detail;
  const day = summary.timed
    ? localStamp(summary.start, timeZone).slice(0, 10)
    : "";
  // The mark comes first, so a long name cannot push it out.
  const fileName = [
    E.fileMark[result.reality],
    summary.name || E.sheet,
    summary.name?.includes(day) ? "" : day,
  ]
    .filter(Boolean)
    .join(" ");
  return saveDocument(document, format, locale, E.dialog, fileName);
}

/** Saves the as-if history of the given sites (default: all). */
export async function exportAsIfHistory(
  session: Session,
  radiusKm: number,
  siteIds: readonly string[] | undefined,
  format: EventExportFormat,
  locale: ExportLocale = "en",
): Promise<string | null> {
  const E = eventExportLabels(locale);
  const wanted = siteIds ? new Set(siteIds) : null;
  const history = await asIfHistory({
    sites: asIfSitesOf(
      wanted
        ? session.dealerships.filter((d) => wanted.has(d.id))
        : session.dealerships,
    ),
    damage: classDamageFromParameters(sessionParameters(session)),
    radiusKm,
  });
  const document = asIfDocument(history, session, locale, {
    timeZone: machineTimeZone(),
    now: new Date(),
  });
  return saveDocument(
    document,
    format,
    locale,
    E.asIfDialog,
    `${E.asIf.sheet} ${session.name}`,
  );
}
