import { describe, expect, it, vi } from "vitest";
import { DEFAULT_RISK_PARAMETERS } from "./parameters";
import {
  recomputeSite,
  riskInputsOf,
  scoreSite,
  withManualCount,
  type RecomputableSite,
} from "./recompute-site";
import type { BoundaryResult, DetectionResult, RiskAssessment } from "./types";

const detection: DetectionResult = {
  vehicleCount: 12,
  confidence: 0.8,
  model: "m",
  boxes: [{ x: 0, y: 0, w: 1, h: 1, score: 0.9 }],
  manualVehicleCount: 15,
  manualVehiclePoints: [{ lat: 51, lon: 7 }],
};
const boundary = (areaSqm: number): BoundaryResult => ({
  source: "manual",
  role: "operationalLot",
  polygon: {
    type: "Polygon",
    coordinates: [
      [
        [7, 51],
        [7.001, 51],
        [7.001, 51.001],
        [7, 51],
      ],
    ],
  },
  areaSqm,
  confidence: 1,
});
const site: RecomputableSite = {
  id: "a",
  lat: 51,
  lon: 7,
  assetValue: 500_000,
  vehicleValueEur: 40_000,
  detection,
  boundary: boundary(2_000),
  hailZone: 3,
};
const risk = { overallScore: 1 } as RiskAssessment;

describe("recompute site", () => {
  it("scores on counts and areas, without boxes, points or outline", () => {
    const inputs = riskInputsOf(site);
    expect(inputs.detection).toEqual({
      vehicleCount: 12,
      confidence: 0.8,
      model: "m",
      manualVehicleCount: 15,
    });
    expect(inputs.boundary).not.toHaveProperty("polygon");
    expect(inputs.boundary?.areaSqm).toBe(2_000);
    expect(inputs).toMatchObject({ assetValue: 500_000, hailZone: 3 });
    // A change replaces a stored input, also by "none".
    expect(riskInputsOf(site, { hailZone: undefined })).not.toHaveProperty(
      "hailZone",
    );
  });

  it("passes the deductible and the maximum indemnity where they are set", () => {
    expect(riskInputsOf(site)).not.toHaveProperty("deductibleEur");
    expect(riskInputsOf(site)).not.toHaveProperty("productLimitEur");
    expect(
      riskInputsOf({ ...site, deductibleEur: 500, productLimitEur: 90_000 }),
    ).toMatchObject({ deductibleEur: 500, productLimitEur: 90_000 });
  });

  it("passes the postcode: the stored one, else the German address's", () => {
    const address = "Hauptstraße 12345, 72764 Reutlingen";
    expect(riskInputsOf({ ...site, address }).hailPostalCode).toBe("72764");
    expect(
      riskInputsOf({ ...site, address, hailPostalCode: "10115" })
        .hailPostalCode,
    ).toBe("10115");
    // Without a hail zone nothing shows that the number is a German postcode.
    expect(
      riskInputsOf({ ...site, address, hailZone: undefined }),
    ).not.toHaveProperty("hailPostalCode");
  });

  it("scores with the site's own vehicle value", async () => {
    const score = vi.fn(async () => risk);
    await scoreSite(site, DEFAULT_RISK_PARAMETERS, { score });
    expect(score).toHaveBeenCalledWith(
      expect.objectContaining({ id: "a" }),
      expect.objectContaining({
        vehicleValueCarEur: 40_000,
        vehicleValueDefaultEur: 40_000,
      }),
    );
  });

  it("keeps the manual count when the vehicles are counted again", () => {
    const counted: DetectionResult = {
      vehicleCount: 30,
      confidence: 0.7,
      model: "m",
    };
    expect(withManualCount(counted, detection)).toMatchObject({
      vehicleCount: 30,
      manualVehicleCount: 15,
      manualVehiclePoints: [{ lat: 51, lon: 7 }],
    });
    expect(withManualCount(counted, undefined)).toBe(counted);
  });

  it("counts a new boundary again before it scores", async () => {
    const recount = vi.fn(async () => ({
      vehicleCount: 30,
      confidence: 0.7,
      model: "m",
    }));
    const score = vi.fn(async () => risk);
    const next = boundary(5_000);
    const result = await recomputeSite(
      site,
      { boundary: next },
      DEFAULT_RISK_PARAMETERS,
      { score, recount },
    );
    expect(recount).toHaveBeenCalledWith(site, next, DEFAULT_RISK_PARAMETERS);
    expect(result.detection).toMatchObject({
      vehicleCount: 30,
      manualVehicleCount: 15,
    });
    const [inputs] = score.mock.calls[0] as unknown as [
      ReturnType<typeof riskInputsOf>,
    ];
    expect(inputs.boundary?.areaSqm).toBe(5_000);
    expect(inputs.detection?.vehicleCount).toBe(30);
  });

  it("scores the stored count when only the hazard changes", async () => {
    const recount = vi.fn();
    const score = vi.fn(async () => risk);
    const result = await recomputeSite(
      site,
      { hailZone: 4 },
      DEFAULT_RISK_PARAMETERS,
      { score, recount },
    );
    expect(recount).not.toHaveBeenCalled();
    expect(result).toEqual({ risk });
  });
});
