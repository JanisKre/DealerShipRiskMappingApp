import { describe, expect, it } from "vitest";
import {
  houseNumberOf,
  isPoBox,
  postcodeAndTown,
  postcodeOf,
  townOf,
  streetAndNumbers,
  houseNumbersOf,
  withFirstHouseNumber,
} from "./address-parts";

describe("address parts", () => {
  it("reads the house number of the street part", () => {
    expect(houseNumberOf("Hauptstr. 12a, 80331 München")).toBe("12a");
    expect(houseNumberOf("Straße des 17. Juni 135, 10623 Berlin")).toBe("135");
    expect(houseNumberOf("80331 München, Hauptstraße 7")).toBe("7");
    expect(houseNumberOf("Industriestraße, 01067 Dresden")).toBeUndefined();
  });

  it("reads the postcode before the place", () => {
    expect(postcodeOf("Hauptstr. 12, 01067 Dresden")).toBe("01067");
    expect(postcodeOf(undefined)).toBeUndefined();
  });

  it("recognises post-office boxes", () => {
    expect(isPoBox("Postfach 10 12 34, 80331 München")).toBe(true);
    expect(isPoBox("PO Box 12")).toBe(true);
    expect(isPoBox("Postfachweg 3, 12345 Ort")).toBe(false);
    expect(isPoBox("Hauptstr. 1")).toBe(false);
  });
});

describe("postcodeAndTown", () => {
  it("returns postcode and town of the usual formats", () => {
    expect(postcodeAndTown("Geheimweg 5, 01067 Dresden")).toBe("01067 Dresden");
    expect(postcodeAndTown("Ring 2, 60311 Frankfurt am Main")).toBe(
      "60311 Frankfurt am Main",
    );
    expect(postcodeAndTown("Weg 1, 83646 Bad Tölz, Deutschland")).toBe(
      "83646 Bad Tölz",
    );
    expect(postcodeAndTown("Ohne Postleitzahl 3, Dresden")).toBeUndefined();
    expect(postcodeAndTown(undefined)).toBeUndefined();
  });

  it("never passes a street on, whatever the format", () => {
    for (const address of [
      "01067 Dresden Geheimweg 5",
      "Geheimweg 5; 01067 Dresden; Hinterhof Halle 3",
      "D-01067 Dresden - Geheimweg 5",
      "Geheimweg 12345 Nord, 01067 Dresden",
      "01067 Dresden Am Geheimhang 5",
      "01067 Dresden\nGeheimweg 5",
    ]) {
      const place = postcodeAndTown(address);
      expect(place, address).toBe("01067 Dresden");
    }
    expect(postcodeAndTown("83646 Bad Tölz Geheimstraße 7")).toBe(
      "83646 Bad Tölz",
    );
  });
});

describe("townOf", () => {
  it("returns the town after the postcode, never the street or the name", () => {
    expect(townOf("Geheimweg 5, 01067 Dresden")).toBe("Dresden");
    expect(
      townOf("Autohaus Dresden Reick, 01219 Dresden, Sachsen, Deutschland"),
    ).toBe("Dresden");
    expect(townOf("Seeburger Straße 27, 13581 Berlin")).toBe("Berlin");
    expect(townOf("Ring 2, 60311 Frankfurt am Main")).toBe("Frankfurt am Main");
    expect(townOf("Ohne Postleitzahl 3, Dresden")).toBeUndefined();
    expect(townOf(undefined)).toBeUndefined();
  });
});

describe("streetAndNumbers", () => {
  it.each([
    ["Hauptstr. 12 a", "Hauptstr.", ["12a"]],
    ["Hauptstr. 195-197", "Hauptstr.", ["195", "196", "197"]],
    ["Hauptstr. 5+7", "Hauptstr.", ["5", "7"]],
    ["Hauptstr. 5 u. 7", "Hauptstr.", ["5", "7"]],
    ["Hauptstr. 12a-c", "Hauptstr.", ["12a", "12b", "12c"]],
    // Longer than any plot: only the two ends are believed.
    ["Hauptstr. 1-99", "Hauptstr.", ["1", "99"]],
    ["Hauptstr. 12 Halle 3", "Hauptstr.", ["12"]],
    ["An der B 38 5", "An der B 38", ["5"]],
    ["Straße des 17. Juni 135", "Straße des 17. Juni", ["135"]],
    ["197", "", ["197"]],
  ])("reads %s", (text, street, numbers) => {
    expect(streetAndNumbers(text)).toEqual({ street, numbers });
  });

  it.each([
    "An der B 38",
    "Straße des 17. Juni",
    "Autohaus 24 GmbH",
    "01237 Dresden",
  ])("finds no house number in %s", (text) => {
    expect(streetAndNumbers(text)).toBeNull();
  });
});

describe("houseNumbersOf", () => {
  it("reads the numbers of a list over its separators", () => {
    expect(houseNumbersOf("Weg 195;197, 22089 Hamburg")).toEqual([
      "195",
      "197",
    ]);
    expect(houseNumbersOf("Weg 5, 01237 Dresden")).toEqual(["5"]);
  });
});

describe("withFirstHouseNumber", () => {
  it("keeps the first number of a list or range, with the town", () => {
    expect(withFirstHouseNumber("Weg 195;197, 22089 Hamburg")).toBe(
      "Weg 195, 22089 Hamburg",
    );
    expect(withFirstHouseNumber("Autohaus, Weg 5-7, 01237 Dresden")).toBe(
      "Autohaus, Weg 5, 01237 Dresden",
    );
  });

  it("drops a hall or an entrance after the number", () => {
    expect(withFirstHouseNumber("Weg 17 Halle 2, 01237 Dresden")).toBe(
      "Weg 17, 01237 Dresden",
    );
  });

  it("has nothing to simplify in a single number", () => {
    expect(withFirstHouseNumber("Weg 5 a 01237 Dresden")).toBeNull();
    expect(withFirstHouseNumber("Weg 5, 01237 Dresden")).toBeNull();
  });
});

describe("street and number in untidy addresses (December 2026)", () => {
  it.each([
    ["Musterweg 12 OT Leuben, 01257 Dresden", "12"],
    ["Musterweg 12 Gewerbegebiet Nord, 01257 Dresden", "12"],
    ["Musterweg 12 Autohaus, 01257 Dresden", "12"],
    ["Musterweg 12 1/2, 80331 München", "12"],
    ["Autohaus 2000, Hauptstraße 12, 01067 Dresden", "12"],
    ["12345 Musterstadt, Musterweg 5", "5"],
  ])("%s", (address, number) => {
    expect(houseNumberOf(address)).toBe(number);
  });

  it("asks for the street, not for the name with a number", () => {
    expect(
      withFirstHouseNumber("Autohaus 2000, Hauptstraße 12-14, 01067 Dresden"),
    ).toBe("Autohaus 2000, Hauptstraße 12, 01067 Dresden");
  });

  it("still takes the only part there is", () => {
    expect(houseNumberOf("Am Tor 3, 01067 Dresden")).toBe("3");
    expect(houseNumberOf("Hauptstraße 12, Halle 3, 01067 Dresden")).toBe("12");
  });
});
