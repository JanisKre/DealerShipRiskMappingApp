import { tmpdir } from "node:os";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";

vi.mock("electron", () => ({ app: { getPath: () => tmpdir() } }));

const state = vi.hoisted(() => ({ db: null as Database.Database | null }));
vi.mock("./database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./database")>()),
  getDb: () => state.db,
}));

import { migrateDatabase, SCHEMA_VERSION } from "./database";
import {
  allAiLogEntries,
  clearAiLog,
  getAiLogEntry,
  insertAiLogEntry,
  listAiLog,
  pruneAiLog,
  type NewAiLogEntry,
} from "./ai-log.repo";

function entry(at: string, patch: Partial<NewAiLogEntry> = {}): NewAiLogEntry {
  return {
    kind: "model",
    at,
    feature: "llm:reviewPlan",
    provider: "openai",
    model: "gpt-x",
    endpointHost: "api.openai.com",
    local: false,
    status: "ok",
    durationMs: 1200,
    requestChars: 10,
    responseChars: 5,
    imageCount: 0,
    request: "[user]\nhi",
    response: "hello",
    ...patch,
  };
}

const NO_LIMIT = { maxEntries: 100_000, maxDays: null };

describe("AI record book migration (schema 8)", () => {
  it("keeps the entries of schema 4 and reads them as model requests", () => {
    const db = new Database(":memory:");
    migrateDatabase(db, 0, { toVersion: 7 });
    db.prepare(
      `INSERT INTO ai_log (at, feature, provider, model, endpoint_host, local,
         status, duration_ms, request_chars, response_chars, image_count,
         error, request, response)
       VALUES ('2026-11-01T10:00:00.000Z', 'llm:stream:chat', 'claude',
         'claude-x', 'api.anthropic.com', 0, 'ok', 900, 4, 2, 0, NULL,
         'q', 'a')`,
    ).run();
    migrateDatabase(db, 7);
    state.db = db;

    const [old] = listAiLog().entries;
    expect(old).toMatchObject({ kind: "model", feature: "llm:stream:chat" });
    expect(old).not.toHaveProperty("inputTokens");
    expect(old).not.toHaveProperty("siteId");
    expect(Number(db.pragma("user_version", { simple: true }))).toBe(
      SCHEMA_VERSION,
    );
  });
});

describe("AI record book persistence", () => {
  beforeEach(() => {
    state.db = new Database(":memory:");
    migrateDatabase(state.db, 0);
  });

  it("stores tokens, the reported model, prompt and location", () => {
    insertAiLogEntry(
      entry("2026-12-01T10:00:00.000Z", {
        resolvedModel: "gpt-x-2026-10-01",
        inputTokens: 1200,
        outputTokens: 80,
        cachedInputTokens: 1024,
        promptId: "evidenceMemo@1",
        promptHash: "0123456789abcdef",
        siteId: "site-7",
        runId: "run-1",
      }),
      NO_LIMIT,
    );
    const [stored] = listAiLog().entries;
    expect(stored).toMatchObject({
      resolvedModel: "gpt-x-2026-10-01",
      inputTokens: 1200,
      outputTokens: 80,
      cachedInputTokens: 1024,
      promptId: "evidenceMemo@1",
      promptHash: "0123456789abcdef",
      siteId: "site-7",
      runId: "run-1",
    });
    expect(getAiLogEntry(stored.id)).toMatchObject({
      siteId: "site-7",
      request: "[user]\nhi",
    });
    // The export carries the new fields too.
    expect(allAiLogEntries()[0]).toMatchObject({ inputTokens: 1200 });
  });

  it("files a gateway tool call as kind tool", () => {
    insertAiLogEntry(
      entry("2026-12-01T10:00:00.000Z", {
        kind: "tool",
        feature: "gateway:mcp:get_location",
      }),
      NO_LIMIT,
    );
    expect(listAiLog().entries[0].kind).toBe("tool");
  });

  it("keeps the newest entries up to the limit", () => {
    for (let i = 0; i < 5; i++) {
      insertAiLogEntry(entry(`2026-12-0${i + 1}T10:00:00.000Z`), {
        maxEntries: 3,
        maxDays: null,
      });
    }
    const { entries, total } = listAiLog();
    expect(total).toBe(3);
    expect(entries.map((e) => e.at.slice(0, 10))).toEqual([
      "2026-12-05",
      "2026-12-04",
      "2026-12-03",
    ]);
  });

  it("counts gateway calls apart, so they never push out the rest", () => {
    const limits = { maxEntries: 3, maxDays: null };
    const at = "2026-12-01T10:00:00.000Z";
    insertAiLogEntry(entry(at, { feature: "llm:memo" }), limits);
    // What the app itself sent to a connected server counts with the rest.
    insertAiLogEntry(
      entry(at, {
        kind: "tool",
        provider: "mcp-server",
        feature: "mcp:lookup",
      }),
      limits,
    );
    for (let i = 0; i < 20; i++) {
      insertAiLogEntry(
        entry(at, {
          kind: "tool",
          provider: "agent-gateway",
          feature: `gateway:mcp:t${i}`,
        }),
        limits,
      );
    }
    expect(listAiLog().entries.map((e) => e.feature)).toEqual([
      "gateway:mcp:t19",
      "gateway:mcp:t18",
      "gateway:mcp:t17",
      "mcp:lookup",
      "llm:memo",
    ]);
  });

  it("removes entries older than the age limit", () => {
    insertAiLogEntry(entry("2025-01-01T00:00:00.000Z"), NO_LIMIT);
    insertAiLogEntry(entry("2026-12-10T00:00:00.000Z"), NO_LIMIT);
    const removed = pruneAiLog(
      { maxEntries: 100, maxDays: 365 },
      new Date("2026-12-14T00:00:00.000Z"),
    );
    expect(removed).toBe(1);
    expect(listAiLog().entries.map((e) => e.at.slice(0, 4))).toEqual(["2026"]);
  });

  it("leaves one entry behind that says the book was cleared", () => {
    insertAiLogEntry(entry("2026-12-01T10:00:00.000Z"), NO_LIMIT);
    insertAiLogEntry(entry("2026-12-02T10:00:00.000Z"), NO_LIMIT);
    expect(clearAiLog(new Date("2026-12-14T09:00:00.000Z"))).toBe(2);
    const { entries, total } = listAiLog();
    expect(total).toBe(1);
    expect(entries[0]).toMatchObject({
      feature: "aiLog:clear",
      at: "2026-12-14T09:00:00.000Z",
    });
    expect(getAiLogEntry(entries[0].id)?.request).toMatch(/2 entries removed/);
  });
});
