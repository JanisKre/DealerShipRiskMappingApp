import { describe, expect, it } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "./parameters";
import {
  RISK_SCORE_PARAMETER_KEYS,
  riskParametersId,
  riskParametersStale,
  siteParametersId,
  staleRiskIds,
} from "./risk-parameters-id";
import { RiskAssessmentSchema, type RiskParameters } from "./types";

const P = DEFAULT_RISK_PARAMETERS;

describe("riskParametersId", () => {
  it("is deterministic and versioned", () => {
    expect(riskParametersId(P)).toBe(riskParametersId({ ...P }));
    expect(riskParametersId(P)).toMatch(/^p1-[0-9a-z]+$/);
  });

  it("changes with every parameter the score reads", () => {
    const base = riskParametersId(P);
    for (const key of RISK_SCORE_PARAMETER_KEYS) {
      const value = P[key];
      const changed = {
        ...P,
        [key]:
          typeof value === "number"
            ? value + 1
            : key === "hailCalibrationStatus"
              ? "calibrated"
              : `${value}x`,
      } as RiskParameters;
      expect(riskParametersId(changed), key).not.toBe(base);
    }
  });

  it("ignores parameters the score does not read", () => {
    expect(riskParametersId({ ...P, accumulationRadiusKm: 99 })).toBe(
      riskParametersId(P),
    );
  });

  it("applies the site's own vehicle value", () => {
    expect(siteParametersId({ vehicleValueEur: 55_000 }, P)).not.toBe(
      siteParametersId({}, P),
    );
    expect(siteParametersId({}, P)).toBe(riskParametersId(P));
  });
});

describe("riskParametersStale", () => {
  const current = riskParametersId(P);

  it("flags a risk computed with other parameters", () => {
    const changed = { ...P, hailFrequencyZone3: 0.5 };
    expect(riskParametersStale({ risk: { parametersId: current } }, P)).toBe(
      false,
    );
    expect(
      riskParametersStale({ risk: { parametersId: current } }, changed),
    ).toBe(true);
  });

  it("flags a risk whose site vehicle value changed since", () => {
    const site = {
      vehicleValueEur: 40_000,
      risk: { parametersId: siteParametersId({ vehicleValueEur: 40_000 }, P) },
    };
    expect(riskParametersStale(site, P)).toBe(false);
    expect(riskParametersStale({ ...site, vehicleValueEur: 60_000 }, P)).toBe(
      true,
    );
  });

  it("treats a missing id as unknown, not stale", () => {
    expect(riskParametersStale({ risk: {} }, { ...P, hailShareLarge: 1 })).toBe(
      false,
    );
    expect(riskParametersStale({}, P)).toBe(false);
  });

  it("lists the stale sites", () => {
    expect(
      staleRiskIds(
        [
          { id: "a", risk: { parametersId: current } },
          { id: "b", risk: { parametersId: "p1-old" } },
          { id: "c" },
        ],
        P,
      ),
    ).toEqual(["b"]);
  });

  it("keeps stored results without the id loadable", () => {
    const legacy = { overallScore: 10, perils: [], eal: 5, computedAt: "x" };
    expect(RiskAssessmentSchema.parse(legacy).parametersId).toBeUndefined();
    expect(
      RiskAssessmentSchema.parse({ ...legacy, parametersId: current })
        .parametersId,
    ).toBe(current);
  });
});
