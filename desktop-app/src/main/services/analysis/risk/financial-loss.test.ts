import { describe, expect, it } from "vitest";
import type {
  NatCatAssessment,
  PerilScore,
  VehicleTimeline,
} from "@shared/types";
import { PERILS } from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import {
  computeEalBreakdown,
  resolveHailFrequency,
  resolveHailZone,
} from "./financial-loss";

function perils(hail: number): PerilScore[] {
  return PERILS.map((peril) => ({
    peril,
    score: hail,
    hazardValue: 0,
    unit: "x",
  }));
}

const DETECTION = { vehicleCount: 100, confidence: 0.9, model: "test" };

describe("resolveHailZone", () => {
  it("uses the postcode zone when no provider covers hail", () => {
    expect(resolveHailZone(perils(10), 4)).toEqual({
      zone: 4,
      source: "postcode",
    });
  });

  it("estimates the zone from the weather-based hail score without a postcode zone", () => {
    expect(resolveHailZone(perils(62))).toEqual({
      zone: 4,
      source: "estimated",
    });
  });

  it("lets a licensed provider's hail score win over the postcode zone", () => {
    const natCat = {
      hazards: [{ peril: "hail", score: 100 }],
    } as unknown as NatCatAssessment;
    expect(resolveHailZone(perils(100), 2, natCat)).toEqual({
      zone: 6,
      source: "provider",
    });
  });
});

