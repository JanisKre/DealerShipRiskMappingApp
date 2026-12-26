import type BetterSqlite3 from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type {
  AnalyzedDealership,
  BoundaryResult,
  Session,
} from "@shared/types";

/** The repository runs against a real, migrated in-memory database. */
let memoryDb: BetterSqlite3.Database | null = null;
vi.mock("../db/database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../db/database")>()),
  getDb: () => memoryDb,
}));

const { default: Database } = await import("better-sqlite3");
const { migrateDatabase } = await import("../db/database");

function storedData(id: string): Record<string, unknown> {
  const row = memoryDb!
    .prepare("SELECT data FROM sessions WHERE id = ?")
    .get(id) as { data: string };
  return JSON.parse(row.data) as Record<string, unknown>;
}

const {
  deleteSession,
  listSessions,
  loadSession,
  loadSessionForReport,
  saveSession,
  saveSessionChanges,
  salvageParse,
  validBoundaryEdits,
  validPendingAnalysis,
} = await import("./sessions.repo");

const boundary = (areaSqm: number): BoundaryResult => ({
  source: "manual",
  polygon: {
    type: "Polygon",
    coordinates: [
      [
        [7, 51],
        [7.001, 51],
        [7.001, 51.001],
        [7, 51],
      ],
    ],
  },
  areaSqm,
  confidence: 1,
});

const session = (extra: Partial<Session> = {}): Session => ({
  id: "s1",
  name: "Portfolio",
  createdAt: "2026-11-13T00:00:00.000Z",
  updatedAt: "2026-11-13T00:00:00.000Z",
  dealerships: [{ id: "one", name: "First", lat: 51, lon: 7 }],
  ...extra,
});

beforeEach(() => {
  memoryDb?.close();
  memoryDb = new Database(":memory:");
  memoryDb.pragma("foreign_keys = ON");
  migrateDatabase(memoryDb, 0);
});

describe("boundary edits in a saved session", () => {
  it("keeps undo steps and the unsaved flag across save and load", () => {
    saveSession(
      session({
        boundaryEdits: {
          one: { history: [boundary(100), boundary(200)], unsaved: true },
        },
      }),
    );
    const loaded = loadSession("s1");
    expect(loaded?.boundaryEdits?.one.unsaved).toBe(true);
    expect(loaded?.boundaryEdits?.one.history.map((b) => b.areaSqm)).toEqual([
      100, 200,
    ]);
  });

  it("stores nothing extra when there are no edits", () => {
    saveSession(session());
    expect(storedData("s1")).not.toHaveProperty("boundaryEdits");
    expect(loadSession("s1")).not.toHaveProperty("boundaryEdits");
  });

  it("drops an entry that no longer parses instead of failing the load", () => {
    expect(
      validBoundaryEdits({
        one: { history: [boundary(100)], unsaved: false },
        two: { history: "broken" },
      }),
    ).toEqual({ one: { history: [boundary(100)], unsaved: false } });
    expect(validBoundaryEdits(null)).toEqual({});
  });
});

describe("an analysis cut short", () => {
  const queued = [
    { id: "two", name: "Second", lat: 52, lon: 8 },
    { id: "three", name: "Third", address: "Hauptstr. 1, Köln" },
  ];

  it("keeps the inputs still to analyse across save and load", () => {
    saveSession(session({ pendingAnalysis: queued }));
    expect(loadSession("s1")?.pendingAnalysis).toEqual(queued);
  });

  it("stores no queue when nothing is pending", () => {
    saveSession(session({ pendingAnalysis: [] }));
    expect(storedData("s1")).not.toHaveProperty("pendingAnalysis");
    expect(loadSession("s1")).not.toHaveProperty("pendingAnalysis");
  });

  it("drops an entry that no longer parses", () => {
    expect(validPendingAnalysis([queued[0], { name: 42 }])).toEqual([
      queued[0],
    ]);
    expect(validPendingAnalysis("broken")).toEqual([]);
  });
});

describe("damaged session rows", () => {
  it("returns null instead of throwing for a row holding JSON null", () => {
    memoryDb!
      .prepare(
        "INSERT INTO sessions (id, name, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)",
      )
      .run("broken", "Broken", "2026-01-01", "2026-01-01", "null");
    expect(loadSession("broken")).toBeNull();
  });
});

