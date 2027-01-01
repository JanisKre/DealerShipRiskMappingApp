import { describe, expect, it } from "vitest";
import { loadFixture } from "./__fixtures__/load-fixture";
import {
  eventLossEur,
  expectedHitLossEur,
  limitedSeverity,
  outsideHitScatter,
  stormHitScatter,
  stormOfOutsideHit,
} from "./loss";
import { HailModelManifestSchema, shareHailModel } from "./model";
import { prepareSite } from "./sites";
import { simulateSites } from "./simulate";

const { model, book, expected } = loadFixture();
const m = model.manifest;
const scatter = m.loss_scatter!;
const SITE = { id: "a", lat: 48.4, lon: 9.6, outdoorVehicles: 80 };

/** The manifest as format 2: no scatter, nothing assigned to storms. */
function formatTwo(): typeof m {
  const { loss_scatter: _scatter, outside_storms: _outside, ...rest } = m;
  return HailModelManifestSchema.parse({ ...rest, formatVersion: 2 });
}

describe("scatter of the loss of a hit", () => {
  it("draws the ratios with their weights, so the mean loss stays", () => {
    const n = 40_000;
    const count = new Map<number, number>();
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const w = stormHitScatter(m, k, 7);
      count.set(w, (count.get(w) ?? 0) + 1);
      sum += w;
    }
    scatter.ratio.forEach((r, k) => {
      const p = scatter.weight[k];
      const share = (count.get(r) ?? 0) / n;
      // Five standard errors of a share of n draws.
      expect(Math.abs(share - p)).toBeLessThan(
        5 * Math.sqrt((p * (1 - p)) / n),
      );
    });
    const variance = scatter.ratio.reduce(
      (v, r, k) => v + scatter.weight[k] * (r - 1) ** 2,
      0,
    );
    expect(Math.abs(sum / n - 1)).toBeLessThan(5 * Math.sqrt(variance / n));
  });

  it("is independent for hits inside and outside the footprints", () => {
    let same = 0;
    for (let k = 0; k < 2_000; k++)
      if (stormHitScatter(m, k, 7) === outsideHitScatter(m, k, 7)) same++;
    const chance = scatter.weight.reduce((s, p) => s + p * p, 0);
    expect(Math.abs(same / 2_000 - chance)).toBeLessThan(0.06);
  });

  it("scales the loss before deductible and maximum payout", () => {
    const site = prepareSite(
      model,
      { ...SITE, deductibleEur: 1_000, maxPayoutEur: 50_000 },
      "book",
    );
    const gross = 80 * m.severity_eur_per_car_and_event.S;
    expect(eventLossEur(model, site, 1, 0.5)).toBeCloseTo(
      0.5 * gross - 1_000,
      6,
    );
    expect(eventLossEur(model, site, 1, 0)).toBe(0);
    expect(eventLossEur(model, site, 1, 8.8)).toBe(50_000);
  });

  it("is 1 in a model without it", () => {
    expect(stormHitScatter(formatTwo(), 5, 7)).toBe(1);
    expect(outsideHitScatter(formatTwo(), 5, 7)).toBe(1);
  });
});

describe("hits outside the footprints that belong to a storm", () => {
  it("go to storms of their own season, with the model's share", () => {
    let attached = 0;
    const n = 20_000;
    for (let k = 0; k < n; k++) {
      const season = k % m.counts.seasons;
      const storm = stormOfOutsideHit(model, season, k, 3);
      if (storm < 0) continue;
      attached++;
      expect(model.stormSeason[storm]).toBe(season);
    }
    const share = m.outside_storms!.share;
    expect(Math.abs(attached / n - share)).toBeLessThan(
      5 * Math.sqrt((share * (1 - share)) / n),
    );
  });

  it("choose a storm in proportion to its weight", () => {
    const picker = model.stormPicker!;
    const season = 0;
    const [a, b] = [picker.start[season], picker.start[season + 1]];
    const size = picker.cumulative[b] - picker.cumulative[a];
    const hits = new Map<number, number>();
    let total = 0;
    for (let k = 0; k < 60_000; k++) {
      const storm = stormOfOutsideHit(model, season, k, 3);
      if (storm < 0) continue;
      total++;
      hits.set(storm, (hits.get(storm) ?? 0) + 1);
    }
    for (let q = a; q < b; q++) {
      const p = (picker.cumulative[q + 1] - picker.cumulative[q]) / size;
      const share = (hits.get(picker.order[q]) ?? 0) / total;
      expect(Math.abs(share - p)).toBeLessThan(
        5 * Math.sqrt((p * (1 - p)) / total),
      );
    }
  });

  it("belong to none in a model without the setting", () => {
    const { stormPicker: _picker, ...plain } = model;
    expect(
      stormOfOutsideHit({ ...plain, manifest: formatTwo() }, 0, 1, 3),
    ).toBe(-1);
  });

  it("are drawn alike by the simulation threads", () => {
    const sites = book.map((s) => prepareSite(model, s, "book"));
    expect(simulateSites(shareHailModel(model), sites).events).toEqual(
      simulateSites(model, sites).events,
    );
  });
});

