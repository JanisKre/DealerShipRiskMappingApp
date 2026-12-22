import { describe, expect, it } from "vitest";
import type { AnalyzedDealership, DealershipInput } from "./types";
import {
  applyContractChanges,
  changesExposure,
  contractChanges,
  editHistory,
  importedAnswerChanges,
  matchRenewalRows,
  missingSites,
  planRenewal,
  renewalHistory,
  renewedAfterReview,
} from "./renewal";

function site(
  id: string,
  name: string,
  address?: string,
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return { id, name, address, lat: 51, lon: 10, ...extra };
}

function row(
  id: string,
  name: string,
  address?: string,
  extra: Partial<DealershipInput> = {},
): DealershipInput {
  return { id, name, address, ...extra };
}

describe("matching by contract number", () => {
  const existing = [
    site("a", "Autohaus Müller", "Hauptstraße 1, 01219 Dresden", {
      contractId: "V-100",
    }),
    site("b", "Autohaus Müller", "Neue Straße 7, 01219 Dresden", {
      contractId: "V-200",
    }),
    site("c", "Autohaus Nord", "Hafen 3, 20095 Hamburg", {
      contractId: "V-300",
    }),
    site("d", "Autohaus Süd", "Ring 4, 80331 München", { contractId: "V-300" }),
  ];

  it("matches by the contract number before address and name", () => {
    const matches = matchRenewalRows(
      [
        // Address and name point at "a", the contract number at "b".
        row("x1", "Autohaus Müller", "Hauptstraße 1, 01219 Dresden", {
          contractId: " v-200 ",
        }),
      ],
      existing,
    );
    expect(matches[0]).toEqual({
      kind: "matched",
      existingId: "b",
      by: "contractId",
    });
  });

  it("falls back to address and name when the number is unknown or shared", () => {
    const matches = matchRenewalRows(
      [
        row("x1", "Autohaus Müller", "Hauptstraße 1, 01219 Dresden", {
          contractId: "V-999",
        }),
        // V-300 belongs to two stored sites: no key, address decides.
        row("x2", "Autohaus Nord", "Hafen 3, 20095 Hamburg", {
          contractId: "V-300",
        }),
      ],
      existing,
    );
    expect(matches[0]).toMatchObject({ existingId: "a", by: "address" });
    expect(matches[1]).toMatchObject({ existingId: "c", by: "address" });
  });

  it("records a changed contract number in the contract changes", () => {
    const changes = contractChanges(
      site("a", "A", undefined, { contractId: "V-1" }),
      row("x", "A", undefined, { contractId: "V-2" }),
    );
    expect(changes).toEqual([
      { field: "contractId", before: "V-1", after: "V-2" },
    ]);
  });
});

