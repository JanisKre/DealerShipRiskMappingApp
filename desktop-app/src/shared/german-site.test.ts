import { describe, expect, it } from "vitest";
import { knownInGermany } from "./german-site";
import { lookupHailZone } from "./hail-zones";

describe("sites known to lie in Germany", () => {
  it("have a hail zone", () => {
    expect(knownInGermany({ hailZone: 1 })).toBe(true);
  });

  it("or a postcode of the loss table that has no zone", () => {
    expect(lookupHailZone("04460")).toBeNull();
    expect(knownInGermany({ hailPostalCode: "04460" })).toBe(true);
  });

  it("are not sites without a postcode or with an unknown one", () => {
    expect(knownInGermany({})).toBe(false);
    expect(knownInGermany({ hailZone: null, hailPostalCode: null })).toBe(
      false,
    );
    expect(knownInGermany({ hailPostalCode: "00000" })).toBe(false);
  });
});
