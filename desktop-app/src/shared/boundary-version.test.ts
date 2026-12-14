import { describe, expect, it } from "vitest";
import { boundaryOutdated, CASCADE_VERSION } from "./boundary-version";

const cascade = (
  resultVersion?: number,
): {
  source: string;
  quality: { usedEngine: string; resultVersion?: number };
} => ({
  source: "alkis",
  quality: { usedEngine: "cascade", resultVersion },
});

describe("boundaryOutdated", () => {
  it("marks a cascade result of an older version", () => {
    expect(boundaryOutdated(cascade(CASCADE_VERSION - 1))).toBe(true);
  });

  it("keeps a result of the current version", () => {
    expect(boundaryOutdated(cascade(CASCADE_VERSION))).toBe(false);
  });

  it("keeps a result without a version or from another engine", () => {
    expect(boundaryOutdated(cascade(undefined))).toBe(false);
    expect(
      boundaryOutdated({ source: "osm", quality: { resultVersion: 1 } }),
    ).toBe(false);
    expect(boundaryOutdated(null)).toBe(false);
  });

  it("never marks a drawn or confirmed boundary", () => {
    expect(boundaryOutdated({ ...cascade(1), source: "manual" })).toBe(false);
    expect(
      boundaryOutdated({
        ...cascade(1),
        confirmedAt: "2026-12-14T10:00:00.000Z",
      }),
    ).toBe(false);
  });
});
