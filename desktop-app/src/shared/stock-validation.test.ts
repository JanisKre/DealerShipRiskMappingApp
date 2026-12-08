import { describe, expect, it } from "vitest";
import type { ImageryCandidate } from "./imagery-sources";
import type { StockSeriesScene } from "./stock-series";
import {
  copyAgreement,
  copyPairs,
  validationBy,
  validationSamples,
  validationSource,
  validationStats,
  type ValidationSample,
} from "./stock-validation";

function esri(source: string, resolutionM: number): ImageryCandidate {
  return {
    id: "wayback:1:z20",
    kind: "esri-wayback",
    label: "Wayback",
    capturedAt: "2020-05-01",
    dateSource: "esri-wayback-metadata",
    resolutionM,
    zoom: 20,
    attribution: "test",
    esri: {
      provider: "esri",
      zoom: 20,
      available: true,
      capturedAt: "2020-05-01",
      source,
      collection: null,
      description: null,
      resolutionM,
      mosaicResolutionM: null,
      accuracyM: null,
      minZoom: null,
      maxZoom: null,
      release: null,
    },
    wayback: { release: 1, publishedAt: "2020-06-01" },
  };
}

const flight: ImageryCandidate = {
  id: "dop-archive:NW:2019",
  kind: "state-dop",
  label: "Historische DOP NRW 2019",
  capturedAt: "2019-06-17",
  dateSource: "state-flight-index",
  resolutionM: 0.1,
  zoom: 20,
  attribution: "test",
  state: "NW",
  vintage: 2019,
  archive: true,
};

function scene(
  key: string,
  image: ImageryCandidate,
  counts: number[],
  extra: Partial<StockSeriesScene> = {},
): StockSeriesScene {
  return {
    key,
    image,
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

const hand = (n: number): NonNullable<StockSeriesScene["review"]> => ({
  correctedCount: n,
  reviewedAt: "2026-12-08T10:00:00Z",
});

describe("validation samples", () => {
  it("names the source of an image", () => {
    expect(validationSource(flight)).toBe("state");
    expect(validationSource(esri("Geobasis NRW", 0.2))).toBe("esriSurvey");
    expect(validationSource(esri("Vantor", 0.3))).toBe("satellite");
  });

  it("takes hand-counted images with the detector's own count and class", () => {
    const samples = validationSamples("a", [
      scene("2019|survey:NW", flight, [12, 10, 8], { review: hand(11) }),
      // Esri's copy keeps its own class, not "shown only".
      scene("2019|survey", esri("Geobasis NRW", 0.2), [9, 8, 6], {
        review: hand(11),
        duplicateOf: "2019|survey:NW",
      }),
      scene("2020|maxar", esri("Vantor", 0.3), [7, 5, 4], { review: hand(9) }),
      // Not a sample: no hand count, excluded, stale.
      scene("2021|maxar", esri("Vantor", 0.3), [7, 5, 4]),
      scene("2022|maxar", esri("Vantor", 0.3), [7, 5, 4], {
        review: { ...hand(9), excluded: "obstructed" },
      }),
      scene("2023|maxar", esri("Vantor", 0.3), [7, 5, 4], {
        review: hand(9),
        stale: true,
      }),
    ]);
    expect(
      samples.map((s) => [s.source, s.comparability, s.detector, s.truth]),
    ).toEqual([
      ["state", "comparable", 10, 11],
      ["esriSurvey", "comparable", 8, 11],
      ["satellite", "coarse", 5, 9],
    ]);
    expect(samples[0].band).toEqual({ low: 8, high: 12 });
  });
});

describe("validation statistics", () => {
  const sample = (
    siteId: string,
    detector: number,
    truth: number,
  ): ValidationSample => ({
    siteId,
    key: `${siteId}|k`,
    comparability: "coarse",
    source: "satellite",
    detector,
    truth,
    band: { low: detector - 2, high: detector + 2 },
  });

  it("measures bias, error and the band, and waits for 12 sites", () => {
    const stats = validationStats([sample("a", 9, 10), sample("b", 30, 20)])!;
    expect(stats.bias).toBeCloseTo(9 / 30);
    expect(stats.meanAbsError).toBe(5.5);
    expect(stats.within).toBe(0.5);
    expect(stats.bandHolds).toBe(0.5);
    expect(stats.verdict).toBe("fewSites");
    expect(validationStats([])).toBeNull();
  });

  it("passes a class within 10 % bias and 80 % of images within 20 %", () => {
    const good = Array.from({ length: 12 }, (_, i) =>
      sample(`s${i}`, i % 2 === 0 ? 21 : 19, 20),
    );
    expect(validationStats(good)!.verdict).toBe("passes");
    const low = Array.from({ length: 12 }, (_, i) => sample(`s${i}`, 17, 20));
    // 15 % below: within 20 % everywhere, but biased.
    expect(validationStats(low)!.verdict).toBe("fails");
  });

  it("groups by a key in a fixed order", () => {
    const groups = validationBy(
      [sample("a", 9, 10), { ...sample("b", 5, 5), source: "state" }],
      ["state", "esriSurvey", "satellite"],
      (s) => s.source,
    );
    expect(groups.map((g) => [g.key, g.stats.images])).toEqual([
      ["state", 1],
      ["satellite", 1],
    ]);
  });
});

describe("copies of one flight", () => {
  it("pairs Esri's copy with the state flight, not other duplicates", () => {
    const pairs = copyPairs("a", [
      scene("2019|survey:NW", flight, [12, 10, 8]),
      scene("2019|survey", esri("Geobasis NRW", 0.2), [11, 9, 6], {
        duplicateOf: "2019|survey:NW",
      }),
      scene("2020|maxar", esri("Vantor", 0.3), [7, 5, 4]),
      scene("2018|maxar", esri("Vantor", 0.3), [7, 5, 4], {
        duplicateOf: "2020|maxar",
      }),
    ]);
    expect(pairs).toEqual([
      {
        siteId: "a",
        key: "2019|survey",
        copyOf: "2019|survey:NW",
        original: 10,
        copy: 9,
      },
    ]);
    expect(copyAgreement(pairs)).toEqual({
      pairs: 1,
      meanAbsDiff: 1,
      within: 1,
    });
    expect(copyAgreement([])).toBeNull();
  });
});
