import { describe, expect, it } from "vitest";
import { goalModelState } from "./goal-plan";
import { goalScope, goalWork, limitTo } from "./goal-work";
import type { PortfolioWork } from "./readiness";
import type { AnalyzedDealership, DealershipInput } from "./types";

const site = (
  id: string,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership =>
  ({ id, name: id, lat: 48, lon: 11, ...extra }) as AnalyzedDealership;

describe("goalScope", () => {
  const sites = [
    site("a", { hailZone: 5, insured: false }),
    site("b", { hailZone: 2, insured: false }),
    site("c", { hailZone: 5, insured: true }),
    site("noZone", { insured: false }),
  ];
  const rows: DealershipInput[] = [
    { id: "row", name: "row", address: "Weg 1, 80331 München" },
  ];

  it("covers rows without a place by contract data and town", () => {
    expect(goalScope({ city: "München" }, sites, rows)).toEqual({
      ids: ["row"],
      withoutZone: 0,
    });
    expect(goalScope(undefined, sites, rows).ids).toHaveLength(5);
  });

  it("names what a zone filter can say nothing about", () => {
    expect(goalScope({ minHailZone: 4, business: "new" }, sites, rows)).toEqual(
      { ids: ["a"], withoutZone: 2 },
    );
  });
});

describe("goalWork", () => {
  const work: PortfolioWork = {
    total: 5,
    ready: ["r1", "r2"],
    open: { locate: [], analyse: ["x"], boundaries: ["b", "o"], review: [] },
    contractDataMissing: [],
  };
  const draft = {
    id: "case",
    topic: "hail",
    status: "draft",
    createdAt: "2026-12-01T00:00:00Z",
    createdBy: "rule",
  } as NonNullable<AnalyzedDealership["dealerCases"]>[number];

  it("counts each step only at the goal's locations", () => {
    const sites = [
      site("r1"),
      site("r2"),
      site("b", { dealerCases: [draft] }),
      site("o", { dealerCases: [draft] }),
    ];
    expect(goalWork(["b", "r1"], work, sites, "2026-12-26")).toEqual({
      locate: [],
      analyse: [],
      boundaries: ["b"],
      review: [],
      dealers: ["b"],
      decisions: ["r1"],
    });
  });

  it("limits a list and keeps its order", () => {
    expect(limitTo(["c", "a", "b"], ["b", "c"])).toEqual(["c", "b"]);
    expect(limitTo(["c", "a"], undefined)).toEqual(["c", "a"]);
  });
});

describe("goalModelState", () => {
  const opus = {
    provider: "claude",
    model: "claude-opus-5-6",
    hasApiKey: true,
  } as const;

  it("offers the sentence only with a measured model at the vendor's address", () => {
    expect(goalModelState(opus)).toBe("measured");
    expect(
      goalModelState({ ...opus, baseUrl: "https://api.anthropic.com" }),
    ).toBe("measured");
    expect(goalModelState({ ...opus, baseUrl: "https://proxy.example" })).toBe(
      "unmeasured",
    );
    expect(goalModelState({ ...opus, model: "claude-haiku-5-5" })).toBe(
      "unmeasured",
    );
    expect(
      goalModelState({ provider: "local", model: "qwen3:8b" } as never),
    ).toBe("unmeasured");
    expect(goalModelState({ ...opus, hasApiKey: false })).toBe("missing");
    expect(goalModelState(undefined)).toBe("missing");
  });
});
