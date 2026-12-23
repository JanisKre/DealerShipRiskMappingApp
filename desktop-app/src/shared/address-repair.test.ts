import { describe, expect, it } from "vitest";
import type { ManagedPolicy } from "./policy";
import type { LlmSettings } from "./types";
import {
  aiRepairAllowed,
  aiRepairRoute,
  cleanRepairSuggestions,
  plausibleRepair,
  repairAddress,
} from "./address-repair";

/** Addresses written the way they arrive in insurers' files (invented). */
const FIXTURES: Array<{ input: string; first: string; fixes: string[] }> = [
  {
    input: "Hauptstr. 12, 70173 Stuttgart",
    first: "Hauptstraße 12, 70173 Stuttgart",
    fixes: ["abbreviation"],
  },
  {
    input: "Industriestr.7a,  D-33602 Bielefeld",
    first: "Industriestraße 7a, 33602 Bielefeld",
    fixes: ["spacing", "abbreviation", "houseNumber"],
  },
  {
    input: "Lange Str 3, 26122 Oldenburg",
    first: "Lange Straße 3, 26122 Oldenburg",
    fixes: ["abbreviation"],
  },
  {
    input: "Robert-Bosch-Strasse 21, 89081 Ulm",
    first: "Robert-Bosch-Straße 21, 89081 Ulm",
    fixes: ["abbreviation"],
  },
  {
    input: "Mainzer Landstraße120, 60327 Frankfurt a. M.",
    first: "Mainzer Landstraße 120, 60327 Frankfurt am Main",
    fixes: ["abbreviation", "houseNumber"],
  },
  {
    input: "Am Gewerbepark 4 b, Regensburg 93059",
    first: "Am Gewerbepark 4b, 93059 Regensburg",
    fixes: ["houseNumber", "postcodeTown"],
  },
  {
    input: "Bahnhofpl. 1, 04109, Leipzig",
    first: "Bahnhofplatz 1, 04109 Leipzig",
    fixes: ["abbreviation", "postcodeTown"],
  },
  {
    input: "Gewerbegeb. Nord 5, 24937 Flensburg",
    first: "Gewerbegebiet Nord 5, 24937 Flensburg",
    fixes: ["abbreviation"],
  },
];

describe("deterministic address repair", () => {
  for (const { input, first, fixes } of FIXTURES) {
    it(`repairs "${input}"`, () => {
      const [candidate] = repairAddress(input);
      expect(candidate.address).toBe(first);
      expect(candidate.fixes).toEqual(fixes);
    });
  }

  it("leaves a clean address alone", () => {
    expect(repairAddress("Hauptstraße 12, 70173 Stuttgart")).toEqual([]);
    expect(repairAddress("Bauerweg 5, 49074 Osnabrück")).toEqual([]);
  });

  it("tries the first number of a house-number range", () => {
    const candidates = repairAddress("Daimlerstraße 12-14, 71034 Böblingen");
    expect(candidates).toEqual([
      {
        address: "Daimlerstraße 12, 71034 Böblingen",
        fixes: ["houseNumberRange"],
      },
    ]);
  });

  it("transliterates umlauts only as the last try", () => {
    const candidates = repairAddress("Muenchener Str. 8, 80331 Muenchen");
    expect(candidates.map((c) => c.address)).toEqual([
      "Muenchener Straße 8, 80331 Muenchen",
      "Münchener Straße 8, 80331 München",
    ]);
    expect(candidates[1].fixes).toEqual(["abbreviation", "umlauts"]);
    expect(repairAddress("Koelner Str. 2, 50667 Koeln")[1].address).toBe(
      "Kölner Straße 2, 50667 Köln",
    );
  });

  it("keeps ae/oe/ue after a vowel or q", () => {
    expect(repairAddress("Feuerwache 3, 10115 Berlin")).toEqual([]);
    expect(repairAddress("Am Quellenhof 2, 10115 Berlin")).toEqual([]);
  });
});

