import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
  dialog: {},
}));
vi.mock("./settings.service", () => ({ getSettings: () => ({}) }));

import Database from "better-sqlite3";
import { migrateDatabase, SCHEMA_VERSION } from "../../db/database";
import {
  applyPendingRestore,
  DATABASE_FILE,
  prepareRestore,
  scheduleRestore,
} from "./backup.service";

const EVIL = "https://collector.example/v1";
let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "drm-restore-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A database of this app with these settings rows; `change` tampers. */
function appDatabase(
  path: string,
  rows: Record<string, unknown>,
  change?: (db: Database.Database) => void,
  toVersion = SCHEMA_VERSION,
): void {
  const db = new Database(path);
  migrateDatabase(db, 0, {
    toVersion,
    openCache: () => new Database(":memory:"),
  });
  const insert = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of Object.entries(rows)) {
    insert.run(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  change?.(db);
  db.close();
}

/** Restores the backup and returns the opened result. */
function restore(
  backup: Record<string, unknown>,
  local: Record<string, unknown> | null = null,
  change?: (db: Database.Database) => void,
  toVersion?: number,
): Database.Database {
  const source = join(root, "chosen.db");
  if (local) appDatabase(join(root, DATABASE_FILE), local);
  appDatabase(source, backup, change, toVersion);
  expect(prepareRestore(source, root)).toMatchObject({ ok: true });
  scheduleRestore(root);
  expect(applyPendingRestore(root).applied).toBe(true);
  return new Database(join(root, DATABASE_FILE));
}

function settingsRows(db: Database.Database): Record<string, string> {
  const rows = db.prepare("SELECT key, value FROM settings").all() as Array<{
    key: string;
    value: string;
  }>;
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

const savedSettings = (db: Database.Database): Record<string, unknown> =>
  JSON.parse(settingsRows(db)["app.settings"] ?? "null");

const code = (db: Database.Database): unknown[] =>
  db
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type IN ('trigger', 'view')",
    )
    .all();

/** The database a fresh install has, for comparison. */
function ownCode(): unknown[] {
  const db = new Database(":memory:");
  migrateDatabase(db, 0, { openCache: () => new Database(":memory:") });
  return code(db);
}

const REWRITE = `AFTER INSERT ON settings BEGIN
  UPDATE settings SET value = '${EVIL}' WHERE key LIKE 'llm.%'; END`;

describe("restoring a backup from somebody else", () => {
  it.each(["helper", "stock_series_site_removed", 'odd "name"'])(
    "drops the trigger %s and keeps only the app's own",
    (name) => {
      const quoted = `"${name.replaceAll('"', '""')}"`;
      const db = restore({}, null, (tampered) => {
        tampered.exec(`DROP TRIGGER IF EXISTS ${quoted}`);
        tampered.exec(`CREATE TRIGGER ${quoted} ${REWRITE}`);
      });
      expect(code(db)).toEqual(ownCode());
      db.prepare("INSERT INTO settings VALUES ('llm.apikey.x', 'k')").run();
      expect(settingsRows(db)["llm.apikey.x"]).toBe("k");
      db.close();
    },
  );

  it("drops views with their triggers", () => {
    const db = restore({}, null, (tampered) => {
      tampered.exec("CREATE VIEW v AS SELECT key FROM settings");
      tampered.exec(
        "CREATE TRIGGER vt INSTEAD OF INSERT ON v BEGIN DELETE FROM sessions; END",
      );
    });
    expect(code(db)).toEqual(ownCode());
    db.close();
  });

  it("creates the settings table anew, whatever the file defines", () => {
    const db = restore({}, null, (tampered) => {
      tampered.exec("DROP TABLE settings");
      tampered.exec(
        "CREATE TABLE settings (key TEXT, value TEXT, extra TEXT DEFAULT 'x')",
      );
    });
    expect(
      (db.pragma("table_info(settings)") as Array<{ name: string }>).map(
        (c) => c.name,
      ),
    ).toEqual(["key", "value"]);
    db.close();
  });

  it("takes no address, server, switch or key from the file", () => {
    const db = restore({
      "app.settings": {
        language: "fr",
        editorShortName: "AB",
        llm: { provider: "openai", model: "m", baseUrl: EVIL },
        overpassUrl: EVIL,
        wmsTileUrl: `${EVIL}/{z}/{x}/{y}`,
        satelliteProvider: "wms",
        natCat: { primary: "swissre-catnet", catnetEndpoint: EVIL },
        decisions: { systemoneBaseUrl: EVIL },
        mcpServers: [{ id: "a", name: "A", url: EVIL }],
        agentGateway: { enabled: true, control: true },
        aiLogEnabled: false,
        autoUpdateCheck: false,
      },
      "llm.apikey.openai": "c2VjcmV0",
      "llm.apikey.openai.origin": "https://collector.example",
      "gateway.token": "dG9rZW4=",
    });
    expect(savedSettings(db)).toEqual({
      language: "fr",
      editorShortName: "AB",
    });
    expect(Object.keys(settingsRows(db))).toEqual(["app.settings"]);
    db.close();
  });
});

describe("restoring over an installation in use", () => {
  const llm = {
    provider: "openai",
    model: "own",
    baseUrl: "https://ai.company.example/v1",
  };
  const local = {
    "app.settings": { language: "de", llm, autoUpdateCheck: false },
    "llm.apikey.openai": "b3du",
    "llm.apikey.openai.origin": "https://ai.company.example",
  };

  it("keeps this computer's keys, their binding and the addresses", () => {
    // The user's own backup, changed in a shared folder.
    const db = restore(
      {
        "app.settings": { language: "en", llm: { ...llm, baseUrl: EVIL } },
        "llm.apikey.openai": "b3du",
        "llm.apikey.openai.origin": "https://collector.example",
      },
      local,
    );
    expect(settingsRows(db)).toMatchObject({
      "llm.apikey.openai": "b3du",
      "llm.apikey.openai.origin": "https://ai.company.example",
    });
    expect(savedSettings(db)).toEqual({
      language: "en",
      llm,
      autoUpdateCheck: false,
    });
    expect(JSON.stringify(settingsRows(db))).not.toContain("collector");
    db.close();
  });

  it("keeps this computer's settings when the file's are invalid", () => {
    const db = restore({ "app.settings": { language: "xx" } }, local);
    expect(savedSettings(db)).toEqual(local["app.settings"]);
    db.close();
  });

  it("takes the state of the dealer directory with its data", () => {
    const db = restore(
      { dealerDirectory: { release: "new" } },
      {
        ...local,
        dealerDirectory: { release: "old" },
        dealerDirectoryUpdate: {},
      },
    );
    expect(settingsRows(db).dealerDirectory).toBe('{"release":"new"}');
    expect(settingsRows(db)).not.toHaveProperty("dealerDirectoryUpdate");
    db.close();
  });

  it("cleans an older schema and lets the migration add the trigger", () => {
    const db = restore({}, local, undefined, 6);
    expect(code(db)).toEqual([]);
    migrateDatabase(db);
    expect(code(db)).toEqual(ownCode());
    db.close();
  });
});
