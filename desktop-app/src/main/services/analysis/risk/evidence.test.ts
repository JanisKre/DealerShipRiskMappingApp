import type { HailEalDetail } from "@shared/types";
import { describe, expect, it } from "vitest";
import type { BoundaryQuality } from "@shared/types/boundary";
import type {
  BoundaryResult,
  RiskEvidence,
  RiskParameters,
} from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import {
  BOUNDARY_DISAGREEMENT,
  siteLimitations,
} from "@shared/provenance-text";
import { hailCalibration } from "@shared/risk-math";
import { hailZoneSourceKey } from "@shared/hail-zone-source";
import {
  HAIL_EAL_CALIBRATED_PREFIX,
  HAIL_EAL_OWN_VALUES,
  HAIL_EAL_MODEL,
  HAIL_EAL_PLACEHOLDERS,
  HAIL_MODEL_SOURCE,
  HAIL_ZONE_TABLE_VERSION,
  HAIL_VEHICLES_FROM_ASSET_VALUE,
  HAIL_ZONE_ESTIMATED,
  HAIL_ZONE_NO_SERVICE,
  HAIL_ZONE_REGIONAL,
  HAIL_ZONE_UNREACHABLE,
  NATCAT_SCORES_ONLY_SUFFIX,
  overallConfidence,
  riskEvidence,
  riskLimitations,
  withNatCatFailure,
  HAIL_FREQUENCY_IS_DEFAULT,
} from "./evidence";

const PARCEL: BoundaryResult = {
  source: "alkis",
  role: "parcel",
  polygon: {
    type: "Polygon",
    coordinates: [
      [
        [13.0, 52.0],
        [13.001, 52.0],
        [13.001, 52.001],
        [13.0, 52.0],
      ],
    ],
  },
  areaSqm: 8_000,
  confidence: 0.6,
  reviewRequired: true,
};

describe("riskLimitations boundary review", () => {
  it("flags an unreviewed parcel boundary", () => {
    const limitations = riskLimitations(PARCEL, undefined);
    expect(limitations).toContain(
      "Boundary requires review before underwriting use",
    );
    expect(limitations).toContain(
      "Boundary represents parcel, not a confirmed operational lot",
    );
  });

  it("records a user confirmation instead of the review warnings", () => {
    const limitations = riskLimitations(
      {
        ...PARCEL,
        reviewRequired: false,
        confirmedAt: "2026-10-04T10:00:00.000Z",
      },
      undefined,
    );
    expect(limitations).toContain(
      "Boundary confirmed by visual review on 2026-10-04, not a cadastral survey",
    );
    expect(limitations.join("\n")).not.toMatch(/requires review|parcel/);
  });
});

