import { describe, expect, it } from "vitest";
import type { AnalyzedDealership, RiskParameters } from "./types";
import { DEFAULT_RISK_PARAMETERS, RETIRED_HAIL_DEFAULTS } from "./parameters";
import {
  canMarkCalibrated,
  computeAccumulationClusters,
  computeHailEal,
  declaredVsCounted,
  hailCalibration,
  hailTermsChanged,
  netEventLossEur,
  productLimitBreach,
  siteNetHail,
  siteRiskParameters,
  withCalibrationFollowingEdit,
} from "./risk-math";

/**
 * Deterministic fixtures for the net view, the per-site vehicle value, the
 * declared-vs-counted comparison and the calibration status
 * (docs/risk-model.md, "Net view", "Declared value and vehicle value",
 * "Calibration status").
 */

/** Round p and S (0.6/0.3/0.1; 800/3,000/7,000 €), so the sums stay checkable by hand. */
const ROUND: RiskParameters = {
  ...DEFAULT_RISK_PARAMETERS,
  ...RETIRED_HAIL_DEFAULTS,
};

/** 100 counted vehicles in a zone with λ = 0.1. */
function site(over: Partial<AnalyzedDealership> = {}): AnalyzedDealership {
  return {
    id: "s1",
    name: "Autohaus",
    lat: 48.1,
    lon: 11.5,
    detection: {
      vehicleCount: 100,
      confidence: 0.8,
      model: "dealer_vehicles",
      boxes: [],
    } as unknown as AnalyzedDealership["detection"],
    risk: {
      overallScore: 80,
      perils: [],
      eal: 20_800,
      exposureEur: 2_500_000,
      computedAt: "2026-12-01T00:00:00Z",
      ealBreakdown: {
        hail: 20_800,
        total: 20_800,
        hailDetail: {
          vehicles: 100,
          exposedVehicles: 100,
          vehicleSource: "detected",
          zone: 5,
          zoneSource: "postcode",
          frequency: 0.1,
          meanSeverityEur: 2_080,
        },
      },
    },
    ...over,
  };
}

describe("net view with the hail model", () => {
  // λ 0.05 events at the lot; per vehicle 100 / 1,000 / 10,000 €.
  const withModel = (
    over: Partial<AnalyzedDealership> = {},
  ): AnalyzedDealership => {
    const d = structuredClone(site(over));
    const detail = d.risk!.ealBreakdown!.hailDetail!;
    detail.frequency = 0.05;
    detail.frequencySource = "hailModel";
    detail.hailModel = {
      lambdaS: 0.025,
      lambdaM: 0.015,
      lambdaL: 0.01,
      pS: 0.5,
      pM: 0.3,
      pL: 0.2,
      severityEur: { S: 100, M: 1_000, L: 10_000 },
    };
    return d;
  };

  it("uses the model's shares and losses, never those of the parameters", () => {
    // 0.05 × 100 × (0.5·100 + 0.3·1,000 + 0.2·10,000) = 11,750
    expect(siteNetHail(withModel(), ROUND).ealGrossEur).toBeCloseTo(11_750, 6);
    expect(
      siteNetHail(withModel(), {
        ...ROUND,
        hailSeverityLargeEur: 99_999,
        hailShareLarge: 0.9,
      }).ealGrossEur,
    ).toBeCloseTo(11_750, 6);
  });

  it("applies deductible and maximum indemnity per event of the lot", () => {
    // Events of 10,000 / 100,000 / 1,000,000 €; D 20,000, L 250,000:
    // 0.05 × (0.5·0 + 0.3·80,000 + 0.2·250,000) = 3,700
    const net = siteNetHail(
      withModel({ deductibleEur: 20_000, productLimitEur: 250_000 }),
      ROUND,
    );
    expect(net.ealNetEur).toBeCloseTo(3_700, 6);
  });

  // A model with a scatter of the loss: means after the terms are stored.
  const withScatter = (
    over: Partial<AnalyzedDealership> = {},
    terms = { deductibleEur: 20_000, limitEur: 250_000, ownLimit: true },
  ): AnalyzedDealership => {
    const d = withModel(over);
    Object.assign(d.risk!.ealBreakdown!.hailDetail!.hailModel!, {
      severityEur: { S: 100, M: 900, L: 2_000 },
      severityNetEur: { S: 40, M: 700, L: 1_900 },
      terms,
    });
    return d;
  };

  it("takes the stored means of a model with loss scatter", () => {
    const net = siteNetHail(
      withScatter({ deductibleEur: 20_000, productLimitEur: 250_000 }),
      ROUND,
    );
    // 0.05 × 100 × (0.5·100 + 0.3·900 + 0.2·2,000) = 3,600
    expect(net.ealGrossEur).toBeCloseTo(3_600, 6);
    // 0.05 × 100 × (0.5·40 + 0.3·700 + 0.2·1,900) = 3,050; the terms on
    // the class means would give 0.05 × (0.3·70,000 + 0.2·180,000) = 2,850.
    expect(net.ealNetEur).toBeCloseTo(3_050, 6);
  });

  it("knows when a result was computed for other terms", () => {
    const own = { deductibleEur: 20_000, productLimitEur: 250_000 };
    expect(hailTermsChanged(withScatter(own))).toBe(false);
    expect(hailTermsChanged(withScatter({ ...own, deductibleEur: 1 }))).toBe(
      true,
    );
    expect(hailTermsChanged(withScatter({ ...own, productLimitEur: 1 }))).toBe(
      true,
    );
    // Removed, although the model's usual limit is the same amount.
    expect(hailTermsChanged(withScatter({ deductibleEur: 20_000 }))).toBe(true);
    const usual = { deductibleEur: 0, limitEur: 250_000, ownLimit: false };
    expect(hailTermsChanged(withScatter({}, usual))).toBe(false);
    expect(
      hailTermsChanged(withScatter({ productLimitEur: 250_000 }, usual)),
    ).toBe(true);
    // Results without stored terms do not depend on them.
    expect(hailTermsChanged(withModel(own))).toBe(false);
    expect(hailTermsChanged(site(own))).toBe(false);
  });
});

