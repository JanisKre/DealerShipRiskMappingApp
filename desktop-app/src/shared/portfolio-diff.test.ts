import { describe, expect, it } from "vitest";
import type { AnalyzedDealership } from "./types";
import { diffPortfolios, portfolioDiffFacts } from "./portfolio-diff";
import { DEFAULT_RISK_PARAMETERS } from "./parameters";

function site(
  id: string,
  name: string,
  vehicles: number,
  eal: number,
  hailZone = 3,
): AnalyzedDealership {
  return {
    id,
    name,
    hailZone,
    detection: { vehicleCount: vehicles, confidence: 0.8, model: "yolo" },
    risk: {
      overallScore: 30,
      perils: [],
      eal,
      computedAt: "2026-11-13T00:00:00Z",
    },
  } as unknown as AnalyzedDealership;
}

describe("portfolio diff", () => {
  it("matches by id, then by name, and lists removed locations", () => {
    const baseline = [
      site("1", "Autohaus Nord", 100, 5_000),
      site("old-2", "Autohaus Süd", 50, 2_000),
      site("3", "Autohaus West", 20, 800),
    ];
    const current = [
      site("1", "Autohaus Nord", 120, 6_000),
      site("new-2", "autohaus  süd", 50, 2_000),
      site("4", "Autohaus Ost", 10, 400, 5),
    ];
    const diff = diffPortfolios(current, baseline);

    expect(diff.rows.map((r) => [r.name, r.status])).toEqual([
      ["Autohaus Nord", "changed"],
      ["autohaus  süd", "unchanged"],
      ["Autohaus Ost", "added"],
      ["Autohaus West", "removed"],
    ]);
    expect(diff.rows[0].vehicles).toEqual({ from: 100, to: 120, delta: 20 });
    expect(diff.rows[3].eal).toEqual({ from: 800, to: null, delta: -800 });
    expect(diff.totals).toEqual({
      added: 1,
      removed: 1,
      changed: 1,
      unchanged: 1,
      vehicleDelta: 20 + 10 - 20,
      ealDelta: 1_000 + 400 - 800,
    });
  });

  it("names what else differs where the figures changed", () => {
    const before = site("1", "Autohaus Nord", 100, 5_000);
    const now: AnalyzedDealership = {
      ...site("1", "Autohaus Nord", 120, 6_000),
      boundary: { source: "manual", areaSqm: 5_000 },
      vehicleValueEur: 30_000,
    } as AnalyzedDealership;
    const again = site("2", "Autohaus Süd", 50, 2_000);
    const diff = diffPortfolios(
      [now, { ...again, vehicleValueEur: 30_000 }],
      [before, again],
    );
    expect(diff.rows.map((r) => r.differences)).toEqual([
      ["boundary", "vehicleValue"],
      // Nothing moved here, so there is nothing to explain.
      [],
    ]);
    expect(portfolioDiffFacts(diff, "Stand")).toContain(
      "also different: boundary, vehicleValue",
    );
  });

  it("leaves declined sites out of the totals but lists them", () => {
    const declined = (d: AnalyzedDealership): AnalyzedDealership => ({
      ...d,
      review: { status: "decline", at: "2026-12-01T00:00:00Z" },
    });
    const nord = site("1", "Autohaus Nord", 100, 5_000);
    const sued = site("2", "Autohaus Süd", 50, 2_000);
    const diff = diffPortfolios([nord, declined(sued)], [nord, sued]);

    expect(diff.before).toMatchObject({ sites: 2, declined: 0, eal: 7_000 });
    expect(diff.after).toMatchObject({ sites: 1, declined: 1, eal: 5_000 });
    expect(diff.totals.ealDelta).toBe(-2_000);
    expect(diff.totals.vehicleDelta).toBe(-50);
    // The figures of the site itself did not move; its status did.
    expect(diff.rows[1]).toMatchObject({
      status: "changed",
      declined: { from: false, to: true },
      eal: { delta: 0 },
    });
    expect(portfolioDiffFacts(diff, "2025")).toContain(
      "Declined sites, not in the totals: 0 → 1",
    );
  });

  it("counts a hail zone change as a change and ignores EAL rounding", () => {
    const diff = diffPortfolios(
      [site("1", "A", 10, 100.4, 4), site("2", "B", 10, 100.4)],
      [site("1", "A", 10, 100, 3), site("2", "B", 10, 100)],
    );
    expect(diff.rows.map((r) => r.status)).toEqual(["changed", "unchanged"]);
  });

  it("does not match one baseline location twice", () => {
    const diff = diffPortfolios(
      [site("1", "Autohaus", 10, 100), site("2", "Autohaus", 10, 100)],
      [site("1", "Autohaus", 10, 100)],
    );
    expect(diff.rows.map((r) => r.status)).toEqual(["unchanged", "added"]);
  });

  it("pairs same-named branches of a chain by contract number (KR-1)", () => {
    const branch = (
      id: string,
      contractId: string,
      address: string,
      exposureEur: number,
    ): AnalyzedDealership => {
      const d = site(id, "Autohaus Müller", 10, 100);
      return {
        ...d,
        contractId,
        address,
        risk: { ...d.risk!, exposureEur },
      };
    };
    // Re-import: new ids and the other order.
    const baseline = [
      branch("b1", "K-1", "Hauptstr. 1, 10115 Berlin", 1_000_000),
      branch("b2", "K-2", "Leopoldstr. 5, 80802 München", 9_000_000),
    ];
    const current = [
      branch("n2", "K-2", "Leopoldstr. 5, 80802 München", 9_000_000),
      branch("n1", "K-1", "Hauptstr. 1, 10115 Berlin", 1_000_000),
    ];
    const diff = diffPortfolios(current, baseline);
    expect(
      diff.rows.map((r) => [r.id, r.status, r.exposure.from, r.exposure.to]),
    ).toEqual([
      ["n2", "unchanged", 9_000_000, 9_000_000],
      ["n1", "unchanged", 1_000_000, 1_000_000],
    ]);
  });

  it("pairs nothing by name when several baseline sites share it", () => {
    const diff = diffPortfolios(
      [site("n1", "Autohaus", 10, 100)],
      [site("b1", "Autohaus", 10, 100), site("b2", "Autohaus", 20, 200)],
    );
    expect(diff.rows.map((r) => [r.id, r.status])).toEqual([
      ["n1", "added"],
      ["b1", "removed"],
      ["b2", "removed"],
    ]);
  });

  it("writes facts with totals and the largest changes first", () => {
    const diff = diffPortfolios(
      [site("1", "Klein", 10, 110), site("2", "Groß", 10, 9_000)],
      [site("1", "Klein", 10, 100), site("2", "Groß", 10, 1_000)],
    );
    const facts = portfolioDiffFacts(diff, "Stand 13.11.");
    expect(facts).toContain("Baseline: Stand 13.11.");
    expect(facts).toContain("Total hail EAL change (EUR): 8010");
    expect(facts.indexOf("Groß")).toBeLessThan(facts.indexOf("Klein"));
  });

  it("compares contract terms, exposure, accumulations and portfolio totals", () => {
    const at = (
      d: AnalyzedDealership,
      lat: number,
      lon: number,
      extra: Partial<AnalyzedDealership>,
    ): AnalyzedDealership => ({ ...d, lat, lon, ...extra });
    const withExposure = (
      d: AnalyzedDealership,
      exposureEur: number,
    ): AnalyzedDealership => ({
      ...d,
      risk: { ...d.risk!, exposureEur },
    });
    const baseline = [
      at(withExposure(site("1", "A", 10, 100), 250_000), 51, 13, {
        assetValue: 300_000,
        productLimitEur: 200_000,
        deductibleEur: 1_000,
      }),
      at(withExposure(site("2", "B", 10, 100), 250_000), 51.001, 13.001, {}),
    ];
    const current = [
      at(withExposure(site("1", "A", 10, 100), 250_000), 51, 13, {
        assetValue: 300_000,
        productLimitEur: 250_000,
        deductibleEur: 1_000,
      }),
      at(withExposure(site("2", "B", 10, 100), 400_000), 52, 13, {}),
    ];
    const diff = diffPortfolios(current, baseline, {
      currentParameters: DEFAULT_RISK_PARAMETERS,
    });
    const [a, b] = diff.rows;
    // Only the limit moved: still a change.
    expect(a.status).toBe("changed");
    expect(a.limit).toEqual({ from: 200_000, to: 250_000, delta: 50_000 });
    expect(a.deductible.delta).toBe(0);
    expect(b.exposure).toEqual({ from: 250_000, to: 400_000, delta: 150_000 });
    // Close together before, 100 km apart now.
    expect(a.accumulation).toEqual({ from: 500_000, to: null });
    expect(diff.before).toMatchObject({
      sites: 2,
      exposure: 500_000,
      limit: 200_000,
      accumulations: 1,
      largestAccumulation: 500_000,
    });
    expect(diff.after).toMatchObject({
      exposure: 650_000,
      assetValue: 300_000,
      limit: 250_000,
      accumulations: 0,
      largestAccumulation: 0,
    });
    // Without parameters there is no accumulation figure.
    expect(diffPortfolios(current, baseline).after.accumulations).toBeNull();
  });
});
