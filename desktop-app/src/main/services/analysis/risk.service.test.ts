import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  statement: { get: vi.fn(), run: vi.fn() },
  fetchWeather: vi.fn(),
  hailModelLookup: vi.fn(() => Promise.resolve(null)),
}));

vi.mock("../../db/database", () => ({
  getDb: () => ({ prepare: vi.fn(() => mocks.statement) }),
}));

vi.mock("../hail/weather.service", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../hail/weather.service")>();
  return { ...actual, fetchWeather: mocks.fetchWeather };
});

vi.mock("../hail/hail-model/hail-model.service", () => ({
  hailModelLookup: mocks.hailModelLookup,
}));

import { scoreRisk } from "./risk.service";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import {
  RISK_SCORE_PARAMETER_KEYS,
  riskParametersId,
} from "@shared/risk-parameters-id";
import type { RiskParameters } from "@shared/types";

const REAL_WEATHER = { hailProbability: 0.2 };

describe("scoreRisk with an installed hail model", () => {
  it.each([
    ["a hail zone", 3 as const, undefined, true],
    ["a postcode of the loss table only", undefined, "04460", true],
    ["neither", undefined, undefined, false],
  ])("asks it for %s", async (_name, hailZone, postalCode, inGermany) => {
    mocks.fetchWeather.mockRejectedValue(new Error("offline"));
    await scoreRisk(
      48.5,
      9.5,
      0,
      undefined,
      undefined,
      hailZone,
      undefined,
      undefined,
      postalCode,
    );
    expect(mocks.hailModelLookup).toHaveBeenLastCalledWith(
      48.5,
      9.5,
      null,
      inGermany,
      {},
    );
  });

  it("passes the contract terms on", async () => {
    mocks.fetchWeather.mockRejectedValue(new Error("offline"));
    const terms = { deductibleEur: 1_000, maxPayoutEur: 200_000 };
    await scoreRisk(
      48.5,
      9.5,
      0,
      undefined,
      undefined,
      3,
      undefined,
      undefined,
      undefined,
      terms,
    );
    expect(mocks.hailModelLookup).toHaveBeenLastCalledWith(
      48.5,
      9.5,
      null,
      true,
      terms,
    );
  });
});

describe("scoreRisk weather resilience", () => {
  it("does not abort the analysis when the weather lookup fails", async () => {
    // A transient Open-Meteo outage/503 must not take down a result that
    // boundary detection and vehicle counting already computed successfully.
    mocks.fetchWeather.mockRejectedValue(new Error("Open-Meteo 503"));

    const result = await scoreRisk(52.5, 13.4, 100_000);

    expect(result.overallScore).toBeGreaterThanOrEqual(0);
    const weatherEvidence = result.evidence?.find(
      (e) => e.source === "Open-Meteo",
    );
    expect(weatherEvidence?.fallbackUsed).toBe(true);
    expect(weatherEvidence?.confidence).toBeLessThan(0.55);
    // No data came back: the evidence must not describe a CAPE answer.
    expect(weatherEvidence?.method).toBe(
      "neutral placeholder after a failed weather lookup",
    );
    expect(weatherEvidence?.spatialResolution).toBe("none");
    expect(weatherEvidence?.dataVersion).toBeUndefined();
  });

  it("does not flag a fallback when the weather lookup succeeds", async () => {
    mocks.fetchWeather.mockResolvedValue(REAL_WEATHER);

    const result = await scoreRisk(52.5, 13.4, 100_000);

    const weatherEvidence = result.evidence?.find(
      (e) => e.source === "Open-Meteo",
    );
    expect(weatherEvidence?.fallbackUsed).toBe(false);
    expect(weatherEvidence?.confidence).toBe(0.55);
  });
});

describe("scoreRisk weather lookup", () => {
  it("does not fetch weather when the postcode zone decides the score", async () => {
    mocks.fetchWeather.mockClear();

    const result = await scoreRisk(
      52.5,
      13.4,
      100_000,
      undefined,
      undefined,
      3,
    );

    expect(mocks.fetchWeather).not.toHaveBeenCalled();
    expect(result.evidence?.some((e) => e.source === "Open-Meteo")).toBe(false);
    expect(
      result.evidence?.find((e) => e.source === "Postcode hail zones")
        ?.dataVersion,
    ).toContain("2024");
  });

  it("caps the overall confidence while λ, p and S are placeholders", async () => {
    mocks.fetchWeather.mockResolvedValue(REAL_WEATHER);

    const result = await scoreRisk(
      52.5,
      13.4,
      100_000,
      undefined,
      undefined,
      3,
    );

    expect(result.confidence).toBeLessThanOrEqual(0.6);
  });
});