describe("netEventLossEur", () => {
  it("subtracts the deductible, never below zero, and caps at the limit", () => {
    const terms = { deductibleEur: 50_000, limitEur: 500_000 };
    expect(netEventLossEur(80_000, terms)).toBe(30_000);
    expect(netEventLossEur(40_000, terms)).toBe(0);
    expect(netEventLossEur(700_000, terms)).toBe(500_000);
    expect(netEventLossEur(700_000, { deductibleEur: 0, limitEur: null })).toBe(
      700_000,
    );
  });
});

describe("siteNetHail", () => {
  it("applies deductible and limit per event and severity class", () => {
    const net = siteNetHail(
      site({ deductibleEur: 50_000, productLimitEur: 500_000 }),
      ROUND,
    );
    // Gross: 0.1 × 100 × (0.6·800 + 0.3·3,000 + 0.1·7,000) = 20,800.
    expect(net.ealGrossEur).toBeCloseTo(20_800, 6);
    // Per event: 80,000 / 300,000 / 700,000 gross → 30,000 / 250,000 /
    // 500,000 net; 0.1 × (0.6·30,000 + 0.3·250,000 + 0.1·500,000).
    expect(net.ealNetEur).toBeCloseTo(14_300, 6);
    // Scenario: 2.5 M€ × 15 % = 375,000 gross; − 50,000 = 325,000 net.
    expect(net.midEventGrossEur).toBe(375_000);
    expect(net.midEventNetEur).toBe(325_000);
    expect(net.scenarioDamage).toBe(0.15);
    expect(net.hasTerms).toBe(true);
  });

  it("matches the gross EAL of computeHailEal", () => {
    const gross = computeHailEal({ vehicles: 100, zone: 5, frequency: 0.1 });
    expect(siteNetHail(site()).ealGrossEur).toBeCloseTo(gross.eal, 6);
  });

  it("is net = gross without terms", () => {
    const net = siteNetHail(site());
    expect(net.hasTerms).toBe(false);
    expect(net.ealNetEur).toBeCloseTo(net.ealGrossEur ?? -1, 6);
    expect(net.midEventNetEur).toBe(net.midEventGrossEur);
  });

  it("has no EAL without counted vehicles", () => {
    const d = site();
    d.risk!.ealBreakdown!.hailDetail!.exposedVehicles = 0;
    const net = siteNetHail(d);
    expect(net.ealGrossEur).toBeNull();
    expect(net.ealNetEur).toBeNull();
  });

  it("is never above gross", () => {
    for (const deductibleEur of [0, 1_000, 100_000, 1e9])
      for (const productLimitEur of [undefined, 1, 250_000, 1e9]) {
        const net = siteNetHail(site({ deductibleEur, productLimitEur }));
        expect(net.ealNetEur!).toBeLessThanOrEqual(net.ealGrossEur! + 1e-9);
        expect(net.midEventNetEur).toBeLessThanOrEqual(net.midEventGrossEur);
      }
  });
});

