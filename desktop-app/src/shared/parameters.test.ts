import { describe, expect, it } from "vitest";
import {
  DEFAULT_RISK_PARAMETERS,
  PARAMETERS_REVISION,
  RETIRED_HAIL_DEFAULTS,
  normalizeRiskParameters,
  sessionParameters,
} from "./parameters";
import { RiskParametersSchema } from "./types";

describe("risk parameter normalization", () => {
  it("fills missing legacy values from defaults", () => {
    const result = normalizeRiskParameters({
      vehicleValueCarEur: 42_000,
    });

    expect(result.vehicleValueCarEur).toBe(42_000);
    expect(result.hailFrequencyZone4).toBe(
      DEFAULT_RISK_PARAMETERS.hailFrequencyZone4,
    );
  });

  it("does not mutate the input patch", () => {
    const patch = { vehicleValueCarEur: 42_000 };
    normalizeRiskParameters(patch);
    expect(patch).toEqual({ vehicleValueCarEur: 42_000 });
  });

  it("moves retired boundary defaults to the retuned ones", () => {
    const result = normalizeRiskParameters({
      boundaryGrowLowThreshold: 0.15,
      boundaryMaxAreaSqm: 200_000,
      syntheticBoundaryRadiusM: 100,
    });
    expect(result.boundaryGrowLowThreshold).toBe(0.4);
    expect(result.boundaryMaxAreaSqm).toBe(60_000);
    expect(result.syntheticBoundaryRadiusM).toBe(160);
  });

  it("keeps boundary values the user chose deliberately", () => {
    const result = normalizeRiskParameters({
      boundaryGrowLowThreshold: 0.25,
      boundaryMaxAreaSqm: 90_000,
      syntheticBoundaryRadiusM: 120,
    });
    expect(result.boundaryGrowLowThreshold).toBe(0.25);
    expect(result.boundaryMaxAreaSqm).toBe(90_000);
    expect(result.syntheticBoundaryRadiusM).toBe(120);
  });

  it("rejects invalid values instead of silently accepting them", () => {
    expect(() => normalizeRiskParameters({ vehicleValueCarEur: -1 })).toThrow();
    expect(() =>
      normalizeRiskParameters({ hailSeverityLargeEur: -100 }),
    ).toThrow();
    expect(() => normalizeRiskParameters({ alertHailZone: 7 })).toThrow();
  });

  it("loads parameters saved before the hail EAL (screening-0.4.0)", () => {
    // A stored session: every field of that release, none of the hail EAL ones.
    const {
      hailFrequencyZone1: _1,
      hailFrequencyZone2: _2,
      hailFrequencyZone3: _3,
      hailFrequencyZone4: _4,
      hailFrequencyZone5: _5,
      hailFrequencyZone6: _6,
      hailShareSmall: _s,
      hailShareMedium: _m,
      hailShareLarge: _l,
      hailSeveritySmallEur: _ss,
      hailSeverityMediumEur: _sm,
      hailSeverityLargeEur: _sl,
      alertHailZone: _z,
      ...rest
    } = DEFAULT_RISK_PARAMETERS;
    const legacy = {
      ...rest,
      hailDamageFraction: 0.15,
      floodDamageHq100: 0.15,
      alertExtremeScore: 75,
      // Score caps of the perils removed with the hail-only model.
      windScoreMaxKmh: 120,
      lightningScoreMaxDensity: 5,
      snowScoreMaxCm: 50,
      heatHotdaysScoreMax: 40,
      floodScoreMaxAnnualPrecipMm: 1200,
    };

    const parsed = RiskParametersSchema.parse(legacy);

    expect(parsed).toEqual(DEFAULT_RISK_PARAMETERS);
    expect(parsed).not.toHaveProperty("hailDamageFraction");
    expect(parsed).not.toHaveProperty("alertExtremeScore");
    expect(parsed).not.toHaveProperty("windScoreMaxKmh");
  });

  it("keeps a value typed now that equals a retired default", () => {
    expect(
      normalizeRiskParameters(
        { syntheticBoundaryRadiusM: 100 },
        { keepRetiredDefaults: true },
      ).syntheticBoundaryRadiusM,
    ).toBe(100);
  });

  it("migrates a stored session once: only without the current revision", () => {
    const parameters = { syntheticBoundaryRadiusM: 100 };
    expect(sessionParameters({ parameters }).syntheticBoundaryRadiusM).toBe(
      160,
    );
    expect(
      sessionParameters({ parameters, parametersRevision: PARAMETERS_REVISION })
        .syntheticBoundaryRadiusM,
    ).toBe(100);
  });

  it("moves an untouched set of old hail defaults to the loss table", () => {
    const parameters = { ...DEFAULT_RISK_PARAMETERS, ...RETIRED_HAIL_DEFAULTS };
    for (const parametersRevision of [undefined, 1])
      expect(sessionParameters({ parameters, parametersRevision })).toEqual(
        DEFAULT_RISK_PARAMETERS,
      );
  });

  it("keeps an edited or calibrated hail set complete, never mixed", () => {
    const edited = {
      ...DEFAULT_RISK_PARAMETERS,
      ...RETIRED_HAIL_DEFAULTS,
      hailFrequencyZone3: 0.05,
    };
    expect(
      sessionParameters({ parameters: edited, parametersRevision: 1 }),
    ).toEqual(edited);
    const calibrated = {
      ...DEFAULT_RISK_PARAMETERS,
      ...RETIRED_HAIL_DEFAULTS,
      hailCalibrationStatus: "calibrated" as const,
      hailCalibrationSource: "Loss data",
      hailCalibrationDate: "2026-12-01",
    };
    expect(
      sessionParameters({ parameters: calibrated, parametersRevision: 1 }),
    ).toEqual(calibrated);
  });

  it("does not undo old values typed under the current revision", () => {
    const parameters = { ...DEFAULT_RISK_PARAMETERS, ...RETIRED_HAIL_DEFAULTS };
    expect(
      sessionParameters({ parameters, parametersRevision: PARAMETERS_REVISION })
        .hailSeveritySmallEur,
    ).toBe(800);
  });
});
