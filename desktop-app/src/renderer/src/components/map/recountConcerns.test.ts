import { describe, expect, it } from "vitest";
import type { ImageryCandidate } from "@shared/imagery-sources";
import { recountConcerns } from "./recountConcerns";

function image(
  capturedAt: string | null,
  resolutionM: number | null,
): ImageryCandidate {
  return {
    id: `x:${capturedAt}`,
    kind: "esri-wayback",
    label: "",
    capturedAt,
    dateSource: capturedAt ? "esri-wayback-metadata" : "none",
    resolutionM,
    zoom: 19,
    attribution: "",
  };
}

describe("recountConcerns", () => {
  const counted = image("2023-05-29", 0.2);

  it("asks nothing for a newer, sharp image", () => {
    expect(recountConcerns(image("2025-03-04", 0.2), counted)).toEqual([]);
  });

  it("names an older capture and a coarse image (Frankfurt, 2016 at 0.31 m)", () => {
    expect(recountConcerns(image("2016-09-08", 0.31), counted)).toEqual([
      "older",
      "coarse",
    ]);
  });

  it("does not call a few months older an older image", () => {
    expect(recountConcerns(image("2023-02-01", 0.2), counted)).toEqual([]);
  });

  it("names an undated image", () => {
    expect(recountConcerns(image(null, 0.2), counted)).toEqual(["undated"]);
  });
});
