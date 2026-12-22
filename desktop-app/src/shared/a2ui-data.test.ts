import { describe, expect, it } from "vitest";
import type { AnalyzedDealership } from "./types";
import {
  DRM_DASHBOARD_CATALOG_ID,
  type A2uiFilter,
  type A2uiSurface,
} from "./a2ui";
import {
  emptySelection,
  evaluateCall,
  filterValues,
  mentionedTowns,
  niceTicks,
  NONE_KEY,
  OTHER_KEY,
  sharedFilter,
  townMatches,
  townValues,
  unappliedTowns,
} from "./a2ui-data";

function site(
  id: string,
  zone: number | undefined,
  eal: number,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return {
    id,
    name: `Autohaus ${id}`,
    lat: 51,
    lon: 13,
    ...(zone ? { hailZone: zone } : {}),
    detection: { vehicleCount: eal / 10, confidence: 0.8, model: "yolo" },
    risk: {
      overallScore: 30,
      perils: [],
      eal,
      exposureEur: eal * 100,
      computedAt: "2026-11-13T00:00:00Z",
    },
    ...extra,
  } as AnalyzedDealership;
}

const portfolio = [
  site("A", 5, 900, { insured: true, salesPartner: "Nord" }),
  site("B", 4, 500, { insured: true, salesPartner: "nord " }),
  site("C", 2, 300, { salesPartner: "Süd" }),
  site("D", undefined, 100, { boundary: { reviewRequired: true } as never }),
];

describe("A2UI dashboard functions", () => {
  it("aggregates a measure over a filtered selection", () => {
    expect(
      evaluateCall(
        {
          "@call": "aggregate",
          args: { measure: "eal", filter: { minHailZone: 4 } },
        },
        portfolio,
      ),
    ).toEqual({
      kind: "value",
      measure: "eal",
      value: 1400,
      count: 2,
      declined: 0,
    });
    // Sales partner matches case- and space-insensitively.
    expect(
      evaluateCall(
        {
          "@call": "aggregate",
          args: { measure: "count", filter: { salesPartner: "NORD" } },
        },
        portfolio,
      ),
    ).toMatchObject({ value: 2 });
    expect(
      evaluateCall(
        {
          "@call": "aggregate",
          args: { measure: "count", filter: { business: "new" } },
        },
        portfolio,
      ),
    ).toMatchObject({ value: 2 });
    expect(
      evaluateCall(
        {
          "@call": "aggregate",
          args: { measure: "vehicles", filter: { boundaryReview: true } },
        },
        portfolio,
      ),
    ).toMatchObject({ value: 10, count: 1 });
  });

  it("ranks locations with their ids", () => {
    const result = evaluateCall(
      { "@call": "ranking", args: { measure: "eal", limit: 2 } },
      portfolio,
    );
    expect(result).toMatchObject({
      kind: "series",
      by: "location",
      count: 4,
      points: [
        { key: "Autohaus A", id: "A", value: 900 },
        { key: "Autohaus B", id: "B", value: 500 },
      ],
    });
  });

  it("groups by hail zone in zone order (estimated zones included)", () => {
    const result = evaluateCall(
      {
        "@call": "breakdown",
        args: { measure: "count", by: "hailZone", limit: 10 },
      },
      portfolio,
    );
    expect(result.kind === "series" && result.points.map((p) => p.key)).toEqual(
      ["2", "3", "4", "5"],
    );
    // A location without any zone information lands in its own group, last.
    const bare = { ...site("E", undefined, 50), risk: undefined };
    const withBare = evaluateCall(
      {
        "@call": "breakdown",
        args: { measure: "count", by: "hailZone", limit: 10 },
      },
      [...portfolio, bare],
    );
    expect(withBare.kind === "series" && withBare.points.at(-1)?.key).toBe(
      NONE_KEY,
    );
  });

  it("collects groups beyond the limit as others", () => {
    const result = evaluateCall(
      {
        "@call": "breakdown",
        args: { measure: "eal", by: "salesPartner", limit: 2 },
      },
      portfolio,
    );
    expect(result.kind === "series" && result.points).toEqual([
      { key: "Nord", value: 900 },
      { key: OTHER_KEY, value: 900 },
    ]);
  });

  it("lists table rows sorted by the requested measure", () => {
    const result = evaluateCall(
      {
        "@call": "locations",
        args: { sortBy: "exposure", limit: 3, filter: { maxHailZone: 4 } },
      },
      portfolio,
    );
    expect(
      result.kind === "rows" &&
        result.rows.map((r) => [r.id, r.hailZone, r.business]),
    ).toEqual([
      ["B", 4, "existing"],
      ["C", 2, "new"],
      ["D", 3, "new"],
    ]);
  });

  it("offers the distinct filter values, most frequent first", () => {
    expect(filterValues(portfolio, "salesPartner")).toEqual(["Nord", "Süd"]);
  });
});