describe("matchRenewalRows", () => {
  const existing = [
    site("a", "Autohaus Müller GmbH", "Hauptstraße 1, 01219 Dresden"),
    site("b", "Autohaus Schmidt", "Ringstr. 5, 04109 Leipzig"),
    site("c", "Auto Zentrum", "Am Park 2, 10115 Berlin"),
    site("d", "Auto Zentrum", "Seeweg 9, 20095 Hamburg"),
  ];

  it("matches by id, then normalised address, then name", () => {
    const matches = matchRenewalRows(
      [
        row("b", "Anything", "Elsewhere 1"),
        row("x1", "Autohaus Mueller", "Hauptstrasse 1, 01219 Dresden"),
        row("x2", "Auto Zentrum Berlin", "Am Park 2, 10115 Berlin"),
        row("x3", "Autohaus Müller", undefined),
      ],
      existing,
    );
    expect(matches[0]).toEqual({ kind: "matched", existingId: "b", by: "id" });
    expect(matches[1]).toEqual({
      kind: "matched",
      existingId: "a",
      by: "address",
    });
    expect(matches[2]).toEqual({
      kind: "matched",
      existingId: "c",
      by: "address",
    });
    // "a" is taken by the address match: a second row cannot claim it.
    expect(matches[3]).toEqual({ kind: "none" });
  });

  it("matches by name when the address is unknown or new", () => {
    const [match] = matchRenewalRows(
      [row("x", "Autohaus Schmidt", "Neue Straße 3, 04109 Leipzig")],
      existing,
    );
    expect(match).toEqual({ kind: "matched", existingId: "b", by: "name" });
  });

  it("never guesses between several branches of one name", () => {
    const [match] = matchRenewalRows(
      [row("x", "Auto Zentrum", "Unbekannt 1, 99999 Irgendwo")],
      existing,
    );
    expect(match).toEqual({ kind: "ambiguous", by: "name", count: 2 });
  });

  it("breaks an address tie by the name and flags a remaining tie", () => {
    const mall = [
      site("m1", "Autohaus Nord", "Messeallee 1, 04356 Leipzig"),
      site("m2", "Autohaus Süd", "Messeallee 1, 04356 Leipzig"),
    ];
    const matches = matchRenewalRows(
      [
        row("x", "Autohaus Süd", "Messeallee 1, 04356 Leipzig"),
        row("y", "Autohaus West", "Messeallee 1, 04356 Leipzig"),
      ],
      [
        ...mall,
        site("m3", "Autohaus West GmbH", "Messeallee 1, 04356 Leipzig"),
      ],
    );
    expect(matches[0]).toEqual({
      kind: "matched",
      existingId: "m2",
      by: "address",
    });
    expect(matches[1]).toEqual({
      kind: "matched",
      existingId: "m3",
      by: "address",
    });
    const [tie] = matchRenewalRows(
      [row("z", "Kfz Ost", "Messeallee 1, 04356 Leipzig")],
      mall,
    );
    expect(tie).toEqual({ kind: "ambiguous", by: "address", count: 2 });
  });

  it("reads a stored address that starts with the name", () => {
    const [match] = matchRenewalRows(
      [row("x", "Other Name", "Hauptstr. 1, 01219 Dresden")],
      [
        site(
          "a",
          "Autohaus Müller",
          "Autohaus Müller, Hauptstr. 1, 01219 Dresden",
        ),
      ],
    );
    expect(match).toMatchObject({ kind: "matched", existingId: "a" });
  });
});

