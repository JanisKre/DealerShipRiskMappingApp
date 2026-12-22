import { describe, expect, it } from "vitest";
import type { DealershipInput } from "./types";
import { unlocatedRows, unlocatedSumInsured } from "./unlocated-rows";

const input = (id: string, assetValue?: number): DealershipInput => ({
  id,
  name: `Autohaus ${id}`,
  assetValue,
});

describe("unlocatedRows", () => {
  it("names each queued row once with its reason, not a re-queued site", () => {
    const rows = unlocatedRows({
      pendingAnalysis: [
        input("a", 100),
        input("a", 100),
        input("b", 200),
        input("c"),
        input("known", 999),
      ],
      pendingErrors: { b: "some failure" },
      dealerships: [{ id: "known" }],
    });
    expect(rows.map((r) => [r.input.id, r.reason])).toEqual([
      ["a", "waiting"],
      ["b", "failed"],
      ["c", "waiting"],
    ]);
    expect(unlocatedSumInsured(rows)).toEqual({ totalEur: 300, withValue: 2 });
  });

  it("is empty for a stored portfolio without a queue", () => {
    expect(unlocatedRows({ dealerships: [] })).toEqual([]);
  });
});
