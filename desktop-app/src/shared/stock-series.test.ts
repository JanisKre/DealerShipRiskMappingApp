import { describe, expect, it } from "vitest";
import type { ImageryCandidate } from "./imagery-sources";
import {
  distinctScenes,
  outlineFor,
  sceneComparability,
  sceneCountAt,
  sceneFamily,
  sceneKey,
  seriesFigures,
  type StockSeriesScene,
} from "./stock-series";
import type { BoundaryPeriod, BoundaryResult } from "./types";

function wayback(
  release: number,
  capturedAt: string | null,
  source: string,
  extra: Partial<ImageryCandidate> = {},
): ImageryCandidate {
  return {
    id: `wayback:${release}:z20`,
    kind: "esri-wayback",
    label: `Wayback ${release}`,
    capturedAt,
    dateSource: capturedAt ? "esri-wayback-metadata" : "none",
    resolutionM: 0.15,
    zoom: 20,
    attribution: "Esri",
    esri: {
      provider: "esri",
      zoom: 20,
      available: true,
      capturedAt,
      source,
      collection: null,
      description: null,
      resolutionM: 0.15,
      mosaicResolutionM: null,
      accuracyM: null,
    } as ImageryCandidate["esri"],
    wayback: { release, publishedAt: "2024-01-01" },
    ...extra,
  };
}

function square(x: number): BoundaryResult["polygon"] {
  return {
    type: "Polygon",
    coordinates: [
      [
        [x, 0],
        [x + 1, 0],
        [x + 1, 1],
        [x, 1],
        [x, 0],
      ],
    ],
  };
}

function scene(
  key: string,
  capturedAt: string | null,
  counts: number[],
  extra: Partial<StockSeriesScene> = {},
): StockSeriesScene {
  return {
    key,
    image: wayback(1, capturedAt, "Vantor"),
    status: "done",
    tileCoverage: 1,
    captureZoom: 20,
    roofMask: "OSM",
    thresholds: [0.2, 0.3, 0.4],
    standard: 0.3,
    counts,
    ...extra,
  };
}

describe("scene identity", () => {
  it("files one satellite pass under one family whatever Esri calls it", () => {
    expect(sceneFamily(wayback(1, "2020-05-01", "Maxar"))).toBe("maxar");
    expect(sceneFamily(wayback(2, "2020-05-01", "Vantor"))).toBe("maxar");
    expect(sceneFamily(wayback(3, "2020-05-01", "DigitalGlobe"))).toBe("maxar");
    expect(sceneFamily(wayback(4, "2020-05-01", "© GeoBasis-DE/LGB"))).toBe(
      "survey",
    );
  });

  it("keys a dated image by date and family, an undated one by version", () => {
    expect(sceneKey(wayback(10, "2020-05-01", "Vantor"))).toBe(
      "2020-05-01|maxar",
    );
    expect(sceneKey(wayback(10, null, "Vantor"))).toBe("release:10:z20");
  });

  it("keeps the sharpest copy of a capture, in input order", () => {
    const coarse = wayback(1, "2020-05-01", "Vantor", { resolutionM: 0.3 });
    const sharp = wayback(2, "2020-05-01", "Maxar", { resolutionM: 0.15 });
    const other = wayback(3, "2019-04-01", "Vantor");
    expect(distinctScenes([coarse, other, sharp])).toEqual([other, sharp]);
  });
});