describe("hail EAL provenance", () => {
  const detail = {
    vehicles: 10,
    exposedVehicles: 10,
    zone: 3 as const,
    frequency: 0.04,
    meanSeverityEur: 2_080,
  };

  it("always marks the hail EAL parameters as placeholders", () => {
    expect(riskLimitations(undefined, undefined)).toContain(
      HAIL_EAL_PLACEHOLDERS,
    );
  });

  it("names the hail model instead of the parameters' status where it was used", () => {
    const fromModel = {
      ...detail,
      vehicleSource: "detected" as const,
      zoneSource: "postcode" as const,
      frequencySource: "hailModel" as const,
      hailModelVersion: "test-model",
    };
    const limitations = riskLimitations(
      undefined,
      undefined,
      undefined,
      fromModel,
    );
    expect(limitations).toContain(HAIL_EAL_MODEL);
    expect(limitations).not.toContain(HAIL_EAL_PLACEHOLDERS);
    const evidence = riskEvidence(undefined, undefined, undefined, fromModel);
    expect(evidence.find((e) => e.source === HAIL_MODEL_SOURCE)).toMatchObject({
      dataVersion: "test-model",
      fallbackUsed: false,
    });
  });

  it("flags an estimated hail zone and an asset-value vehicle count", () => {
    const limitations = riskLimitations(undefined, undefined, undefined, {
      ...detail,
      vehicleSource: "assetValue",
      zoneSource: "estimated",
    });
    expect(limitations).toContain(HAIL_ZONE_ESTIMATED);
    expect(limitations).toContain(HAIL_VEHICLES_FROM_ASSET_VALUE);
  });

  it("adds hail-zone evidence with lower confidence when the zone is estimated", () => {
    const postcode = riskEvidence(undefined, undefined, undefined, {
      ...detail,
      vehicleSource: "detected",
      zoneSource: "postcode",
    });
    const estimated = riskEvidence(undefined, undefined, undefined, {
      ...detail,
      vehicleSource: "detected",
      zoneSource: "estimated",
    });
    // Without hazard evidence only the hail-zone evidence is listed.
    expect(postcode[0]).toMatchObject({
      source: "Postcode hail zones",
      fallbackUsed: false,
      limitations: [HAIL_ZONE_REGIONAL],
    });
    expect(postcode[0].dataVersion).toBeTruthy();
    expect(estimated[0]).toMatchObject({ fallbackUsed: true });
    expect(estimated[0].confidence).toBeLessThan(postcode[0].confidence);
  });

  it("does not name Open-Meteo as the zone source without weather data", () => {
    const detailEstimated = {
      ...detail,
      vehicleSource: "detected" as const,
      zoneSource: "estimated" as const,
    };
    const base = {
      retrievedAt: "2026-01-01T00:00:00Z",
      spatialResolution: "model grid",
      method: "m",
      confidence: 0.15,
    };
    const off = riskEvidence(
      undefined,
      undefined,
      {
        ...base,
        source: "No weather service",
        fallbackUsed: true,
        limitations: [],
      },
      detailEstimated,
    );
    expect(off[1]).toMatchObject({
      source: "No postcode zone, no weather service",
      fallbackUsed: true,
    });
    const failed = riskEvidence(
      undefined,
      undefined,
      { ...base, source: "Open-Meteo", fallbackUsed: true, limitations: [] },
      detailEstimated,
    );
    expect(failed[1].source).toBe("Weather service unreachable");
    const ok = riskEvidence(
      undefined,
      undefined,
      { ...base, source: "Open-Meteo", fallbackUsed: false, limitations: [] },
      detailEstimated,
    );
    expect(ok[1].source).toBe("Open-Meteo");
    expect(
      riskLimitations(
        undefined,
        undefined,
        undefined,
        detailEstimated,
        undefined,
        {
          ...base,
          source: "Open-Meteo",
          fallbackUsed: true,
          limitations: [],
        },
      ).join("|"),
    ).toContain("could not be reached");
  });
});

describe("placeholder hail zone in the UI (AK-14)", () => {
  it("names a zone without weather data a placeholder, not an estimate", () => {
    expect(hailZoneSourceKey("estimated", [HAIL_ZONE_NO_SERVICE])).toBe(
      "placeholder",
    );
    expect(hailZoneSourceKey("estimated", [HAIL_ZONE_UNREACHABLE])).toBe(
      "placeholder",
    );
  });

  it("keeps a zone estimated from weather data, and the other sources", () => {
    expect(hailZoneSourceKey("estimated", [HAIL_ZONE_ESTIMATED])).toBe(
      "estimated",
    );
    expect(hailZoneSourceKey("estimated", undefined)).toBe("estimated");
    expect(hailZoneSourceKey("postcode", [HAIL_ZONE_NO_SERVICE])).toBe(
      "postcode",
    );
    expect(hailZoneSourceKey("provider", [])).toBe("provider");
  });
});

