import { describe, expect, it } from "vitest";
import { hash3, normal, poissonInverse, siteUid, uniform } from "./rng";

/** Reference values from the Python engine (hailengine/rng.py). */
describe("hail-engine rng (parity with the Python reference)", () => {
  it("hash3", () => {
    expect(hash3(1, 2, 3)).toBe(3019678167);
    expect(hash3(20261205, 444564, 511)).toBe(1191965903);
    expect(hash3(9002, 0, 4294967295)).toBe(3015798705);
  });
  it("siteUid (FNV-1a over UTF-8)", () => {
    expect(siteUid("99999900000001_50.000_8.000")).toBe(2214168895);
    expect(siteUid("demo-ulm")).toBe(653837063);
    expect(siteUid("Händler Süd")).toBe(4242610853);
  });
  it("uniform and normal", () => {
    expect(uniform(9002, 12, 653837063)).toBe(0.5063350115669891);
    expect(normal(20261205, 7, 16)).toBeCloseTo(0.740195354731277, 12);
  });
  it("poissonInverse", () => {
    expect(poissonInverse(0.3, 0.9)).toBe(1);
    expect(poissonInverse(2.5, 0.99)).toBe(7);
  });
  it("uniform is uniform", () => {
    let sum = 0;
    let sq = 0;
    const n = 200_000;
    for (let a = 0; a < n; a++) {
      const u = uniform(7, a, 12345);
      sum += u;
      sq += u * u;
    }
    expect(sum / n).toBeCloseTo(0.5, 2);
    expect(sq / n - (sum / n) ** 2).toBeCloseTo(1 / 12, 2);
  });
});