describe("contract changes", () => {
  const current = site("a", "A", "X 1", {
    assetValue: 1_000_000,
    productLimitEur: 500_000,
    deductibleEur: 1_000,
    insured: false,
    group: "Gruppe A",
  });

  it("lists every changed field, old → new, and ignores empty cells", () => {
    const changes = contractChanges(
      current,
      row("x", "A", "X 1", {
        assetValue: 1_200_000,
        productLimitEur: 500_000,
        deductibleEur: 2_500,
        insured: true,
        group: "  ",
        salesPartner: "Agentur Nord",
      }),
    );
    expect(changes).toEqual([
      { field: "assetValue", before: 1_000_000, after: 1_200_000 },
      { field: "deductibleEur", before: 1_000, after: 2_500 },
      { field: "insured", before: false, after: true },
      { field: "salesPartner", after: "Agentur Nord" },
    ]);
    expect(changesExposure(changes)).toBe(true);
    expect(changesExposure(changes.slice(1))).toBe(false);
  });

  it("keeps boundary, counts, corrections, notes and review", () => {
    const stored = site("a", "A", "X 1", {
      productLimitEur: 1,
      notes: "Zaun neu",
      review: { status: "write", at: "2026-01-01T00:00:00Z" },
      detection: {
        vehicleCount: 10,
        manualVehicleCount: 12,
      } as AnalyzedDealership["detection"],
    });
    const next = applyContractChanges(stored, [
      { field: "productLimitEur", before: 1, after: 2 },
    ]);
    expect(next.productLimitEur).toBe(2);
    expect(next.notes).toBe("Zaun neu");
    expect(next.review?.status).toBe("write");
    expect(next.detection?.manualVehicleCount).toBe(12);
    expect(next.name).toBe("A");
    expect(applyContractChanges(stored, [])).toBe(stored);
  });

  it("logs and rescores a changed value per vehicle (UW-3)", () => {
    const stored = site("a", "A", "X 1", { vehicleValueEur: 25_000 });
    // A manual edit of the site's value per vehicle moves the exposure, so
    // it goes into the history old → new like the declared value.
    expect(editHistory(stored, { vehicleValueEur: 45_000 })).toEqual([
      {
        kind: "contractChanged",
        field: "vehicleValueEur",
        before: 25_000,
        after: 45_000,
      },
    ]);
    expect(editHistory(stored, { vehicleValueEur: undefined })).toEqual([
      { kind: "contractChanged", field: "vehicleValueEur", before: 25_000 },
    ]);
    expect(editHistory(stored, { vehicleValueEur: 25_000 })).toEqual([]);
    // A file that carries the value rescores the site like the declared value.
    const changes = contractChanges(
      stored,
      row("x", "A", "X 1", { vehicleValueEur: 40_000 }),
    );
    expect(changes).toEqual([
      { field: "vehicleValueEur", before: 25_000, after: 40_000 },
    ]);
    expect(changesExposure(changes)).toBe(true);
  });

  it("writes one history entry per changed field", () => {
    expect(
      renewalHistory([
        { field: "productLimitEur", before: 1, after: 2 },
        { field: "group", after: "G" },
      ]),
    ).toEqual([
      {
        kind: "contractChanged",
        field: "productLimitEur",
        value: "renewal",
        before: 1,
        after: 2,
      },
      { kind: "contractChanged", field: "group", value: "renewal", after: "G" },
    ]);
  });
});

describe("planRenewal", () => {
  const existing = [
    site("a", "Autohaus A", "Weg 1, 01067 Dresden", { productLimitEur: 1 }),
    site("b", "Autohaus B", "Weg 2, 01067 Dresden"),
  ];

  it("splits rows into updates, new sites and ties", () => {
    const plan = planRenewal(
      [
        row("1", "Autohaus A", "Weg 1, 01067 Dresden", { productLimitEur: 2 }),
        row("2", "Autohaus C", "Weg 3, 01067 Dresden"),
      ],
      existing,
    );
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].existing.id).toBe("a");
    expect(plan.updates[0].by).toBe("address");
    expect(plan.updates[0].changes).toEqual([
      { field: "productLimitEur", before: 1, after: 2 },
    ]);
    expect(plan.fresh.map((r) => r.id)).toEqual(["2"]);
    expect(plan.ambiguous).toEqual([]);
  });

  it("follows the matches the preview confirmed", () => {
    const plan = planRenewal(
      [
        row("1", "Autohaus A", "Weg 1, 01067 Dresden", { deductibleEur: 5 }),
        row("2", "Autohaus B", "Weg 2, 01067 Dresden"),
      ],
      existing,
      { "1": { existingId: "b", by: "name" } },
    );
    expect(plan.updates.map((u) => [u.existing.id, u.by])).toEqual([
      ["b", "name"],
    ]);
    expect(plan.fresh.map((r) => r.id)).toEqual(["2"]);
  });
});

describe("sites missing from the renewal file (UW-12)", () => {
  const book = [
    site("a", "Autohaus Alt", "Ring 2, 04109 Leipzig"),
    site("b", "Autohaus Siegle", "Ring 5, 70173 Stuttgart"),
    site("c", "Kette", "Weg 1, 01219 Dresden"),
    site("d", "Kette", "Weg 9, 01219 Dresden"),
  ];
  const missing = (rows: DealershipInput[]): string[] =>
    missingSites(rows, matchRenewalRows(rows, book), book).map((d) => d.id);

  it("lists what no row names, but not what an unclear row may mean", () => {
    expect(
      missing([
        row("1", "Autohaus Alt", "Ring 2, 04109 Leipzig"),
        // Two branches of that name: ambiguous, so neither has left.
        row("2", "Kette"),
      ]),
    ).toEqual(["b"]);
  });
});

