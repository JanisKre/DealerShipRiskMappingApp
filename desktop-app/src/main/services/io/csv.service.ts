import { randomUUID } from "crypto";
import { lookupHailZone } from "@shared/hail-zones";
import ExcelJS from "exceljs";
import { normalizeWebsiteUrl } from "@shared/website";
import {
  PLAUSIBLE_DECLARED_VEHICLES,
  PLAUSIBLE_SUM_INSURED_EUR,
  PLAUSIBLE_VEHICLE_VALUE_EUR,
  PROTECTION_IMPORT_FIELDS,
  columnHint,
  type ColumnOverrides,
  type ImportColumn,
  type ImportField,
} from "@shared/import-fields";
import type { SiteAnswer } from "@shared/site-questions";
import { normalizeXlsx } from "./xlsx-normalize";
import type {
  DealershipInput,
  ImportResult,
  ImportReport,
  ImportSheet,
} from "@shared/types";

/**
 * Import parser (no heavy external dependency for CSV/TSV; XLSX via the
 * `exceljs` dependency already present).
 * Expected columns (case-insensitive, flexible): name, address, lat, lon, value,
 * insured / business type, salespartner, subportfolio, group, limit
 * (maximum indemnity), deductible, value per vehicle, declared vehicle
 * count, and yes/no columns for hail nets, canopies and a parking deck.
 * CSV/TSV: splits on comma, semicolon, or tab (auto-detected); simple quotes.
 */
export function parseCsv(content: string): DealershipInput[] {
  return parseCsvWithReport(content).rows;
}

/** CSV/TSV import with row-level diagnostics and a reproducible mapping report. */
export function parseCsvWithReport(
  content: string,
  overrides?: ColumnOverrides,
): ImportResult {
  // Blank lines stay (rowsFromMatrix skips them) so row numbers match the file.
  // "\r\n", "\n" and a lone "\r" (CSV saved for classic Mac) end a line.
  const lines = content.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  if (lines.every((l) => l.trim().length === 0)) return emptyResult("csv");

  const delimiter = chooseDelimiter(lines);
  const matrix = splitRecords(lines.join("\n"), delimiter);
  return rowsFromMatrix(
    matrix,
    delimiter === "\t" ? "tsv" : "csv",
    overrides,
    delimiter === ",",
  );
}

/** XLSX import: the sheet with the clearest header, same heuristic as CSV. */
export async function parseXlsx(base64: string): Promise<DealershipInput[]> {
  return (await parseXlsxWithReport(base64)).rows;
}

/** One worksheet as cell texts, and what else the workbook holds. */
export interface XlsxSheet {
  /** Rows at their sheet row numbers, blank ones included. */
  matrix: string[][];
  name: string;
  /** Every sheet that reads as an import table, this one included. */
  tables: ImportSheet[];
  /**
   * Cells that repeat a merged cell from a row above, as "row:column"
   * (0-based) → row number of the merged cell. The sheet shows the value
   * once, so an amount must not count again in each row.
   */
  repeated: Record<string, number>;
}

/** Reads one sheet of a workbook: the named one, or the best (readXlsxSheet). */
export type XlsxSheetReader = (
  xlsx: Buffer,
  sheet?: string,
) => Promise<XlsxSheet | null>;

/**
 * XLSX import with the same diagnostics as CSV/TSV. The app reads the
 * workbook in a separate process (`xlsx-import.service.ts`); `readSheet`
 * defaults to reading it here, for tests and the worker itself.
 */
export async function parseXlsxWithReport(
  base64: string,
  overrides?: ColumnOverrides,
  readSheet: XlsxSheetReader = readXlsxSheet,
  sheet?: string,
): Promise<ImportResult> {
  const read = await readSheet(Buffer.from(base64, "base64"), sheet);
  if (!read) return emptyResult("xlsx");
  const result = rowsFromMatrix(
    read.matrix,
    "xlsx",
    overrides,
    false,
    read.repeated,
  );
  return {
    ...result,
    report: {
      ...result.report,
      sheet: { name: read.name, tables: read.tables },
    },
  };
}

/** Known column names that make a further sheet an import table. */
const MIN_TABLE_FIELDS = 2;

/**
 * The cell texts of the named sheet, or of the one with the clearest header
 * (a "Notes" sheet may come first); null for a workbook without sheets.
 */
export async function readXlsxSheet(
  xlsx: Buffer,
  sheet?: string,
): Promise<XlsxSheet | null> {
  const wb = new ExcelJS.Workbook();
  // exceljs typings expect an older Buffer type → cast at the boundary.
  // Files with namespace-prefixed XML (Open XML SDK) are rewritten first.
  await wb.xlsx.load(normalizeXlsx(xlsx) as unknown as ArrayBuffer);
  let best: (Omit<XlsxSheet, "tables"> & { score: number }) | null = null;
  const tables: ImportSheet[] = [];
  for (const ws of wb.worksheets) {
    const matrix: string[][] = [];
    const repeated: Record<string, number> = {};
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const cells: string[] = [];
      // values[0] is reserved; the real columns start at index 1.
      const values = row.values as unknown[];
      for (let i = 1; i < values.length; i++) {
        const cell = row.getCell(i);
        cells.push(
          percentCellText(values[i], () => cell.numFmt) ??
            cellToString(values[i]),
        );
        const mergedRow = cell.isMerged ? Number(cell.master.row) : rowNumber;
        if (mergedRow < rowNumber)
          repeated[`${rowNumber - 1}:${i - 1}`] = mergedRow;
      }
      matrix[rowNumber - 1] = cells;
    });
    for (let i = 0; i < matrix.length; i++) matrix[i] ??= [];
    const score = headerScore(matrix);
    const rows = matrix
      .slice(findHeaderRow(matrix) + 1)
      .filter((cells) => cells.some((cell) => cell.trim())).length;
    if (score >= MIN_TABLE_FIELDS && rows > 0)
      tables.push({ name: ws.name.slice(0, 200), rows });
    const wins =
      sheet === undefined ? !best || score > best.score : ws.name === sheet;
    if (wins) best = { matrix, name: ws.name, repeated, score };
  }
  if (!best) return null;
  const { matrix, name, repeated } = best;
  return { matrix, name, tables, repeated };
}

/**
 * The delimiter that makes some top line read as column names (a title line
 * above the header has none); without any known header, the most frequent
 * delimiter of the first non-empty line.
 */
function chooseDelimiter(lines: string[]): string {
  const top = lines.filter((l) => l.trim()).slice(0, HEADER_SEARCH_ROWS);
  let best: { delimiter: string; fields: number } | null = null;
  for (const delimiter of ["\t", ";", ","]) {
    const fields = Math.max(
      0,
      ...top.map((line) => knownFields(splitLine(line, delimiter))),
    );
    if (fields > 0 && (!best || fields > best.fields))
      best = { delimiter, fields };
  }
  return best?.delimiter ?? detectDelimiter(top[0] ?? "");
}