describe("parameter change log", () => {
  it("keeps the log through save and load", () => {
    const entry = {
      at: "2026-12-01T10:00:00.000Z",
      editor: "JK",
      changes: [{ key: "alertHailZone", before: 5, after: 4 }],
      calibrationStatus: "own" as const,
    };
    saveSession(session({ parameterLog: [entry] }));
    expect(loadSession("s1")?.parameterLog).toEqual([entry]);
  });
});

describe("saved states (UW-09)", () => {
  it("keeps the snapshot flag through save, load and list", () => {
    saveSession(session());
    saveSession(session({ id: "snap", name: "P – Stand", snapshotOf: "s1" }));
    expect(loadSession("snap")?.snapshotOf).toBe("s1");
    expect(loadSession("s1")?.snapshotOf).toBeUndefined();
    const list = listSessions();
    expect(list.find((s) => s.id === "snap")?.snapshotOf).toBe("s1");
    expect(list.find((s) => s.id === "s1")).not.toHaveProperty("snapshotOf");
  });

  it("keeps why queued inputs failed", () => {
    saveSession(
      session({
        id: "failed",
        pendingAnalysis: [{ id: "row-1", name: "Autohaus Nirgendwo" }],
        pendingErrors: { "row-1": "Address could not be resolved" },
      }),
    );
    expect(loadSession("failed")?.pendingErrors).toEqual({
      "row-1": "Address could not be resolved",
    });
  });

  it("keeps the parameter revision a session was saved under", () => {
    saveSession(session({ id: "rev", parametersRevision: 1 }));
    saveSession(session({ id: "old" }));
    expect(loadSession("rev")?.parametersRevision).toBe(1);
    expect(loadSession("old")?.parametersRevision).toBeUndefined();
  });
});