describe("NatCat provider with scores only (AK-19)", () => {
  it("stores the limitation in English like every other one", () => {
    const limitations = riskLimitations(undefined, undefined, {
      provider: "munichre-lri",
      retrievedAt: "2026-12-01T00:00:00Z",
      hazards: [{ peril: "hail", score: 40, unit: "class" }],
      attributes: {},
      evidence: {
        source: "Munich Re",
        retrievedAt: "2026-12-01T00:00:00Z",
        method: "m",
        confidence: 0.8,
        fallbackUsed: false,
        limitations: [],
      },
    });
    expect(limitations).toContain(`munichre-lri${NATCAT_SCORES_ONLY_SUFFIX}`);
    expect(limitations.join("|")).not.toMatch(/liefert|bleibt/);
  });
});

describe("overallConfidence", () => {
  const item = (source: string, confidence: number): RiskEvidence => ({
    source,
    retrievedAt: "2026-11-19T00:00:00Z",
    method: "m",
    confidence,
    fallbackUsed: false,
    limitations: [],
  });

  it("never exceeds the weakest link of the hail chain", () => {
    const evidence = [item("Open-Meteo", 0.3), item("ALKIS", 0.95)];
    expect(overallConfidence(evidence)).toBe(0.3);
  });

  it("is capped while the EAL parameters are placeholders", () => {
    expect(overallConfidence([item("Provider", 0.9)], "Provider")).toBe(0.6);
  });

  it("is zero without evidence", () => {
    expect(overallConfidence([])).toBe(0);
  });
});

describe("calibration status of λ, p and S", () => {
  const item = (source: string, confidence: number): RiskEvidence => ({
    source,
    retrievedAt: "2026-11-19T00:00:00Z",
    method: "m",
    confidence,
    fallbackUsed: false,
    limitations: [],
  });
  const calibration = (
    over: Partial<RiskParameters>,
  ): ReturnType<typeof hailCalibration> =>
    hailCalibration({ ...DEFAULT_RISK_PARAMETERS, ...over });

  it("keeps the cap for own values and lifts it once calibrated", () => {
    const evidence = [item("Provider", 0.9)];
    const own = calibration({ hailCalibrationStatus: "own" });
    const calibrated = calibration({ hailCalibrationStatus: "calibrated" });
    expect(overallConfidence(evidence, "Provider", own)).toBe(0.6);
    expect(overallConfidence(evidence, "Provider", calibrated)).toBe(0.9);
    // The weakest link of the hail chain still bounds it.
    expect(
      overallConfidence(
        [item("Provider", 0.9), item("Open-Meteo", 0.3)],
        "Provider",
        calibrated,
      ),
    ).toBe(0.3);
  });

  it("states the status in the limitations instead of always 'placeholder'", () => {
    const of = (over: Partial<RiskParameters>): string[] =>
      riskLimitations(undefined, undefined, undefined, undefined, {
        ...calibration(over),
      });
    expect(of({})).toContain(HAIL_EAL_PLACEHOLDERS);
    // Edited λ without a status count as own values.
    const own = of({ hailFrequencyZone4: 0.08 });
    expect(own).not.toContain(HAIL_EAL_PLACEHOLDERS);
    expect(own).toContain(HAIL_EAL_OWN_VALUES);
    expect(
      of({
        hailCalibrationStatus: "own",
        hailCalibrationSource: "UW workshop",
        hailCalibrationDate: "2026-12-01",
      }),
    ).toContain(`${HAIL_EAL_OWN_VALUES} (UW workshop, 2026-12-01)`);
    expect(
      of({
        hailCalibrationStatus: "calibrated",
        hailCalibrationSource: "Loss data 2019–2025",
      }),
    ).toContain(`${HAIL_EAL_CALIBRATED_PREFIX}Loss data 2019–2025`);
  });

  it("names a default frequency only where the site uses one (UW-2)", () => {
    const detail = (
      zone: number,
      frequencySource: "postcode" | "zone" | "provider",
    ): HailEalDetail =>
      ({ zone, frequencySource, vehicles: 10 }) as HailEalDetail;
    const of = (d: HailEalDetail, over: Partial<RiskParameters>): string[] =>
      riskLimitations(undefined, undefined, undefined, d, {
        ...calibration(over),
      });
    const own = { hailFrequencyZone4: 0.08 };
    expect(of(detail(3, "postcode"), own)).toContain(HAIL_FREQUENCY_IS_DEFAULT);
    expect(of(detail(4, "zone"), own)).not.toContain(HAIL_FREQUENCY_IS_DEFAULT);
    expect(of(detail(3, "provider"), own)).not.toContain(
      HAIL_FREQUENCY_IS_DEFAULT,
    );
    // With untouched defaults the status line says it for all of them.
    expect(of(detail(3, "postcode"), {})).not.toContain(
      HAIL_FREQUENCY_IS_DEFAULT,
    );
  });

  it("names the postcode zones an own zoning model", () => {
    expect(HAIL_ZONE_TABLE_VERSION).toContain("own postcode zoning model");
    expect(HAIL_ZONE_TABLE_VERSION).toContain("not a GDV or tariff zone");
  });
});

