// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { ImportColumn } from "@shared/import-fields";
import {
  COLUMN_MEMORY_MAX,
  recallColumns,
  rememberColumns,
} from "./columnMemory";

const col = (name: string, hint: ImportColumn["hint"] = "text"): ImportColumn =>
  ({ name, hint, field: null }) as ImportColumn;

const layout = [col("Kunde"), col("Ort 1"), col("Wert", "amount")];

describe("column memory", () => {
  beforeEach(() => localStorage.clear());

  it("recalls the assignment for the same headers and types", () => {
    expect(recallColumns(layout)).toBeNull();
    rememberColumns(layout, { name: "Kunde", assetValue: "Wert" });
    expect(recallColumns(layout)).toEqual({
      name: "Kunde",
      assetValue: "Wert",
    });
  });

  it("does not apply it to a changed layout", () => {
    rememberColumns(layout, { name: "Kunde" });
    expect(recallColumns([...layout, col("Neu")])).toBeNull();
    // Same headers, but the amounts are text now.
    expect(
      recallColumns([col("Kunde"), col("Ort 1"), col("Wert", "text")]),
    ).toBeNull();
  });

  it("forgets a layout imported without an assignment", () => {
    rememberColumns(layout, { name: "Kunde" });
    rememberColumns(layout, {});
    expect(recallColumns(layout)).toBeNull();
  });

  it("keeps the newest layouts only and survives broken storage", () => {
    for (let i = 0; i <= COLUMN_MEMORY_MAX; i++)
      rememberColumns([col(`Spalte ${i}`)], { name: `Spalte ${i}` });
    expect(recallColumns([col("Spalte 0")])).toBeNull();
    expect(recallColumns([col(`Spalte ${COLUMN_MEMORY_MAX}`)])).not.toBeNull();
    localStorage.setItem("drm-import-columns", "{broken");
    expect(recallColumns(layout)).toBeNull();
  });
});
