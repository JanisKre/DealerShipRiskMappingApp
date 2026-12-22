import { describe, expect, it } from "vitest";
import type { AnalyzedDealership } from "./types";
import {
  PortfolioQueryAnswerSchema,
  PortfolioQuerySchema,
  checkPortfolioAnswer,
  evaluatePortfolioQuery,
  mayBePortfolioQuery,
  normalisePortfolioQuery,
  portfolioQueryChips,
  portfolioQueryFacts,
  portfolioQueryNumbers,
  type PortfolioQuery,
} from "./portfolio-query";

function site(
  id: string,
  zone: number,
  eal: number | null,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  const vehicles = eal == null ? 0 : eal / 10;
  return {
    id,
    name: `Autohaus ${id}`,
    address: `Hauptstr. 1, 0${zone}067 ${zone > 3 ? "München" : "Dresden"}`,
    lat: 51,
    lon: 13,
    hailZone: zone,
    ...(eal == null
      ? {}
      : {
          detection: {
            vehicleCount: vehicles,
            confidence: 0.8,
            model: "yolo",
          },
          risk: {
            overallScore: 40,
            perils: [],
            eal,
            exposureEur: vehicles * 20_000,
            ealBreakdown: {
              hail: eal,
              total: eal,
              hailDetail: {
                vehicles,
                exposedVehicles: vehicles,
                vehicleSource: "detected",
                zone,
                zoneSource: "postcode",
                frequency: 0.1,
                meanSeverityEur: 100,
              },
            },
            computedAt: "2026-11-13T00:00:00Z",
          },
        }),
    ...extra,
  } as AnalyzedDealership;
}

// 150 sites: the chat context sees only a part, the query sees all.
const many: AnalyzedDealership[] = Array.from({ length: 150 }, (_, i) =>
  site(`s${i}`, (i % 6) + 1, (i + 1) * 100, {
    insured: i % 2 === 0,
    salesPartner: i % 3 === 0 ? "Makler Nord" : "Agentur Süd",
  }),
);

describe("portfolio query schema", () => {
  it("accepts the allowlist and refuses unknown fields and operators", () => {
    expect(
      PortfolioQuerySchema.safeParse({
        filter: { minHailZone: 4, business: "new" },
        measure: "eal",
        groupBy: "hailZone",
        top: 5,
      }).success,
    ).toBe(true);
    for (const bad of [
      { measure: "eal", filter: { minZone: 4 } },
      { measure: "premium" },
      { measure: "count", filter: { minHailZone: 7 } },
      { measure: "count", sql: "DROP TABLE" },
      { measure: "count", filter: { minHailZone: 5, maxHailZone: 2 } },
      { measure: "count", top: 500 },
    ])
      expect(PortfolioQuerySchema.safeParse(bad).success).toBe(false);
    expect(PortfolioQueryAnswerSchema.parse({ query: null })).toEqual({
      query: null,
    });
  });
});