describe("one row per location", () => {
  const site = (
    id: string,
    extra: Partial<AnalyzedDealership> = {},
  ): AnalyzedDealership => ({
    id,
    name: `Site ${id}`,
    lat: 51,
    lon: 7,
    ...extra,
  });
  const siteRows = (): Array<{ site_id: string; data: string }> =>
    memoryDb!
      .prepare(
        "SELECT site_id, data FROM session_sites WHERE session_id = 's1' ORDER BY site_id",
      )
      .all() as Array<{ site_id: string; data: string }>;
  const meta = (s: Session): Omit<Session, "dealerships"> => {
    const { dealerships: _sites, ...rest } = s;
    return rest;
  };

  it("stores locations as rows and keeps their order", () => {
    saveSession(session({ dealerships: [site("b"), site("a"), site("c")] }));
    expect(siteRows().map((r) => r.site_id)).toEqual(["a", "b", "c"]);
    expect(storedData("s1")).toMatchObject({ order: ["b", "a", "c"] });
    expect(storedData("s1")).not.toHaveProperty("dealerships");
    expect(loadSession("s1")?.dealerships.map((d) => d.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
  });

  it("removes rows of deleted locations and of a deleted portfolio", () => {
    saveSession(session({ dealerships: [site("a"), site("b")] }));
    saveSession(session({ dealerships: [site("b")] }));
    expect(siteRows().map((r) => r.site_id)).toEqual(["b"]);
    deleteSession("s1");
    expect(siteRows()).toEqual([]);
  });

  it("does not rewrite a location that did not change", () => {
    saveSession(session({ dealerships: [site("a"), site("b")] }));
    const before = memoryDb!.prepare("SELECT total_changes() AS n").get() as {
      n: number;
    };
    saveSession(
      session({ dealerships: [site("a"), site("b", { notes: "x" })] }),
    );
    const after = memoryDb!.prepare("SELECT total_changes() AS n").get() as {
      n: number;
    };
    // The portfolio row and the one changed location.
    expect(after.n - before.n).toBe(2);
  });

  it("applies changes on top of the revision they build on", () => {
    const full = session({ dealerships: [site("a"), site("b")] });
    const { revision } = saveSession(full);
    const result = saveSessionChanges({
      session: meta(full),
      baseRevision: revision,
      order: ["c", "a"],
      upserts: [site("c"), site("a", { notes: "checked" })],
      removed: ["b"],
    });
    expect(result).toEqual({ ok: true, revision: revision + 1 });
    expect(loadSession("s1")?.dealerships).toEqual([
      site("c"),
      site("a", { notes: "checked" }),
    ]);
  });

  it("refuses changes built on an older revision or not adding up", () => {
    const full = session({ dealerships: [site("a"), site("b")] });
    const { revision } = saveSession(full);
    saveSession(full); // another save in between
    expect(
      saveSessionChanges({
        session: meta(full),
        baseRevision: revision,
        order: ["a", "b"],
        upserts: [],
        removed: [],
      }),
    ).toEqual({ ok: false });
    expect(
      saveSessionChanges({
        session: meta(full),
        baseRevision: revision + 1,
        // "b" is still stored but missing from the order.
        order: ["a"],
        upserts: [],
        removed: [],
      }),
    ).toEqual({ ok: false });
    expect(loadSession("s1")?.dealerships.map((d) => d.id)).toEqual(["a", "b"]);
  });

  it("keeps locations without unique ids inline", () => {
    saveSession(
      session({ dealerships: [site("a"), site("a", { notes: "2" })] }),
    );
    expect(siteRows()).toEqual([]);
    expect(loadSession("s1")?.dealerships).toHaveLength(2);
    expect(
      saveSessionChanges({
        session: meta(session()),
        baseRevision: 1,
        order: ["a"],
        upserts: [],
        removed: [],
      }),
    ).toEqual({ ok: false });
  });
});

describe("migration of stored portfolios", () => {
  it("moves inline locations into rows and keeps the rest", async () => {
    const db = new Database(":memory:");
    migrateDatabase(db, 0, { toVersion: 5 });
    const insert = db.prepare(
      "INSERT INTO sessions (id, name, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)",
    );
    insert.run(
      "env",
      "Envelope",
      "2026-01-01",
      "2026-01-01",
      JSON.stringify({
        dealerships: [
          { id: "x", name: "X", lat: 1, lon: 2 },
          { id: "y", name: "Y", lat: 1, lon: 2 },
        ],
        snapshotOf: "other",
      }),
    );
    insert.run(
      "old",
      "Bare array",
      "2026-01-01",
      "2026-01-01",
      JSON.stringify([{ id: "z", name: "Z", lat: 1, lon: 2 }]),
    );
    insert.run("bad", "Broken", "2026-01-01", "2026-01-01", "{oops");
    migrateDatabase(db, 5);
    memoryDb = db;

    expect(loadSession("env")?.dealerships.map((d) => d.id)).toEqual([
      "x",
      "y",
    ]);
    expect(loadSession("env")?.snapshotOf).toBe("other");
    expect(loadSession("old")?.dealerships.map((d) => d.id)).toEqual(["z"]);
    expect(storedData("env")).toEqual({
      snapshotOf: "other",
      order: ["x", "y"],
    });
    expect(loadSession("bad")).toBeNull();
  });
});

describe("locations stored by older versions", () => {
  /** A portfolio row plus one row per location, written as stored. */
  function storeRaw(
    sites: unknown[],
    envelope: Record<string, unknown> = {},
  ): void {
    const ids = sites.map((site, i) =>
      typeof (site as { id?: unknown }).id === "string"
        ? (site as { id: string }).id
        : `row-${i}`,
    );
    memoryDb!
      .prepare(
        "INSERT INTO sessions (id, name, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        "old",
        "Old portfolio",
        "2025-06-01",
        "2025-06-01",
        JSON.stringify({ order: ids, ...envelope }),
      );
    const insert = memoryDb!.prepare(
      "INSERT INTO session_sites (session_id, site_id, data) VALUES (?, ?, ?)",
    );
    sites.forEach((site, i) => insert.run("old", ids[i], JSON.stringify(site)));
  }

  const box = (score: unknown): Record<string, unknown> => ({
    x: 0.1,
    y: 0.1,
    w: 0.01,
    h: 0.01,
    score,
  });

  // Shapes the app no longer writes: a hail zone outside 1-6, a box whose
  // score was stored as text, a retired peril and import, a position from
  // before positions were required, a row without a name.
  const oldSites = [
    {
      id: "kept",
      name: "Autohaus Alt",
      lat: 51,
      lon: 7,
      hailZone: 9,
      natCatImport: { provider: "zuers" },
      detection: {
        vehicleCount: 2,
        confidence: 0.5,
        model: "yolov26s_aerial_vehicles",
        boxes: [box(0.8), box("high"), box(0.6)],
      },
    },
    { id: "unlocated", name: "Autohaus ohne Ort", lat: 999, lon: 7 },
    { id: "nameless", lat: 51, lon: 7 },
  ];

  it("repairs what it can, requeues what it cannot, and never throws", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    storeRaw(oldSites);

    const loaded = loadSession("old")!;
    expect(loaded.dealerships.map((d) => d.id)).toEqual(["kept"]);
    const kept = loaded.dealerships[0];
    expect(kept.name).toBe("Autohaus Alt");
    expect(kept.hailZone).toBeUndefined();
    expect("natCatImport" in kept).toBe(false);
    // Only the unreadable box is gone, not the count.
    expect(kept.detection?.boxes?.map((b) => b.score)).toEqual([0.8, 0.6]);
    expect(kept.detection?.vehicleCount).toBe(2);
    // A location without a valid position can be analysed again.
    expect(loaded.pendingAnalysis?.map((d) => d.id)).toEqual(["unlocated"]);
    expect(loaded.pendingAnalysis?.[0]).toMatchObject({
      name: "Autohaus ohne Ort",
      lon: 7,
    });

    expect(warn).toHaveBeenCalledWith(
      "Stored location repaired on load",
      expect.objectContaining({
        event: "session-site-repaired",
        siteId: "kept",
        dropped: expect.arrayContaining(["hailZone", "detection.boxes.1"]),
      }),
    );
    expect(error).toHaveBeenCalledWith(
      "Stored location could not be restored",
      expect.objectContaining({ siteId: "nameless", requeued: false }),
    );
    warn.mockRestore();
    error.mockRestore();
  });

  it("repairs and requeues the same way on a read-only load", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    storeRaw([
      ...oldSites,
      // Not JSON at all: skipped, as on a full load.
    ]);
    memoryDb!
      .prepare(
        "INSERT INTO session_sites (session_id, site_id, data) VALUES ('old', 'broken', '{not json')",
      )
      .run();
    const loaded = loadSessionForReport("old")!;
    expect(loaded.dealerships.map((d) => d.id)).toEqual(["kept"]);
    const [kept] = loaded.dealerships;
    expect(kept.hailZone).toBeUndefined();
    expect(kept.detection).toMatchObject({ vehicleCount: 2 });
    expect(kept.detection).not.toHaveProperty("boxes");
    expect(loaded.pendingAnalysis?.map((d) => d.id)).toEqual(["unlocated"]);
    vi.restoreAllMocks();
  });

  it("saves a repaired portfolio again", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    storeRaw(oldSites);
    const loaded = loadSession("old")!;
    saveSession(loaded);
    expect(loadSession("old")).toEqual({
      ...loaded,
      updatedAt: expect.any(String),
    });
    vi.restoreAllMocks();
  });

  it("keeps valid parameters and gives invalid ones their default", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    storeRaw([{ id: "a", name: "A", lat: 51, lon: 7 }], {
      parameters: {
        ...DEFAULT_RISK_PARAMETERS,
        vehicleValueCarEur: 31_000,
        hailFrequencyZone1: -1,
        detectionConfidence: 5,
      },
    });
    const loaded = loadSession("old")!;
    // The user's own value stays; the invalid ones take today's default.
    expect(loaded.parameters).toEqual({
      ...DEFAULT_RISK_PARAMETERS,
      vehicleValueCarEur: 31_000,
    });
    expect(warn).toHaveBeenCalledWith(
      "Stored session parameters repaired on load",
      expect.objectContaining({
        dropped: expect.arrayContaining([
          "hailFrequencyZone1",
          "detectionConfidence",
        ]),
      }),
    );
    warn.mockRestore();
  });
});