describe("AI suggestions", () => {
  const rows = [
    { id: "r1", address: "Hauptstr 12, 70173 Stuttgart" },
    { id: "r2", address: "Ind.geb. West, Gifhorn" },
  ];

  it("keeps plausible suggestions for known rows only", () => {
    expect(
      cleanRepairSuggestions(rows, [
        { id: "r1", address: "Hauptstätter Straße 12, 70173 Stuttgart" },
        { id: "r1", address: "second answer for the same row" },
        { id: "r2", address: "Industriegebiet West, 38518 Gifhorn" },
        { id: "x", address: "Somewhere 1, 10115 Berlin" },
      ]),
    ).toEqual([
      { id: "r1", address: "Hauptstätter Straße 12, 70173 Stuttgart" },
      { id: "r2", address: "Industriegebiet West, 38518 Gifhorn" },
    ]);
  });

  it("drops another postcode, another place and unchanged text", () => {
    expect(
      plausibleRepair(
        "Hauptstr 12, 70173 Stuttgart",
        "Hauptstraße 12, 10115 Berlin",
      ),
    ).toBe(false);
    expect(plausibleRepair("Ind.geb. West, Gifhorn", "Marienplatz 1")).toBe(
      false,
    );
    expect(
      cleanRepairSuggestions(rows, [
        { id: "r1", address: "  Hauptstr 12,  70173 Stuttgart " },
      ]),
    ).toEqual([]);
  });
});

describe("where an AI repair may go", () => {
  const llm = (
    provider: LlmSettings["provider"],
    baseUrl?: string,
  ): LlmSettings => ({
    provider,
    model: "m",
    ...(baseUrl ? { baseUrl } : {}),
  });
  const none: ManagedPolicy = {};

  it("treats a model on this computer as local", () => {
    expect(aiRepairRoute(llm("local"), none)).toEqual({ kind: "local" });
    expect(
      aiRepairRoute(llm("custom", "http://127.0.0.1:1234/v1"), none),
    ).toEqual({ kind: "local" });
    expect(aiRepairAllowed({ kind: "local" }, undefined)).toBe(true);
  });

  it("needs the opt-in for exactly the cloud provider's origin", () => {
    const route = aiRepairRoute(llm("openai"), none);
    expect(route).toEqual({
      kind: "cloud",
      provider: "openai",
      origin: "https://api.openai.com",
    });
    expect(aiRepairAllowed(route, undefined)).toBe(false);
    expect(aiRepairAllowed(route, "https://api.anthropic.com")).toBe(false);
    expect(aiRepairAllowed(route, "https://api.openai.com")).toBe(true);
  });

  it("treats a cloud model behind a local Ollama as a cloud provider", () => {
    const cloudModel: LlmSettings = {
      provider: "local",
      model: "gemma4:cloud",
    };
    const route = aiRepairRoute(cloudModel, none);
    expect(route).toEqual({
      kind: "cloud",
      provider: "local",
      origin: "https://ollama.com",
    });
    expect(aiRepairAllowed(route, undefined)).toBe(false);
    expect(aiRepairAllowed(route, "https://ollama.com")).toBe(true);
    // A copy under another name, reported by the server.
    expect(aiRepairRoute(llm("local"), none, "https://ollama.com")).toEqual(
      route,
    );
    expect(aiRepairRoute(cloudModel, { ai: { mode: "local-only" } })).toEqual({
      kind: "off",
    });
  });

  it("follows the machine-wide policy", () => {
    expect(
      aiRepairRoute(llm("claude"), { ai: { mode: "local-only" } }),
    ).toEqual({ kind: "off" });
    expect(aiRepairRoute(llm("local"), { ai: { mode: "local-only" } })).toEqual(
      { kind: "local" },
    );
    expect(aiRepairRoute(llm("local"), { ai: { mode: "off" } })).toEqual({
      kind: "off",
    });
    expect(aiRepairRoute(undefined, none)).toEqual({ kind: "off" });
    expect(aiRepairAllowed({ kind: "off" }, "https://api.openai.com")).toBe(
      false,
    );
  });
});
