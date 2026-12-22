import { describe, expect, it } from "vitest";
import type { AnalyzedDealership, HailZone, PerilScore } from "./types";
import { PERILS } from "./types";
import {
  alertIdSet,
  computeCoverage,
  computeSeasonalProfile,
  generateAlerts,
} from "./analytics";
import { DEFAULT_RISK_PARAMETERS } from "./parameters";
import { MIN_SITES_FOR_EAL_SHARE_RULE } from "./estimates";

/** Builds a minimal analyzed dataset for the tests. */
function make(
  id: string,
  opts: {
    lat?: number;
    lon?: number;
    score?: number;
    eal?: number;
    utilisation?: number;
    perilScores?: Partial<Record<(typeof PERILS)[number], number>>;
    vehicleCount?: number;
    boundaryConfidence?: number;
    hailZone?: HailZone;
    exposure?: number;
  } = {},
): AnalyzedDealership {
  const perils: PerilScore[] = PERILS.map((peril) => ({
    peril,
    score: opts.perilScores?.[peril] ?? 0,
    hazardValue: 0,
    unit: "x",
  }));
  return {
    id,
    name: `D-${id}`,
    lat: opts.lat ?? 51,
    lon: opts.lon ?? 10,
    hailZone: opts.hailZone,
    risk:
      opts.score != null || opts.eal != null || opts.utilisation != null
        ? {
            overallScore: opts.score ?? 0,
            perils,
            eal: opts.eal ?? 0,
            utilisation: opts.utilisation,
            exposureEur: opts.exposure ?? opts.eal ?? 0,
            computedAt: "2026-01-01T00:00:00.000Z",
          }
        : undefined,
    // A positive EAL implies a counted lot (N > 0); without a count the
    // model gives no EAL (hasEalBasis).
    detection:
      opts.vehicleCount != null
        ? { vehicleCount: opts.vehicleCount, confidence: 0.9, model: "test" }
        : (opts.eal ?? 0) > 0
          ? { vehicleCount: 10, confidence: 0.9, model: "test" }
          : undefined,
    boundary:
      opts.boundaryConfidence != null
        ? {
            source: "synthetic",
            polygon: {
              type: "Polygon",
              coordinates: [
                [
                  [10, 51],
                  [10, 51],
                  [10, 51],
                ],
              ],
            },
            areaSqm: 1000,
            confidence: opts.boundaryConfidence,
          }
        : undefined,
  };
}

