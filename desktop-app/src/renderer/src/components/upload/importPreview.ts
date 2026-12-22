import type { DealershipInput, ImportIssue } from "@shared/types";
import { dedupeNewRows } from "@shared/dedupe";
import { addressKey } from "@shared/name-normalize";
import type { SiteAnswer } from "@shared/site-questions";
import {
  contractChanges,
  importedAnswerChanges,
  matchRenewalRows,
  type ContractFieldChange,
  type RenewalMatch,
} from "@shared/renewal";

/**
 * Pure part of the import preview: how each parsed row will be placed on
 * the map, which parser notes belong to it, and whether it duplicates a
 * location already in the portfolio or an earlier row of the file.
 */

/** coordinates: from the file · address: geocoded during analysis · missing: neither. */
export type Placement = "coordinates" | "address" | "missing";

export interface PreviewRow {
  row: DealershipInput;
  /** Row in the source file (header = 1), when the parser reported it. */
  sourceRow?: number;
  placement: Placement;
  issues: ImportIssue[];
  /** Name of the portfolio location this row repeats. */
  duplicateOfExisting?: string;
  /** Source row of the earlier file row this one repeats. */
  duplicateOfRow?: number;
  /**
   * Coordinates from the file that cannot be right for a German dealer:
   * outside Germany, or lat/lon swapped (swapping them lands in Germany).
   * Such rows start unticked (UW-06).
   */
  coordinateWarning?: "outsideGermany" | "swapped";
  /**
   * The address carries no German postcode (or one of the wrong length):
   * the geocoder may then place the site in another town, and the hail
   * zone per postcode is missing. Set by `withAddressHints`.
   */
  postcodeWarning?: { kind: "missing" } | { kind: "malformed"; found: string };
  /**
   * Source row of an earlier row at the same address under another name.
   * A hint only (two brands share a lot); the row stays ticked. Set by
   * `withAddressHints`.
   */
  possibleDuplicateOfRow?: number;
  /**
   * Renewal import only: which portfolio site the row updates (and how it
   * was matched), and the contract fields that change, old → new.
   */
  renewal?: {
    match: RenewalMatch;
    existingName?: string;
    changes: ContractFieldChange[];
    /** Hail-protection answers of the file that differ, old → new. */
    answers?: Array<{ before?: SiteAnswer; after: SiteAnswer }>;
  };
  include: boolean;
}

/** How the rows go into the portfolio: added, or updating matched sites. */
export type ImportMode = "add" | "renew";

/**
 * Whether a row can be ticked: it can be placed, or it updates a site that
 * is placed already (a renewal row needs no coordinates of its own).
 */
export function isSelectable(row: PreviewRow): boolean {
  return row.placement !== "missing" || row.renewal?.match.kind === "matched";
}

/** Generous bounding box of Germany (WGS84). */
const GERMANY = { minLat: 47.2, maxLat: 55.1, minLon: 5.8, maxLon: 15.1 };

function inGermany(lat: number, lon: number): boolean {
  return (
    lat >= GERMANY.minLat &&
    lat <= GERMANY.maxLat &&
    lon >= GERMANY.minLon &&
    lon <= GERMANY.maxLon
  );
}

export function coordinateWarning(
  row: DealershipInput,
): PreviewRow["coordinateWarning"] {
  if (row.lat == null || row.lon == null) return undefined;
  if (inGermany(row.lat, row.lon)) return undefined;
  return inGermany(row.lon, row.lat) ? "swapped" : "outsideGermany";
}

export function placement(row: DealershipInput): Placement {
  if (row.lat != null && row.lon != null) return "coordinates";
  if (row.address?.trim()) return "address";
  return "missing";
}

/**
 * Builds the preview rows. Rows that cannot be placed, repeat a portfolio
 * location or repeat an earlier row of the file start unticked: the
 * analysis could not place the first, and the import skips repeats anyway.
 */
export function buildPreviewRows(
  rows: DealershipInput[],
  rowNumbers: number[] | undefined,
  issues: ImportIssue[],
  existing: DealershipInput[],
  mode: ImportMode = "add",
): PreviewRow[] {
  if (mode === "renew")
    return buildRenewalRows(rows, rowNumbers, issues, existing);
  const issuesByRow = new Map<number, ImportIssue[]>();
  for (const issue of issues) {
    issuesByRow.set(issue.row, [...(issuesByRow.get(issue.row) ?? []), issue]);
  }
  const existingById = new Map(existing.map((d) => [d.id, d]));
  const sourceRowById = new Map(
    rows.map((row, index) => [row.id, rowNumbers?.[index]]),
  );
  const duplicateOf = new Map(
    dedupeNewRows(existing, rows).duplicates.map((dup) => [
      dup.row.id,
      dup.duplicateOf,
    ]),
  );

  return rows.map((row, index) => {
    const sourceRow = rowNumbers?.[index];
    const original = duplicateOf.get(row.id);
    const existingMatch = original ? existingById.get(original) : undefined;
    const fileMatch =
      original && !existingMatch ? sourceRowById.get(original) : undefined;
    const where = placement(row);
    const warning = coordinateWarning(row);
    return {
      row,
      ...(sourceRow != null ? { sourceRow } : {}),
      placement: where,
      issues: sourceRow != null ? (issuesByRow.get(sourceRow) ?? []) : [],
      ...(existingMatch ? { duplicateOfExisting: existingMatch.name } : {}),
      ...(fileMatch != null ? { duplicateOfRow: fileMatch } : {}),
      ...(warning ? { coordinateWarning: warning } : {}),
      include:
        where !== "missing" &&
        !existingMatch &&
        fileMatch == null &&
        warning == null,
    };
  });
}

