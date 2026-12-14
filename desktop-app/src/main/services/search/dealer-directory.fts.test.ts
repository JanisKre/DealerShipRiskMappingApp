import type BetterSqlite3 from "better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DealerRecord } from "./dealer-directory/overture-dealers";

/**
 * The directory search against a real, migrated in-memory SQLite database.
 * The unit tests next to it mock the database, so a query FTS5 rejects
 * passed them: every multi-word search with an umlaut, an ß or a brand
 * alias returned nothing in the app.
 */
let memoryDb: BetterSqlite3.Database | null = null;
vi.mock("electron", () => ({ utilityProcess: { fork: vi.fn() } }));
vi.mock("../../db/database", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../db/database")>()),
  getDb: () => memoryDb,
}));

const { default: Database } = await import("better-sqlite3");
const { migrateDatabase } = await import("../../db/database");
const {
  invalidateDirectoryIndex,
  resolveQueryLocality,
  searchDealerDirectory,
  storeDealerDirectory,
} = await import("./dealer-directory.service");
const { parsePlaceQuery } = await import("./place-query");

const base = {
  category: "auto_dealer",
  brand: null,
  confidence: 0.9,
};

const RECORDS: DealerRecord[] = [
  {
    ...base,
    id: "mint",
    name: "Mint Classics GmbH",
    street: "Hansestraße 12",
    postcode: "48165",
    city: "Münster",
    lat: 51.93,
    lon: 7.63,
  },
  {
    ...base,
    id: "herbrand",
    name: "Mercedes-Benz Dealer Herbrand",
    street: "Untergath 165",
    postcode: "47805",
    city: "Krefeld",
    lat: 51.31,
    lon: 6.58,
  },
  {
    ...base,
    id: "lenneper",
    name: "Autohaus Bergisch Land",
    street: "Lenneper Straße 166",
    postcode: "42855",
    city: "Remscheid",
    lat: 51.17,
    lon: 7.2,
  },
  {
    ...base,
    id: "orak",
    name: "Orak Sport- und Gebrauchtwagen GmbH",
    street: "Markgröninger Straße 68",
    postcode: "71679",
    city: "Asperg",
    lat: 48.9,
    lon: 9.14,
  },
  {
    ...base,
    id: "zweirad",
    name: "Zweirad Obst",
    category: "motorcycle_dealer",
    street: "Hauptstraße 4",
    postcode: "01920",
    city: "Ralbitz-Rosenthal",
    lat: 51.29,
    lon: 14.25,
  },
  {
    ...base,
    id: "bmw-nl",
    name: "BMW Niederlassung München",
    street: "Frankfurter Ring 35",
    postcode: "80807",
    city: "München",
    lat: 48.18,
    lon: 11.59,
  },
  {
    ...base,
    id: "mb-nl",
    name: "Mercedes-Benz Niederlassung München",
    street: "Arnulfstraße 61",
    postcode: "80636",
    city: "München",
    lat: 48.14,
    lon: 11.54,
  },
  {
    ...base,
    id: "mueller",
    name: "Autohaus Müller",
    street: "Ringweg 3",
    postcode: "01067",
    city: "Dresden",
    lat: 51.05,
    lon: 13.74,
  },
];

function search(query: string): string[] {
  const parsed = parsePlaceQuery(query);
  const { locality, nameTokens } = resolveQueryLocality(parsed);
  return searchDealerDirectory({
    nameTokens,
    categories: parsed.categories,
    categoryTokens: parsed.categoryTokens,
    locality,
    limit: 6,
  }).map((hit) => hit.id);
}

beforeEach(() => {
  memoryDb?.close();
  memoryDb = new Database(":memory:");
  migrateDatabase(memoryDb, 0);
  invalidateDirectoryIndex();
  storeDealerDirectory({ release: "2026-11-12.0", records: RECORDS });
});

describe("dealer directory search on real SQLite", () => {
  it.each([
    ["Mint Classics GmbH Münster", "mint"],
    ["Münster Mint Classics", "mint"],
    ["Mercedes-Benz Herbrand Krefeld", "herbrand"],
    ["Lenneper Straße 166 Remscheid", "lenneper"],
    ["Lenneper Strasse 166", "lenneper"],
    ["Autohaus Mueller Dresden", "mueller"],
    ["Müller Ringweg", "mueller"],
    // A kind word that is part of the name, filed under another category.
    ["Orak Sport- und Gebrauchtwagen GmbH Asperg", "orak"],
    // Swapped letters, a missing letter, a word still being typed.
    ["Zweriad Obst Ralbitz-Rosenthal", "zweirad"],
    ["BMW Niederlasung München", "bmw-nl"],
    ["Mint Clasics Münster", "mint"],
  ])("finds %s", (query, id) => {
    const errors = vi.spyOn(console, "error");
    expect(search(query)).toContain(id);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe("typo search keeps short words", () => {
  it("does not list another make's branch for a misspelt BMW branch", () => {
    expect(search("BMW Niederlasung München")).not.toContain("mb-nl");
  });

  it("searches a kind word alone, without a place, as a name", () => {
    expect(search("Gebrauchtwagen")).toContain("orak");
  });

  it("still lists dealers of the kind asked for without a name", () => {
    expect(search("Motorrad Ralbitz-Rosenthal")).toEqual(["zweirad"]);
  });
});