describe("presentation helpers", () => {
  it("finds the selection all components share, regardless of key order", () => {
    expect(
      sharedFilter([
        { args: { filter: { minHailZone: 2, business: "existing" } } },
        { args: { filter: { business: "existing", minHailZone: 2 } } },
      ]),
    ).toEqual({ filter: { minHailZone: 2, business: "existing" } });
    expect(sharedFilter([{ args: {} }, { args: {} }])).toEqual({
      filter: undefined,
    });
    expect(
      sharedFilter([{ args: { filter: { minHailZone: 2 } } }, { args: {} }]),
    ).toBeUndefined();
    expect(sharedFilter([])).toBeUndefined();
  });

  it("notices a selection no location matches", () => {
    const surface = (filter?: A2uiFilter): A2uiSurface => ({
      surfaceId: "dashboard",
      catalogId: DRM_DASHBOARD_CATALOG_ID,
      title: "Zone",
      components: [
        {
          id: "count",
          component: "KpiCard" as const,
          title: "Standorte",
          value: {
            "@call": "aggregate" as const,
            args: { measure: "count" as const, ...(filter ? { filter } : {}) },
          },
        },
      ],
    });
    expect(emptySelection(surface({ minHailZone: 6 }), portfolio)).toBe(true);
    expect(emptySelection(surface({ minHailZone: 4 }), portfolio)).toBe(false);
    expect(emptySelection(surface(), portfolio)).toBe(false);
    // No mapped location at all is not a selection problem.
    expect(emptySelection(surface({ minHailZone: 6 }), [])).toBe(false);
  });

  it("puts axes on round steps", () => {
    expect(niceTicks(36_858)).toEqual([0, 10_000, 20_000, 30_000, 40_000]);
    expect(niceTicks(2_000)).toEqual([0, 500, 1_000, 1_500, 2_000]);
    expect(niceTicks(22_150_000)).toEqual([
      0, 10_000_000, 20_000_000, 30_000_000,
    ]);
    expect(niceTicks(0)).toEqual([0, 1]);
  });
});