describe("evaluatePortfolioQuery", () => {
  it("counts over every site, not an excerpt", () => {
    const result = evaluatePortfolioQuery(many, {
      filter: { minHailZone: 4 },
      measure: "count",
    });
    expect(result.total).toBe(150);
    expect(result.matched).toBe(75);
    expect(result.value).toBe(75);
    expect(result.matchedIds).toHaveLength(75);
  });

  it("sums the hail EAL only over sites with a vehicle count", () => {
    const sites = [
      site("a", 4, 1_000),
      site("b", 5, 2_500),
      site("c", 4, null),
      site("d", 2, 9_000),
    ];
    const result = evaluatePortfolioQuery(sites, {
      filter: { minHailZone: 4 },
      measure: "eal",
    });
    expect(result).toMatchObject({
      matched: 3,
      value: 3_500,
      withValue: 2,
    });
    const facts = portfolioQueryFacts(
      { filter: { minHailZone: 4 }, measure: "eal" },
      result,
    );
    expect(facts).toContain("Matched: 3 of 4 locations.");
    expect(facts).toContain(": 3500.");
    expect(facts).toContain("1 matched locations have no value");
  });

  it("leaves declined sites out of the sums, not of the counts", () => {
    const some = [
      site("a", 4, 100),
      site("b", 4, 200),
      site("n", 4, null),
      site("x", 4, 9_000, {
        review: { status: "decline", at: "2026-12-01T00:00:00Z" },
      }),
    ];
    const query: PortfolioQuery = {
      measure: "eal",
      groupBy: "hailZone",
      top: 1,
    };
    const result = evaluatePortfolioQuery(some, query);
    expect(result).toMatchObject({
      matched: 4,
      value: 300,
      withValue: 2,
      declined: 1,
      groups: [{ key: "4", count: 4, value: 300 }],
      top: [{ id: "x", declined: true }],
    });
    const facts = portfolioQueryFacts(query, result);
    expect(facts).toContain("1 of the matched locations are declined");
    expect(facts).toContain("1 matched locations have no value");
    expect(evaluatePortfolioQuery(some, { measure: "count" })).toMatchObject({
      value: 4,
      declined: 1,
    });
  });

  it("groups and ranks deterministically", () => {
    const result = evaluatePortfolioQuery(many, {
      filter: { business: "new", salesPartner: "Makler Nord" },
      measure: "eal",
      groupBy: "hailZone",
      top: 3,
    });
    expect(result.groups?.map((g) => g.key)).toEqual(
      [...new Set(result.groups?.map((g) => g.key))].sort(),
    );
    expect(result.top).toHaveLength(3);
    expect(result.top![0].value).toBeGreaterThanOrEqual(result.top![1].value);
    expect(evaluatePortfolioQuery(many, { measure: "count" }).matched).toBe(
      150,
    );
  });

  it("filters by analysis status", () => {
    const sites = [site("a", 3, 100), site("b", 3, null)];
    expect(
      evaluatePortfolioQuery(sites, {
        status: "notAnalysed",
        measure: "count",
      }).matchedIds,
    ).toEqual(["b"]);
    expect(
      evaluatePortfolioQuery(sites, { status: "withEal", measure: "count" })
        .matchedIds,
    ).toEqual(["a"]);
  });
});

describe("answer check", () => {
  const query: PortfolioQuery = {
    filter: { minHailZone: 4 },
    measure: "eal",
  };
  const result = evaluatePortfolioQuery(
    [site("a", 4, 1_234_567), site("b", 5, 45_210), site("c", 1, 300)],
    query,
  );
  const allowed = portfolioQueryNumbers(
    "Wie hoch ist die EAL ab Zone 4?",
    query,
    result,
  );

  it("passes figures the result backs, also rounded or in millions", () => {
    expect(
      checkPortfolioAnswer(
        "2 von 3 Standorten in Hagelzone 4 oder höher, zusammen 1.279.777 € Hagel-EAL (rund 1,3 Mio. €).",
        allowed,
      ),
    ).toEqual([]);
  });

  it("flags figures the result does not back", () => {
    expect(
      checkPortfolioAnswer(
        "Das sind 17 % des Portfolios mit 2.000.000 € Hagel-EAL.",
        allowed,
      ),
    ).toEqual(["17", "2.000.000"]);
  });
});

describe("chips, values and the routing heuristic", () => {
  it("shows the applied filter", () => {
    expect(
      portfolioQueryChips({
        filter: { minHailZone: 3, maxHailZone: 3, business: "existing" },
        status: "withEal",
        measure: "count",
      }).map((c) => c.key),
    ).toEqual(["hailZone", "business.existing", "status.withEal"]);
    expect(portfolioQueryChips({ measure: "count" })).toEqual([{ key: "all" }]);
  });

  it("writes filter values in the listed spelling", () => {
    expect(
      normalisePortfolioQuery(
        { filter: { salesPartner: "makler nord" }, measure: "count" },
        {
          locationCount: 2,
          salesPartners: ["Makler Nord"],
          subPortfolios: [],
          groups: [],
          towns: [],
        },
      ).filter,
    ).toEqual({ salesPartner: "Makler Nord" });
  });

  it("routes questions over the portfolio, not single-site questions", () => {
    for (const q of [
      "Wie viele Standorte liegen in Hagelzone 4?",
      "How many sites are new business?",
      "Summe der Hagel-EAL nach Hagelzone",
      "Combien de sites en zone 5 ?",
      "Top 5 Standorte nach Exposure",
    ])
      expect(mayBePortfolioQuery(q)).toBe(true);
    for (const q of [
      "Erkläre mir die Grenze von Autohaus Müller",
      "Was ist ein Hagelzonenmodell?",
    ])
      expect(mayBePortfolioQuery(q)).toBe(false);
  });
});