describe("productLimitBreach and clusters, net", () => {
  it("reports the medium scenario net of the terms", () => {
    const breach = productLimitBreach(
      site({ deductibleEur: 50_000, productLimitEur: 300_000 }),
    );
    expect(breach.midEventLossEur).toBe(375_000);
    expect(breach.midEventNetLossEur).toBe(300_000);
  });

  it("sums each member's net scenario in a cluster", () => {
    const a = site({ id: "a", deductibleEur: 50_000 });
    const b = site({ id: "b", lat: 48.11, productLimitEur: 100_000 });
    const [cluster] = computeAccumulationClusters([a, b], 5);
    expect(cluster.natCatKpiEur).toBe(750_000);
    // a: 375,000 − 50,000; b: capped at 100,000.
    expect(cluster.natCatKpiNetEur).toBe(425_000);
  });
});

describe("siteRiskParameters", () => {
  it("replaces the vehicle value for a site that sets one", () => {
    const p = siteRiskParameters({ vehicleValueEur: 40_000 });
    expect(p.vehicleValueCarEur).toBe(40_000);
    expect(p.vehicleValueDefaultEur).toBe(40_000);
    expect(p.hailFrequencyZone1).toBe(
      DEFAULT_RISK_PARAMETERS.hailFrequencyZone1,
    );
  });

  it("keeps the portfolio parameters otherwise", () => {
    expect(siteRiskParameters({})).toBe(DEFAULT_RISK_PARAMETERS);
    expect(siteRiskParameters({ vehicleValueEur: 0 })).toBe(
      DEFAULT_RISK_PARAMETERS,
    );
    expect(siteRiskParameters(undefined)).toBe(DEFAULT_RISK_PARAMETERS);
  });

  it("caps S at a low site vehicle value", () => {
    const net = siteNetHail(site({ vehicleValueEur: 5_000 }), ROUND);
    // S_L = 7,000 is capped at 5,000: 0.1 × 100 × (480 + 900 + 500).
    expect(net.ealGrossEur).toBeCloseTo(18_800, 6);
  });
});

describe("declaredVsCounted", () => {
  it("flags more counted than declared as possible under-insurance", () => {
    const c = declaredVsCounted(site({ assetValue: 2_000_000 }));
    expect(c).toMatchObject({
      countedEur: 2_500_000,
      declaredEur: 2_000_000,
      differenceEur: 500_000,
      indication: "under",
    });
    expect(c?.ratio).toBeCloseTo(1.25, 6);
    expect(c?.differenceShare).toBeCloseTo(0.25, 6);
  });

  it("quotes the shortfall, not the counted share, as a share of the sum insured", () => {
    // 2.5 M counted against 15 M declared: 12.5 M less, 83 % of the sum insured.
    const c = declaredVsCounted(site({ assetValue: 15_000_000 }));
    expect(c?.indication).toBe("over");
    expect(c?.ratio).toBeCloseTo(1 / 6, 6);
    expect(c?.differenceShare).toBeCloseTo(5 / 6, 6);
  });

  it("flags less counted than declared, and a match within 10 %", () => {
    expect(declaredVsCounted(site({ assetValue: 4_000_000 }))?.indication).toBe(
      "over",
    );
    expect(declaredVsCounted(site({ assetValue: 2_400_000 }))?.indication).toBe(
      "match",
    );
  });

  it("compares nothing counted within the fallback circle", () => {
    const circle = {
      source: "synthetic",
      polygon: { type: "Polygon", coordinates: [] },
      areaSqm: 70_000,
      confidence: 0.1,
    } as AnalyzedDealership["boundary"];
    const d = site({ assetValue: 2_000_000, boundary: circle });
    expect(declaredVsCounted(d)).toBeNull();
    // Confirmed by a user it is an outline like any other.
    d.boundary = { ...circle!, confirmedAt: "2026-12-23T10:00:00Z" };
    expect(declaredVsCounted(d)).not.toBeNull();
  });

  it("compares nothing without a declared value or without a count", () => {
    expect(declaredVsCounted(site())).toBeNull();
    // An area estimate is no count: the declared value is the exposure.
    const estimated = site({ assetValue: 2_000_000 });
    estimated.detection = {
      ...estimated.detection!,
      model: "stub-area-heuristic",
    };
    expect(declaredVsCounted(estimated)).toBeNull();
  });
});