describe("computeEalBreakdown", () => {
  it("is hail-only and keeps the formula inputs", () => {
    const eb = computeEalBreakdown(DETECTION, perils(0), 6);
    // 100 counted vehicles × λ6 0.0116 × Σ p·S 4,709.09 = 5,462.55
    expect(eb.hail).toBe(5_462.55);
    expect(eb.total).toBe(5_462.55);
    expect(Object.keys(eb).sort()).toEqual(["hail", "hailDetail", "total"]);
    expect(eb.hailDetail).toEqual({
      vehicles: 100,
      exposedVehicles: 100,
      vehicleSource: "detected",
      zone: 6,
      zoneSource: "postcode",
      frequency: 0.0116,
      frequencySource: "zone",
      meanSeverityEur: 4_709.09,
    });
  });

  it("takes λ from a provider's annual exceedance probability", () => {
    const natCat = {
      hazards: [
        { peril: "hail", score: 40, annualExceedanceProbability: 0.02 },
      ],
    } as unknown as NatCatAssessment;
    const eb = computeEalBreakdown(DETECTION, perils(40), 6, undefined, natCat);
    // 100 vehicles × λ 0.02 × 4,709.09 = 9,418.19, not the zone λ.
    expect(eb.hailDetail?.frequency).toBe(0.02);
    expect(eb.hail).toBe(9_418.19);
    expect(eb.hailDetail?.zoneSource).toBe("provider");
  });

  describe("with an installed hail model", () => {
    const natCat = {
      hazards: [
        { peril: "hail", score: 40, annualExceedanceProbability: 0.02 },
      ],
    } as unknown as NatCatAssessment;
    const site = {
      lambdaS: 0.025,
      lambdaM: 0.015,
      lambdaL: 0.01,
      lambda: 0.05,
      pS: 0.5,
      pM: 0.3,
      pL: 0.2,
      severityEur: { S: 100, M: 1_000, L: 10_000 },
    };

    it("takes λ, p and S from it, before a provider, an edited zone and the postcode", () => {
      const edited = { ...DEFAULT_RISK_PARAMETERS, hailFrequencyZone6: 0.5 };
      const eb = computeEalBreakdown(
        DETECTION,
        perils(40),
        6,
        edited,
        natCat,
        "01067",
        { modelVersion: "test-model", site },
      );
      // 100 vehicles × λ 0.05 × (0.5·100 + 0.3·1,000 + 0.2·10,000 = 2,350)
      expect(eb.hail).toBe(11_750);
      const { lambda: _lambda, ...expected } = site;
      expect(eb.hailDetail).toMatchObject({
        frequency: 0.05,
        frequencySource: "hailModel",
        hailModelVersion: "test-model",
        meanSeverityEur: 2_350,
        hailModel: expected,
      });
    });

    it("keeps the mean loss after the terms and the terms with the result", () => {
      const limited = {
        ...site,
        severityNetEur: { S: 50, M: 900, L: 9_000 },
        terms: { deductibleEur: 500, limitEur: 90_000, ownLimit: true },
      };
      const eb = computeEalBreakdown(
        DETECTION,
        perils(40),
        6,
        undefined,
        undefined,
        "01067",
        { modelVersion: "test-model", site: limited },
      );
      // The EAL is the gross one.
      expect(eb.hail).toBe(11_750);
      expect(eb.hailDetail?.hailModel).toMatchObject({
        severityNetEur: limited.severityNetEur,
        terms: limited.terms,
      });
    });

    it("asks the model again for every count of a stock range", () => {
      const asked: number[] = [];
      const eb = computeEalBreakdown(
        {
          ...DETECTION,
          timeline: {
            counts: [50, 100, 200].map((vehicleCount, i) => ({
              vehicleCount,
              capturedAt: `202${i}-06-01`,
            })),
            min: 50,
            median: 100,
            max: 200,
          },
        } as unknown as typeof DETECTION,
        perils(40),
        6,
        undefined,
        undefined,
        "01067",
        {
          modelVersion: "test-model",
          site,
          forVehicles: (n) => {
            asked.push(n);
            // Twice the vehicles, half the loss per vehicle: the same EAL.
            const k = 100 / n;
            const { S, M, L } = site.severityEur;
            return { ...site, severityEur: { S: S * k, M: M * k, L: L * k } };
          },
        },
      );
      const range = eb.hailDetail?.stockRange;
      expect(range).toBeDefined();
      expect(asked).toEqual([50, 100, 200]);
      expect(range?.ealLow).toBeCloseTo(eb.hail, 2);
      expect(range?.ealHigh).toBeCloseTo(eb.hail, 2);
    });

    it("scores as without it outside its area, but records its version", () => {
      const outside = { modelVersion: "test-model", site: null };
      const args = [DETECTION, perils(0), 6, undefined, undefined] as const;
      const without = computeEalBreakdown(...args, "01067");
      const eb = computeEalBreakdown(...args, "01067", outside);
      expect(eb.hail).toBe(without.hail);
      expect(eb.hailDetail).toEqual({
        ...without.hailDetail,
        hailModelVersion: "test-model",
      });
      expect(eb.hailDetail?.frequencySource).toBe("postcode");
    });
  });

  it("takes λ as 1 / return period when no probability is given", () => {
    const natCat = {
      hazards: [{ peril: "hail", score: 40, returnPeriodYears: 50 }],
    } as unknown as NatCatAssessment;
    const eb = computeEalBreakdown(DETECTION, perils(40), 6, undefined, natCat);
    expect(eb.hailDetail?.frequency).toBe(0.02);
  });

  it("caps a severity above the vehicle value", () => {
    const eb = computeEalBreakdown(DETECTION, perils(0), 6, {
      ...DEFAULT_RISK_PARAMETERS,
      vehicleValueCarEur: 5_000,
      hailSeverityLargeEur: 50_000,
    });
    expect(eb.hailDetail?.meanSeverityEur).toBeLessThanOrEqual(5_000);
  });

  it("never estimates a vehicle count from the asset value", () => {
    const eb = computeEalBreakdown(undefined, perils(0), 1);
    expect(eb.total).toBe(0);
    expect(eb.hailDetail?.vehicleSource).toBe("none");
  });
});