describe("sceneComparability", () => {
  it("needs a counted, dated, sharp, masked and complete capture", () => {
    expect(sceneComparability(scene("a", "2020-05-01", [1, 1, 1]))).toBe(
      "comparable",
    );
    expect(
      sceneComparability(scene("a", "2020-05-01", [], { status: "queued" })),
    ).toBeNull();
  });

  it("marks coarse images, missing masks and lower zooms as coarse", () => {
    const base = scene("a", "2020-05-01", [1, 1, 1]);
    expect(
      sceneComparability({
        ...base,
        image: { ...base.image, resolutionM: 0.3 },
      }),
    ).toBe("coarse");
    expect(sceneComparability({ ...base, roofMask: null })).toBe("coarse");
    expect(sceneComparability({ ...base, captureZoom: 19 })).toBe("coarse");
  });

  it("shows undated, very coarse or partial images only", () => {
    const base = scene("a", "2020-05-01", [1, 1, 1]);
    expect(
      sceneComparability({
        ...base,
        image: { ...base.image, capturedAt: null },
      }),
    ).toBe("display");
    expect(
      sceneComparability({
        ...base,
        image: { ...base.image, resolutionM: 0.5 },
      }),
    ).toBe("display");
    expect(sceneComparability({ ...base, tileCoverage: 0.9 })).toBe("display");
  });
});

describe("sceneCountAt", () => {
  it("reads the nearest swept threshold, the standard by default", () => {
    const s = scene("a", "2020-05-01", [9, 6, 3]);
    expect(sceneCountAt(s, null)).toBe(6);
    expect(sceneCountAt(s, 0.21)).toBe(9);
    expect(sceneCountAt(s, 0.8)).toBe(3);
    expect(sceneCountAt({ ...s, counts: undefined }, 0.3)).toBeNull();
  });
});

describe("outlineFor", () => {
  const current = square(0);
  const periods: BoundaryPeriod[] = [
    {
      until: "2020-01-01",
      polygon: square(10),
      areaSqm: 1,
      createdAt: "2026-12-01",
    },
    {
      until: "2015-01-01",
      polygon: square(20),
      areaSqm: 1,
      createdAt: "2026-12-01",
    },
  ];

  it("uses the earliest period that ends after the capture", () => {
    expect(outlineFor("2014-06-01", current, periods)).toEqual({
      polygon: square(20),
      outline: { kind: "period", until: "2015-01-01" },
    });
    expect(outlineFor("2018-06-01", current, periods).outline).toEqual({
      kind: "period",
      until: "2020-01-01",
    });
  });

  it("uses today's outline from the end date on and for undated images", () => {
    expect(outlineFor("2020-01-01", current, periods)).toEqual({
      polygon: current,
      outline: { kind: "current" },
    });
    expect(outlineFor(null, current, periods).polygon).toBe(current);
    expect(outlineFor("2018-01-01", null, []).outline).toEqual({
      kind: "none",
    });
  });
});

describe("seriesFigures", () => {
  it("takes typical, highest and lowest from comparable images only", () => {
    const scenes = [
      scene("2022", "2022-05-01", [12, 10, 8]),
      scene("2021", "2021-05-01", [30, 25, 20]),
      scene("2020", "2020-05-01", [8, 6, 4]),
      // A coarse image with a high count must not set the highest.
      scene("2019", "2019-05-01", [50, 40, 30], { roofMask: null }),
      // A stale count must not either.
      scene("2018", "2018-05-01", [60, 60, 60], { stale: true }),
      scene("q", "2017-05-01", [], { status: "queued", counts: undefined }),
      scene("f", "2016-05-01", [], { status: "failed", counts: undefined }),
    ];
    const figures = seriesFigures(scenes, null);
    expect(figures).toMatchObject({
      images: 7,
      counted: 5,
      comparable: 3,
      failed: 1,
      queued: 1,
      typical: 10,
    });
    expect(figures.highest).toEqual({
      key: "2021",
      capturedAt: "2021-05-01",
      count: 25,
    });
    expect(figures.lowest?.key).toBe("2020");
  });

  it("follows the threshold and has no figures without comparable images", () => {
    const scenes = [
      scene("a", "2022-05-01", [12, 10, 8]),
      scene("b", "2021-05-01", [30, 25, 20]),
    ];
    expect(seriesFigures(scenes, 0.4).typical).toBe(14);
    const none = seriesFigures(
      [scene("a", "2022-05-01", [1, 1, 1], { roofMask: null })],
      null,
    );
    expect(none).toMatchObject({ typical: null, highest: null, lowest: null });
  });
});