describe("salvageParse", () => {
  const schema = z.object({
    id: z.string(),
    tags: z.array(z.number()).optional(),
    limit: z.number().max(10).default(5),
    nested: z.strictObject({ a: z.number() }).optional(),
  });

  it("returns a valid value unchanged and an invalid root as null", () => {
    expect(salvageParse(schema, { id: "x" })).toEqual({
      data: { id: "x", limit: 5 },
      dropped: [],
    });
    expect(salvageParse(schema, { id: 7 })).toBeNull();
    expect(salvageParse(schema, "text")).toBeNull();
  });

  it("removes several bad array entries without shifting the others", () => {
    const value = { id: "x", tags: [1, "a", 2, "b", 3], limit: 99 };
    expect(salvageParse(schema, value)).toEqual({
      data: { id: "x", tags: [1, 2, 3], limit: 5 },
      dropped: expect.arrayContaining(["tags.3", "tags.1", "limit"]),
    });
    // The input itself is left alone.
    expect(value.tags).toHaveLength(5);
  });

  it("drops unknown keys of a strict object and an object missing a field", () => {
    expect(
      salvageParse(schema, { id: "x", nested: { a: 1, extra: true } })?.data,
    ).toEqual({ id: "x", limit: 5, nested: { a: 1 } });
    expect(salvageParse(schema, { id: "x", nested: {} })?.data).toEqual({
      id: "x",
      limit: 5,
    });
  });
});