/**
 * Preview of a renewal: matched rows update their site (ticked, with the
 * changes listed), rows matching several sites stay unticked, the rest are
 * new sites under the usual rules (placement, duplicates, coordinates).
 */
function buildRenewalRows(
  rows: DealershipInput[],
  rowNumbers: number[] | undefined,
  issues: ImportIssue[],
  existing: DealershipInput[],
): PreviewRow[] {
  const matches = matchRenewalRows(rows, existing);
  const existingById = new Map(existing.map((d) => [d.id, d]));
  const unmatchedAt = rows.flatMap((_, i) =>
    matches[i].kind === "none" ? [i] : [],
  );
  const unmatchedIndex = new Map(unmatchedAt.map((at, i) => [rows[at].id, i]));
  const freshRows = buildPreviewRows(
    unmatchedAt.map((at) => rows[at]),
    rowNumbers ? unmatchedAt.map((at) => rowNumbers[at]) : undefined,
    issues,
    existing,
  );
  const issuesByRow = new Map<number, ImportIssue[]>();
  for (const issue of issues) {
    issuesByRow.set(issue.row, [...(issuesByRow.get(issue.row) ?? []), issue]);
  }
  return rows.map((row, index) => {
    const match = matches[index];
    if (match.kind === "none") {
      const fresh = freshRows[unmatchedIndex.get(row.id) ?? 0];
      return { ...fresh, renewal: { match, changes: [] } };
    }
    const sourceRow = rowNumbers?.[index];
    const site =
      match.kind === "matched" ? existingById.get(match.existingId) : undefined;
    const answers = site ? importedAnswerChanges(site, row) : [];
    return {
      row,
      ...(sourceRow != null ? { sourceRow } : {}),
      placement: placement(row),
      issues: sourceRow != null ? (issuesByRow.get(sourceRow) ?? []) : [],
      renewal: {
        match,
        ...(site ? { existingName: site.name } : {}),
        changes: site ? contractChanges(site, row) : [],
        ...(answers.length > 0 ? { answers } : {}),
      },
      include: match.kind === "matched",
    };
  });
}

const POSTCODE_5 = /(?<!\d)\d{5}(?!\d)/;
/** A number of another length where a postcode stands: before a word. */
const POSTCODE_OTHER = /(?:^|[\s,-])(\d{4}|\d{6,8})(?=\s+\p{L})/u;

/** Whether an address lacks a five-digit postcode (see PreviewRow). */
export function postcodeWarning(
  address: string | undefined,
): PreviewRow["postcodeWarning"] {
  const text = address?.trim();
  if (!text || POSTCODE_5.test(text)) return undefined;
  const other = POSTCODE_OTHER.exec(text)?.[1];
  return other ? { kind: "malformed", found: other } : { kind: "missing" };
}

/**
 * Hints read from the address text, so an inline correction clears them:
 * postcode, and an earlier row at the same address. A postcode missing in
 * one of the two addresses does not tell them apart; an address without
 * any house number is no address to compare. Matched renewal rows are
 * placed by their site and get no hints.
 */
export function withAddressHints(rows: PreviewRow[]): PreviewRow[] {
  const earlier = new Map<
    string,
    Array<{ postcode?: string; sourceRow: number }>
  >();
  return rows.map((row) => {
    const {
      postcodeWarning: _postcode,
      possibleDuplicateOfRow: _duplicate,
      ...rest
    } = row;
    const address = row.row.address ?? "";
    const postcode = POSTCODE_5.exec(address)?.[0];
    const key = addressKey(address.replace(POSTCODE_5, " "));
    let duplicate: number | undefined;
    if (/\d/.test(key)) {
      const seen = earlier.get(key) ?? [];
      duplicate = seen.find(
        (e) =>
          e.postcode === postcode || e.postcode == null || postcode == null,
      )?.sourceRow;
      if (row.sourceRow != null)
        earlier.set(key, [...seen, { postcode, sourceRow: row.sourceRow }]);
    }
    if (placedByExistingSite(row)) return rest;
    const warning = postcodeWarning(row.row.address);
    return {
      ...rest,
      ...(warning ? { postcodeWarning: warning } : {}),
      // A sure duplicate is said once, not twice.
      ...(duplicate != null &&
      row.duplicateOfRow == null &&
      row.duplicateOfExisting == null
        ? { possibleDuplicateOfRow: duplicate }
        : {}),
    };
  });
}

