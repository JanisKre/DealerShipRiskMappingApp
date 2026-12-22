import type BetterSqlite3 from "better-sqlite3";
import { deserialize, serialize } from "node:v8";
import { afterAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { ipcRequest } from "@shared/ipc-schema";
import { riskInputsOf } from "@shared/recompute-site";
import { siteRiskParameters } from "@shared/risk-math";
import type {
  AnalyzedDealership,
  DetectionBox,
  RiskAssessment,
  Session,
} from "@shared/types";
import { SessionSchema } from "@shared/types";

/**
 * Measures a parameter rescore and a report export for a synthetic
 * 5,000-site portfolio, the old way and the new way (docs/performance.md).
 * No network: every site has a hail zone, so scoring never asks for
 * weather, and the transport refuses any request. Times are printed; only
 * the payload sizes are asserted, they do not depend on the machine.
 *
 * Old rescore: one `risk:score` call per site, carrying every detection box
 * and the outline, each validated in main, results applied with a linear
 * search per site. New: one `risk:scoreSites` call with counts and areas
 * only, results applied through a map.
 * Old export: the whole session sent and validated. New: the portfolio id
 * and the selection's ids; main loads the saved portfolio without the
 * vehicle boxes and other outlines (`loadSessionForReport`); the full load
 * is timed next to it.
 */

let memoryDb: BetterSqlite3.Database | null = null;
vi.mock("../../db/database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../db/database")>()),
  getDb: () => memoryDb,
}));
const { default: Database } = await import("better-sqlite3");
const { migrateDatabase } = await import("../../db/database");
const { loadSession, loadSessionForReport, saveSession } =
  await import("../../db/sessions.repo");
const { setHttpTransport } = await import("../core/http.service");
const { scoreRisk } = await import("./risk.service");
const { scoreSites } = await import("./recompute.service");

const SITES = 5_000;
/** Vehicles per site: a mid-sized dealer lot. */
const BOXES = 120;
/** Outline vertices per site (a few joined parcels). */
const VERTICES = 60;

function box(i: number, lat: number, lon: number): DetectionBox {
  const dLat = (i % 12) * 0.00004;
  const dLon = Math.floor(i / 12) * 0.00006;
  const cLat = lat + dLat;
  const cLon = lon + dLon;
  return {
    x: (i % 12) / 12,
    y: Math.floor(i / 12) / 12,
    w: 0.01,
    h: 0.02,
    score: 0.5 + (i % 50) / 100,
    classLabel: "car",
    lat: cLat,
    lon: cLon,
    corners: [
      [cLon - 0.00001, cLat - 0.00002],
      [cLon + 0.00001, cLat - 0.00002],
      [cLon + 0.00001, cLat + 0.00002],
      [cLon - 0.00001, cLat + 0.00002],
    ],
  };
}

function synthSite(i: number): AnalyzedDealership {
  const lat = 47.5 + (i % 70) * 0.1;
  const lon = 6.5 + Math.floor(i / 70) * 0.1;
  const ring: [number, number][] = Array.from({ length: VERTICES }, (_, k) => {
    const a = (2 * Math.PI * k) / VERTICES;
    return [lon + 0.001 * Math.cos(a), lat + 0.0007 * Math.sin(a)];
  });
  ring.push(ring[0]);
  const detection = {
    vehicleCount: BOXES,
    confidence: 0.8,
    model: "synthetic",
    classCounts: { car: BOXES, van: 0, truck: 0, bus: 0 },
    boxes: Array.from({ length: BOXES }, (_, k) => box(k, lat, lon)),
  };
  return {
    id: `site-${i}`,
    name: `Autohaus ${i}`,
    address: `Hauptstraße ${i}, 01067 Dresden`,
    lat,
    lon,
    assetValue: 1_000_000,
    hailZone: ((i % 4) + 1) as 1 | 2 | 3 | 4,
    detection,
    boundary: {
      source: "osm",
      role: "operationalLot",
      polygon: { type: "Polygon", coordinates: [ring] },
      areaSqm: 12_000,
      confidence: 0.8,
    },
    risk: { overallScore: 10 } as RiskAssessment,
  } as AnalyzedDealership;
}

const ms = (start: number): number => Math.round(performance.now() - start);
const mb = (bytes: number): string => `${(bytes / 1_048_576).toFixed(1)} MB`;

afterAll(() => {
  setHttpTransport(null);
  memoryDb?.close();
});

