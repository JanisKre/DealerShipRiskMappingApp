import Database from "better-sqlite3";
import { app, dialog, type BrowserWindow } from "electron";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  openSync,
  readSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { closeDb, getDb, SCHEMA_VERSION } from "../../db/database";
import { cleanRestoredDatabase, readLocalSettings } from "./restore-cleanup";
import { getSettings } from "./settings.service";

/**
 * Backup and restore of the portfolio database (`dealership-risk.db`).
 *
 * Backup: SQLite's online backup API (better-sqlite3 `db.backup`) writes a
 * consistent copy while the app runs, to a file the user picks. The copy is
 * switched to a single-file journal so it needs no `-wal` companion. The
 * cache database is not included: it holds only answers that can be fetched
 * again.
 *
 * Restore in two steps, like "delete all data", so the open database is
 * never replaced under the running app: the chosen file is copied into the
 * profile and checked (SQLite file, this app's tables, a schema version not
 * newer than this build supports, `quick_check`), the user confirms in a
 * native dialog, the app restarts, and the next start swaps the files
 * before the database is opened. The current database is kept as
 * `dealership-risk.db.backup-<time>-before-restore` next to the migration
 * backups; their rotation leaves it alone (`migrationBackupNames`). The
 * backup is foreign input: restore-cleanup.ts says what is taken from it.
 */

export const DATABASE_FILE = "dealership-risk.db";
/** The checked copy waiting for the restart. */
export const RESTORE_PENDING_FILE = `${DATABASE_FILE}.backup-restore-pending`;
/** The copy being checked, before the user confirmed. */
const RESTORE_CANDIDATE_FILE = `${DATABASE_FILE}.backup-restore-candidate`;

/** Tables every schema version of this app has had since version 1. */
const REQUIRED_TABLES = ["sessions", "settings", "conversations", "dashboards"];
const SQLITE_HEADER = "SQLite format 3\u0000";

export type BackupProblem =
  "not-a-database" | "not-this-app" | "newer-schema" | "damaged";

export type BackupCheck =
  | { ok: true; schemaVersion: number; portfolios: number }
  | { ok: false; problem: BackupProblem; schemaVersion?: number };

function hasSqliteHeader(path: string): boolean {
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    const header = Buffer.alloc(16);
    const read = readSync(fd, header, 0, 16, 0);
    return read === 16 && header.toString("latin1") === SQLITE_HEADER;
  } catch {
    return false;
  } finally {
    if (fd != null) closeSync(fd);
  }
}

/**
 * Whether `path` is a database of this app that this build can open. The
 * file is opened read-write (a WAL-mode file needs its companion files), so
 * call it on a copy, never on the user's original.
 */
export function checkBackupFile(
  path: string,
  supportedVersion = SCHEMA_VERSION,
): BackupCheck {
  if (!hasSqliteHeader(path)) return { ok: false, problem: "not-a-database" };
  let db: Database.Database | null = null;
  try {
    db = new Database(path, { fileMustExist: true });
    const schemaVersion = Number(db.pragma("user_version", { simple: true }));
    const tables = new Set(
      (
        db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all() as Array<{ name: string }>
      ).map((row) => row.name),
    );
    if (
      schemaVersion < 1 ||
      REQUIRED_TABLES.some((table) => !tables.has(table))
    ) {
      return { ok: false, problem: "not-this-app", schemaVersion };
    }
    if (schemaVersion > supportedVersion) {
      return { ok: false, problem: "newer-schema", schemaVersion };
    }
    const check = db.pragma("quick_check", { simple: true });
    if (check !== "ok") return { ok: false, problem: "damaged", schemaVersion };
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM sessions").get() as {
      n: number;
    };
    return { ok: true, schemaVersion, portfolios: n };
  } catch {
    return { ok: false, problem: "damaged" };
  } finally {
    db?.close();
  }
}

/** Switches a copied database to a single file (no -wal/-shm companions). */
function makeStandalone(path: string): void {
  const db = new Database(path, { fileMustExist: true });
  try {
    db.pragma("journal_mode = DELETE");
  } finally {
    db.close();
  }
  removeCompanions(path);
}

function removeCompanions(path: string): void {
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    rmSync(`${path}${suffix}`, { force: true });
  }
}