/** True when the row deserves a look before importing. */
export function needsAttention(row: PreviewRow): boolean {
  if (row.renewal?.match.kind === "ambiguous") return true;
  // A matched renewal row is placed by its site; only parser notes count.
  if (row.renewal?.match.kind === "matched") return row.issues.length > 0;
  return (
    row.placement === "missing" ||
    row.coordinateWarning != null ||
    row.postcodeWarning != null ||
    row.possibleDuplicateOfRow != null ||
    row.issues.length > 0 ||
    row.duplicateOfExisting != null ||
    row.duplicateOfRow != null
  );
}

/** A matched renewal row is placed by its existing site, not geocoded. */
export function placedByExistingSite(row: PreviewRow): boolean {
  return row.renewal?.match.kind === "matched";
}

/** What the address check found for a row, as far as the flag needs it. */
export type AddressCheckResult =
  | { state: "checking" }
  | { state: "found"; label: string }
  | { state: "notFound" }
  | { state: "error" };

/**
 * True when the row is listed under "only with hints": its own notes, or
 * an address check that did not find the building. A matched renewal row
 * shows its match instead of a placement, so only its own notes count; a
 * hint nobody can see in the row must not flag it.
 */
export function isFlagged(
  row: PreviewRow,
  check: AddressCheckResult | undefined,
): boolean {
  if (needsAttention(row)) return true;
  if (placedByExistingSite(row)) return false;
  return (
    check?.state === "notFound" ||
    (check?.state === "found" &&
      geocodePrecision(row.row.address ?? "", check.label).kind !== "exact")
  );
}

/** Applies an inline edit of name or address and re-derives the placement. */
export function editPreviewRow(
  row: PreviewRow,
  patch: { name?: string; address?: string },
): PreviewRow {
  const name = patch.name?.trim();
  const address = patch.address?.trim();
  const next: DealershipInput = {
    ...row.row,
    ...(name ? { name } : {}),
    ...(patch.address !== undefined ? { address: address || undefined } : {}),
  };
  const where = placement(next);
  return {
    ...row,
    row: next,
    placement: where,
    include:
      where === "missing" && row.renewal?.match.kind !== "matched"
        ? false
        : row.include,
  };
}

/** Parser notes of rows that were dropped (no name, repeated rows, …). */
export function skippedIssues(
  issues: ImportIssue[],
  rowNumbers: number[] | undefined,
): ImportIssue[] {
  const kept = new Set(rowNumbers ?? []);
  return issues.filter((issue) => !kept.has(issue.row));
}

/**
 * How closely a geocoder hit matches the address it was asked for, from
 * the label alone: a hit in another postcode, or one on the street without
 * the house number, places the site only roughly. Such sites often end up
 * with an estimated circle instead of a parcel, so the preview says so
 * before the import.
 */
export type GeocodePrecision =
  | { kind: "exact" }
  | { kind: "streetOnly"; houseNumber: string }
  | { kind: "postcodeDiffers"; requested: string; found: string };

const POSTCODE = /\b\d{5}\b/g;

export function geocodePrecision(
  address: string,
  label: string,
): GeocodePrecision {
  const requested = address.match(POSTCODE)?.[0];
  const found = label.match(POSTCODE)?.at(-1);
  if (requested && found && requested !== found)
    return { kind: "postcodeDiffers", requested, found };
  // A house number is a short number token outside the postcode ("100",
  // "5a"); a road like "B19" has none.
  const houseNumber = address
    .replace(POSTCODE, " ")
    .match(/(?:^|[\s,])(\d{1,4}\s?[a-z]?)(?=$|[\s,])/i)?.[1]
    ?.trim();
  if (!houseNumber) return { kind: "exact" };
  // Nominatim leads with the house number when it found the building, or
  // with the building's name and then the number ("Autohaus Beispiel, 130,
  // Hauptstraße, …"). After a name only the requested number counts.
  const [first = "", second = ""] = label.split(",");
  const plain = (text: string): string => text.replace(/\s/g, "").toLowerCase();
  const buildingFound =
    /^\s*\d{1,4}\s?[a-z]?\s*$/i.test(first) ||
    plain(second) === plain(houseNumber);
  return buildingFound
    ? { kind: "exact" }
    : { kind: "streetOnly", houseNumber };
}