describe("5,000-site portfolio: rescore and export payloads", () => {
  const sites = Array.from({ length: SITES }, (_, i) => synthSite(i));
  const parameters = DEFAULT_RISK_PARAMETERS;
  setHttpTransport(() => {
    throw new Error("no network in the measurement");
  });

  it("rescores in one call carrying a fraction of the data", async () => {
    // Old: one request per site with boxes and outline, cloned over IPC and
    // validated in main.
    let start = performance.now();
    let oldBytes = 0;
    const oldRisks: Array<{ id: string; risk: RiskAssessment }> = [];
    for (const d of sites) {
      const request = {
        lat: d.lat,
        lon: d.lon,
        assetValue: d.assetValue,
        detection: d.detection,
        boundary: d.boundary,
        parameters: siteRiskParameters(d, parameters),
        hailZone: d.hailZone,
        hailPostalCode: riskInputsOf(d).hailPostalCode,
      };
      const wire = serialize(request);
      oldBytes += wire.byteLength;
      const parsed = ipcRequest["risk:score"].parse(deserialize(wire));
      oldRisks.push({
        id: d.id,
        risk: await scoreRisk(
          parsed.lat,
          parsed.lon,
          parsed.assetValue,
          parsed.detection,
          parsed.boundary,
          parsed.hailZone,
          parsed.parameters,
          undefined,
          parsed.hailPostalCode,
        ),
      });
    }
    // The old apply: a linear search per site.
    const oldApplied = sites.map((d) => {
      const update = oldRisks.find((x) => x.id === d.id);
      return update ? { ...d, risk: update.risk } : d;
    });
    const oldMs = ms(start);

    // New: one batched request without geometry.
    start = performance.now();
    const request = { sites: sites.map((d) => riskInputsOf(d)), parameters };
    const wire = serialize(request);
    const newBytes = wire.byteLength;
    const parsed = ipcRequest["risk:scoreSites"].parse(deserialize(wire));
    const results = await scoreSites(parsed.sites, parsed.parameters);
    const risks = new Map(
      results.flatMap((r) => ("risk" in r ? [[r.id, r.risk] as const] : [])),
    );
    const newApplied = sites.map((d) => {
      const risk = risks.get(d.id);
      return risk ? { ...d, risk } : d;
    });
    const newMs = ms(start);

    console.info(
      `Rescore of ${SITES} sites: before ${SITES} calls, ${mb(oldBytes)}, ${oldMs} ms; ` +
        `after 1 call, ${mb(newBytes)}, ${newMs} ms`,
    );
    expect(newApplied.map((d) => d.risk?.eal)).toEqual(
      oldApplied.map((d) => d.risk?.eal),
    );
    expect(newBytes).toBeLessThan(oldBytes / 10);
  }, 120_000);

  it("exports by id instead of sending the session", async () => {
    const first = sites[0];
    const risk = await scoreRisk(
      first.lat,
      first.lon,
      first.assetValue,
      first.detection,
      first.boundary,
      first.hailZone,
      parameters,
    );
    memoryDb = new Database(":memory:");
    migrateDatabase(memoryDb);
    const session: Session = {
      id: "perf",
      name: "5000",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      // A valid stored risk on every site, as an analysed portfolio has.
      dealerships: sites.map((d) => ({ ...d, risk })),
      parameters,
    };
    saveSession(session);

    // Old: the window sends the (filtered) session; main validates it.
    let start = performance.now();
    // IPC copies with the structured clone (v8 serialize/deserialize).
    const oldRequest = { session, format: "excel", locale: "de" };
    const oldWire = serialize(oldRequest);
    const oldBytes = oldWire.byteLength;
    SessionSchema.parse((deserialize(oldWire) as typeof oldRequest).session);
    const oldMs = ms(start);

    // New: the id and a selection of half the sites; main loads the
    // portfolio from the database.
    start = performance.now();
    const newRequest = {
      sessionId: "perf",
      format: "excel",
      locale: "de",
      siteIds: sites.filter((_, i) => i % 2 === 0).map((d) => d.id),
    };
    const newWire = serialize(newRequest);
    const newBytes = newWire.byteLength;
    ipcRequest["report:export"].parse(deserialize(newWire));
    const loaded = loadSessionForReport("perf");
    const newMs = ms(start);
    // The full load (window, portfolio file), for comparison.
    start = performance.now();
    const full = loadSession("perf");
    const fullMs = ms(start);
    // What of the load is reading the row and parsing the JSON.
    start = performance.now();
    const row = memoryDb
      .prepare("SELECT data FROM sessions WHERE id = ?")
      .get("perf") as { data: string };
    JSON.parse(row.data);
    const rawMs = ms(start);

    console.info(
      `Export request for ${SITES} sites: before ${mb(oldBytes)} (send + validate ${oldMs} ms); ` +
        `after ${mb(newBytes)} with a 2,500-site selection (validate + read-only load ${newMs} ms; ` +
        `full load ${fullMs} ms; portfolio row + JSON ${rawMs} ms)`,
    );
    expect(loaded?.dealerships).toHaveLength(SITES);
    expect(full?.dealerships).toHaveLength(SITES);
    // The read-only load leaves the boxes out and keeps what exports read.
    expect(loaded?.dealerships[0].detection).not.toHaveProperty("boxes");
    expect(loaded?.dealerships[0].detection?.vehicleCount).toBe(BOXES);
    expect(loaded?.dealerships[0].risk).toEqual(full?.dealerships[0].risk);
    expect(newBytes).toBeLessThan(oldBytes / 50);
  }, 120_000);
});
