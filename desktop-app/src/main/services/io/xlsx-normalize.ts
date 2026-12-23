import { posix } from "node:path";
import { readZipEntries, writeZip, ZIP_MAX_TOTAL_BYTES } from "./zip";

/**
 * Some spreadsheet writers (the Microsoft Open XML SDK and tools built on
 * it) put a namespace prefix on every SpreadsheetML element —
 * `<x:workbook>`, `<x:row>` — instead of a default namespace. That is valid
 * OOXML and Excel opens it, but exceljs only recognises unprefixed names
 * and fails with "Cannot read properties of undefined (reading 'sheets')".
 * These helpers rewrite such parts to the default namespace before the
 * workbook is loaded. The same writers use absolute part paths in their
 * relationships (`Target="/xl/tables/table1.xml"`), which exceljs cannot
 * resolve either; those become relative. Other files pass through untouched.
 */

const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
// Fixed patterns only: namespace URIs and prefixes are compared as plain
// strings, never interpolated into a regular expression.
const NS_DECLARATION = /xmlns:([A-Za-z_][\w.-]*)="([^"]*)"/g;
const PREFIXED_TAG = /<(\/?)([A-Za-z_][\w.-]*):/g;

/** Rewrites one XML part to use the default SpreadsheetML namespace. */
export function normalizeSpreadsheetXml(xml: string): string {
  const text = xml.replace(/^\uFEFF/, "");
  const prefixes = new Set(
    [...text.matchAll(NS_DECLARATION)]
      .filter((m) => m[2] === MAIN_NS)
      .map((m) => m[1]),
  );
  if (prefixes.size === 0) return xml;
  return text
    .replace(PREFIXED_TAG, (tag, slash: string, prefix: string) =>
      prefixes.has(prefix) ? `<${slash}` : tag,
    )
    .replace(NS_DECLARATION, (decl, prefix: string, uri: string) =>
      prefixes.has(prefix) && uri === MAIN_NS ? `xmlns="${MAIN_NS}"` : decl,
    );
}

/**
 * Makes absolute internal relationship targets relative to the part the
 * `.rels` file belongs to ("xl/worksheets/_rels/sheet1.xml.rels" +
 * "/xl/tables/table1.xml" → "../tables/table1.xml"). External links stay.
 */
export function normalizeRelationships(xml: string, relsPath: string): string {
  // "<dir>/_rels/<part>.rels" belongs to "<dir>/<part>"; targets resolve
  // against "<dir>".
  const baseDir = posix.dirname(posix.dirname(relsPath.replace(/^\//, "")));
  return xml.replace(/<Relationship\b[^>]*>/g, (tag) => {
    if (/TargetMode="External"/.test(tag)) return tag;
    return tag.replace(/Target="\/([^"]*)"/, (_, target: string) => {
      const relative = posix.relative(baseDir === "." ? "" : baseDir, target);
      return `Target="${relative}"`;
    });
  });
}

/**
 * Returns an XLSX package exceljs can read: unchanged when no part uses a
 * prefixed SpreadsheetML namespace, otherwise repacked with those parts
 * rewritten. Throws for anything our ZIP reader refuses: handed on, it would
 * be unpacked by exceljs without the reader's limits. A long table is one
 * large part, so only the limit for the whole package applies.
 */
export function normalizeXlsx(buffer: Buffer): Buffer {
  let changed = false;
  const files = readZipEntries(buffer, ZIP_MAX_TOTAL_BYTES).map((entry) => {
    const data = entry.read();
    const isRels = /\.rels$/i.test(entry.name);
    if (!isRels && !/\.xml$/i.test(entry.name))
      return { name: entry.name, data };
    const xml = data.toString("utf8");
    const normalized = isRels
      ? normalizeRelationships(xml, entry.name)
      : normalizeSpreadsheetXml(xml);
    if (normalized === xml) return { name: entry.name, data };
    changed = true;
    return { name: entry.name, data: Buffer.from(normalized, "utf8") };
  });
  return changed ? writeZip(files) : buffer;
}
