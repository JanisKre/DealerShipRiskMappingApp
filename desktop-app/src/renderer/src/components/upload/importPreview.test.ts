import { describe, expect, it } from "vitest";
import type { DealershipInput, ImportIssue } from "@shared/types";
import {
  buildPreviewRows,
  coordinateWarning,
  editPreviewRow,
  geocodePrecision,
  isFlagged,
  isSelectable,
  needsAttention,
  placement,
  postcodeWarning,
  skippedIssues,
  withAddressHints,
} from "./importPreview";

const rows: DealershipInput[] = [
  { id: "1", name: "Autohaus Nord", lat: 51, lon: 13 },
  { id: "2", name: "Autohaus Süd", address: "Hauptstraße 1, Dresden" },
  { id: "3", name: "Autohaus Ohne" },
  { id: "4", name: "Autohaus Nord", lat: 51.0001, lon: 13.0001 },
  { id: "5", name: "Autohaus Alt", address: "Ring 2, Leipzig" },
];
const rowNumbers = [2, 3, 5, 6, 7];
const issues: ImportIssue[] = [
  {
    row: 3,
    field: "assetValue",
    severity: "warning",
    message: "Unreadable value",
  },
  {
    row: 4,
    field: "name",
    severity: "error",
    message: "Missing dealership name",
  },
];
const existing: DealershipInput[] = [
  { id: "x", name: "Autohaus Alt", address: "Ring 2, Leipzig" },
];