describe("place filters", () => {
  const places = [
    site("DD1", 3, 400, {
      address: "Autohaus Dresden Reick, 01219 Dresden, Sachsen, Deutschland",
    }),
    site("DD2", 3, 200, { address: "Hamburger Str. 1, 01067 Dresden" }),
    // Spandau: the highest EAL, and not in Dresden.
    site("B", 2, 900, { address: "Seeburger Straße 27, 13581 Berlin" }),
    site("F", 4, 300, {
      address: "Schwarzwaldstraße 92-100, 60528 Frankfurt am Main",
    }),
    // Named after Dresden, stands in Radebeul.
    site("R", 3, 800, { address: "Dresdner Straße 5, 01445 Radebeul" }),
    site("N", 3, 100, { address: "Hauptstr. 1, Dresden, Sachsen" }),
    site("X", 3, 50),
  ];
  const count = (filter: A2uiFilter): number =>
    (
      evaluateCall(
        { "@call": "aggregate", args: { measure: "count", filter } },
        places,
      ) as { value: number }
    ).value;

  it("keeps a ranking inside the town the filter names", () => {
    const result = evaluateCall(
      {
        "@call": "ranking",
        args: { measure: "eal", limit: 10, filter: { city: "Dresden" } },
      },
      places,
    );
    expect(result).toMatchObject({
      count: 3,
      points: [{ id: "DD1" }, { id: "DD2" }, { id: "N" }],
    });
  });

  it("matches a town by its name or its short form, never by a part of a word", () => {
    expect(count({ city: "dresden" })).toBe(3);
    expect(count({ city: "Frankfurt" })).toBe(1);
    expect(count({ city: "Frankfurt am Main" })).toBe(1);
    expect(count({ city: "Berlin" })).toBe(1);
    expect(count({ city: "Spandau" })).toBe(0);
    expect(count({ city: "Dresdner" })).toBe(0);
    expect(townMatches("Dresden-Klotzsche", "Dresden")).toBe(true);
    expect(townMatches("Halle (Saale)", "Halle")).toBe(true);
    expect(townMatches("Neustadt", "Neu")).toBe(false);
    expect(townMatches("Neu Dresden", "Dresden")).toBe(false);
  });

  it("selects a postcode area by its leading digits", () => {
    expect(count({ postcodePrefix: "01" })).toBe(3);
    expect(count({ postcodePrefix: "01219" })).toBe(1);
    expect(count({ postcodePrefix: "0", city: "Radebeul" })).toBe(1);
    expect(count({ postcodePrefix: "9" })).toBe(0);
  });

  it("groups by town and shows it in table rows", () => {
    const groups = evaluateCall(
      {
        "@call": "breakdown",
        args: { measure: "count", by: "city", limit: 10 },
      },
      places,
    );
    expect(groups).toMatchObject({
      points: [
        // Equal totals sort by key; "N" and "X" carry no postcode.
        { key: NONE_KEY, value: 2 },
        { key: "Dresden", value: 2 },
        { key: "Berlin", value: 1 },
        { key: "Frankfurt am Main", value: 1 },
        { key: "Radebeul", value: 1 },
      ],
    });
    const rows = evaluateCall(
      { "@call": "locations", args: { sortBy: "eal", limit: 1 } },
      places,
    );
    expect(rows).toMatchObject({ rows: [{ id: "B", city: "Berlin" }] });
  });

  it("offers the towns of the addresses, most frequent first", () => {
    expect(townValues(places)).toEqual([
      "Dresden",
      "Berlin",
      "Frankfurt am Main",
      "Radebeul",
    ]);
  });

  it("finds the towns a request names", () => {
    const towns = [...townValues(places), "Weil am Rhein", "Halle (Saale)"];
    expect(
      mentionedTowns("Dashboard für alle Standorte in Dresden", towns),
    ).toEqual(["Dresden"]);
    expect(mentionedTowns("dashboard for dresden and BERLIN", towns)).toEqual([
      "Dresden",
      "Berlin",
    ]);
    expect(mentionedTowns("Übersicht Frankfurt und Halle", towns)).toEqual([
      "Frankfurt",
      "Halle",
    ]);
    // "weil" is a word, "Weil am Rhein" a town.
    expect(
      mentionedTowns("Zone 4, weil dort die meisten Schäden sind", towns),
    ).toEqual([]);
    expect(mentionedTowns("Standorte in Weil am Rhein", towns)).toEqual([
      "Weil am Rhein",
    ]);
    expect(mentionedTowns("Dresdner Standorte ab Zone 4", towns)).toEqual([]);
  });

  it("notices a named town that no component filters by", () => {
    const towns = townValues(places);
    const surface = (first?: A2uiFilter, second?: A2uiFilter): A2uiSurface => ({
      surfaceId: "s",
      catalogId: DRM_DASHBOARD_CATALOG_ID,
      title: "Dresden",
      components: [
        { id: "root", component: "Column", children: ["k", "t"] },
        {
          id: "k",
          component: "KpiCard",
          title: "EAL",
          value: {
            "@call": "aggregate",
            args: { measure: "eal", ...(first ? { filter: first } : {}) },
          },
        },
        {
          id: "t",
          component: "BarChart",
          title: "Top",
          data: {
            "@call": "ranking",
            args: {
              measure: "eal",
              limit: 10,
              ...(second ? { filter: second } : {}),
            },
          },
        },
      ],
    });
    const request = "Dashboard für alle Standorte in Dresden";
    expect(unappliedTowns(request, towns, surface())).toEqual(["Dresden"]);
    expect(unappliedTowns(request, towns, surface({ minHailZone: 3 }))).toEqual(
      ["Dresden"],
    );
    expect(
      unappliedTowns(request, towns, surface({ city: "dresden" })),
    ).toEqual([]);
    expect(
      unappliedTowns(
        "Vergleiche Dresden und Berlin",
        towns,
        surface({ city: "Dresden" }),
      ),
    ).toEqual(["Berlin"]);
    expect(
      unappliedTowns(
        "Übersicht Frankfurt",
        towns,
        surface({ city: "Frankfurt am Main" }),
      ),
    ).toEqual([]);
    expect(unappliedTowns("Standorte ab Zone 4", towns, surface())).toEqual([]);
  });
});

describe("declined sites in custom dashboards", () => {
  const review = { status: "decline", at: "2026-12-01T00:00:00Z" } as const;
  const withDeclined = [...portfolio, site("X", 5, 5000, { review })];

  it.each(["count", "eal", "exposure", "vehicles"] as const)(
    "leaves them out of the %s and says how many",
    (measure) => {
      const call = { "@call": "aggregate", args: { measure } } as const;
      const before = evaluateCall(call, portfolio);
      expect(evaluateCall(call, withDeclined)).toEqual({
        ...before,
        declined: 1,
      });
    },
  );

  it("leaves them out of grouped sums", () => {
    const call = {
      "@call": "breakdown",
      args: { measure: "eal", by: "hailZone", limit: 6 },
    } as const;
    expect(evaluateCall(call, withDeclined)).toEqual({
      ...evaluateCall(call, portfolio),
      declined: 1,
    });
  });

  it("lists them, marked, in rankings and tables", () => {
    const ranking = evaluateCall(
      { "@call": "ranking", args: { measure: "eal", limit: 3 } },
      withDeclined,
    );
    if (ranking.kind !== "series") throw new Error("expected a series");
    expect(ranking.points[0]).toMatchObject({ id: "X", declined: true });
    expect(ranking.points[1].declined).toBeUndefined();
    const table = evaluateCall(
      { "@call": "locations", args: { sortBy: "eal", limit: 3 } },
      withDeclined,
    );
    if (table.kind !== "rows") throw new Error("expected rows");
    expect(table.rows[0].review).toEqual(review);
  });
});