describe("scoreRisk perils", () => {
  it("scores hail only", async () => {
    mocks.fetchWeather.mockResolvedValue(REAL_WEATHER);

    const result = await scoreRisk(52.5, 13.4, 100_000);

    expect(result.perils.map((p) => p.peril)).toEqual(["hail"]);
    expect(result.overallScore).toBe(20);
  });
});

describe("scoreRisk utilisation", () => {
  const boundary = {
    source: "synthetic",
    areaSqm: 3_000,
    confidence: 0.3,
  } as Parameters<typeof scoreRisk>[4];
  // The fallback detector: lot area ÷ 25 m², 120 "vehicles" on 3 000 m²,
  // which the capacity (also 25 m² per vehicle) only restates.
  const areaEstimate = {
    model: "stub-area-heuristic",
    vehicleCount: 120,
    confidence: 0.2,
  } as Parameters<typeof scoreRisk>[3];

  it("leaves utilisation unknown for an area-estimated count", async () => {
    const result = await scoreRisk(52.5, 13.4, 0, areaEstimate, boundary, 3);
    expect(result.utilisation).toBeUndefined();
    expect(result.capacityEstimate).toBe(120);
  });

  it("uses a reviewed count on an area-estimated detection", async () => {
    const result = await scoreRisk(
      52.5,
      13.4,
      0,
      { ...areaEstimate!, manualVehicleCount: 60 },
      boundary,
      3,
    );
    expect(result.utilisation).toBe(0.5);
  });

  it("computes utilisation from a model count", async () => {
    const result = await scoreRisk(
      52.5,
      13.4,
      0,
      { ...areaEstimate!, model: "yolo", vehicleCount: 96 },
      boundary,
      3,
    );
    expect(result.utilisation).toBe(0.8);
  });
});

describe("scoreRisk parameter-set id (KR-5)", () => {
  const boundary = {
    source: "alkis",
    areaSqm: 4_000,
    confidence: 0.8,
  } as Parameters<typeof scoreRisk>[4];
  const detections = [
    { model: "yolo", vehicleCount: 80, confidence: 0.7 },
    {
      model: "yolo",
      vehicleCount: 80,
      confidence: 0.7,
      manualVehicleCount: 50,
    },
  ] as Array<Parameters<typeof scoreRisk>[3]>;
  const perturbed = (value: unknown): unknown =>
    typeof value === "number" ? value * 2 + 1 : `${String(value)}x`;
  const withoutTime = (
    risk: Awaited<ReturnType<typeof scoreRisk>>,
  ): Omit<typeof risk, "computedAt"> => {
    const { computedAt: _at, ...rest } = risk;
    return rest;
  };

  it("stamps the id of the parameters it was computed with", async () => {
    const result = await scoreRisk(52.5, 13.4, 0, detections[0], boundary, 3);
    expect(result.parametersId).toBe(riskParametersId(DEFAULT_RISK_PARAMETERS));
  });

  it("reads no parameter outside the hashed list", async () => {
    // Evidence carries retrieval times: one clock for every score.
    vi.useFakeTimers({ now: new Date("2026-12-21T12:00:00Z") });
    const hashed = new Set<string>(RISK_SCORE_PARAMETER_KEYS);
    const others = (
      Object.keys(DEFAULT_RISK_PARAMETERS) as (keyof RiskParameters)[]
    ).filter((key) => !hashed.has(key));
    expect(others.length).toBeGreaterThan(0);
    for (const detection of detections) {
      const base = withoutTime(
        await scoreRisk(52.5, 13.4, 0, detection, boundary, 3),
      );
      for (const key of others) {
        const parameters = {
          ...DEFAULT_RISK_PARAMETERS,
          [key]: perturbed(DEFAULT_RISK_PARAMETERS[key]),
        } as RiskParameters;
        const changed = withoutTime(
          await scoreRisk(52.5, 13.4, 0, detection, boundary, 3, parameters),
        );
        expect(changed, key).toEqual(base);
      }
    }
    vi.useRealTimers();
  });
});
