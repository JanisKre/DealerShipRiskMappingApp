import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type { AnalyzedDealership, RiskParameters } from "@shared/types";
import {
  criticalNotices,
  type CriticalNotice,
} from "@shared/underwriting-flags";
import { buildUnderwritingMessages } from "./UnderwritingMessages";

const t = ((key: string) => key) as unknown as TFunction;

/** Which worded notice a critical code belongs to, by its title. */
const TITLE: Record<CriticalNotice, string> = {
  hail: "underwriting.hail.highTitle",
  limit: "underwriting.limit.breachTitle",
  accumulation: "underwriting.accumulation.highTitle",
  capacity: "underwriting.capacity.title.exhausted",
  group: "underwriting.group.title",
};

function site(
  id: string,
  patch: Partial<AnalyzedDealership> & {
    hail?: number;
    exposure?: number;
  } = {},
): AnalyzedDealership {
  const { hail = 30, exposure = 100_000, ...rest } = patch;
  return {
    id,
    name: id,
    lat: 51,
    lon: 10,
    risk: {
      overallScore: hail,
      perils: [{ peril: "hail", score: hail, hazardValue: 0, unit: "score" }],
      eal: 1_000,
      exposureEur: exposure,
      computedAt: "2026-12-01T00:00:00Z",
    },
    ...rest,
  } as AnalyzedDealership;
}

const parameters: RiskParameters = {
  ...DEFAULT_RISK_PARAMETERS,
  accumulationRadiusKm: 5,
  accumulationReinsureThresholdEur: 1_000_000,
};

describe("critical notices", () => {
  const near = { lat: 51.01 };
  const cases: Array<[string, AnalyzedDealership[], RiskParameters]> = [
    ["nothing to report", [site("a")], parameters],
    ["high hail", [site("a", { hail: 72 })], parameters],
    ["no result yet", [{ ...site("a"), risk: undefined }], parameters],
    [
      "maximum indemnity exceeded",
      [site("a", { exposure: 9_000_000, productLimitEur: 100_000 })],
      parameters,
    ],
    [
      "accumulation above the threshold",
      [
        site("a", { exposure: 700_000 }),
        site("b", { exposure: 700_000, ...near }),
        site("far", { exposure: 700_000, lat: 53 }),
      ],
      parameters,
    ],
    [
      "declined next to an accumulation",
      [
        site("a", {
          exposure: 700_000,
          review: { status: "decline", at: "2026-12-01T00:00:00Z" },
        }),
        site("b", { exposure: 700_000, ...near }),
        site("c", { exposure: 700_000, lat: 51.02 }),
      ],
      parameters,
    ],
    [
      "group above the threshold",
      [
        site("a", { exposure: 700_000, group: "Nord" }),
        site("b", { exposure: 700_000, group: "Nord", lat: 53 }),
      ],
      parameters,
    ],
    [
      "hail zone capacity used up",
      [
        site("a", { exposure: 700_000 }),
        site("b", { exposure: 900_000, lat: 53 }),
      ],
      {
        ...parameters,
        capacityZone1Eur: 1,
        capacityZone2Eur: 1,
        capacityZone3Eur: 1,
        capacityZone4Eur: 1,
        capacityZone5Eur: 1,
        capacityZone6Eur: 1,
      },
    ],
  ];

  it.each(cases)("agrees with the worded notices: %s", (_, all, p) => {
    for (const d of all) {
      const worded = buildUnderwritingMessages(t, d, all, p)
        .filter((m) => m.severity === "danger")
        .map((m) => m.title)
        .sort();
      const codes = criticalNotices(d, all, p)
        .map((code) => TITLE[code])
        .sort();
      expect(codes).toEqual(worded);
    }
  });

  it("covers every code with at least one case", () => {
    const seen = new Set(
      cases.flatMap(([, all, p]) =>
        all.flatMap((d) => criticalNotices(d, all, p)),
      ),
    );
    expect([...seen].sort()).toEqual(Object.keys(TITLE).sort());
  });
});