describe("withNatCatFailure", () => {
  const risk = {
    overallScore: 40,
    perils: {},
    eal: 100,
    confidence: 0.5,
    evidence: [],
    limitations: ["Risk model is a screening model"],
    computedAt: "2026-12-15T00:00:00.000Z",
  } as unknown as Parameters<typeof withNatCatFailure>[0];

  it("leaves a risk without a failure unchanged", () => {
    expect(withNatCatFailure(risk, undefined)).toBe(risk);
  });

  it("records the failed source as a fallback with a limitation", () => {
    const result = withNatCatFailure(risk, {
      provider: "munichre-lri",
      reason: "Munich Re request failed (503)",
    });
    const limitation =
      "Selected hail source munichre-lri failed (Munich Re request failed (503)); the screening model scored hail instead";
    expect(result.evidence?.[0]).toMatchObject({
      source: "munichre-lri",
      confidence: 0,
      fallbackUsed: true,
      limitations: [limitation],
    });
    expect(result.limitations).toEqual([
      "Risk model is a screening model",
      limitation,
    ]);
    // The screening chain scored the site; its confidence stays.
    expect(result.confidence).toBe(0.5);
  });
});

describe("agreement of the boundary sources", () => {
  const quality: Omit<BoundaryQuality, "sourceAgreement"> = {
    geometryValid: true,
    pointRelation: "inside",
    areaPlausibility: 1,
    boundaryFit: 1,
    reasons: [],
  };
  const lines = (
    extra: { sourceAgreement: number; sourcesCompared?: boolean } | null,
  ): string[] =>
    riskLimitations(
      { ...PARCEL, ...(extra ? { quality: { ...quality, ...extra } } : {}) },
      undefined,
    );

  it("is named only where two sources were compared", () => {
    expect(lines(null)).not.toContain(BOUNDARY_DISAGREEMENT);
    expect(lines({ sourceAgreement: 0, sourcesCompared: false })).not.toContain(
      BOUNDARY_DISAGREEMENT,
    );
    // Stored before the flag existed: 0 also stood for "nothing to compare".
    expect(lines({ sourceAgreement: 0 })).not.toContain(BOUNDARY_DISAGREEMENT);
    expect(lines({ sourceAgreement: 0, sourcesCompared: true })).toContain(
      BOUNDARY_DISAGREEMENT,
    );
    expect(lines({ sourceAgreement: 0.2 })).toContain(BOUNDARY_DISAGREEMENT);
    expect(
      lines({ sourceAgreement: 0.8, sourcesCompared: true }),
    ).not.toContain(BOUNDARY_DISAGREEMENT);
  });

  it("is dropped from stored results that had one source", () => {
    const stored = (sourceAgreement: number): string[] =>
      siteLimitations({
        boundary: { ...PARCEL, quality: { ...quality, sourceAgreement } },
        risk: { limitations: ["Other", BOUNDARY_DISAGREEMENT] } as never,
      });
    expect(stored(0)).toEqual(["Other"]);
    expect(stored(0.2)).toEqual(["Other", BOUNDARY_DISAGREEMENT]);
  });
});
