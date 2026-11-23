import { describe, expect, it } from "vitest";
import {
  foldText,
  parsePlaceQuery,
  textMatchScore,
  editDistance,
  tokenMatch,
} from "./place-query";

describe("foldText", () => {
  it.each([
    ["Müller", "mueller"],
    ["MUELLER", "mueller"],
    ["Straße", "strasse"],
    ["Škoda Citroën", "skoda citroen"],
  ])("%s → %s", (text, expected) => {
    expect(foldText(text)).toBe(expected);
  });
});

describe("parsePlaceQuery", () => {
  it("separates name, postcode and legal form", () => {
    expect(parsePlaceQuery("Autohaus Müller GmbH 01067")).toEqual({
      text: "Autohaus Müller 01067",
      tokens: ["autohaus", "mueller", "01067"],
      nameTokens: ["autohaus", "mueller"],
      postcode: "01067",
      addressIntent: false,
      categories: [],
      categoryTokens: [],
    });
  });

  it("reads a house number as an address", () => {
    const parsed = parsePlaceQuery("Ringweg 3a");
    expect(parsed.addressIntent).toBe(true);
    expect(parsed.nameTokens).toEqual(["ringweg"]);
  });

  it("turns kind words into Overture categories", () => {
    const parsed = parsePlaceQuery("Wohnmobilhändler Dresden");
    expect(parsed.categories).toEqual(["recreational_vehicle_dealer"]);
    expect(parsed.nameTokens).toEqual(["dresden"]);
    expect(parsePlaceQuery("Gebrauchtwagen Müller").categories).toContain(
      "used_auto_dealer",
    );
  });

  it("keeps the kind words, which may also be part of a name", () => {
    expect(
      parsePlaceQuery("Orak Sport- und Gebrauchtwagen GmbH").categoryTokens,
    ).toEqual(["gebrauchtwagen"]);
  });
});

describe("tokenMatch", () => {
  it("accepts prefixes, brand aliases and typos, not other words", () => {
    expect(tokenMatch("muster", "mustermann")).toBe(1);
    expect(tokenMatch("vw", "volkswagen")).toBe(1);
    expect(tokenMatch("mueler", "mueller")).toBeGreaterThan(0.6);
    expect(tokenMatch("mueller", "schmidt")).toBe(0);
    // Too short to guess a typo.
    expect(tokenMatch("bwm", "bmw")).toBe(0);
  });

  it("accepts swapped, missing and extra letters", () => {
    expect(tokenMatch("zweriad", "zweirad")).toBeGreaterThan(0.6);
    expect(tokenMatch("niederlasung", "niederlassung")).toBeGreaterThan(0.6);
    expect(tokenMatch("luxruy", "luxury")).toBeGreaterThan(0.6);
    // A word still being typed, with a slip in it.
    expect(tokenMatch("zweri", "zweirad")).toBeGreaterThan(0.6);
  });

  it("keeps short words and different words apart", () => {
    // One letter apart, but four letters are too few to call it a typo.
    expect(tokenMatch("opal", "opel")).toBe(0);
    expect(tokenMatch("schmidt", "schmitz")).toBe(0);
    expect(tokenMatch("hoffmann", "kaufmann")).toBe(0);
  });
});

describe("editDistance", () => {
  it("counts a swap of neighbouring letters as one edit", () => {
    expect(editDistance("zweriad", "zweirad", 2)).toBe(1);
    expect(editDistance("abc", "abc", 1)).toBe(0);
    expect(editDistance("kitten", "sitting", 3)).toBe(3);
  });

  it("stops above the limit", () => {
    expect(editDistance("mueller", "schmidt", 1)).toBe(2);
  });
});

describe("textMatchScore", () => {
  it("ignores generic words when the query names more", () => {
    expect(
      textMatchScore(
        ["autohaus", "mustermann"],
        "Mustermann Automobile, Dresden",
      ),
    ).toBe(1);
    expect(textMatchScore(["autohaus", "mustermann"], "Autohaus Schmidt")).toBe(
      0,
    );
  });

  it("uses generic words when they are all there is", () => {
    expect(textMatchScore(["autohaus"], "Autohaus Schmidt")).toBe(1);
    expect(textMatchScore([], "Autohaus Schmidt")).toBe(0);
  });
});