describe("mean loss per vehicle and hit for the EAL", () => {
  it("equals the Python reference for the contract terms", () => {
    expect(expected.severity.length).toBeGreaterThan(4);
    for (const e of expected.severity) {
      const s = limitedSeverity(m, e.vehicles, {
        deductibleEur: e.deductible ?? undefined,
        maxPayoutEur: e.max_payout ?? undefined,
      })!;
      expect(s.limitEur).toBe(e.limit);
      (["S", "M", "L"] as const).forEach((c, k) => {
        expect(s.gross[c]).toBeCloseTo(e.gross[k], 8);
        expect(s.net[c]).toBeCloseTo(e.net[k], 8);
      });
    }
  });

  it("is the mean of the simulated losses", () => {
    const site = prepareSite(
      model,
      { ...SITE, deductibleEur: 1_000, maxPayoutEur: 100_000 },
      "book",
    );
    const n = 40_000;
    let sum = 0;
    for (let k = 0; k < n; k++)
      sum += eventLossEur(model, site, 3, stormHitScatter(m, k, 11));
    const net = limitedSeverity(m, 80, {
      deductibleEur: 1_000,
      maxPayoutEur: 100_000,
    })!.net.L;
    expect(sum / n / (80 * net)).toBeGreaterThan(0.97);
    expect(sum / n / (80 * net)).toBeLessThan(1.03);
  });

  it("does not exceed the maximum payout and keeps the mean without one", () => {
    const wide = limitedSeverity(m, 80, { maxPayoutEur: 1e12 })!;
    expect(wide.gross.L).toBeCloseTo(m.severity_eur_per_car_and_event.L, 6);
    expect(80 * limitedSeverity(m, 80, { maxPayoutEur: 10 })!.gross.L).toBe(
      expectedHitLossEur(
        80 * m.severity_eur_per_car_and_event.L,
        scatter,
        0,
        10,
      ),
    );
    // A payout of 0 is an empty field, not a contract that pays nothing.
    expect(limitedSeverity(m, 80, { maxPayoutEur: 0 })!.limitEur).toBe(
      m.defaults.max_payout_eur,
    );
  });

  it("needs no limit in a model without scatter", () => {
    expect(limitedSeverity(formatTwo(), 80, { maxPayoutEur: 10 })).toBeNull();
  });
});

describe("a missing maximum payout of an insured site", () => {
  it("is the model's usual one with scatter, none without", () => {
    expect(prepareSite(model, SITE, "book").maxPayoutEur).toBe(
      m.defaults.max_payout_eur,
    );
    expect(
      prepareSite({ ...model, manifest: formatTwo() }, SITE, "book")
        .maxPayoutEur,
    ).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("the manifest of format 3", () => {
  const { loss_scatter: _scatter, ...withoutScatter } = m;
  const { scatter: _seed, ...withoutScatterSeed } = m.seeds;
  const { outside_storm: _storm, ...withoutStormSeed } = m.seeds;
  const { "storm_weight.f32": _file, ...withoutWeights } = m.files;
  it.each([
    ["scatter in format 2", { ...m, formatVersion: 2 }],
    ["format 3 without scatter", withoutScatter],
    ["no seed for the scatter", { ...m, seeds: withoutScatterSeed }],
    ["no seed for the storms", { ...m, seeds: withoutStormSeed }],
    ["no storm weights", { ...m, files: withoutWeights }],
    [
      "unequal lengths",
      { ...m, loss_scatter: { ...scatter, weight: scatter.weight.slice(1) } },
    ],
    [
      "a mean other than 1",
      {
        ...m,
        loss_scatter: { ...scatter, ratio: scatter.ratio.map((r) => 2 * r) },
      },
    ],
    [
      "ratios out of order",
      {
        ...m,
        loss_scatter: {
          ratio: [...scatter.ratio].reverse(),
          weight: [...scatter.weight].reverse(),
        },
      },
    ],
  ])("is refused with %s", (_name, manifest) => {
    expect(HailModelManifestSchema.safeParse(m).success).toBe(true);
    expect(HailModelManifestSchema.safeParse(manifest).success).toBe(false);
  });
});
