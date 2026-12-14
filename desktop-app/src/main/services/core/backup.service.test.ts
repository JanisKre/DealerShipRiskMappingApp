import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
  dialog: {},
}));
vi.mock("./settings.service", () => ({ getSettings: () => ({}) }));

import Database from "better-sqlite3";
import { migrateDatabase, SCHEMA_VERSION } from "../../db/database";
import {
  applyPendingRestore,
  checkBackupFile,
  DATABASE_FILE,
  prepareRestore,
  RESTORE_PENDING_FILE,
  scheduleRestore,
  writeBackup,
} from "./backup.service";

let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
});

function tempDir(): string {
  dir = mkdtempSync(join(tmpdir(), "drm-backup-"));
  return dir;
}

/** A database of this app at the current schema, with `portfolios` rows. */
function appDatabase(path: string, portfolios = 1): void {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  migrateDatabase(db, 0, { openCache: () => new Database(":memory:") });
  const insert = db.prepare(
    "INSERT INTO sessions (id, name, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)",
  );
  for (let i = 0; i < portfolios; i++) {
    insert.run(`p${i}`, `Portfolio ${i}`, "2026-12-01", "2026-12-01", "[]");
  }
  db.close();
}

describe("checkBackupFile", () => {
  it("accepts a database of this app and counts its portfolios", () => {
    const path = join(tempDir(), "ok.db");
    appDatabase(path, 2);
    expect(checkBackupFile(path)).toEqual({
      ok: true,
      schemaVersion: SCHEMA_VERSION,
      portfolios: 2,
    });
  });

  it("rejects a file that is not a SQLite database", () => {
    const path = join(tempDir(), "notes.db");
    writeFileSync(path, "hello, this is not a database at all");
    expect(checkBackupFile(path)).toEqual({
      ok: false,
      problem: "not-a-database",
    });
  });

  it("rejects another program's SQLite database", () => {
    const path = join(tempDir(), "other.db");
    const db = new Database(path);
    db.exec("CREATE TABLE photos (id INTEGER)");
    db.pragma("user_version = 3");
    db.close();
    expect(checkBackupFile(path)).toMatchObject({
      ok: false,
      problem: "not-this-app",
    });
  });

  it("rejects a schema newer than this build supports", () => {
    const path = join(tempDir(), "newer.db");
    appDatabase(path);
    const db = new Database(path);
    db.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    db.close();
    expect(checkBackupFile(path)).toEqual({
      ok: false,
      problem: "newer-schema",
      schemaVersion: SCHEMA_VERSION + 1,
    });
  });

  it("accepts an older schema (migrated on the next start)", () => {
    const path = join(tempDir(), "older.db");
    const db = new Database(path);
    migrateDatabase(db, 0, { toVersion: 2 });
    db.close();
    expect(checkBackupFile(path)).toMatchObject({ ok: true, schemaVersion: 2 });
  });
});

describe("writeBackup", () => {
  it("writes a standalone copy of the open database", async () => {
    const root = tempDir();
    const live = join(root, DATABASE_FILE);
    appDatabase(live, 3);
    const db = new Database(live);
    const target = join(root, "backup.db");
    await writeBackup(db, target);
    db.close();
    expect(existsSync(`${target}-wal`)).toBe(false);
    expect(existsSync(`${target}.partial`)).toBe(false);
    expect(checkBackupFile(target)).toMatchObject({ ok: true, portfolios: 3 });
  });
});

describe("restore", () => {
  it("swaps the database on the next start and keeps the old one", () => {
    const root = tempDir();
    appDatabase(join(root, DATABASE_FILE), 1);
    const source = join(root, "chosen.db");
    appDatabase(source, 4);

    expect(prepareRestore(source, root)).toMatchObject({
      ok: true,
      portfolios: 4,
    });
    scheduleRestore(root);
    expect(existsSync(join(root, RESTORE_PENDING_FILE))).toBe(true);

    const outcome = applyPendingRestore(
      root,
      SCHEMA_VERSION,
      new Date("2026-12-14T10:00:00Z"),
    );
    expect(outcome.applied).toBe(true);
    expect(outcome.keptAs).toContain(
      `${DATABASE_FILE}.backup-2026-12-14T10-00-00-000Z-before-restore`,
    );
    expect(checkBackupFile(join(root, DATABASE_FILE))).toMatchObject({
      portfolios: 4,
    });
    expect(checkBackupFile(outcome.keptAs!)).toMatchObject({ portfolios: 1 });
    expect(existsSync(join(root, RESTORE_PENDING_FILE))).toBe(false);
  });

  it("refuses a file that fails the check and leaves no candidate", () => {
    const root = tempDir();
    const source = join(root, "chosen.db");
    writeFileSync(source, "not a database");
    expect(prepareRestore(source, root)).toEqual({
      ok: false,
      problem: "not-a-database",
    });
    expect(readdirSync(root).filter((n) => n.includes("restore"))).toEqual([]);
  });

  it("drops a pending restore that is newer than this build", () => {
    const root = tempDir();
    appDatabase(join(root, DATABASE_FILE), 1);
    const source = join(root, "chosen.db");
    appDatabase(source, 2);
    prepareRestore(source, root);
    scheduleRestore(root);
    // An older build started instead of the one that scheduled it.
    const outcome = applyPendingRestore(root, SCHEMA_VERSION - 1);
    expect(outcome).toEqual({ applied: false, problem: "newer-schema" });
    expect(checkBackupFile(join(root, DATABASE_FILE))).toMatchObject({
      portfolios: 1,
    });
    expect(existsSync(join(root, RESTORE_PENDING_FILE))).toBe(false);
  });

  it("does nothing without a pending restore", () => {
    expect(applyPendingRestore(tempDir())).toEqual({ applied: false });
  });
});