describe("resolveHailFrequency", () => {
  const provider = {
    hazards: [{ peril: "hail", score: 40, annualExceedanceProbability: 0.02 }],
  } as unknown as NatCatAssessment;
  const own = { ...DEFAULT_RISK_PARAMETERS, hailFrequencyZone6: 0.02 };

  it("takes the postcode's value from the loss table", () => {
    const eb = computeEalBreakdown(
      DETECTION,
      perils(0),
      6,
      undefined,
      undefined,
      "72764",
    );
    // Reutlingen: 100 vehicles × 0.012744 × 4,709.09 = 6,001.27.
    expect(eb.hailDetail).toMatchObject({
      frequency: 0.012744,
      frequencySource: "postcode",
    });
    expect(eb.hail).toBeCloseTo(6_001.27, 2);
  });

  it("falls back to the zone for a postcode missing in the table", () => {
    const eb = computeEalBreakdown(
      DETECTION,
      perils(0),
      1,
      undefined,
      undefined,
      "60312",
    );
    expect(eb.hailDetail).toMatchObject({
      frequency: 0.0014,
      frequencySource: "zone",
    });
  });

  it("prefers a provider, then a changed zone value, over the table", () => {
    expect(resolveHailFrequency(6, own, "72764", provider)).toEqual({
      frequency: 0.02,
      source: "provider",
    });
    expect(resolveHailFrequency(6, own, "72764").source).toBe("zone");
    // The change is for zone 6 only; other zones keep the table.
    expect(resolveHailFrequency(5, own, "72764").source).toBe("postcode");
  });
});

describe("stock range (hail EAL over archived images)", () => {
  const timeline = (...counts: number[]): VehicleTimeline => ({
    counts: counts.map((vehicleCount, i) => ({
      candidateId: `c${i}`,
      capturedAt: `202${i}-06-01`,
      resolutionM: 0.3,
      vehicleCount,
    })),
    median: [...counts].sort((a, b) => a - b)[Math.floor(counts.length / 2)],
    min: Math.min(...counts),
    max: Math.max(...counts),
    computedAt: "2026-11-14T00:00:00Z",
  });

  it("adds the EAL at the lowest, median and highest archived count; the point EAL stays", () => {
    const eb = computeEalBreakdown(
      { ...DETECTION, timeline: timeline(60, 100, 140) },
      perils(0),
      6,
    );
    expect(eb.hail).toBe(5_462.55);
    expect(eb.hailDetail?.stockRange).toEqual({
      images: 3,
      from: "2020-06-01",
      to: "2022-06-01",
      vehiclesLow: 60,
      vehiclesMedian: 100,
      vehiclesHigh: 140,
      ealLow: 3_277.53,
      ealMedian: 5_462.55,
      ealHigh: 7_647.57,
      scaledToManual: false,
      snapshot: "typical",
    });
  });

  it("flags an analysed image well above the archived median", () => {
    const eb = computeEalBreakdown(
      { ...DETECTION, timeline: timeline(50, 60, 70) },
      perils(0),
      6,
    );
    expect(eb.hailDetail?.stockRange?.snapshot).toBe("high");
  });

  it("scales the archived counts to a manually reviewed count", () => {
    // Detector saw 100, the underwriter counted 120: archived counts × 1.2.
    const eb = computeEalBreakdown(
      {
        ...DETECTION,
        manualVehicleCount: 120,
        timeline: timeline(50, 100),
      },
      perils(0),
      6,
    );
    const range = eb.hailDetail?.stockRange;
    expect(range?.scaledToManual).toBe(true);
    expect(range?.vehiclesLow).toBe(60);
    expect(range?.vehiclesHigh).toBe(120);
  });

  it("gives no range for one archived image or without a machine count", () => {
    expect(
      computeEalBreakdown(
        { ...DETECTION, timeline: timeline(90) },
        perils(0),
        6,
      ).hailDetail?.stockRange,
    ).toBeUndefined();
    expect(
      computeEalBreakdown(
        {
          ...DETECTION,
          vehicleCount: 0,
          manualVehicleCount: 30,
          timeline: timeline(10, 20),
        },
        perils(0),
        6,
      ).hailDetail?.stockRange,
    ).toBeUndefined();
  });
});
