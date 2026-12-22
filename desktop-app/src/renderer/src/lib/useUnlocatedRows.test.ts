import { describe, expect, it } from "vitest";
import type { UnlocatedRow } from "@shared/unlocated-rows";
import type { PortfolioFilters } from "@renderer/store/app/types";
import { useAppStore } from "@renderer/store/appStore";
import { filterUnlocatedRows } from "./useUnlocatedRows";

const rows: UnlocatedRow[] = [
  { input: { id: "a", name: "A", group: "Nord" }, reason: "notFound" },
  { input: { id: "b", name: "B", group: "Süd" }, reason: "waiting" },
];
const none = useAppStore.getInitialState().filters;
const ids = (filters: PortfolioFilters): string[] =>
  filterUnlocatedRows(rows, filters).map((r) => r.input.id);

describe("filterUnlocatedRows", () => {
  it("keeps all rows without a filter and none in an accumulation", () => {
    expect(ids(none)).toEqual(["a", "b"]);
    expect(ids({ ...none, clusterId: "AC-1" })).toEqual([]);
  });

  it("applies the contract filters", () => {
    expect(ids({ ...none, group: "Nord" } as PortfolioFilters)).toEqual(["a"]);
  });
});
