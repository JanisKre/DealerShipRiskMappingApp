import { describe, expect, it } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import {
  OPTIONAL_COLUMNS,
  ealRatePerMille,
  postcodeOf,
} from "./DealershipTable";

function site(extra: Partial<AnalyzedDealership>): AnalyzedDealership {
  return {
    id: "a",
    name: "Autohaus",
    lat: 51,
    lon: 13,
    ...extra,
  } as AnalyzedDealership;
}

describe("site table columns", () => {
  it("offers the underwriting columns in a fixed order", () => {
    expect(OPTIONAL_COLUMNS).toEqual([
      "postcode",
      "limit",
      "deductible",
      "reviewStatus",
      "imageDate",
      "ealRate",
      "contractId",
    ]);
  });

  it("reads the postcode from the address", () => {
    expect(postcodeOf("Hauptstraße 100, 01219 Dresden")).toBe("01219");
    expect(postcodeOf("B19, Ortsausgang")).toBeUndefined();
    expect(postcodeOf(undefined)).toBeUndefined();
  });

  it("gives the hail EAL per mille of exposure, none without a count", () => {
    const counted = site({
      detection: { vehicleCount: 100, confidence: 0.9, model: "yolo" },
      risk: {
        overallScore: 10,
        perils: [],
        eal: 2_500,
        exposureEur: 2_500_000,
        computedAt: "2026-12-01T00:00:00Z",
      },
    } as Partial<AnalyzedDealership>);
    expect(ealRatePerMille(counted)).toBeCloseTo(1);
    expect(ealRatePerMille(site({}))).toBeUndefined();
    expect(
      ealRatePerMille({
        ...counted,
        risk: { ...counted.risk!, exposureEur: 0 },
      }),
    ).toBeUndefined();
  });
});
