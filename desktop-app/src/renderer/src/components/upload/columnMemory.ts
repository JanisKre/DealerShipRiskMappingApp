import {
  ColumnOverridesSchema,
  type ColumnOverrides,
  type ImportColumn,
} from "@shared/import-fields";

/**
 * Remembers the columns assigned by hand per file layout, so the next file
 * of the same broker needs no assignment. The layout is the list of headers
 * with their type hints: a renamed, added or differently filled column is
 * another layout and starts without an assignment. Kept in this window's
 * storage (headers and field names only, no cell values).
 */
const STORAGE_KEY = "drm-import-columns";
/** Layouts kept; the oldest is forgotten first. */
export const COLUMN_MEMORY_MAX = 30;

interface Remembered {
  layout: string;
  overrides: ColumnOverrides;
}

/** Headers and type hints in file order; the fields are left out. */
export function columnLayout(columns: readonly ImportColumn[]): string {
  return JSON.stringify(columns.map((c) => [c.name.trim(), c.hint]));
}

function readAll(): Remembered[] {
  try {
    const raw: unknown = JSON.parse(
      globalThis.localStorage?.getItem(STORAGE_KEY) ?? "[]",
    );
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((entry: { layout?: unknown; overrides?: unknown }) => {
      const overrides = ColumnOverridesSchema.safeParse(entry?.overrides);
      return typeof entry?.layout === "string" && overrides.success
        ? [{ layout: entry.layout, overrides: overrides.data }]
        : [];
    });
  } catch {
    return [];
  }
}

/** The assignment confirmed last for this layout, or null. */
export function recallColumns(
  columns: readonly ImportColumn[],
): ColumnOverrides | null {
  if (columns.length === 0) return null;
  const layout = columnLayout(columns);
  const found = readAll().find((r) => r.layout === layout)?.overrides;
  if (!found || Object.keys(found).length === 0) return null;
  // Every assigned column has to be in the file.
  const names = new Set(columns.map((c) => c.name));
  return Object.values(found).every((name) => names.has(name)) ? found : null;
}

/** Keeps the assignment of an imported file; an empty one forgets it. */
export function rememberColumns(
  columns: readonly ImportColumn[],
  overrides: ColumnOverrides,
): void {
  if (columns.length === 0) return;
  const layout = columnLayout(columns);
  const others = readAll().filter((r) => r.layout !== layout);
  const next =
    Object.keys(overrides).length > 0
      ? [{ layout, overrides }, ...others]
      : others;
  try {
    globalThis.localStorage?.setItem(
      STORAGE_KEY,
      JSON.stringify(next.slice(0, COLUMN_MEMORY_MAX)),
    );
  } catch {
    // Without storage the next file is assigned by hand, as before.
  }
}