describe("a deductible stated as an amount or as text", () => {
  it("replaces last year's amount by the new text, and the other way round", () => {
    const amount = site("a", "A", undefined, { deductibleEur: 2500 });
    const toText = contractChanges(
      amount,
      row("1", "A", undefined, { deductibleText: "10 % des Schadens" }),
    );
    expect(toText).toEqual([
      { field: "deductibleText", after: "10 % des Schadens" },
      { field: "deductibleEur", before: 2500 },
    ]);
    const renewed = applyContractChanges(amount, toText);
    expect(renewed.deductibleEur).toBeUndefined();
    expect(renewed.deductibleText).toBe("10 % des Schadens");

    const back = applyContractChanges(
      renewed,
      contractChanges(
        renewed,
        row("2", "A", undefined, { deductibleEur: 5000 }),
      ),
    );
    expect(back.deductibleEur).toBe(5000);
    expect(back.deductibleText).toBeUndefined();
  });

  it("keeps both when the file states both or neither", () => {
    const both = site("a", "A", undefined, {
      deductibleEur: 2500,
      deductibleText: "10 %, min. 2.500 €",
    });
    expect(contractChanges(both, row("1", "A"))).toEqual([]);
    expect(contractChanges(both, { ...both, id: "1" })).toEqual([]);
  });

  it("records the declared vehicle count without a new exposure", () => {
    const changes = contractChanges(
      site("a", "A", undefined, { declaredVehicles: 40 }),
      row("1", "A", undefined, { declaredVehicles: 55 }),
    );
    expect(renewalHistory(changes)).toEqual([
      {
        kind: "contractChanged",
        field: "declaredVehicles",
        value: "renewal",
        before: 40,
        after: 55,
      },
    ]);
    expect(changesExposure(changes)).toBe(false);
  });
});

describe("imported hail-protection answers", () => {
  const answer = (
    value: string,
    source: "import" | "underwriter",
  ): NonNullable<DealershipInput["siteAnswers"]>[number] => ({
    question: "hailNet",
    value,
    source,
    at: "2026-12-01T00:00:00Z",
  });

  it("compares with the last import only", () => {
    const stored = site("a", "A", undefined, {
      siteAnswers: [answer("no", "underwriter"), answer("yes", "import")],
    });
    expect(
      importedAnswerChanges(stored, {
        ...row("1", "A"),
        siteAnswers: [answer("yes", "import")],
      }),
    ).toEqual([]);
    expect(
      importedAnswerChanges(stored, {
        ...row("1", "A"),
        siteAnswers: [answer("no", "import")],
      }),
    ).toEqual([
      { before: answer("yes", "import"), after: answer("no", "import") },
    ]);
  });
});

describe("review decisions from before a renewal", () => {
  const renewal = {
    kind: "contractChanged" as const,
    field: "assetValue" as const,
    value: "renewal",
    at: "2026-12-10T00:00:00Z",
  };

  it("names the renewal that came after the decision", () => {
    const review = { status: "decline" as const, at: "2026-01-05T00:00:00Z" };
    expect(renewedAfterReview({ review, history: [renewal] })).toBe(renewal.at);
    expect(renewedAfterReview({ review, history: [] })).toBeNull();
    expect(
      renewedAfterReview({
        review: { ...review, at: "2026-12-11T00:00:00Z" },
        history: [renewal],
      }),
    ).toBeNull();
    // A manual edit is no renewal.
    expect(
      renewedAfterReview({
        review,
        history: [{ ...renewal, value: undefined }],
      }),
    ).toBeNull();
  });
});
