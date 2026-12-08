import { describe, expect, it } from "vitest";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { StockSeriesScene } from "@shared/stock-series";
import { sceneOfImage, stepImages } from "./seriesSteps";

function image(
  release: number,
  capturedAt: string | null,
  zoom = 20,
): ImageryCandidate {
  return {
    id: `wayback:${release}:z${zoom}`,
    kind: "esri-wayback",
    label: "",
    capturedAt,
    dateSource: capturedAt ? "esri-wayback-metadata" : "none",
    resolutionM: 0.15,
    zoom,
    attribution: "",
    wayback: { release, publishedAt: "2024-01-01" },
  };
}

function scene(img: ImageryCandidate, key: string): StockSeriesScene {
  return { key, image: img, status: "done" };
}

describe("sceneOfImage", () => {
  const scenes = [
    scene(image(30, "2023-05-04"), "2023-05-04|unknown"),
    scene(image(20, null), "release:20:z20"),
  ];

  it("finds an image's scene by capture, whatever version shows it", () => {
    expect(sceneOfImage(scenes, image(31, "2023-05-04", 19))?.key).toBe(
      "2023-05-04|unknown",
    );
  });

  it("falls back to the Wayback version for an image dated otherwise", () => {
    expect(sceneOfImage(scenes, image(20, "2019-01-01"))?.key).toBe(
      "release:20:z20",
    );
    expect(sceneOfImage(scenes, image(99, "2010-01-01"))).toBeUndefined();
  });
});

describe("stepImages", () => {
  it("walks the site's series where it exists, else the archive list", () => {
    const own = image(30, "2023-05-04");
    const archive = [image(40, "2024-01-01"), image(30, "2023-05-04")];
    expect(stepImages([scene(own, "a")], archive)).toEqual([own]);
    expect(stepImages([], archive)).toEqual(archive);
  });

  it("includes the state archive flights of the series", () => {
    const own = image(30, "2023-05-04");
    const flight: ImageryCandidate = {
      id: "dop-archive:NW:2019",
      kind: "state-dop",
      label: "Historische DOP NRW 2019",
      capturedAt: "2019-06-17",
      dateSource: "state-flight-index",
      resolutionM: 0.1,
      zoom: 20,
      attribution: "",
      state: "NW",
      vintage: 2019,
      archive: true,
    };
    const current: ImageryCandidate = {
      ...flight,
      id: "dop:NW",
      archive: undefined,
    };
    expect(
      stepImages(
        [scene(own, "a"), scene(flight, "b"), scene(current, "c")],
        [],
      ),
    ).toEqual([own, flight]);
  });
});
