import { describe, expect, it } from "vitest";
import { HAIL_FREQUENCY_BY_ZONE } from "./constants";
import {
  HAIL_LOSS_TABLE_POSTCODES,
  lookupHailDamageFrequency,
} from "./hail-loss-table";
import { lookupHailZone } from "./hail-zones";

/** Every postcode the table answers for. */
const entries = Array.from({ length: 100_000 }, (_, i) => {
  const postcode = String(i).padStart(5, "0");
  return { postcode, frequency: lookupHailDamageFrequency(postcode) };
}).filter((e): e is { postcode: string; frequency: number } =>
  Boolean(e.frequency),
);

describe("postcode loss table", () => {
  it("holds the stated number of plausible rates per vehicle", () => {
    expect(entries).toHaveLength(HAIL_LOSS_TABLE_POSTCODES);
    const values = entries.map((e) => e.frequency);
    expect(Math.min(...values)).toBeGreaterThan(0.0001);
    expect(Math.max(...values)).toBeLessThan(0.02);
  });

  it("reads single postcodes and nothing else", () => {
    expect(lookupHailDamageFrequency("72764")).toBe(0.012744);
    expect(lookupHailDamageFrequency("1219")).toBe(
      lookupHailDamageFrequency("01219"),
    );
    // No value in the supplied table.
    expect(lookupHailDamageFrequency("06280")).toBeNull();
    expect(lookupHailDamageFrequency("constructor")).toBeNull();
  });

  it("gives the zone defaults as the mean of the zone's postcodes", () => {
    for (const zone of [1, 2, 3, 4, 5, 6] as const) {
      const values = entries
        .filter((e) => lookupHailZone(e.postcode) === zone)
        .map((e) => e.frequency);
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      expect(HAIL_FREQUENCY_BY_ZONE[zone]).toBeCloseTo(mean, 4);
    }
  });
});