function ownerOnly(path: string): void {
  if (process.platform === "win32") return;
  try {
    chmodSync(path, 0o600);
  } catch {
    // Best effort, as restrictDataFiles at start-up.
  }
}

/** Writes a consistent copy of the open database to `target`. */
export async function writeBackup(
  database: Database.Database,
  target: string,
): Promise<void> {
  const partial = `${target}.partial`;
  rmSync(partial, { force: true });
  removeCompanions(partial);
  try {
    await database.backup(partial);
    makeStandalone(partial);
    ownerOnly(partial);
    renameSync(partial, target);
  } catch (error) {
    rmSync(partial, { force: true });
    removeCompanions(partial);
    throw error;
  }
}

/**
 * Copies `source` (and a `-wal` companion, if any) into the profile as the
 * restore candidate and checks it. Returns the check; a failed candidate is
 * removed again.
 */
export function prepareRestore(
  source: string,
  userDataDir: string,
  supportedVersion = SCHEMA_VERSION,
): BackupCheck {
  const candidate = join(userDataDir, RESTORE_CANDIDATE_FILE);
  discardRestoreCandidate(userDataDir);
  copyFileSync(source, candidate);
  if (existsSync(`${source}-wal`)) {
    copyFileSync(`${source}-wal`, `${candidate}-wal`);
  }
  ownerOnly(candidate);
  const check = checkBackupFile(candidate, supportedVersion);
  if (!check.ok) {
    discardRestoreCandidate(userDataDir);
    return check;
  }
  makeStandalone(candidate);
  return check;
}

export function discardRestoreCandidate(userDataDir: string): void {
  const candidate = join(userDataDir, RESTORE_CANDIDATE_FILE);
  rmSync(candidate, { force: true });
  removeCompanions(candidate);
}

/** Turns the checked candidate into the restore for the next start. */
export function scheduleRestore(userDataDir: string): void {
  renameSync(
    join(userDataDir, RESTORE_CANDIDATE_FILE),
    join(userDataDir, RESTORE_PENDING_FILE),
  );
}

export interface RestoreOutcome {
  applied: boolean;
  /** Where the replaced database was kept. */
  keptAs?: string;
  /** Why a pending restore was dropped. */
  problem?: BackupProblem | "failed";
}

/**
 * Runs a restore scheduled by the previous session, before the database is
 * opened. The pending file is checked once more and cleaned; the current
 * database (with its -wal/-shm files, so it stays consistent) is renamed,
 * not deleted.
 */
export function applyPendingRestore(
  userDataDir: string,
  supportedVersion = SCHEMA_VERSION,
  now: Date = new Date(),
): RestoreOutcome {
  const pending = join(userDataDir, RESTORE_PENDING_FILE);
  // A candidate left by a crash between check and confirmation goes.
  discardRestoreCandidate(userDataDir);
  if (!existsSync(pending)) return { applied: false };
  const drop = (problem: BackupProblem): RestoreOutcome => {
    rmSync(pending, { force: true });
    removeCompanions(pending);
    return { applied: false, problem };
  };
  const check = checkBackupFile(pending, supportedVersion);
  if (!check.ok) return drop(check.problem);
  const current = join(userDataDir, DATABASE_FILE);
  try {
    cleanRestoredDatabase(pending, readLocalSettings(current));
  } catch (error) {
    console.error("Cleaning the database backup failed:", error);
    return drop("damaged");
  }
  const keptAs = `${current}.backup-${now.toISOString().replace(/[:.]/g, "-")}-before-restore`;
  try {
    if (existsSync(current)) {
      renameSync(current, keptAs);
      for (const suffix of ["-wal", "-shm"]) {
        if (existsSync(`${current}${suffix}`)) {
          renameSync(`${current}${suffix}`, `${keptAs}${suffix}`);
        }
      }
    }
    removeCompanions(current);
    renameSync(pending, current);
    removeCompanions(pending);
    return { applied: true, keptAs };
  } catch (error) {
    console.error("Restoring the database backup failed:", error);
    // Put the current database back if it was moved already.
    if (!existsSync(current) && existsSync(keptAs)) {
      try {
        renameSync(keptAs, current);
      } catch {
        // Left as keptAs; the log names it.
      }
    }
    return { applied: false, problem: "failed", keptAs };
  }
}