describe("generateAlerts", () => {
  it("raises high-hail-zone and high-eal alerts", () => {
    const ds = [
      make("1", { hailZone: 5, eal: 900 }),
      make("2", { hailZone: 2, eal: 100, lat: 53 }),
      ...Array.from({ length: 3 }, (_, i) =>
        make(`x${i}`, { hailZone: 2, eal: 10, lat: 54 + i }),
      ),
    ];
    const alerts = generateAlerts(ds);
    expect(
      alerts.some((a) => a.kind === "high-hail-zone" && a.dealershipId === "1"),
    ).toBe(true);
    expect(
      alerts.some((a) => a.kind === "high-hail-zone" && a.dealershipId === "2"),
    ).toBe(false);
    // The concentration hint is a warning, never critical.
    expect(
      alerts.find((a) => a.kind === "high-eal" && a.dealershipId === "1")
        ?.level,
    ).toBe("warning");
  });

  it("stays silent on the EAL share rule below the minimum site count", () => {
    const ds = [
      make("1", { hailZone: 2, eal: 900 }),
      ...Array.from({ length: MIN_SITES_FOR_EAL_SHARE_RULE - 2 }, (_, i) =>
        make(`s${i}`, { hailZone: 2, eal: 1, lat: 53 + i }),
      ),
    ];
    expect(generateAlerts(ds).some((a) => a.kind === "high-eal")).toBe(false);
    expect(
      generateAlerts([make("1", { hailZone: 2, eal: 900 })]).some(
        (a) => a.kind === "high-eal",
      ),
    ).toBe(false);
    const enough = [...ds, make("extra", { hailZone: 2, eal: 1, lat: 60 })];
    expect(generateAlerts(enough).some((a) => a.kind === "high-eal")).toBe(
      true,
    );
  });

  it("takes the EAL share of the whole portfolio, without declined sites", () => {
    const whole = Array.from({ length: 10 }, (_, i) =>
      make(`s${i}`, { hailZone: 2, eal: 100, lat: 50 + i }),
    );
    const shares = (
      shown: AnalyzedDealership[],
      portfolio: AnalyzedDealership[],
    ): (number | undefined)[] =>
      generateAlerts(shown, DEFAULT_RISK_PARAMETERS, portfolio)
        .filter((a) => a.kind === "high-eal")
        .map((a) => a.value);
    // Ten equal sites hold 10 % each, also when a filter shows five.
    expect(shares(whole.slice(0, 5), whole)).toEqual([]);

    const large = make("large", { hailZone: 2, eal: 400, lat: 61 });
    const declined: AnalyzedDealership = {
      ...make("declined", { hailZone: 2, eal: 9_000, lat: 62 }),
      review: { status: "decline", at: "2026-12-01T00:00:00Z" },
    };
    // 400 of 1,400; the declined site is in no sum and has no share.
    const [share, ...rest] = shares(
      [large, declined],
      [...whole, large, declined],
    );
    expect(share).toBeCloseTo(28.57, 1);
    expect(rest).toEqual([]);
  });

  it("uses the configured hail-zone threshold", () => {
    const ds = [make("1", { hailZone: 4, eal: 1 })];
    expect(generateAlerts(ds).map((a) => a.kind)).not.toContain(
      "high-hail-zone",
    );
    expect(
      generateAlerts(ds, { ...DEFAULT_RISK_PARAMETERS, alertHailZone: 4 }).map(
        (a) => a.kind,
      ),
    ).toContain("high-hail-zone");
  });

  it("warns at the boundary-confidence threshold itself, not above it", () => {
    const limit = DEFAULT_RISK_PARAMETERS.alertLowBoundaryConfidence;
    const ids = generateAlerts([
      make("at", { score: 10, boundaryConfidence: limit }),
      make("above", { score: 10, boundaryConfidence: limit + 0.01 }),
    ])
      .filter((a) => a.kind === "low-boundary-confidence")
      .map((a) => a.dealershipId);
    expect(ids).toEqual(["at"]);
  });

  it("warns on overcapacity, low boundary confidence and no detection", () => {
    const ds = [
      make("1", {
        hailZone: 1,
        score: 10,
        utilisation: 1.5,
        boundaryConfidence: 0.1,
        vehicleCount: 0,
      }),
    ];
    const kinds = new Set(generateAlerts(ds).map((a) => a.kind));
    expect(kinds.has("overcapacity")).toBe(true);
    expect(kinds.has("low-boundary-confidence")).toBe(true);
    expect(kinds.has("no-detection")).toBe(true);
    expect(kinds.has("estimated-hail-zone")).toBe(false);
  });

  it("flags a hail zone that is only estimated from the score", () => {
    const alerts = generateAlerts([make("1", { score: 60 })]);
    const estimated = alerts.find((a) => a.kind === "estimated-hail-zone");
    expect(estimated?.level).toBe("warning");
    expect(estimated?.value).toBe(4);
  });

  it("raises one accumulation alert per accumulation above the threshold", () => {
    const parameters = {
      ...DEFAULT_RISK_PARAMETERS,
      accumulationRadiusKm: 10,
      accumulationReinsureThresholdEur: 1_000_000,
    };
    const ds = [
      make("a", { hailZone: 1, eal: 1, exposure: 400_000, lat: 51, lon: 10 }),
      make("b", {
        hailZone: 1,
        eal: 1,
        exposure: 700_000,
        lat: 51.01,
        lon: 10,
      }),
      // Far away and alone: no accumulation.
      make("c", { hailZone: 1, eal: 1, exposure: 5_000_000, lat: 53, lon: 13 }),
    ];
    const alerts = generateAlerts(ds, parameters).filter(
      (a) => a.kind === "accumulation",
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0].dealershipId).toBe("b"); // largest exposure anchors it
    expect(alerts[0].memberIds).toEqual(["a", "b"]);
    expect(alerts[0].value).toBe(1_100_000);
    expect(alertIdSet(alerts)).toEqual(new Set(["a", "b"]));

    const below = generateAlerts(ds, {
      ...parameters,
      accumulationReinsureThresholdEur: 2_000_000,
    });
    expect(below.some((a) => a.kind === "accumulation")).toBe(false);

    // A threshold of 0 is "not set", not "every accumulation is too large".
    const unset = generateAlerts(ds, {
      ...parameters,
      accumulationReinsureThresholdEur: 0,
    });
    expect(unset.some((a) => a.kind === "accumulation")).toBe(false);
  });

  it("sums an accumulation over the whole portfolio when a filter is set", () => {
    const parameters = {
      ...DEFAULT_RISK_PARAMETERS,
      accumulationRadiusKm: 10,
      accumulationReinsureThresholdEur: 1_000_000,
    };
    const at = (
      id: string,
      exposure: number,
      lat: number,
    ): AnalyzedDealership =>
      make(id, { hailZone: 1, eal: 1, exposure, lat, lon: 10 });
    const whole = [
      at("a", 400_000, 51),
      at("b", 700_000, 51.01),
      // Another accumulation, none of it in the selection.
      at("c", 900_000, 53),
      at("d", 900_000, 53.01),
    ];
    const notes = generateAlerts([whole[0]], parameters, whole).filter(
      (a) => a.kind === "accumulation",
    );
    expect(notes).toMatchObject([
      // Named after a site the filter shows.
      { dealershipId: "a", memberIds: ["a", "b"], value: 1_100_000 },
    ]);
  });

  it("ignores sites without a vehicle count for the EAL share rule", () => {
    // One counted site among many uncounted ones would otherwise "cause
    // 100 % of the portfolio EAL".
    const ds = [
      make("1", { hailZone: 2, eal: 6240 }),
      ...Array.from({ length: 9 }, (_, i) =>
        make(`n${i}`, { hailZone: 2, score: 10, lat: 53 + i }),
      ),
    ];
    expect(generateAlerts(ds).some((a) => a.kind === "high-eal")).toBe(false);
    // With enough counted sites the rule fires again.
    const covered = [
      make("1", { hailZone: 2, eal: 9000 }),
      ...Array.from({ length: 5 }, (_, i) =>
        make(`c${i}`, { hailZone: 2, eal: 100, lat: 52 + i }),
      ),
      make("3", { hailZone: 2, score: 10, lat: 59 }),
    ];
    expect(
      generateAlerts(covered).some(
        (a) => a.kind === "high-eal" && a.dealershipId === "1",
      ),
    ).toBe(true);
  });

  it("downgrades an accumulation built on estimated exposure to a data check", () => {
    const parameters = {
      ...DEFAULT_RISK_PARAMETERS,
      accumulationRadiusKm: 10,
      accumulationReinsureThresholdEur: 1_000_000,
    };
    const estimated = (
      id: string,
      lat: number,
      exposure: number,
    ): AnalyzedDealership => {
      const d = make(id, { hailZone: 1, score: 10, exposure, lat });
      d.detection = {
        vehicleCount: 2896,
        confidence: 0.3,
        model: "stub-area-heuristic",
      };
      return d;
    };
    const ds = [
      estimated("a", 51, 72_400_000),
      estimated("b", 51.01, 6_200_000),
    ];
    const alert = generateAlerts(ds, parameters).find(
      (a) => a.kind === "accumulation",
    );
    expect(alert?.level).toBe("warning");
    expect(alert?.dataBasis).toBe("estimated");
    // Listed before the plain data-quality notes.
    const kinds = generateAlerts(ds, parameters).map((a) => a.kind);
    expect(kinds.indexOf("accumulation")).toBeLessThan(
      kinds.indexOf("estimated-hail-zone") === -1
        ? Infinity
        : kinds.indexOf("estimated-hail-zone"),
    );
    expect(alert?.estimatedShare).toBe(1);

    // A counted accumulation stays critical.
    const counted = [
      make("a", { hailZone: 1, eal: 1, exposure: 800_000, lat: 51 }),
      make("b", { hailZone: 1, eal: 1, exposure: 800_000, lat: 51.01 }),
    ];
    const critical = generateAlerts(counted, parameters).find(
      (a) => a.kind === "accumulation",
    );
    expect(critical?.level).toBe("critical");
    expect(critical?.dataBasis).toBeUndefined();
    expect(critical?.estimatedShare).toBe(0);
  });

  it("lists critical alerts before warnings", () => {
    const ds = [make("1", { hailZone: 6, eal: 1, utilisation: 2 })];
    const levels = generateAlerts(ds).map((a) => a.level);
    expect(levels.indexOf("warning")).toBeGreaterThan(
      levels.lastIndexOf("critical"),
    );
  });
});

describe("computeCoverage", () => {
  it("computes per-peril average and concentration", () => {
    const ds = [
      make("1", { score: 60, eal: 100, perilScores: { hail: 80 } }),
      make("2", { score: 20, eal: 100, perilScores: { hail: 20 } }),
    ];
    const report = computeCoverage(ds);
    const hail = report.perils.find((p) => p.peril === "hail");
    expect(hail?.avgScore).toBe(50);
    expect(hail?.highShare).toBe(0.5);
    // Two equally sized EAL contributions => HHI = 0.5, effectively 2 locations.
    expect(report.concentration.herfindahl).toBeCloseTo(0.5, 5);
    expect(report.concentration.effectiveLocations).toBeCloseTo(2, 5);
  });
});

describe("computeSeasonalProfile", () => {
  it("produces 12 months with a summer hail peak", () => {
    const ds = [make("1", { score: 50, perilScores: { hail: 100 } })];
    const profile = computeSeasonalProfile(ds);
    expect(profile).toHaveLength(12);
    const july = profile[6];
    const january = profile[0];
    expect(july.hail).toBeGreaterThan(january.hail);
  });
});
