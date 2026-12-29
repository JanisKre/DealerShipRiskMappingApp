import { describe, expect, it } from "vitest";
import { HAIL_MAX_CANDIDATES } from "@shared/hail-engine/contract";
import type { AnalyzedDealership } from "@shared/types";
import { hailEngineSplit, hailSiteInput } from "./hailEngine";

const site = (
  id: string,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership =>
  ({
    id,
    name: id,
    lat: 48.4,
    lon: 9.9,
    hailZone: 4,
    ...extra,
  }) as AnalyzedDealership;
const ids = (sites: { id: string }[]): string[] => sites.map((s) => s.id);

describe("hail engine inputs", () => {
  it("takes the counted vehicles, deductible and maximum indemnity", () => {
    const detection = { vehicleCount: 40, manualVehicleCount: 55 };
    expect(
      hailSiteInput(
        site("a", {
          detection: detection as AnalyzedDealership["detection"],
          deductibleEur: 1_000,
          productLimitEur: 200_000,
        }),
      ),
    ).toEqual({
      id: "a",
      lat: 48.4,
      lon: 9.9,
      outdoorVehicles: 55,
      deductibleEur: 1_000,
      maxPayoutEur: 200_000,
    });
  });

  it("takes a maximum indemnity of 0 for none, as the net EAL does", () => {
    expect(
      hailSiteInput(site("a", { productLimitEur: 0 }))?.maxPayoutEur,
    ).toBeNull();
  });

  it("never takes the vehicles reported in the import, only counted ones", () => {
    const reported = { declaredVehicles: 500, assetValue: 9_000_000 };
    const detection = {
      vehicleCount: 40,
      confidence: 0.9,
      model: "m",
    } as AnalyzedDealership["detection"];
    expect(
      hailSiteInput(site("a", { ...reported, detection }))?.outdoorVehicles,
    ).toBe(40);
    expect(hailSiteInput(site("a", reported))?.outdoorVehicles).toBeNull();
  });

  it("treats a missing count as unknown, not as an empty lot", () => {
    expect(hailSiteInput(site("a"))?.outdoorVehicles).toBeNull();
  });

  it("takes the count of a fallback circle for unknown, a reviewed one not", () => {
    const circle = (extra: object): AnalyzedDealership =>
      site("a", {
        boundary: { source: "synthetic" } as AnalyzedDealership["boundary"],
        detection: {
          vehicleCount: 123,
          confidence: 0.7,
          model: "m",
          ...extra,
        },
      });
    expect(hailSiteInput(circle({}))?.outdoorVehicles).toBeNull();
    expect(
      hailSiteInput(circle({ manualVehicleCount: 3 }))?.outdoorVehicles,
    ).toBe(3);
  });

  it("counts unmarked sites as new business and leaves declined ones out", () => {
    const declined = { status: "decline" } as AnalyzedDealership["review"];
    const split = hailEngineSplit([
      site("book", { insured: true }),
      site("new", { insured: false }),
      site("unmarked"),
      site("declined", { insured: false, review: declined }),
      site("declined-book", { insured: true, review: declined }),
    ]);
    expect(ids(split.book)).toEqual(["book"]);
    expect(ids(split.candidates).sort()).toEqual(["new", "unmarked"]);
  });

  it("leaves out sites without a known German postcode and counts them", () => {
    const abroad = { hailZone: undefined };
    const declined = { status: "decline" } as AnalyzedDealership["review"];
    const split = hailEngineSplit([
      site("book", { insured: true }),
      site("book-abroad", { insured: true, ...abroad }),
      site("new-abroad", abroad),
      site("declined-abroad", { ...abroad, review: declined }),
    ]);
    expect(ids(split.book)).toEqual(["book"]);
    expect(split.candidateTotal).toBe(0);
    expect(split.notInGermany).toBe(2);
  });

  it("assesses the new business with the highest hail EAL when there is too much", () => {
    const many = Array.from({ length: HAIL_MAX_CANDIDATES + 5 }, (_, k) =>
      site(`n${k}`, { risk: { eal: k } as AnalyzedDealership["risk"] }),
    );
    const split = hailEngineSplit(many);
    expect(split.candidateTotal).toBe(HAIL_MAX_CANDIDATES + 5);
    expect(split.candidates).toHaveLength(HAIL_MAX_CANDIDATES);
    expect(split.candidates[0].id).toBe(`n${HAIL_MAX_CANDIDATES + 4}`);
  });
});