/** Selects the most frequent delimiter in the header row from tab/semicolon/comma. */
function detectDelimiter(header: string): string {
  const counts: Array<[string, number]> = [
    ["\t", occurrences(header, "\t")],
    [";", occurrences(header, ";")],
    [",", occurrences(header, ",")],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

function occurrences(s: string, ch: string): number {
  let n = 0;
  for (const c of s) if (c === ch) n++;
  return n;
}

/**
 * Recognised column headers per field, compared after `normaliseHeader`
 * (lower-case ASCII, umlauts transliterated, no spaces). German variants
 * such as "haendler" or "laenge" are data values, not text to translate.
 * Every alias belongs to exactly one field (checked by a test): one header
 * must never fill two fields.
 */
export const HEADER_ALIASES = {
  name: [
    "name",
    "dealership",
    "dealershipname",
    "dealername",
    "haendler",
    "haendlername",
    "autohaus",
    "firma",
    "firmenname",
    "company",
    "companyname",
    "site",
    "sitename",
    "standort",
    "standortname",
    "bezeichnung",
    "nom",
    "raisonsociale",
    "concessionnaire",
    "concession",
    "societe",
    "entreprise",
  ],
  addr: ["address", "adresse", "anschrift", "location"],
  // With or without the house number in the same cell.
  street: [
    "street",
    "strasse",
    "streetname",
    "strassehausnummer",
    "strasseundhausnummer",
    "strassehausnr",
    "strasseundhausnr",
    "strassenr",
    "strasseundnr",
    "strassenummer",
    "strasseundnummer",
    "streetandnumber",
    "streetaddress",
    "rue",
    "rueetnumero",
    "voie",
  ],
  houseNumber: [
    "housenumber",
    "hausnummer",
    "hausnr",
    "streetnumber",
    "numeroderue",
  ],
  postalCode: [
    "postalcode",
    "postcode",
    "zip",
    "zipcode",
    "plz",
    "postleitzahl",
    "codepostal",
    "cp",
  ],
  city: [
    "city",
    "ort",
    "stadt",
    "town",
    "gemeinde",
    "ville",
    "commune",
    // Postcode and city in one cell read as the city part of the address.
    "plzort",
    "plzundort",
    "plzstadt",
    "postleitzahlort",
    "postleitzahlundort",
    "codepostalville",
  ],
  lat: ["lat", "latitude", "breite", "breitengrad"],
  lon: ["lon", "lng", "longitude", "laenge", "laengengrad"],
  val: [
    "value",
    "valueeur",
    "assetvalue",
    "assetvalueeur",
    "wert",
    "werteur",
    "suminsured",
    "totalsuminsured",
    "tsi",
    "fahrzeugbestandswert",
    "bestandswert",
    "lagerwert",
    "warenwert",
    // The sum insured is the declared value of the stock, never the
    // maximum indemnity (limit below): one alias, one field.
    "versicherungssumme",
    "versicherungssummeeur",
    "gesamtversicherungssumme",
    "verssumme",
    "versichsumme",
    "vsumme",
    "vs",
    "vssumme",
    "gesamtvs",
    "vsgesamt",
    "versicherungssummegesamt",
    "insuredvalue",
    "totalinsuredvalue",
    "tiv",
    "sumsinsured",
    "valeur",
    "valeureur",
    "valeurassuree",
    "valeurdustock",
    "sommeassuree",
  ],
  // The mean value of one vehicle, never the stock's value (val above).
  vehicleValue: [
    "fahrzeugwert",
    "fahrzeugwerteur",
    "wertjefahrzeug",
    "wertprofahrzeug",
    "wertjefzg",
    "wertprofzg",
    "fzgwert",
    "durchschnittlicherfahrzeugwert",
    "durchschnittswertjefahrzeug",
    "durchschnittswertprofahrzeug",
    "mittlererfahrzeugwert",
    "vehiclevalue",
    "vehiclevalueeur",
    "valuepervehicle",
    "averagevehiclevalue",
    "avgvehiclevalue",
    "valeurparvehicule",
    "valeurvehicule",
    "valeurmoyenneparvehicule",
  ],
  // The broker's own count. "vehicles" is left out: the app's CSV export
  // uses it for the count from the aerial image.
  declaredVehicles: [
    "declaredvehicles",
    "reportedvehicles",
    "vehiclecount",
    "numberofvehicles",
    "anzahlfahrzeuge",
    "anzahlfzg",
    "fahrzeuganzahl",
    "fahrzeugzahl",
    "fahrzeugbestand",
    "fahrzeuge",
    "fzganzahl",
    "fzgzahl",
    "gemeldetefahrzeuge",
    "gemeldetefahrzeugzahl",
    "gemeldetefahrzeuganzahl",
    "fahrzeugegemeldet",
    "vehiclesreported",
    "vehiclesdeclared",
    "nombredevehicules",
    "vehiculesdeclares",
  ],
  // Yes/no columns, stored as site-question answers. A general
  // "Hagelschutz" names no measure and is assigned by hand.
  hailNet: [
    "hailnet",
    "hailnets",
    "hailnetting",
    "sitehailnet",
    "hagelnetz",
    "hagelnetze",
    "hagelnetzvorhanden",
    "hagelnetzjanein",
    "hagelschutznetz",
    "hagelschutznetze",
    "filetantigrele",
    "filetsantigrele",
  ],
  canopy: [
    "canopy",
    "canopies",
    "carport",
    "carports",
    "roofing",
    "sitecanopy",
    "ueberdachung",
    "ueberdachungen",
    "ueberdachungvorhanden",
    "ueberdachungjanein",
    "ueberdacht",
    "auvent",
    "auvents",
  ],
  parkingStructure: [
    "parkingstructure",
    "parkinggarage",
    "parkingdeck",
    "multistoreycarpark",
    "siteparkingstructure",
    "parkhaus",
    "parkdeck",
    "parkhausparkdeck",
    "parkhausvorhanden",
    "parkhausjanein",
    "parkingaetages",
    "parkingcouvert",
  ],
  insured: [
    "insured",
    "versichert",
    "policy",
    "status",
    "businesstype",
    "business",
    "geschaeftsart",
    "geschaeftstyp",
    "bestand",
    "bestandneu",
    "bestandoderneu",
    "bestandneugeschaeft",
    "bestandsgeschaeft",
    "existingbusiness",
    "portefeuilleexistant",
    "kundenstatus",
    "vertragsstatus",
    "assure",
    "statut",
    "typedaffaire",
  ],
  partner: [
    "salespartner",
    "partner",
    "vertriebspartner",
    "agent",
    "partenaire",
    "partenairecommercial",
    "courtier",
  ],
  subPortfolio: [
    "subportfolio",
    "portfolio",
    "teilportfolio",
    "segment",
    "sousportefeuille",
    "portefeuille",
  ],
  group: ["group", "gruppe", "konzern", "groupe"],
  limit: [
    "limit",
    "productlimit",
    "productlimiteur",
    "limiteur",
    "cap",
    "maxindemnity",
    "maximumindemnity",
    "indemnitylimit",
    "maxindemnitylimit",
    "maximumindemnitylimit",
    "hoechstentschaedigung",
    "hoechstentschaedigungeur",
    "hoechstentschaedigungsgrenze",
    "entschaedigungsgrenze",
    "haftungshoechstgrenze",
    "hoechsthaftung",
    "hoechstgrenze",
    "plafond",
    "plafonddindemnisation",
    "limitedindemnisation",
    "indemnitemaximale",
  ],
  deductible: [
    "deductible",
    "deductibleeur",
    "excess",
    "selbstbehalt",
    "selbstbehalteur",
    "selbstbeteiligung",
    "selbstbeteiligungeur",
    "sb",
    "sbeur",
    "franchise",
    "franchiseeur",
  ],
  deductibleText: [
    "deductibletext",
    "deductibleasstated",
    "selbstbehalttext",
    "selbstbehaltlautangabe",
    "franchisetexte",
    // Headings of the app's own exports.
    "selbstbehaltltdateinichtinnettoeal",
    "deductibleasstatednotinneteal",
    "franchiseselonlefichierhorsealnette",
  ],
  // A stable key from the customer's own system; renewal matches it first.
  contractId: [
    "vertragsnummer",
    "vertragsnr",
    "vertragsid",
    "policenummer",
    "policennummer",
    "policenr",
    "policynumber",
    "policyno",
    "policynr",
    "policyid",
    "contractid",
    "contractnumber",
    "contractno",
    "contractnr",
    "standortid",
    "standortnummer",
    "standortnr",
    "siteid",
    "sitenumber",
    "sitenr",
    "locationid",
    "locationnumber",
    "locationno",
    "numerodecontrat",
    "numerodepolice",
    "idstandort",
    // Headings of the app's own CSV exports.
    "vertragsnummerstandortid",
    "contractnumbersiteid",
    "numerodecontratiddusite",
  ],
  website: [
    "website",
    "webseite",
    "homepage",
    "internetseite",
    "web",
    "url",
    "siteweb",
    "siteinternet",
  ],
} satisfies Record<string, string[]>;

/** Alias list behind each import field. */
const FIELD_ALIASES: Record<ImportField, keyof typeof HEADER_ALIASES> = {
  name: "name",
  address: "addr",
  street: "street",
  houseNumber: "houseNumber",
  postalCode: "postalCode",
  city: "city",
  lat: "lat",
  lon: "lon",
  assetValue: "val",
  insured: "insured",
  salesPartner: "partner",
  subPortfolio: "subPortfolio",
  group: "group",
  productLimitEur: "limit",
  deductibleEur: "deductible",
  deductibleText: "deductibleText",
  vehicleValueEur: "vehicleValue",
  declaredVehicles: "declaredVehicles",
  hailNet: "hailNet",
  canopy: "canopy",
  parkingStructure: "parkingStructure",
  website: "website",
  contractId: "contractId",
};

/**
 * A maximum indemnity per year. The net view calculates with a limit per
 * event only, so these columns stay unassigned, with a hint in the dialog.
 */
const ANNUAL_LIMIT_HEADERS = new Set([
  "jahreshoechstentschaedigung",
  "jahreshoechstentschaedigungeur",
  "jahreshoechstersatzleistung",
  "jahreslimit",
  "jahresmaximum",
  "hoechstentschaedigungprojahr",
  "hoechstentschaedigungjejahr",
  "hoechstentschaedigungjahr",
  "annuallimit",
  "annuallimiteur",
  "annualaggregate",
  "annualaggregatelimit",
  "aggregatelimit",
  "plafondannuel",
  "plafondannueleur",
]);

/**
 * Column that says who gave the site answers, in the app's own exports,
 * and the names an image model has there.
 */
const ANSWER_SOURCE_HEADERS = new Set([
  "siteanswersources",
  "siteanswersby",
  "quellestandortfragen",
  "reponsesde",
]);
const MODEL_SOURCE_NAMES = /\b(model|image model|bildmodell|modèle d'image)\b/i;

/**
 * Column of the app's own exports that says where the value per vehicle
 * comes from. The portfolio's default is a parameter, not a value of the
 * site: read back, it would pin every site to today's default.
 */
const VEHICLE_VALUE_SOURCE_HEADERS = new Set([
  "vehiclevaluesource",
  "herkunftwertjefahrzeug",
  "valuepervehiclesource",
  "originevaleurparvehicule",
]);
const PORTFOLIO_VALUE = /^(portfolio|valeur du portefeuille)/i;

/** Every recognised header, for finding the header row. */
const KNOWN_HEADERS = new Map(
  Object.entries(HEADER_ALIASES).flatMap(([field, names]) =>
    names.map((name) => [name, field] as const),
  ),
);

/** Rows searched for the header (title and note lines may come first). */
const HEADER_SEARCH_ROWS = 20;

/**
 * Index of the header row: the first row among the top rows that names the
 * most known fields. Exports often start with a title, a note or an empty
 * line; a row of repeated merged-cell text names no field. Falls back to
 * the first row when no row names a field.
 */
export function findHeaderRow(matrix: string[][]): number {
  let best = 0;
  let bestScore = 0;
  for (let i = 0; i < Math.min(matrix.length, HEADER_SEARCH_ROWS); i++) {
    const score = knownFields(matrix[i]);
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return best;
}

/** Spreadsheet-style column name: A … Z, AA, AB … */
function columnLetter(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** Repeated (or empty) column names get a number: "Wert", "Wert (2)". */
function uniqueColumnNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  const taken = new Set(names);
  return names.map((name) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    if (count === 1) return name;
    let candidate = `${name} (${count})`;
    for (let n = count + 1; taken.has(candidate); n++)
      candidate = `${name} (${n})`;
    taken.add(candidate);
    return candidate;
  });
}

/** Number of distinct fields a row names as column headers. */
function knownFields(row: string[]): number {
  return new Set(
    row
      .map((cell) => KNOWN_HEADERS.get(headerKey(cell ?? "")))
      .filter((field): field is string => field != null),
  ).size;
}

/** How clearly a sheet carries an import table (its best header row). */
function headerScore(matrix: string[][]): number {
  const row = matrix[findHeaderRow(matrix)];
  return row ? knownFields(row) : 0;
}

/**
 * Whether four-digit values in a postcode column are German postcodes that
 * lost their leading zero (Excel stores 01067 as the number 1067; Sachsen,
 * Thüringen, Sachsen-Anhalt and parts of Brandenburg start with 0). Yes when
 * the column also holds five-digit codes, or when every four-digit value
 * with a 0 in front is a known German postcode. A column of Austrian or
 * Swiss postcodes (four digits by design) is left alone.
 */
export function postcodesLostLeadingZero(values: string[]): boolean {
  const codes = values.map((v) => v.trim()).filter(Boolean);
  const four = codes.filter((v) => /^\d{4}$/.test(v));
  if (four.length === 0) return false;
  if (codes.some((v) => /^\d{5}$/.test(v))) return true;
  return four.every((v) => lookupHailZone(`0${v}`) != null);
}

/** Shared row/column mapping for CSV, TSV, and XLSX. */
function rowsFromMatrix(
  matrix: string[][],
  format: ImportReport["format"],
  overrides: ColumnOverrides = {},
  commaSeparated = false,
  /** Cells of a merged area below its first row (see XlsxSheet). */
  repeated: Record<string, number> = {},
): ImportResult {
  if (matrix.length === 0) return emptyResult(format);
  // Title or note lines above the column names are skipped.
  const foundHeaderRow = findHeaderRow(matrix);
  // A first row that names no field but holds values (digits) is data: the
  // file has no header. Its columns are then called A, B, C … so they can
  // be assigned by hand, and the row is kept as a location.
  const headerless =
    knownFields(matrix[foundHeaderRow]) === 0 &&
    matrix[foundHeaderRow].some((cell) => /\d/.test(cell ?? ""));
  const headerRow = headerless ? -1 : foundHeaderRow;
  const columnCount = Math.max(0, ...matrix.map((row) => row.length));
  const headerCells = headerless
    ? Array.from({ length: columnCount }, () => "")
    : matrix[foundHeaderRow].map((h) => h.trim());
  const header = headerCells.map(headerKey);
  // "VS (T€)", "Wert in Mio. €": the unit of every amount in the column.
  const headerFactors = headerCells.map(headerFactor);
  // Unique column names: two columns called "Wert" (or one merged header
  // cell over three columns) could not be told apart in an assignment.
  const rawHeader = uniqueColumnNames(
    headerless ? headerCells.map((_, i) => columnLetter(i)) : headerCells,
  );
  // Columns assigned by hand feed only their field; the recognised headers
  // fill the remaining fields.
  const overridden = new Map<ImportField, number>();
  for (const [field, column] of Object.entries(overrides) as Array<
    [ImportField, string]
  >) {
    const index = rawHeader.indexOf(column.trim());
    if (index >= 0) overridden.set(field, index);
  }
  const claimed = new Set(overridden.values());
  // A column found by its header is claimed too: one column never fills
  // two fields, even if an alias list should overlap again.
  const idx = (field: ImportField): number => {
    const manual = overridden.get(field);
    if (manual != null) return manual;
    const names: string[] = HEADER_ALIASES[FIELD_ALIASES[field]];
    const found = header.findIndex(
      (h, i) => !claimed.has(i) && names.includes(h),
    );
    if (found >= 0) claimed.add(found);
    return found;
  };

  let nameIdx = idx("name");
  const addrIdx = idx("address");
  // Split address columns, combined when there is no single address column.
  const streetIdx = idx("street");
  let houseNumberIdx = idx("houseNumber");
  // "Straße | Nr.": a bare number column right behind the street holds the
  // house number; anywhere else it is a running number.
  if (
    houseNumberIdx < 0 &&
    streetIdx >= 0 &&
    BARE_NUMBER_HEADERS.has(header[streetIdx + 1]) &&
    !claimed.has(streetIdx + 1)
  ) {
    houseNumberIdx = streetIdx + 1;
    claimed.add(houseNumberIdx);
  }
  const postalCodeIdx = idx("postalCode");
  const cityIdx = idx("city");
  const latIdx = idx("lat");
  const lonIdx = idx("lon");
  const contractIdIdx = idx("contractId");
  const padPostcodes = postcodesLostLeadingZero(
    postalCodeIdx >= 0
      ? matrix.slice(headerRow + 1).map((row) => row[postalCodeIdx] ?? "")
      : [],
  );
  const composeAddress = (cols: string[]): string | undefined => {
    const raw = (i: number): string => (i >= 0 ? (cols[i]?.trim() ?? "") : "");
    const cell = (i: number): string =>
      i === postalCodeIdx && padPostcodes && /^\d{4}$/.test(raw(i))
        ? `0${raw(i)}`
        : raw(i);
    const place = (parts: string[]): string => parts.filter(Boolean).join(" ");
    const full = raw(addrIdx);
    if (full) {
      // "Adresse" next to "PLZ" and "Ort": the address cell often holds the
      // street only. Postcode and city are added unless it names them as
      // whole words: "Lindenstraße 5" does not name the town "Linden".
      const fullWords = addressWords(full);
      const contains = (part: string): boolean =>
        containsWordSequence(fullWords, addressWords(part));
      const missing = place(
        [cell(postalCodeIdx), cell(cityIdx)].filter(
          (part) => part && !contains(part),
        ),
      );
      return missing ? `${full}, ${missing}` : full;
    }
    // No address cell (no such column, or empty in this row): the parts.
    const street = place([cell(streetIdx), cell(houseNumberIdx)]);
    return (
      [street, place([cell(postalCodeIdx), cell(cityIdx)])]
        .filter(Boolean)
        .join(", ") || undefined
    );
  };
  const addressColumns = [
    addrIdx,
    streetIdx,
    houseNumberIdx,
    postalCodeIdx,
    cityIdx,
  ].filter((i) => i >= 0);
  const valIdx = idx("assetValue");
  // Existing vs. new business ("Bestand"/"Neugeschäft", yes/no, …).
  const insuredIdx = idx("insured");
  const partnerIdx = idx("salesPartner");
  const subPortfolioIdx = idx("subPortfolio");
  const groupIdx = idx("group");
  // Maximum indemnity per location (stored as `productLimitEur`).
  const limitIdx = idx("productLimitEur");
  const deductibleIdx = idx("deductibleEur");
  const deductibleTextIdx = idx("deductibleText");
  const vehicleValueIdx = idx("vehicleValueEur");
  const declaredVehiclesIdx = idx("declaredVehicles");
  const protectionIdx = PROTECTION_IMPORT_FIELDS.map(
    (field) => [field, idx(field)] as const,
  );
  const vehicleValueSourceIdx = header.findIndex((h) =>
    VEHICLE_VALUE_SOURCE_HEADERS.has(h),
  );
  const answerSourceIdx = header.findIndex((h) => ANSWER_SOURCE_HEADERS.has(h));
  const websiteIdx = idx("website");
  if (nameIdx < 0) {
    nameIdx = header.findIndex(
      (h, i) => CLIENT_HEADERS.has(h) && !claimed.has(i),
    );
    if (nameIdx >= 0) claimed.add(nameIdx);
  }
  // Without a name column, use the first column that is not a row id and
  // feeds no other field (a value column must not name the location) —
  // otherwise every location would be called "1", "2", "3", ….
  const fallbackNameIdx = header.findIndex(
    (h, i) => !ID_HEADERS.has(h) && !claimed.has(i),
  );
  const nameCol = nameIdx >= 0 ? nameIdx : fallbackNameIdx;
  const fieldByColumn = new Map<number, ImportField>();
  for (const [field, index] of [
    ["name", nameIdx],
    ["address", addrIdx],
    ["street", streetIdx],
    ["houseNumber", houseNumberIdx],
    ["postalCode", postalCodeIdx],
    ["city", cityIdx],
    ["lat", latIdx],
    ["lon", lonIdx],
    ["assetValue", valIdx],
    ["insured", insuredIdx],
    ["salesPartner", partnerIdx],
    ["subPortfolio", subPortfolioIdx],
    ["group", groupIdx],
    ["productLimitEur", limitIdx],
    ["deductibleEur", deductibleIdx],
    ["deductibleText", deductibleTextIdx],
    ["vehicleValueEur", vehicleValueIdx],
    ["declaredVehicles", declaredVehiclesIdx],
    ...protectionIdx,
    ["website", websiteIdx],
    ["contractId", contractIdIdx],
  ] as Array<[ImportField, number]>) {
    if (index >= 0 && !fieldByColumn.has(index))
      fieldByColumn.set(index, field);
  }
  const columns: ImportColumn[] = rawHeader.map((name, i) => ({
    name: name.slice(0, 200),
    hint: columnHint(
      matrix.slice(headerRow + 1, headerRow + 201).map((row) => row[i] ?? ""),
    ),
    field: fieldByColumn.get(i) ?? (i === nameCol ? "name" : null),
    ...(!fieldByColumn.has(i) && ANNUAL_LIMIT_HEADERS.has(header[i])
      ? { notice: "annualLimit" as const }
      : {}),
  }));
  const rows: DealershipInput[] = [];
  /** Source row (1-based, header = 1) of each entry in `rows`. */
  const rowNumbers: number[] = [];
  const issues: ImportReport["issues"] = [];
  /** Row that first named a location, by name and place. */
  const seen = new Map<string, number>();
  const answeredAt = new Date().toISOString();
  let duplicateRows = 0;
  let dataRows = 0;
  for (let i = headerRow + 1; i < matrix.length; i++) {
    const cols = matrix[i];
    // Blank lines (spacers, trailing rows) are neither data nor errors.
    if (cols.every((cell) => !cell?.trim())) continue;
    dataRows++;
    const address = composeAddress(cols);
    // No column left to name the location: its address names it.
    const name = (nameCol >= 0 ? cols[nameCol] : (address ?? cols[0]))?.trim();
    const rowNumber = i + 1;
    if (!name) {
      issues.push({
        row: rowNumber,
        field: "name",
        severity: "error",
        message: "Missing dealership name",
      });
      continue;
    }

    // A figure in a cell merged over several rows stands there once: it
    // counts in its first row, the others are reported.
    const once = (
      column: number,
      field: "assetValue" | "declaredVehicles",
    ): string | undefined => {
      const mergedRow = repeated[`${i}:${column}`];
      if (mergedRow == null || !cols[column]?.trim()) return cols[column];
      issues.push({
        row: rowNumber,
        field,
        severity: "warning",
        message: `Merged cell for ${field} counted in row ${mergedRow} only`,
      });
      return undefined;
    };
    const latCell = readNumber(cols[latIdx], "lat", rowNumber, issues);
    const lonCell = readNumber(cols[lonIdx], "lon", rowNumber, issues);
    const valueCell = readAmount(
      once(valIdx, "assetValue"),
      "assetValue",
      rowNumber,
      issues,
      headerFactors[valIdx],
    );
    warnImplausible(
      valueCell.value,
      PLAUSIBLE_SUM_INSURED_EUR,
      "assetValue",
      rowNumber,
      issues,
    );
    const limitCell = readAmount(
      cols[limitIdx],
      "productLimitEur",
      rowNumber,
      issues,
      headerFactors[limitIdx],
    );
    const deductible = readDeductible(
      cols[deductibleIdx],
      rowNumber,
      issues,
      headerFactors[deductibleIdx],
    );
    // The text column of the app's own export wins over a text found in
    // the amount column.
    const deductibleText =
      deductibleTextCell(cols[deductibleTextIdx]) ?? deductible.text;
    const vehicleValueEur = readVehicleValue(
      PORTFOLIO_VALUE.test(cols[vehicleValueSourceIdx]?.trim() ?? "")
        ? undefined
        : cols[vehicleValueIdx],
      rowNumber,
      issues,
      headerFactors[vehicleValueIdx],
    );
    const declaredVehicles = readVehicleCount(
      once(declaredVehiclesIdx, "declaredVehicles"),
      rowNumber,
      issues,
    );
    const lat = latCell.value;
    const lon = lonCell.value;
    const assetValue = valueCell.value;
    const productLimitEur = limitCell.value;
    const deductibleEur = deductible.value;

    if (lat != null && (lat < -90 || lat > 90)) {
      issues.push({
        row: rowNumber,
        field: "lat",
        severity: "error",
        message: "Latitude must be between -90 and 90",
      });
    }
    if (lon != null && (lon < -180 || lon > 180)) {
      issues.push({
        row: rowNumber,
        field: "lon",
        severity: "error",
        message: "Longitude must be between -180 and 180",
      });
    }
    // A comma-separated row with more filled cells than the header and
    // whole-number coordinates is shifted by unquoted decimal commas
    // ("52,12,13,4" read as lat 52, lon 12). Such coordinates can still lie
    // in Germany, so they are not trusted; the address is searched instead.
    const wholeNumber = (i: number): boolean =>
      i < 0 || /^\s*-?\d+\s*$/.test(cols[i] ?? "");
    const shifted =
      commaSeparated &&
      (latIdx >= 0 || lonIdx >= 0) &&
      wholeNumber(latIdx) &&
      wholeNumber(lonIdx) &&
      cols.slice(header.length).some((cell) => cell?.trim());
    if (shifted) {
      issues.push({
        row: rowNumber,
        field: "lat",
        severity: "warning",
        message: "Row has more cells than the header; coordinates ignored",
      });
    }
    const validLat =
      !shifted && lat != null && lat >= -90 && lat <= 90 ? lat : undefined;
    const validLon =
      !shifted && lon != null && lon >= -180 && lon <= 180 ? lon : undefined;

    // Same name and same address is one location listed twice. Without an
    // address the coordinates tell the branches of a chain apart.
    const place = address
      ? normalise(address)
      : validLat != null && validLon != null
        ? `@${validLat.toFixed(4)},${validLon.toFixed(4)}`
        : "";
    const key = `${normalise(name)}|${place}`;
    const firstRow = seen.get(key);
    if (firstRow != null) {
      duplicateRows++;
      issues.push({
        row: rowNumber,
        severity: "warning",
        message: `Duplicate of row ${firstRow} skipped`,
      });
      continue;
    }
    seen.set(key, rowNumber);

    const siteAnswers = readSiteAnswers(
      cols,
      protectionIdx,
      cols[answerSourceIdx],
      rowNumber,
      issues,
      answeredAt,
    );
    rowNumbers.push(rowNumber);
    rows.push({
      id: randomUUID(),
      name,
      address,
      lat: validLat,
      lon: validLon,
      assetValue: assetValue != null ? assetValue : undefined,
      insured:
        insuredIdx >= 0
          ? parseBusinessType(cols[insuredIdx], rowNumber, issues)
          : undefined,
      salesPartner:
        partnerIdx >= 0 ? cols[partnerIdx]?.trim() || undefined : undefined,
      subPortfolio:
        subPortfolioIdx >= 0
          ? cols[subPortfolioIdx]?.trim() || undefined
          : undefined,
      group: groupIdx >= 0 ? cols[groupIdx]?.trim() || undefined : undefined,
      productLimitEur: productLimitEur != null ? productLimitEur : undefined,
      deductibleEur: deductibleEur != null ? deductibleEur : undefined,
      deductibleText,
      vehicleValueEur,
      declaredVehicles,
      ...(siteAnswers.length > 0 ? { siteAnswers } : {}),
      ...websiteFields(websiteIdx >= 0 ? cols[websiteIdx] : undefined),
      contractId:
        contractIdIdx >= 0
          ? cols[contractIdIdx]?.trim().slice(0, 80) || undefined
          : undefined,
    });
  }

  const missingCoordinates = rows.filter(
    (r) => r.lat == null || r.lon == null,
  ).length;
  const warnings =
    missingCoordinates > 0
      ? [
          `${missingCoordinates} row(s) require address geocoding because coordinates are incomplete.`,
        ]
      : [];
  if (headerless)
    warnings.push(
      "No header row recognised: the first row is read as a location and the columns are named A, B, C.",
    );
  return {
    rows,
    rowNumbers,
    report: {
      format,
      totalRows: dataRows,
      importedRows: rows.length,
      skippedRows: Math.max(0, dataRows - rows.length),
      duplicateRows,
      columnMapping: {
        name: rawHeader[nameCol] ?? null,
        address:
          addressColumns.length > 0
            ? addressColumns.map((i) => rawHeader[i]).join(" + ")
            : null,
        lat: rawHeader[latIdx] ?? null,
        lon: rawHeader[lonIdx] ?? null,
        assetValue: rawHeader[valIdx] ?? null,
        insured: rawHeader[insuredIdx] ?? null,
        salesPartner: rawHeader[partnerIdx] ?? null,
        subPortfolio: rawHeader[subPortfolioIdx] ?? null,
        group: rawHeader[groupIdx] ?? null,
        productLimitEur: rawHeader[limitIdx] ?? null,
        deductibleEur: rawHeader[deductibleIdx] ?? null,
        deductibleText: rawHeader[deductibleTextIdx] ?? null,
        vehicleValueEur: rawHeader[vehicleValueIdx] ?? null,
        declaredVehicles: rawHeader[declaredVehiclesIdx] ?? null,
        ...Object.fromEntries(
          protectionIdx.map(([field, i]) => [field, rawHeader[i] ?? null]),
        ),
        website: rawHeader[websiteIdx] ?? null,
        contractId: rawHeader[contractIdIdx] ?? null,
      },
      columns,
      issues,
      warnings,
      createdAt: new Date().toISOString(),
    },
  };
}

/**
 * A website from the file is user-provided: labelled "from the import file"
 * and, like a typed link, never replaced by an automatic lookup.
 */
function websiteFields(
  raw: string | undefined,
): { website: string; websiteSource: "import" } | Record<string, never> {
  const website = normalizeWebsiteUrl(raw?.trim());
  return website ? { website, websiteSource: "import" } : {};
}

/**
 * Text of an exceljs cell value: plain values, rich text (a partly bold
 * cell), formula results, hyperlinks, dates and error values.
 */
export function cellToString(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "number") return numberCellText(v);
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return "";
    // A date-only cell is midnight UTC; a time of day is kept.
    const iso = v.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  if (typeof v === "object") {
    const o = v as {
      text?: unknown;
      richText?: Array<{ text?: unknown }>;
      result?: unknown;
      error?: unknown;
      hyperlink?: unknown;
      formula?: unknown;
      sharedFormula?: unknown;
    };
    if (Array.isArray(o.richText))
      return o.richText
        .map((part) => (typeof part?.text === "string" ? part.text : ""))
        .join("");
    if (typeof o.text === "string") return o.text;
    // A hyperlink whose label is itself rich text.
    if (o.text != null) return cellToString(o.text);
    if (o.result != null) return cellToString(o.result);
    if (typeof o.error === "string") return o.error;
    if (typeof o.hyperlink === "string") return o.hyperlink;
    return "";
  }
  return String(v);
}

/**
 * A number shown as a percentage in the sheet ("5 %" is stored as 0.05).
 * Read as a plain number, a 5 % deductible would become 0.05 €.
 */
function percentCellText(
  value: unknown,
  numFmt: () => string | undefined,
): string | null {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "object" && value != null && "result" in value
        ? value.result
        : null;
  if (typeof number !== "number" || !numFmt()?.includes("%")) return null;
  return `${String(Number((number * 100).toFixed(6))).replace(".", ",")} %`;
}

/**
 * A numeric cell as text the number readers take literally. "99.999" as
 * text would be read as 99 999 (a dot before exactly three digits is a
 * thousands separator in a typed amount); a number from the sheet is
 * exact, so it gets a fourth decimal that rules the separator reading out.
 */
function numberCellText(value: number): string {
  const text = String(value);
  return /^-?\d{1,3}\.\d{3}$/.test(text) ? `${text}0` : text;
}

function splitLine(line: string, delimiter: string): string[] {
  return tokenize(line, delimiter)?.[0] ?? [line];
}

/**
 * Records of a CSV text, each at the index of the line it starts on, so row
 * numbers in the report still match the file. A quoted cell may span lines
 * (an address exported from Excel); the lines it continues on stay empty
 * and are skipped like blank lines. An unbalanced quote would swallow the
 * rest of the file into one cell, so then each line is read on its own.
 */
function splitRecords(text: string, delimiter: string): string[][] {
  const records = tokenize(text, delimiter);
  if (records) return records;
  return text.split("\n").map((line) => splitLine(line, delimiter));
}

/**
 * RFC 4180 reading: a cell that starts with `"` is quoted, `""` inside it
 * is one quote, delimiters and line breaks inside it are text. Line breaks
 * inside a cell become ", ", so a multi-line address reads as one line.
 * Returns null when a quote is never closed.
 */
function tokenize(text: string, delimiter: string): string[][] | null {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let line = 0;
  let startLine = 0;
  const endCell = (): void => {
    // Split, not replaced with a pattern around the line break: such a
    // pattern takes quadratic time on a long run of spaces.
    const lines = cell.split("\n");
    row.push(
      lines.length === 1
        ? cell
        : lines
            .map((part, i) => {
              const from = i === 0 ? part : part.replace(/^[ \t]+/, "");
              return i === lines.length - 1 ? from : trimBlanksEnd(from);
            })
            .join(", "),
    );
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else if (ch === "\n") {
        line++;
        cell += ch;
      } else if (ch !== "\r") {
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === "") {
      cell = "";
      inQuotes = true;
    } else if (ch === delimiter) {
      endCell();
    } else if (ch === "\n") {
      endCell();
      records[startLine] = row;
      row = [];
      line++;
      startLine = line;
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  if (inQuotes) return null;
  endCell();
  records[startLine] = row;
  for (let i = 0; i < records.length; i++) records[i] ??= [];
  return records;
}

/** `text` without the spaces and tabs at its end, in one pass. */
function trimBlanksEnd(text: string): string {
  let end = text.length;
  while (end > 0 && (text[end - 1] === " " || text[end - 1] === "\t")) end--;
  return text.slice(0, end);
}

function readNumber(
  s: string | undefined,
  field: string,
  row: number,
  issues: ImportReport["issues"],
): { value: number | undefined } {
  if (!s?.trim()) return { value: undefined };
  const n = Number(s.trim().replace(",", "."));
  if (Number.isNaN(n)) {
    issues.push({
      row,
      field,
      severity: "warning",
      message: `Invalid number '${s.trim()}' ignored`,
    });
    return { value: undefined };
  }
  return { value: n };
}

/**
 * Money cell: also accepts currency signs and thousands separators
 * ("25.000 €", "1.250.000,00", "1,250,000.00"). A lone separator followed
 * by groups of exactly three digits is a thousands separator — amounts
 * carry two decimals at most — so "250.000" is 250 000, not 250, while
 * "1250,50" stays 1 250.50. Negative amounts are rejected.
 */
function readAmount(
  s: string | undefined,
  field: string,
  row: number,
  issues: ImportReport["issues"],
  /** Unit of the column header ("in T€"); a cell's own unit wins. */
  headerUnit = 1,
): { value: number | undefined } {
  const raw = s?.trim();
  if (!raw) return { value: undefined };
  const n = parseAmount(raw, headerUnit);
  if (n == null || n < 0) {
    issues.push({
      row,
      field,
      severity: "warning",
      message: `Invalid amount '${raw}' ignored`,
    });
    return { value: undefined };
  }
  return { value: n };
}

/**
 * Units behind an amount, spelled out in the file: "3,6 Mio", "3.6m",
 * "500 T€", "500 TEUR", "500 Tsd.", "500k". A bare "T" is no unit.
 */
const MILLION = String.raw`mio\.?|mill\.?|million(?:en|s)?|mn|m`;
const THOUSAND = String.raw`tsd\.?|tausend|k|t(?=\s*(?:€|eur))`;
const CURRENCY = String.raw`(?:€|euro?)`;
const CELL_UNIT = new RegExp(
  String.raw`^(.*\d)\s*(?:(${MILLION})|(${THOUSAND}))\s*${CURRENCY}?$`,
  "i",
);
/** The same units (or the plain currency) at the end of a column name. */
const HEADER_UNIT = new RegExp(
  String.raw`(?:^|[\s([/,_-])(?:in\s+)?(?:(${MILLION})\s*${CURRENCY}?|(${THOUSAND})\s*${CURRENCY}?|${CURRENCY})[\s)\]]*$`,
  "i",
);

/** A column name is short; what is longer is a cell of text. */
const HEADER_MAX_CHARS = 200;

/**
 * The column name as `HEADER_UNIT` reads it: runs of white space as one
 * space, and no longer than a name is. The pattern can divide a run of
 * spaces behind a unit between two of its parts in every way, so thousands
 * of them in one cell would hold the main process.
 */
function headerText(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, HEADER_MAX_CHARS);
}

/** What the amounts of a column are counted in (1, 1 000 or 1 000 000 €). */
function headerFactor(name: string): number {
  const unit = HEADER_UNIT.exec(headerText(name));
  return unit?.[1] ? 1_000_000 : unit?.[2] ? 1_000 : 1;
}

/** A column name for the alias lookup, without its unit ("VS in T€"). */
function headerKey(name: string): string {
  const text = headerText(name);
  return (
    normaliseHeader(text.replace(HEADER_UNIT, "")) || normaliseHeader(text)
  );
}

function parseAmount(raw: string, defaultFactor = 1): number | undefined {
  const unit = CELL_UNIT.exec(raw.replace(/\u00a0/g, " ").trim());
  if (unit) {
    const millions = unit[2] != null;
    const n = plainAmount(unit[1], millions);
    return n == null ? undefined : scaled(n, millions ? 1_000_000 : 1_000);
  }
  // "3.600.000 €" in a "T€" column names its own unit.
  const factor = /€|eur/i.test(raw) ? 1 : defaultFactor;
  const n = plainAmount(raw, factor === 1_000_000);
  return n == null ? undefined : scaled(n, factor);
}

/** Cents are the smallest unit: 3.6 × 1 000 000 is exactly 3 600 000. */
function scaled(n: number, factor: number): number {
  return factor === 1 ? n : Math.round(n * factor * 100) / 100;
}

/**
 * The figure without its unit. `inMillions`: one separator is then the
 * decimal one ("2,698 Mio" is 2.698 million, not 2 698 million); in full
 * amounts and in thousands ("1.250 T€") three digits behind it are a group.
 */
function plainAmount(raw: string, inMillions = false): number | undefined {
  let v = raw.replace(/(euro?|€)/gi, "").replace(/[\s\u00a0'’]/g, "");
  if (!v) return undefined;
  if (inMillions && /^-?\d+[.,]\d+$/.test(v))
    return Number(v.replace(",", "."));
  const lastDot = v.lastIndexOf(".");
  const lastComma = v.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    // Both present: the later one is the decimal separator.
    v =
      lastComma > lastDot
        ? v.replace(/\./g, "").replace(",", ".")
        : v.replace(/,/g, "");
  } else if (lastComma >= 0) {
    v = /^-?\d{1,3}(,\d{3})+$/.test(v)
      ? v.replace(/,/g, "")
      : v.replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(v)) {
    v = v.replace(/\./g, "");
  }
  if (!/^-?\d+(\.\d+)?$/.test(v)) return undefined;
  return Number(v);
}

/** Hint on a figure outside its plausible range; the value is kept. */
function warnImplausible(
  value: number | undefined,
  range: { min: number; max: number },
  field: "assetValue" | "vehicleValueEur" | "declaredVehicles",
  row: number,
  issues: ImportReport["issues"],
): void {
  if (value == null || (value >= range.min && value <= range.max)) return;
  issues.push({
    row,
    field,
    severity: "warning",
    message: `Implausible value ${value} for ${field}`,
  });
}

const DEDUCTIBLE_TEXT_MAX = 120;

/** A deductible as stated, cut to what the site record holds. */
function deductibleTextCell(s: string | undefined): string | undefined {
  const text = s?.trim();
  if (!text) return undefined;
  return text.length > DEDUCTIBLE_TEXT_MAX
    ? `${text.slice(0, DEDUCTIBLE_TEXT_MAX - 1)}…`
    : text;
}

/**
 * Deductible cell: an amount per event, or a term the net view cannot
 * calculate with ("5 %", "10 % des Schadens, min. 2.500 €", "2.500 € je
 * Fahrzeug"). Such a term is kept word for word and reported; nothing is
 * derived from it.
 */
function readDeductible(
  s: string | undefined,
  row: number,
  issues: ImportReport["issues"],
  headerUnit: number | undefined,
): { value?: number; text?: string } {
  const raw = s?.trim();
  // A text without any figure ("abc", "–", "ohne") states no term.
  if (!raw || !/\d/.test(raw) || parseAmount(raw) != null)
    return readAmount(s, "deductibleEur", row, issues, headerUnit);
  const text = deductibleTextCell(raw);
  issues.push({
    row,
    field: "deductibleEur",
    severity: "warning",
    message: `Deductible '${text}' kept as text, not used in the net calculation`,
  });
  return { text };
}

/** Highest value per vehicle a site can store (DealershipInputSchema). */
const VEHICLE_VALUE_MAX = 10_000_000;

function readVehicleValue(
  s: string | undefined,
  row: number,
  issues: ImportReport["issues"],
  headerUnit: number | undefined,
): number | undefined {
  const { value } = readAmount(s, "vehicleValueEur", row, issues, headerUnit);
  if (value == null) return undefined;
  // 0 would price every vehicle at 0 €; above the maximum the row could
  // not be stored at all.
  if (value === 0 || value > VEHICLE_VALUE_MAX) {
    issues.push({
      row,
      field: "vehicleValueEur",
      severity: "warning",
      message: `Invalid amount '${s?.trim()}' ignored`,
    });
    return undefined;
  }
  warnImplausible(
    value,
    PLAUSIBLE_VEHICLE_VALUE_EUR,
    "vehicleValueEur",
    row,
    issues,
  );
  return value;
}

/** The broker's vehicle count: a whole number, thousands separators read. */
function readVehicleCount(
  s: string | undefined,
  row: number,
  issues: ImportReport["issues"],
): number | undefined {
  const raw = s?.trim();
  if (!raw) return undefined;
  const n = /€|eur|%/i.test(raw) ? undefined : plainAmount(raw);
  if (n == null || n < 0 || !Number.isSafeInteger(n)) {
    issues.push({
      row,
      field: "declaredVehicles",
      severity: "warning",
      message: `Invalid number '${raw}' ignored`,
    });
    return undefined;
  }
  warnImplausible(
    n,
    PLAUSIBLE_DECLARED_VEHICLES,
    "declaredVehicles",
    row,
    issues,
  );
  return n;
}

const ANSWER_YES = new Set([
  "ja",
  "j",
  "yes",
  "y",
  "oui",
  "x",
  "1",
  "true",
  "wahr",
  "vrai",
  "vorhanden",
]);
const ANSWER_NO = new Set([
  "nein",
  "n",
  "no",
  "non",
  "0",
  "false",
  "falsch",
  "faux",
  "keine",
  "keins",
  "nichtvorhanden",
]);
/** "unclear" as the app's own exports write it. */
const ANSWER_UNCLEAR = new Set(["unklar", "unclear", "incertain"]);

/**
 * The broker's yes/no columns as site-question answers, marked as coming
 * from the import. An empty cell is no answer; any other text is reported,
 * not interpreted. In a file exported from the app, a row answered (also)
 * by an image model is left out: the file does not say which answer is the
 * model's, and it must not come back as a statement of the broker.
 */
function readSiteAnswers(
  cols: string[],
  columns: ReadonlyArray<readonly [SiteAnswer["question"], number]>,
  sources: string | undefined,
  row: number,
  issues: ImportReport["issues"],
  at: string,
): SiteAnswer[] {
  const cells = columns.flatMap(([question, i]) => {
    const raw = i >= 0 ? cols[i]?.trim() : "";
    return raw ? [{ question, raw }] : [];
  });
  if (cells.length > 0 && MODEL_SOURCE_NAMES.test(sources ?? "")) {
    issues.push({
      row,
      severity: "warning",
      message: "Site answers of an image model not imported",
    });
    return [];
  }
  return cells.flatMap(({ question, raw }) => {
    const key = normaliseHeader(raw);
    const value = ANSWER_YES.has(key)
      ? "yes"
      : ANSWER_NO.has(key)
        ? "no"
        : ANSWER_UNCLEAR.has(key)
          ? "unclear"
          : null;
    if (value) return [{ question, value, source: "import" as const, at }];
    issues.push({
      row,
      field: question,
      severity: "warning",
      message: `Unrecognised answer '${raw}' for ${question} ignored`,
    });
    return [];
  });
}

/** The words of an address, lower case, without punctuation. */
function addressWords(value: string): string[] {
  return value
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Whether `part` occurs in `words` as consecutive whole words. */
function containsWordSequence(words: string[], part: string[]): boolean {
  if (part.length === 0) return true;
  for (let i = 0; i + part.length <= words.length; i++)
    if (part.every((word, j) => words[i + j] === word)) return true;
  return false;
}

function normalise(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

/** Bare number columns: a house number right behind the street, else an id. */
const BARE_NUMBER_HEADERS = new Set(["nr", "no", "nummer"]);

/** Row-number columns that must never become the location name. */
const ID_HEADERS = new Set([
  "id",
  "nr",
  "no",
  "lfd",
  "lfdnr",
  "lfdnummer",
  "laufendenr",
  "laufendenummer",
  "nummer",
  "pos",
  "position",
  "zeile",
  "index",
  "rowid",
  "row",
]);

/**
 * Columns that name the client rather than the site ("Kunde"). They name the
 * location only when the file has no column for it: next to "Standort" the
 * client is not the location's name.
 */
const CLIENT_HEADERS = new Set([
  "kunde",
  "kundenname",
  "versicherungsnehmer",
  "betrieb",
  "client",
  "clientname",
  "customer",
  "customername",
  "insuredname",
  "nomduclient",
  "assure",
]);

function normaliseHeader(value: string): string {
  return (
    value
      .trim()
      .toLocaleLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      // "Société", "Numéro de rue": the letter without its accent.
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^a-z0-9]/g, "")
  );
}

function emptyResult(format: ImportReport["format"]): ImportResult {
  return {
    rows: [],
    report: {
      format,
      totalRows: 0,
      importedRows: 0,
      skippedRows: 0,
      duplicateRows: 0,
      columnMapping: {},
      issues: [],
      warnings: [],
      createdAt: new Date().toISOString(),
    },
  };
}

const EXISTING_BUSINESS_VALUES = new Set([
  "yes",
  "ja",
  "true",
  "wahr",
  "1",
  "x",
  "insured",
  "versichert",
  "policy",
  "existing",
  "existingbusiness",
  "inforce",
  "renewal",
  "bestand",
  "bestandsgeschaeft",
  "bestandskunde",
  "bestandsvertrag",
  "aktiv",
  "active",
  "oui",
  "vrai",
  "assure",
  "existant",
  "portefeuille",
  "actif",
]);
const NEW_BUSINESS_VALUES = new Set([
  "no",
  "nein",
  "false",
  "falsch",
  "0",
  "new",
  "newbusiness",
  "prospect",
  "quote",
  "offer",
  "neu",
  "neugeschaeft",
  "neukunde",
  "neuvertrag",
  "interessent",
  "angebot",
  "anfrage",
  "nichtversichert",
  "non",
  "faux",
  "nouveau",
  "nouvelleaffaire",
  "affairenouvelle",
  "prospect",
  "nonassure",
]);

/**
 * Existing (`true`) vs. new business (`false`) from an insured/business-type
 * cell. Empty → undefined (unknown); an unrecognised value is reported and
 * left unknown rather than silently counted as new business.
 */
function parseBusinessType(
  s: string | undefined,
  row: number,
  issues: ImportReport["issues"],
): boolean | undefined {
  const raw = s?.trim();
  if (!raw) return undefined;
  const v = normaliseHeader(raw);
  if (EXISTING_BUSINESS_VALUES.has(v)) return true;
  if (NEW_BUSINESS_VALUES.has(v)) return false;
  issues.push({
    row,
    field: "insured",
    severity: "warning",
    message: `Unrecognised business type '${raw}' left unclassified`,
  });
  return undefined;
}
