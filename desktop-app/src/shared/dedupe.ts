import type { DealershipInput } from "./types";
import { addressKey, businessNameKey } from "./name-normalize";
import { haversineM as haversineMeters } from "./geo";

/**
 * Duplicate detection for imported locations (pure function, used in the
 * renderer). Two entries are considered duplicates if the normalized name
 * matches AND either the normalized address matches or the coordinates are
 * very close to each other (< 150 m, haversine).
 *
 * The first match stays the "original"; later, matching entries are flagged
 * as duplicates (`duplicateOf` references the original's ID).
 */

export const NEAR_METERS = 150;

export interface DedupeResult {
  unique: DealershipInput[];
  duplicates: Array<{ row: DealershipInput; duplicateOf: string }>;
}

export function dedupeDealerships(rows: DealershipInput[]): DedupeResult {
  const unique: DealershipInput[] = [];
  const duplicates: DedupeResult["duplicates"] = [];

  for (const row of rows) {
    const match = unique.find((u) => isDuplicate(u, row));
    if (match) duplicates.push({ row, duplicateOf: match.id });
    else unique.push(row);
  }
  return { unique, duplicates };
}

/**
 * Deduplicates `rows` against sites already in a portfolio and against each
 * other. The existing sites are not compared with one another: two of them
 * can count as duplicates once analysed (same name, coordinates < 150 m
 * apart), and that must neither drop a new row nor be reported as skipped.
 * `unique` holds the accepted new rows only.
 */
export function dedupeNewRows(
  existing: readonly DealershipInput[],
  rows: readonly DealershipInput[],
): DedupeResult {
  const unique: DealershipInput[] = [];
  const duplicates: DedupeResult["duplicates"] = [];
  for (const row of rows) {
    const match =
      existing.find((u) => isDuplicate(u, row)) ??
      unique.find((u) => isDuplicate(u, row));
    if (match) duplicates.push({ row, duplicateOf: match.id });
    else unique.push(row);
  }
  return { unique, duplicates };
}

function isDuplicate(a: DealershipInput, b: DealershipInput): boolean {
  // "Autohaus Müller GmbH" and "Autohaus Mueller" are one business.
  if (businessNameKey(a.name) !== businessNameKey(b.name)) return false;
  if (a.address && b.address && addressKey(a.address) === addressKey(b.address))
    return true;
  if (a.lat != null && a.lon != null && b.lat != null && b.lon != null) {
    return haversineMeters(a.lat, a.lon, b.lat, b.lon) < NEAR_METERS;
  }
  // Same name, but no comparable coordinates/addresses => treat as a duplicate.
  return !a.address && !b.address && a.lat == null && b.lat == null;
}

/** Haversine distance in meters (shared/geo.ts). */
export { haversineMeters };