describe("hailCalibration", () => {
  const with_ = (over: Partial<RiskParameters>): RiskParameters => ({
    ...DEFAULT_RISK_PARAMETERS,
    ...over,
  });

  it("is placeholder by default and caps the confidence", () => {
    expect(hailCalibration()).toMatchObject({
      status: "placeholder",
      stored: "placeholder",
      valuesEdited: false,
      capsConfidence: true,
    });
  });

  it("counts edited λ, p or S as own values", () => {
    const c = hailCalibration(with_({ hailFrequencyZone3: 0.05 }));
    expect(c).toMatchObject({
      status: "own",
      stored: "placeholder",
      valuesEdited: true,
      capsConfidence: true,
    });
  });

  it("does not count other parameters as an edit of λ, p or S", () => {
    expect(hailCalibration(with_({ vehicleValueCarEur: 30_000 })).status).toBe(
      "placeholder",
    );
  });

  it("lifts the cap only for calibrated values, with source and date", () => {
    const c = hailCalibration(
      with_({
        hailCalibrationStatus: "calibrated",
        hailCalibrationSource: " Loss data 2019–2025 ",
        hailCalibrationDate: "2026-12-01",
      }),
    );
    expect(c).toMatchObject({
      status: "calibrated",
      source: "Loss data 2019–2025",
      date: "2026-12-01",
      capsConfidence: false,
    });
  });
  const calibrated = with_({
    hailCalibrationStatus: "calibrated",
    hailCalibrationSource: "Loss data 2019–2025",
    hailCalibrationDate: "2026-12-01",
  });

  it("allows 'calibrated' only with a source and a date (AK-3)", () => {
    expect(canMarkCalibrated(calibrated)).toBe(true);
    expect(
      canMarkCalibrated(with_({ hailCalibrationDate: "2026-12-01" })),
    ).toBe(false);
    expect(
      canMarkCalibrated(with_({ hailCalibrationSource: "Loss data" })),
    ).toBe(false);
    expect(
      canMarkCalibrated(
        with_({
          hailCalibrationSource: "  ",
          hailCalibrationDate: "2026-12-01",
        }),
      ),
    ).toBe(false);
  });

  it("drops calibrated λ, p or S back to own values when one changes (AK-3)", () => {
    const after = (patch: Partial<RiskParameters>): RiskParameters =>
      with_({
        ...calibrated,
        ...withCalibrationFollowingEdit(calibrated, patch),
      });
    expect(after({ hailFrequencyZone6: 0.5 }).hailCalibrationStatus).toBe(
      "own",
    );
    expect(hailCalibration(after({ hailShareLarge: 0.2 })).capsConfidence).toBe(
      true,
    );
    expect(after({ hailSeverityLargeEur: 9_000 }).hailCalibrationStatus).toBe(
      "own",
    );
    // Removing the evidence ends the calibration too.
    expect(after({ hailCalibrationSource: "" }).hailCalibrationStatus).toBe(
      "own",
    );
    // Unchanged values, other parameters, an explicit status: kept.
    expect(
      after({ hailFrequencyZone6: calibrated.hailFrequencyZone6 })
        .hailCalibrationStatus,
    ).toBe("calibrated");
    expect(after({ vehicleValueCarEur: 31_000 }).hailCalibrationStatus).toBe(
      "calibrated",
    );
    expect(
      after({ hailFrequencyZone6: 0.5, hailCalibrationStatus: "calibrated" })
        .hailCalibrationStatus,
    ).toBe("calibrated");
    // Own values or placeholders are left alone.
    expect(
      withCalibrationFollowingEdit(DEFAULT_RISK_PARAMETERS, {
        hailFrequencyZone6: 0.5,
      }),
    ).toEqual({ hailFrequencyZone6: 0.5 });
  });
});
