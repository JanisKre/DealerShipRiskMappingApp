import type BetterSqlite3 from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Retention of geocoding answers, against a real in-memory cache database. */
let memoryDb: BetterSqlite3.Database | null = null;
vi.mock("../../db/cache-database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../db/cache-database")>()),
  getCacheDb: () => memoryDb,
}));
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("../core/http.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../core/http.service")>()),
  fetchWithResilience: fetchMock,
}));

const { openCacheDatabase } = await import("../../db/cache-database");
const { setPolicyForTests } = await import("../core/policy.service");
const {
  clearGeocodingCache,
  geocodeCandidates,
  geocodeTtlMs,
  nominatimUrl,
  pruneGeocodingCache,
  PUBLIC_NOMINATIM_URL,
} = await import("./geocoding.service");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 14);

function put(key: string, expiresAt: number): void {
  memoryDb!
    .prepare("INSERT INTO api_cache (key, value, expires_at) VALUES (?, ?, ?)")
    .run(key, "[]", expiresAt);
}

function keys(): string[] {
  return (
    memoryDb!.prepare("SELECT key FROM api_cache ORDER BY key").all() as {
      key: string;
    }[]
  ).map((row) => row.key);
}

beforeEach(() => {
  memoryDb = openCacheDatabase(":memory:");
});
afterEach(() => {
  memoryDb?.close();
  memoryDb = null;
  setPolicyForTests(null);
  fetchMock.mockReset();
});

describe("geocoding cache retention", () => {
  it("keeps answers 30 days unless the policy says otherwise", () => {
    expect(geocodeTtlMs()).toBe(30 * DAY);
    setPolicyForTests({ geocoding: { cacheDays: 7 } });
    expect(geocodeTtlMs()).toBe(7 * DAY);
  });

  it("clears geocoder answers and house coordinates, nothing else", () => {
    put("geocode:v3:hauptstr 1", NOW + DAY);
    put("house-coordinate:v1:hauptstr 1:48.1,11.5", NOW + DAY);
    put("overpass:abc", NOW + DAY);
    expect(clearGeocodingCache()).toBe(2);
    expect(keys()).toEqual(["overpass:abc"]);
  });

  it("prunes expired answers and those beyond a shortened retention", () => {
    setPolicyForTests({ geocoding: { cacheDays: 7 } });
    put("geocode:v3:expired", NOW - 1);
    put("geocode:v3:fresh", NOW + 3 * DAY);
    put("geocode:v3:stored-under-30-days", NOW + 20 * DAY);
    put("house-coordinate:v1:old", NOW + 29 * DAY);
    put("weather:expired-but-not-ours", NOW - 1);
    expect(pruneGeocodingCache(NOW)).toBe(3);
    expect(keys()).toEqual([
      "geocode:v3:fresh",
      "weather:expired-but-not-ours",
    ]);
  });
});

describe("own Nominatim instance", () => {
  it("asks the policy's instance instead of the public one", async () => {
    expect(nominatimUrl()).toBe(PUBLIC_NOMINATIM_URL);
    setPolicyForTests({
      geocoding: { nominatimUrl: "https://geo.corp.example/search" },
    });
    fetchMock.mockResolvedValue(new Response("[]", { status: 200 }));
    await geocodeCandidates("Hauptstraße 1, 80331 München");
    expect(String(fetchMock.mock.calls[0][0])).toMatch(
      /^https:\/\/geo\.corp\.example\/search\?format=jsonv2/,
    );
  });
});
