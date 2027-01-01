import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  bundleOf,
  combineLines,
  report,
} from "../../../../scripts/e2e-coverage.mjs";

const base = resolve("/work/desktop-app");
const lcov = [
  `SF:${join("src", "main", "index.ts")}`,
  "DA:1,0",
  "DA:2,0",
  "DA:3,4",
  "end_of_record",
  `SF:${join(base, "src", "shared", "types.ts")}`,
  "DA:1,1",
  "end_of_record",
].join("\n");

describe("coverage of unit and end-to-end tests together", () => {
  it("adds the lines any part ran, and only lines the unit report counts", () => {
    const files = combineLines(
      lcov,
      // Line 3 is in both, line 9 is no line of code for the unit report.
      [{ "src/main/index.ts": [1, 3] }, { "src/main/index.ts": [1, 9] }],
      base,
    );
    expect(files).toEqual([
      { name: "src/main/index.ts", lines: 3, unit: 1, all: 2 },
      { name: "src/shared/types.ts", lines: 1, unit: 1, all: 1 },
    ]);
  });

  it("reports the whole, the areas and what is left", () => {
    const text = report(
      combineLines(lcov, [{ "src/main/index.ts": [1] }], base),
    );
    expect(text).toContain("| main | 33.33 % | 66.67 % | 1 |");
    expect(text).toContain("| **All** | 50.00 % | 75.00 % | 1 |");
    expect(text).toContain("| src/main/index.ts | 1 | 3 |");
    expect(text).not.toContain("src/shared/types.ts");
  });

  it("knows the scripts of the app from all others", () => {
    const out = join(base, "out");
    const main = join(out, "main", "index.cjs");
    expect(bundleOf(pathToFileURL(main).href, out)).toBe(main);
    expect(bundleOf("app://bundle/assets/index.js", out)).toBe(
      join(out, "renderer", "assets", "index.js"),
    );
    const foreign = pathToFileURL(join(base, "node_modules", "x.js")).href;
    expect(bundleOf(foreign, out)).toBeNull();
    expect(bundleOf("node:fs", out)).toBeNull();
  });
});
