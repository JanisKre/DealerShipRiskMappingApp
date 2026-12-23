import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { SettingsSchema, type Settings } from "@shared/types";
import {
  SCHEMA_WITH_SITE_TRIGGER,
  SETTINGS_TABLE_SQL,
  SITE_REMOVED_TRIGGER_SQL,
} from "../../db/database";

/**
 * What a restored backup may bring along. The file can come from somebody
 * else, or can have been changed where it was stored, so it is treated as
 * foreign input:
 *
 * - Triggers and views go. They are code that would run inside the app, for
 *   example rewriting the AI address the moment a key is saved. The app's
 *   one trigger is created anew from its own text, since a foreign one can
 *   carry the same name.
 * - Keys, tokens, server addresses and everything else that decides where
 *   data goes stay as they are on this computer. A stored key is bound to
 *   its server by a plain row next to it, so taking both from the file
 *   would let the file send the key elsewhere.
 */

const SETTINGS_ROW = "app.settings";

/** Rows about data that is in the backup itself (dealer-directory.service). */
const ROWS_FROM_BACKUP = ["dealerDirectory", "dealerDirectoryUpdate"];

/**
 * Settings taken from the backup: they reach no server and hold no secret.
 * A setting that is not listed stays as it is on this computer, so a new one
 * is safe until somebody decides otherwise.
 */
export const SETTINGS_FROM_BACKUP = [
  "language",
  "boundaryEngine",
  "modelWizardDismissed",
  "setupWizardCompleted",
  "parameterTemplates",
  "editorShortName",
  "tableColumns",
] as const satisfies readonly (keyof Settings)[];

type Rows = ReadonlyMap<string, string>;

function readRows(database: Database.Database): Rows {
  const rows = database
    .prepare("SELECT key, value FROM settings")
    .all() as Array<{ key: unknown; value: unknown }>;
  return new Map(
    rows.flatMap(({ key, value }) =>
      typeof key === "string" && typeof value === "string"
        ? [[key, value] as const]
        : [],
    ),
  );
}

/**
 * The settings rows of this computer's database, before it is replaced.
 * Empty when there is none or it cannot be read: a damaged database is a
 * reason to restore a backup, not one to refuse it.
 */
export function readLocalSettings(databasePath: string): Rows {
  if (!existsSync(databasePath)) return new Map();
  let database: Database.Database | null = null;
  try {
    database = new Database(databasePath, { fileMustExist: true });
    return readRows(database);
  } catch (error) {
    console.warn("The current settings could not be read:", error);
    return new Map();
  } finally {
    database?.close();
  }
}

function parseObject(json: string | undefined): Record<string, unknown> {
  if (json === undefined) return {};
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** This computer's settings with the harmless ones of the backup. */
function mergeSettings(
  backup: string | undefined,
  local: string | undefined,
): Settings | null {
  const own = parseObject(local);
  const restored = parseObject(backup);
  const merged = { ...own };
  for (const key of SETTINGS_FROM_BACKUP) {
    delete merged[key];
    if (Object.hasOwn(restored, key)) merged[key] = restored[key];
  }
  // One invalid value would reset every setting to its default.
  for (const candidate of [merged, own]) {
    const parsed = SettingsSchema.safeParse(candidate);
    if (parsed.success) return parsed.data;
  }
  return null;
}

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/**
 * Cleans the checked copy of a backup in place, in one transaction. Throws
 * when the file does not allow it; it must not be used then.
 */
export function cleanRestoredDatabase(path: string, local: Rows): void {
  const database = new Database(path, { fileMustExist: true });
  try {
    // Replacing a table must not cascade into others.
    database.pragma("foreign_keys = OFF");
    const code = database.prepare(
      "SELECT type, name FROM sqlite_master WHERE type IN ('trigger', 'view')",
    );
    database.transaction(() => {
      // Triggers of a view go with it, hence IF EXISTS.
      for (const { type, name } of code.all() as Array<{
        type: "trigger" | "view";
        name: string;
      }>) {
        database.exec(
          `DROP ${type === "view" ? "VIEW" : "TRIGGER"} IF EXISTS ${quoteIdentifier(name)}`,
        );
      }
      if (code.all().length > 0) {
        throw new Error("The backup keeps triggers or views");
      }

      const restored = readRows(database);
      const rows = new Map(local);
      for (const key of ROWS_FROM_BACKUP) {
        rows.delete(key);
        const value = restored.get(key);
        if (value !== undefined) rows.set(key, value);
      }
      const settings = mergeSettings(
        restored.get(SETTINGS_ROW),
        local.get(SETTINGS_ROW),
      );
      rows.delete(SETTINGS_ROW);
      if (settings) rows.set(SETTINGS_ROW, JSON.stringify(settings));

      // Anew, not emptied: the file's own definition could change what is
      // written to it.
      database.exec("DROP TABLE settings");
      database.exec(SETTINGS_TABLE_SQL);
      const insert = database.prepare(
        "INSERT INTO settings (key, value) VALUES (?, ?)",
      );
      for (const [key, value] of rows) insert.run(key, value);

      const version = Number(database.pragma("user_version", { simple: true }));
      if (version >= SCHEMA_WITH_SITE_TRIGGER) {
        database.exec(SITE_REMOVED_TRIGGER_SQL);
      }
    })();
  } finally {
    database.close();
  }
}