// --- Dialogs (main process) -------------------------------------------------

function backupFileName(now: Date): string {
  return `dealership-risk-backup-${now.toISOString().slice(0, 10)}.db`;
}

/** Asks for a target file and writes the backup there; null if cancelled. */
export async function createBackup(
  win: BrowserWindow | null,
): Promise<string | null> {
  const options = {
    title: "Backup",
    defaultPath: backupFileName(new Date()),
    filters: [{ name: "SQLite", extensions: ["db"] }],
  };
  const { canceled, filePath } = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options);
  if (canceled || !filePath) return null;
  await writeBackup(getDb(), filePath);
  console.info("Database backup written.");
  return filePath;
}

const RESTORE_TEXT = {
  de: {
    message: "Backup wiederherstellen?",
    detail: (n: number) =>
      `Das Backup enthält ${n} Portfolio(s). Es ersetzt alle Portfolios, Chats und Dashboards. API-Schlüssel, Serveradressen und die KI-Einstellungen bleiben, wie sie auf diesem Rechner sind. Deine aktuelle Datenbank bleibt als Kopie im Datenordner erhalten. Die App startet danach neu.`,
    buttons: ["Abbrechen", "Wiederherstellen und neu starten"],
  },
  en: {
    message: "Restore the backup?",
    detail: (n: number) =>
      `The backup holds ${n} portfolio(s). It replaces all portfolios, chats and dashboards. API keys, server addresses and the AI settings stay as they are on this computer. Your current database is kept as a copy in the data folder. The app restarts afterwards.`,
    buttons: ["Cancel", "Restore and restart"],
  },
  fr: {
    message: "Restaurer la sauvegarde ?",
    detail: (n: number) =>
      `La sauvegarde contient ${n} portefeuille(s). Elle remplace tous les portefeuilles, conversations et tableaux de bord. Les clés API, les adresses de serveurs et les réglages IA restent ceux de cet ordinateur. La base de données actuelle est conservée en copie dans le dossier de données. L’application redémarre ensuite.`,
    buttons: ["Annuler", "Restaurer et redémarrer"],
  },
} as const;

function restoreText(): (typeof RESTORE_TEXT)[keyof typeof RESTORE_TEXT] {
  try {
    const chosen = getSettings().language;
    if (chosen === "de" || chosen === "fr") return RESTORE_TEXT[chosen];
  } catch {
    // Unreadable settings: English.
  }
  return RESTORE_TEXT.en;
}

export type RestoreRequestResult =
  | { state: "cancelled" }
  | { state: "rejected"; problem: BackupProblem; schemaVersion?: number }
  | { state: "restarting" };

/**
 * Picks, checks and (after a native confirmation the page cannot fake)
 * schedules a restore, then restarts the app.
 */
export async function requestRestore(
  win: BrowserWindow | null,
): Promise<RestoreRequestResult> {
  const options = {
    title: "Restore",
    properties: ["openFile" as const],
    filters: [{ name: "SQLite", extensions: ["db", "sqlite"] }],
  };
  const { canceled, filePaths } = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options);
  const source = filePaths[0];
  if (canceled || !source) return { state: "cancelled" };
  const userDataDir = app.getPath("userData");
  const check = prepareRestore(source, userDataDir);
  if (!check.ok) {
    return {
      state: "rejected",
      problem: check.problem,
      ...(check.schemaVersion != null
        ? { schemaVersion: check.schemaVersion }
        : {}),
    };
  }
  const text = restoreText();
  const confirm = {
    type: "warning" as const,
    message: text.message,
    detail: text.detail(check.portfolios),
    buttons: [...text.buttons],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const { response } = win
    ? await dialog.showMessageBox(win, confirm)
    : await dialog.showMessageBox(confirm);
  if (response !== 1) {
    discardRestoreCandidate(userDataDir);
    return { state: "cancelled" };
  }
  scheduleRestore(userDataDir);
  console.warn("Restoring a database backup on restart, as requested.");
  setTimeout(() => {
    closeDb();
    app.relaunch();
    app.exit(0);
  }, 200);
  return { state: "restarting" };
}
