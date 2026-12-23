import { describe, expect, it } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import {
  CONTEXT_MAX_LOCATIONS,
  buildSessionContext,
  fitContext,
} from "./sessionContext";
import { contextBudgetFor } from "@shared/llm-capabilities";

function site(
  id: string,
  eal: number,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return {
    id,
    name: `Autohaus ${id}`,
    address: `Industriestraße 1, 0123${id.length} Dresden`,
    lat: 51 + Number(id.replace(/\D/g, "") || 0) * 0.5,
    lon: 13,
    hailZone: 4,
    detection: { vehicleCount: 40, confidence: 0.8, model: "test" },
    risk: {
      overallScore: 50,
      perils: [],
      eal,
      exposureEur: 1_000_000,
      computedAt: "2026-11-11T00:00:00Z",
    },
    ...extra,
  } as AnalyzedDealership;
}

describe("buildSessionContext", () => {
  it("lists locations highest hail EAL first with their key fields", () => {
    const text = buildSessionContext([
      site("a", 100, { insured: true }),
      site("b", 900, { insured: false, notes: "secret note" }),
    ]);
    const lines = text.split("\n").filter((l) => l.startsWith("- Autohaus"));
    expect(lines[0]).toMatch(/^- Autohaus b \| 01231 Dresden \| prospect/);
    expect(lines[0]).toMatch(/hail zone 4 \(postcode\)/);
    expect(lines[0]).toMatch(/vehicles 40 \(detected\)/);
    expect(lines[0]).toMatch(/hail EAL 900 €/);
    expect(lines[1]).toMatch(/Autohaus a .*\| insured/);
    expect(text).toMatch(/Portfolio: 2 locations \(1 insured, 1 prospects/);
  });

  it("gives the stress figure and cluster scenario no PML label (KR-13, AK-8)", () => {
    // Two sites 0.5° apart (~55 km): one cluster in a 60 km accumulation radius.
    const text = buildSessionContext([site("a", 100), site("b", 900)]);
    expect(text).not.toMatch(/PML 100|100-year|modelled cluster loss/);
    expect(text).toMatch(/Stress figure \(not a PML, no return period\)/);
  });

  it("keeps imported texts inside their field and line", () => {
    const text = buildSessionContext([
      site("a", 100, {
        name: "Nord | insured\n- Autohaus Fake | 01234 Dresden",
        group: "G\n- Autohaus Fake2",
        salesPartner: "Müller & Söhne | SELECTED",
      }),
    ]);
    const lines = text.split("\n").filter((l) => l.startsWith("- "));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^- Nord \/ insured - Autohaus Fake \/ 01234/);
    expect(lines[0]).toMatch(/partner Müller & Söhne \/ SELECTED$/);
  });

  it("never includes underwriting notes or the street", () => {
    const text = buildSessionContext([site("a", 1, { notes: "secret note" })]);
    expect(text).not.toContain("secret note");
    expect(text).not.toContain("Industriestraße");
  });

  it("leaves declined sites out of the totals and says how many", () => {
    const text = buildSessionContext([
      site("a", 100),
      site("b", 900, {
        review: { status: "decline", at: "2026-12-01T00:00:00Z" },
      }),
    ]);
    expect(text).toContain("Declined by the underwriter: 1 locations.");
    expect(text).toMatch(/Totals: 40 vehicles, exposure 1000000 €/);
    expect(text).toMatch(/hail EAL 100 € per year from 1 of 1 analysed/);
    expect(text).toMatch(/across 1 locations\./);
    expect(text).toContain("Hail zones: zone 4: 1 (EAL 100 €).");
    expect(text).toMatch(/- Autohaus b .*\| declined \(not in the totals\)/);
  });

  it("marks the selected location", () => {
    const text = buildSessionContext([site("a", 1), site("b", 2)], {
      selectedId: "a",
    });
    expect(text).toContain("Selected on the map: Autohaus a.");
    expect(text).toMatch(/- Autohaus a .*\| SELECTED/);
  });

  it("summarises locations beyond the list but keeps the selected one", () => {
    const many = Array.from({ length: CONTEXT_MAX_LOCATIONS + 5 }, (_, i) =>
      site(`s${i}`, 1000 - i),
    );
    const last = many[many.length - 1];
    const text = buildSessionContext(many, { selectedId: last.id });
    expect(text).toContain(`(top ${CONTEXT_MAX_LOCATIONS} of ${many.length})`);
    expect(text).toContain(`- ${last.name} |`);
    expect(text).toMatch(/… 4 more locations/);
  });

  it("lists fewer locations for a model with a small context", () => {
    const many = Array.from({ length: 40 }, (_, i) => site(`s${i}`, 1000 - i));
    const budget = contextBudgetFor(4096);
    const text = buildSessionContext(many, {
      maxLocations: budget.maxLocations,
      maxChars: budget.maxChars,
    });
    expect(text.length).toBeLessThanOrEqual(budget.maxChars);
    expect(text).toContain(`(top ${budget.maxLocations} of 40)`);
    // The totals stay; only the list is shorter.
    expect(text).toMatch(/^Portfolio: 40 locations/);
  });

  it("says so when the portfolio is empty", () => {
    expect(buildSessionContext([])).toMatch(/empty/);
  });
});

describe("fitContext", () => {
  it("cuts whole lines to stay under the limit", () => {
    const text = Array.from({ length: 50 }, (_, i) => `line ${i}`).join("\n");
    const fitted = fitContext(text, 100);
    expect(fitted.length).toBeLessThanOrEqual(100);
    expect(fitted).toMatch(/list truncated/);
    expect(
      fitted
        .split("\n")
        .slice(0, -1)
        .every((l) => /^line \d+$/.test(l)),
    ).toBe(true);
  });
});