describe("import preview", () => {
  it("tells how each row will be placed", () => {
    expect(rows.map(placement)).toEqual([
      "coordinates",
      "address",
      "missing",
      "coordinates",
      "address",
    ]);
  });

  it("attaches notes, duplicates and default ticks", () => {
    const preview = buildPreviewRows(rows, rowNumbers, issues, existing);
    // Rows 3 (no place), 4 (repeats row 2) and 5 (in the portfolio) start off.
    expect(preview.map((r) => r.include)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(preview[1].issues.map((i) => i.message)).toEqual([
      "Unreadable value",
    ]);
    expect(preview[3].duplicateOfRow).toBe(2);
    expect(preview[4].duplicateOfExisting).toBe("Autohaus Alt");
    expect(preview.filter(needsAttention).map((r) => r.row.id)).toEqual([
      "2",
      "3",
      "4",
      "5",
    ]);
  });

  it("re-derives the placement after an inline fix", () => {
    const [, , missing] = buildPreviewRows(rows, rowNumbers, issues, []);
    const fixed = editPreviewRow(missing, { address: "Weg 3, Chemnitz" });
    expect(fixed.placement).toBe("address");
    expect(fixed.row.address).toBe("Weg 3, Chemnitz");
    const cleared = editPreviewRow(fixed, { address: "  ", name: " Neu " });
    expect(cleared.placement).toBe("missing");
    expect(cleared.include).toBe(false);
    expect(cleared.row.name).toBe("Neu");
  });

  it("lists the notes of rows the parser dropped", () => {
    expect(skippedIssues(issues, rowNumbers).map((i) => i.row)).toEqual([4]);
  });
});

describe("renewal preview", () => {
  const book: DealershipInput[] = [
    {
      id: "x",
      name: "Autohaus Alt",
      address: "Ring 2, Leipzig",
      productLimitEur: 100_000,
    },
    { id: "y", name: "Kette", address: "A 1, Halle" },
    { id: "z", name: "Kette", address: "B 2, Halle" },
  ];
  const file: DealershipInput[] = [
    {
      id: "r1",
      name: "Autohaus Alt GmbH",
      address: "Ring 2, Leipzig",
      productLimitEur: 150_000,
    },
    { id: "r2", name: "Kette" },
    { id: "r3", name: "Neu", address: "C 3, Halle" },
  ];

  it("shows the matched site, how it matched and what changes", () => {
    const preview = buildPreviewRows(file, [2, 3, 4], [], book, "renew");
    expect(preview[0].renewal).toEqual({
      match: { kind: "matched", existingId: "x", by: "address" },
      existingName: "Autohaus Alt",
      changes: [{ field: "productLimitEur", before: 100_000, after: 150_000 }],
    });
    expect(preview[0].include).toBe(true);
    expect(needsAttention(preview[0])).toBe(false);
  });

  it("leaves a tie unticked and adds unmatched rows as new sites", () => {
    const preview = buildPreviewRows(file, [2, 3, 4], [], book, "renew");
    expect(preview[1].renewal?.match).toEqual({
      kind: "ambiguous",
      by: "name",
      count: 2,
    });
    expect(preview[1].include).toBe(false);
    expect(needsAttention(preview[1])).toBe(true);
    expect(preview[2].renewal?.match.kind).toBe("none");
    expect(preview[2].placement).toBe("address");
    expect(preview[2].sourceRow).toBe(4);
    expect(preview[2].include).toBe(true);
  });

  it("lets a matched row without an address stay ticked", () => {
    const [matched] = buildPreviewRows(
      [{ id: "r", name: "Autohaus Alt", productLimitEur: 1 }],
      undefined,
      [],
      book,
      "renew",
    );
    expect(matched.placement).toBe("missing");
    expect(isSelectable(matched)).toBe(true);
    expect(editPreviewRow(matched, { name: "Autohaus Alt" }).include).toBe(
      true,
    );
  });

  it("flags only what the row shows: no address hint on a matched row (D25)", () => {
    const preview = buildPreviewRows(file, [2, 3, 4], [], book, "renew");
    const streetOnly = { state: "found" as const, label: "Ring, Leipzig" };
    // Matched: placed by its site, the address check does not apply.
    expect(isFlagged(preview[0], streetOnly)).toBe(false);
    expect(isFlagged(preview[0], { state: "notFound" })).toBe(false);
    // A new row in the same file still gets the address hint.
    const fresh = {
      ...preview[2],
      row: { ...preview[2].row, address: "C 3, Halle" },
    };
    expect(isFlagged(fresh, { state: "found", label: "C, Halle" })).toBe(true);
    expect(isFlagged(fresh, { state: "found", label: "3, C, Halle" })).toBe(
      false,
    );
    // Its own notes still count.
    expect(isFlagged(preview[1], undefined)).toBe(true);
  });
});

describe("coordinate plausibility (UW-06)", () => {
  it("flags Paris, 0/0 and swapped coordinates and leaves them unticked", () => {
    const odd: DealershipInput[] = [
      { id: "ok", name: "Anröchte", lat: 51.566, lon: 8.312 },
      { id: "paris", name: "Paris", lat: 48.8566, lon: 2.3522 },
      { id: "null", name: "Null", lat: 0, lon: 0 },
      { id: "swap", name: "Vertauscht", lat: 8.312, lon: 51.566 },
    ];
    expect(odd.map(coordinateWarning)).toEqual([
      undefined,
      "outsideGermany",
      "outsideGermany",
      "swapped",
    ]);
    const preview = buildPreviewRows(odd, [2, 3, 4, 5], [], []);
    expect(preview.map((r) => r.include)).toEqual([true, false, false, false]);
    expect(preview.filter(needsAttention).map((r) => r.row.id)).toEqual([
      "paris",
      "null",
      "swap",
    ]);
  });
});

describe("geocodePrecision", () => {
  it("accepts a hit on the building in the same postcode", () => {
    expect(
      geocodePrecision(
        "Washingtonstraße 40, 01139 Dresden",
        "40, Washingtonstraße, Mickten, Dresden, Sachsen, 01139, Deutschland",
      ),
    ).toEqual({ kind: "exact" });
  });

  it("flags a hit in another postcode", () => {
    expect(
      geocodePrecision(
        "Liebstädter Str. 5, 01219 Dresden",
        "5, Liebstädter Straße, Gruna, Dresden, Sachsen, 01277, Deutschland",
      ),
    ).toEqual({ kind: "postcodeDiffers", requested: "01219", found: "01277" });
  });

  it("flags a hit on the street without the house number", () => {
    expect(
      geocodePrecision(
        "Nürnberger Str. 100, 97076 Würzburg",
        "Nürnberger Straße, Lengfeld, Würzburg, Bayern, 97076, Deutschland",
      ),
    ).toEqual({ kind: "streetOnly", houseNumber: "100" });
  });

  it("accepts a building hit whose label starts with its name", () => {
    const label =
      "Autohaus Beispiel, 130, Hervester Straße, Dorsten, 46286, Deutschland";
    expect(
      geocodePrecision("Hervester Straße 130, 46286 Dorsten", label),
    ).toEqual({ kind: "exact" });
    // Another number after the name is another building.
    expect(
      geocodePrecision("Hervester Straße 13, 46286 Dorsten", label),
    ).toEqual({ kind: "streetOnly", houseNumber: "13" });
  });

  it("does not read a road name as a house number", () => {
    expect(
      geocodePrecision(
        "B19, 97234 Reichenberg",
        "Klingholz/B19, B 19, Albertshausen, Reichenberg, 97234, Deutschland",
      ),
    ).toEqual({ kind: "exact" });
  });

  it("accepts a house number with a letter", () => {
    expect(
      geocodePrecision(
        "Hauptstraße 12a, 80331 München",
        "12a, Hauptstraße, München, Bayern, 80331, Deutschland",
      ),
    ).toEqual({ kind: "exact" });
  });
});

describe("address hints (VB-9)", () => {
  const file: DealershipInput[] = [
    { id: "1", name: "Autohaus Müller", address: "Hauptstr. 12, Köln" },
    {
      id: "2",
      name: "Autohaus Müller (Filiale)",
      address: "Hauptstraße 12, 50667 Köln",
    },
    { id: "3", name: "Autohaus Bonn", address: "Hauptstr. 12, 5311 Bonn" },
    { id: "4", name: "Autohaus Neuss", address: "Weg 1, 41460 Neuss" },
    { id: "5", name: "Autohaus Ulm", address: "Weg 1, 89073 Ulm" },
  ];
  const preview = withAddressHints(
    buildPreviewRows(file, [2, 3, 4, 5, 6], [], []),
  );

  it("reports a missing and a malformed postcode", () => {
    expect(preview.map((r) => r.postcodeWarning)).toEqual([
      { kind: "missing" },
      undefined,
      { kind: "malformed", found: "5311" },
      undefined,
      undefined,
    ]);
    expect(postcodeWarning(undefined)).toBeUndefined();
    expect(postcodeWarning("Weg 1, D-50667 Köln")).toBeUndefined();
  });

  it("names the row a possible duplicate repeats and keeps it ticked", () => {
    expect(preview.map((r) => r.possibleDuplicateOfRow)).toEqual([
      undefined,
      2,
      undefined,
      undefined,
      undefined,
    ]);
    expect(preview[1].include).toBe(true);
    expect(needsAttention(preview[1])).toBe(true);
  });

  it("keeps the same street in two towns apart", () => {
    const [, second] = withAddressHints(
      buildPreviewRows(
        [
          { id: "1", name: "A", address: "Ring 1, 01219 Dresden" },
          { id: "2", name: "B", address: "Ring 1, 01069 Dresden" },
        ],
        [2, 3],
        [],
        [],
      ),
    );
    expect(second.possibleDuplicateOfRow).toBeUndefined();
  });

  it("drops the hint once the address is corrected", () => {
    const [fixed] = withAddressHints([
      editPreviewRow(preview[0], { address: "Hauptstr. 12, 50667 Köln" }),
    ]);
    expect(fixed.postcodeWarning).toBeUndefined();
    expect(needsAttention(fixed)).toBe(false);
  });
});