describe("read-only load for exports", () => {
  const heavy: AnalyzedDealership = {
    id: "h",
    name: "Autohaus Schwer",
    lat: 51,
    lon: 7,
    notes: "Gate locked",
    hailZone: 3,
    boundary: {
      ...boundary(1_000),
      candidates: [{ ...boundary(800), label: "c1" }],
    },
    boundaryBeforeManualEdit: boundary(1_200),
    boundaryPeriods: [
      {
        until: "2020-01-01",
        polygon: boundary(1).polygon,
        areaSqm: 1,
        createdAt: "2026-01-01",
      },
    ],
    detection: {
      vehicleCount: 2,
      manualVehicleCount: 3,
      confidence: 0.8,
      model: "m",
      boxes: [{ x: 0, y: 0, w: 1, h: 1, score: 0.9 }],
      manualVehiclePoints: [{ lat: 51, lon: 7 }],
      manualVehicleRemovedPoints: [{ lat: 51.0001, lon: 7 }],
    },
  };

  it("leaves out boxes, map points and other outlines and keeps the rest", () => {
    saveSession(session({ dealerships: [heavy] }));
    const full = loadSession("s1")!;
    const slim = loadSessionForReport("s1")!;
    const [site] = slim.dealerships;
    expect(site.detection).toEqual({
      vehicleCount: 2,
      manualVehicleCount: 3,
      confidence: 0.8,
      model: "m",
    });
    expect(site.boundary).toEqual(boundary(1_000));
    expect(site).not.toHaveProperty("boundaryBeforeManualEdit");
    expect(site).not.toHaveProperty("boundaryPeriods");
    expect(site).toMatchObject({ notes: "Gate locked", hailZone: 3 });
    // The full load still has everything; the rest of the session matches.
    expect(full.dealerships[0]).toEqual(heavy);
    const { dealerships: _a, ...fullMeta } = full;
    const { dealerships: _b, ...slimMeta } = slim;
    expect(slimMeta).toEqual(fullMeta);
  });

  it("validates what it keeps", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    saveSession(session({ dealerships: [heavy] }));
    memoryDb!
      .prepare(
        "UPDATE session_sites SET data = json_set(data, '$.detection.vehicleCount', -4)",
      )
      .run();
    const [site] = loadSessionForReport("s1")!.dealerships;
    // A broken count is repaired away, as on a full load.
    expect(site.detection).toBeUndefined();
    expect(site.name).toBe("Autohaus Schwer");
    vi.restoreAllMocks();
  });

  it("leaves the parts out of locations stored inline too", () => {
    saveSession(session({ dealerships: [heavy, { ...heavy, name: "Twin" }] }));
    // Duplicate ids are kept inline in the portfolio row.
    expect(storedData("s1").dealerships).toHaveLength(2);
    const slim = loadSessionForReport("s1")!;
    expect(slim.dealerships).toHaveLength(2);
    for (const site of slim.dealerships) {
      expect(site.detection).not.toHaveProperty("boxes");
      expect(site.boundary).not.toHaveProperty("candidates");
      expect(site).not.toHaveProperty("boundaryPeriods");
    }
  });
});

describe("runs and proposals", () => {
  const run = {
    id: "r1",
    kind: "screening" as const,
    status: "running" as const,
    startedAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    startedBy: "person" as const,
    ai: true,
    done: 3,
    total: 9,
    usage: { requests: 3, images: 3, inputTokens: 1, outputTokens: 1 },
  };
  const proposal = {
    id: "p1",
    siteId: "one",
    at: "2026-12-01T00:00:00Z",
    source: "agent" as const,
    change: { kind: "reanalyse" as const },
    basis: "null",
    status: "open" as const,
  };

  it("are stored with the portfolio; an entry that does not parse is left out", () => {
    saveSession(
      session({
        runs: [run, { ...run, id: "r2", status: "approved" } as never],
        proposals: [
          proposal,
          { ...proposal, change: { kind: "delete" } } as never,
        ],
      }),
    );
    const loaded = loadSession("s1");
    expect(loaded?.runs).toEqual([run]);
    expect(loaded?.proposals).toEqual([proposal]);
  });
});
