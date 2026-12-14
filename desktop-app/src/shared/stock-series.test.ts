import { describe, expect, it } from "vitest";
import type { ImageryCandidate } from "./imagery-sources";
import {
  capturePrecision,
  declaredVehicles,
  distinctScenes,
  exportableScene,
  exportedSeries,
  highestAgainst,
  rankByRatio,
  edgeMarginM,
  sceneBandAt,
  outlineFor,
  sceneComparability,
  sceneCountAt,
  sceneFamily,
  sceneKey,
  evidenceGrade,
  seriesFigures,
  stockByYear,
  stockTrend,
  surveyCopyOf,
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

describe("stockByYear and stockTrend", () => {
  it("groups the counted images by year and keeps empty years", () => {
    const scenes = [
      scene("a", "2024-06-01", [40, 38, 30]),
      scene("b", "2024-03-01", [52, 50, 44]),
      // Coarse: shown with its year, never its highest.
      scene("c", "2022-05-01", [90, 90, 90], { roofMask: null }),
      scene("d", "2021-05-01", [20, 20, 18]),
      scene("u", null, [70, 70, 70]),
      scene("q", "2019-05-01", [], { status: "queued", counts: undefined }),
    ];
    const years = stockByYear(scenes, null);
    expect(years.map((y) => y.year)).toEqual([2021, 2022, 2023, 2024]);
    expect(years[0].highest?.count).toBe(20);
    expect(years[1]).toMatchObject({ highest: null });
    expect(years[1].other.map((p) => p.key)).toEqual(["c"]);
    expect(years[2]).toMatchObject({
      comparable: [],
      other: [],
      highest: null,
    });
    expect(years[3].comparable.map((p) => p.key)).toEqual(["b", "a"]);
    expect(years[3].highest).toEqual({
      key: "b",
      capturedAt: "2024-03-01",
      count: 50,
    });
  });

  it("compares the first and the last year with a comparable image", () => {
    const up = stockTrend(
      stockByYear(
        [
          scene("a", "2016-05-01", [40, 40, 40]),
          scene("b", "2020-05-01", [90, 90, 90]),
          scene("c", "2025-05-01", [60, 60, 60]),
        ],
        null,
      ),
    );
    expect(up).toEqual({
      from: { year: 2016, count: 40 },
      to: { year: 2025, count: 60 },
      change: 0.5,
      direction: "up",
    });
    const steady = stockTrend(
      stockByYear(
        [
          scene("a", "2016-05-01", [100, 100, 100]),
          scene("b", "2025-05-01", [95, 95, 95]),
        ],
        null,
      ),
    );
    expect(steady?.direction).toBe("steady");
    expect(
      stockTrend(stockByYear([scene("a", "2016-05-01", [5, 5, 5])], null)),
    ).toBeNull();
  });
});

describe("evidence and peak", () => {
  const review = { reviewedAt: "2026-12-08T10:00:00Z" };

  it("grades the comparable images by number and time span", () => {
    expect(evidenceGrade(2, 9)).toBe("insufficient");
    expect(evidenceGrade(3, 1)).toBe("indicative");
    expect(evidenceGrade(8, 4.9)).toBe("indicative");
    expect(evidenceGrade(8, 5)).toBe("supported");
    const eight = Array.from({ length: 8 }, (_, i) =>
      scene(String(i), `${2016 + i}-05-01`, [10, 10, 10]),
    );
    const figures = seriesFigures(eight, null);
    expect(figures.spanYears).toBeCloseTo(7, 1);
    expect(figures.grade).toBe("supported");
  });

  it("confirms the highest count only with a second image within 20 %", () => {
    const single = seriesFigures(
      [
        scene("a", "2022-05-01", [50, 50, 50]),
        scene("b", "2021-05-01", [39, 39, 39]),
        scene("c", "2020-05-01", [30, 30, 30]),
      ],
      null,
    );
    expect(single.highest?.key).toBe("a");
    expect(single.peakConfirmed).toBe(false);
    const confirmed = seriesFigures(
      [
        scene("a", "2022-05-01", [50, 50, 50]),
        scene("b", "2021-05-01", [40, 40, 40]),
      ],
      null,
    );
    expect(confirmed.peakConfirmed).toBe(true);
    expect(seriesFigures([], null).peakConfirmed).toBeNull();
  });

  it("leaves an excluded image out and uses a count made by hand", () => {
    const scenes = [
      scene("a", "2022-05-01", [90, 90, 90], {
        review: { ...review, excluded: "obstructed" },
      }),
      scene("b", "2021-05-01", [20, 20, 20], {
        review: { ...review, correctedCount: 31 },
      }),
      scene("c", "2020-05-01", [30, 30, 30]),
      // A count by hand stays when the detector changed.
      scene("d", "2019-05-01", [5, 5, 5], {
        stale: true,
        review: { ...review, correctedCount: 28 },
      }),
    ];
    expect(sceneComparability(scenes[0])).toBe("display");
    expect(sceneCountAt(scenes[1], 0.4)).toBe(31);
    expect(sceneBandAt(scenes[1], null)).toBeNull();
    const figures = seriesFigures(scenes, null);
    expect(figures).toMatchObject({
      comparable: 3,
      excluded: 1,
      typical: 30,
      peakConfirmed: true,
    });
    expect(figures.highest).toMatchObject({ key: "b", count: 31 });
  });
});

describe("capturePrecision", () => {
  it("reads a survey's first of month or year as nominal", () => {
    const survey = (date: string): ImageryCandidate =>
      wayback(1, date, "Geobasis-DE / LVermGeoRP");
    expect(capturePrecision(survey("2018-07-01"))).toBe("month");
    expect(capturePrecision(survey("2019-01-01"))).toBe("year");
    expect(capturePrecision(survey("2016-08-16"))).toBe("day");
    // Satellite passes carry the day, even on the first.
    expect(capturePrecision(wayback(1, "2020-07-01", "Maxar"))).toBe("day");
    expect(capturePrecision(wayback(1, null, "Maxar"))).toBeNull();
  });
});

describe("state archive flights", () => {
  const flight = (capturedAt: string): ImageryCandidate => ({
    id: `dop-archive:NW:${capturedAt.slice(0, 4)}`,
    kind: "state-dop",
    label: "Historische DOP NRW",
    capturedAt,
    dateSource: "state-flight-index",
    resolutionM: 0.1,
    zoom: 20,
    attribution: "test",
    state: "NW",
    vintage: Number(capturedAt.slice(0, 4)),
    archive: true,
  });
  const survey = (date: string): ImageryCandidate =>
    wayback(1, date, "Geobasis NRW");

  it("reads an archive flight on the first of a month as nominal", () => {
    expect(capturePrecision(flight("2023-03-01"))).toBe("month");
    expect(capturePrecision(flight("2021-06-02"))).toBe("day");
    // The current orthophoto's date is the day.
    expect(
      capturePrecision({ ...flight("2023-03-01"), archive: undefined }),
    ).toBe("day");
  });

  it("is its own scene beside Esri's copy of the flight", () => {
    expect(sceneKey(flight("2019-06-17"))).toBe("2019-06-17|survey:NW");
    expect(sceneKey(survey("2019-06-17"))).toBe("2019-06-17|survey");
  });

  it("finds the flight an Esri survey image copies", () => {
    const archive = [flight("2019-06-17"), flight("2016-03-14")];
    expect(surveyCopyOf(survey("2019-01-01"), archive)?.capturedAt).toBe(
      "2019-06-17",
    );
    expect(surveyCopyOf(survey("2019-06-01"), archive)?.capturedAt).toBe(
      "2019-06-17",
    );
    expect(surveyCopyOf(survey("2016-03-14"), archive)?.capturedAt).toBe(
      "2016-03-14",
    );
    // A nominal month need not be the flight's (Esri "2023-03-01", the
    // state's 4 May 2023): the year's flight.
    expect(surveyCopyOf(survey("2019-03-01"), archive)?.capturedAt).toBe(
      "2019-06-17",
    );
    // Another day, another year, a satellite pass: no copy.
    expect(surveyCopyOf(survey("2019-06-18"), archive)).toBeUndefined();
    expect(surveyCopyOf(survey("2018-01-01"), archive)).toBeUndefined();
    expect(
      surveyCopyOf(wayback(1, "2019-01-01", "Maxar"), archive),
    ).toBeUndefined();
  });
});

describe("edgeMarginM", () => {
  const withAccuracy = (accuracyM: number | null): ImageryCandidate => {
    const image = wayback(1, "2020-05-01", "Maxar");
    return { ...image, esri: { ...image.esri!, accuracyM } };
  };

  it("uses the stated accuracy within 1–10 m, 3 m without one", () => {
    expect(edgeMarginM(withAccuracy(5))).toBe(5);
    expect(edgeMarginM(withAccuracy(0.4))).toBe(1);
    expect(edgeMarginM(withAccuracy(25))).toBe(10);
    // Esri's sentinel for an unknown accuracy.
    expect(edgeMarginM(withAccuracy(99999))).toBe(3);
    expect(edgeMarginM(withAccuracy(null))).toBe(3);
  });
});

describe("sceneBandAt", () => {
  const thresholds = [0.1, 0.2, 0.3, 0.4, 0.5];
  const base = scene("a", "2022-05-01", [20, 16, 12, 9, 6], { thresholds });

  it("spans threshold ±0.10 inside the shrunk and grown outline", () => {
    expect(
      sceneBandAt(
        { ...base, edgeLow: [18, 14, 10, 7, 5], edgeHigh: [23, 19, 14, 11, 8] },
        0.3,
      ),
    ).toEqual({ low: 7, high: 19 });
  });

  it("falls back to the threshold band without an outline", () => {
    expect(sceneBandAt(base, 0.3)).toEqual({ low: 9, high: 16 });
    expect(sceneBandAt({ ...base, counts: undefined }, 0.3)).toBeNull();
  });
});

describe("duplicates", () => {
  it("are shown only and stay out of the figures", () => {
    const original = scene("2017-05-27", "2017-05-27", [10, 8, 6]);
    const copy = scene("2017-03-25", "2017-03-25", [10, 8, 6], {
      duplicateOf: "2017-05-27",
    });
    expect(sceneComparability(copy)).toBe("display");
    expect(seriesFigures([original, copy], null).comparable).toBe(1);
  });
});

describe("export and ranking", () => {
  it("exports counts from the states' own orthophotos only", () => {
    const state: ImageryCandidate = {
      id: "dop-archive:NW:2010",
      kind: "state-dop",
      label: "Historische DOP NRW 2010",
      capturedAt: "2010-04-17",
      dateSource: "state-flight-index",
      resolutionM: 0.1,
      zoom: 20,
      attribution: "test",
      state: "NW",
      vintage: 2010,
      archive: true,
    };
    expect(exportableScene({ image: state })).toBe(true);
    // Esri's copy of a state flight stays in the app.
    const copy = wayback(2011, "2010-01-01", "Geobasis NRW");
    expect(exportableScene({ image: copy })).toBe(false);
  });

  it("sets the highest count against the basis or the declared value", () => {
    expect(declaredVehicles(1_000_000, 25_000)).toBe(40);
    expect(declaredVehicles(undefined, 25_000)).toBeNull();
    expect(declaredVehicles(0, 25_000)).toBeNull();
    expect(declaredVehicles(1_000_000, 0)).toBeNull();
    expect(highestAgainst(60, 40)).toBe(1.5);
    expect(highestAgainst(60, 0)).toBeNull();
    expect(highestAgainst(null, 40)).toBeNull();
  });

  it("ranks the largest excess first and sites without a ratio last", () => {
    const rows = [
      { name: "B", ratio: null },
      { name: "C", ratio: 1.2 },
      { name: "A", ratio: null },
      { name: "D", ratio: 1.8 },
    ];
    expect(rankByRatio(rows).map((r) => r.name)).toEqual(["D", "C", "A", "B"]);
  });
});

describe("exportedSeries", () => {
  const flight = (year: number, day: string): ImageryCandidate => ({
    id: `dop-archive:NW:${year}`,
    kind: "state-dop",
    label: `Historische DOP NRW ${year}`,
    capturedAt: `${year}-${day}`,
    dateSource: "state-flight-index",
    resolutionM: 0.1,
    zoom: 20,
    attribution: `© GeoBasis-DE / NRW (${year}), dl-de/zero-2-0`,
    state: "NW",
    vintage: year,
    archive: true,
  });

  it("carries the counted state flights and withholds Esri's counts", () => {
    const scenes = [
      scene("2024-06-01|maxar", "2024-06-01", [40, 30, 20]),
      scene("2019-06-17|survey:NW", "2019-06-17", [50, 44, 30], {
        image: flight(2019, "06-17"),
      }),
      scene("2010-04-17|survey:NW", "2010-04-17", [60, 47, 33], {
        image: flight(2010, "04-17"),
        review: { correctedCount: 52, reviewedAt: "2026-12-08T10:00:00Z" },
      }),
      scene("2007-04-27|survey:NW", null, [], {
        image: flight(2007, "04-27"),
        status: "failed",
      }),
    ];
    const out = exportedSeries(scenes)!;
    expect(out.rows.map((r) => [r.capturedAt, r.count, r.byHand])).toEqual([
      ["2019-06-17", 44, false],
      ["2010-04-17", 52, true],
    ]);
    expect(out.withheld).toBe(1);
    expect(out.figures.comparable).toBe(2);
    expect(out.figures.highest?.count).toBe(52);
    expect(out.attributions).toHaveLength(2);
  });

  it("is null without a counted state flight", () => {
    expect(exportedSeries([scene("a", "2024-06-01", [1, 1, 1])])).toBeNull();
  });
});
