import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import type { AnalyzedDealership } from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { buildUnderwritingMessages } from "./UnderwritingMessages";

/** Returns the key and the interpolation values, so the tests see both. */
const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as TFunction;

function site(
  id: string,
  lat: number,
  exposureEur: number,
  insured?: boolean,
): AnalyzedDealership {
  return {
    id,
    name: `Autohaus ${id}`,
    lat,
    lon: 10,
    insured,
    risk: {
      overallScore: 30,
      perils: [{ peril: "hail", score: 30, hazardValue: 0, unit: "score" }],
      eal: 1_000,
      exposureEur,
      computedAt: "2026-11-13T00:00:00Z",
    },
  } as AnalyzedDealership;
}

const parameters = {
  ...DEFAULT_RISK_PARAMETERS,
  accumulationRadiusKm: 5,
  accumulationReinsureThresholdEur: 1_000_000,
};

describe("accumulation message", () => {
  it("uses the dashboard definition: chained neighbors, new business included", () => {
    // 0.04° of latitude is about 4.4 km: a chain A - B - C, where only A and
    // C are insured and B is new business. C is 8.8 km from A.
    const a = site("a", 51.0, 400_000, true);
    const b = site("b", 51.04, 400_000, false);
    const c = site("c", 51.08, 400_000, true);
    const messages = buildUnderwritingMessages(t, a, [a, b, c], parameters);
    const message = messages.find((m) =>
      m.title.startsWith("underwriting.accumulation."),
    );
    expect(message?.title).toContain("highTitle");
    expect(message?.severity).toBe("danger");
    expect(message?.detail).toContain('"count":3');
    expect(message?.detail).toContain("underwriting.reinsure.yes");
  });

  it("names a declined site as counted in no accumulation (KR-2)", () => {
    const a = site("a", 51.0, 400_000, true);
    const declined = {
      ...site("x", 51.04, 900_000, true),
      review: { status: "decline" as const, at: "2026-12-01T00:00:00Z" },
    };
    const own = buildUnderwritingMessages(
      t,
      declined,
      [a, declined],
      parameters,
    );
    expect(
      own.find((m) => m.title.startsWith("underwriting.accumulation."))?.title,
    ).toBe("underwriting.accumulation.declinedTitle");
    expect(own.some((m) => m.title.startsWith("underwriting.capacity."))).toBe(
      false,
    );
    // Its neighbour no longer forms an accumulation with it.
    const neighbour = buildUnderwritingMessages(
      t,
      a,
      [a, declined],
      parameters,
    );
    expect(
      neighbour.find((m) => m.title.startsWith("underwriting.accumulation."))
        ?.title,
    ).toBe("underwriting.accumulation.noneTitle");
  });

  it("reports no accumulation for a site without neighbors", () => {
    const a = site("a", 51.0, 400_000, true);
    const far = site("far", 53.0, 400_000, true);
    const messages = buildUnderwritingMessages(t, a, [a, far], parameters);
    expect(
      messages.find((m) => m.title.startsWith("underwriting.accumulation."))
        ?.title,
    ).toBe("underwriting.accumulation.noneTitle");
  });
});
