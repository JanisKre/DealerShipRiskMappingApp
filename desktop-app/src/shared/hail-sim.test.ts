import { describe, expect, it } from "vitest";
import {
  classDamageFromParameters,
  computeHailEventImpact,
} from "./hail-events";
import {
  compassOf,
  findWorstTrack,
  GERMANY_BBOX,
  generateOutbreak,
  generateStorm,
  groundKm,
  headingOf,
  move,
  pickTargets,
  rng,
  simulateRecipe,
  stormAlongPath,
  straightTrack,
  trackLengthKm,
  type SimRecipe,
  type SimSettings,
} from "./hail-sim";

const T0 = Date.UTC(2026, 6, 4, 13);
const damage = classDamageFromParameters({
  scenarioDamageLow: 0.05,
  scenarioDamageMedium: 0.15,
  scenarioDamageHigh: 0.3,
});

describe("hail storm generator", () => {
  it("is deterministic for a seed", () => {
    const a = generateOutbreak({
      seed: 42,
      storms: 4,
      strength: "severe",
      headingDeg: 55,
      t0: T0,
    });
    const b = generateOutbreak({
      seed: 42,
      storms: 4,
      strength: "severe",
      headingDeg: 55,
      t0: T0,
    });
    const c = generateOutbreak({
      seed: 43,
      storms: 4,
      strength: "severe",
      headingDeg: 55,
      t0: T0,
    });
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("moves a storm along its heading at its speed, peaking mid-life", () => {
    const cells = generateStorm(
      {
        start: [9, 48.5],
        headingDeg: 60,
        speedKmh: 48,
        durationMin: 60,
        strength: "severe",
        t0: T0,
        track: 0,
      },
      rng(1),
    );
    expect(cells).toHaveLength(13);
    expect(cells[1].t - cells[0].t).toBe(5 * 60 * 1000);
    // 48 km/h ± 10 % for an hour: about 48 km, heading roughly north-east.
    const km = groundKm(cells[0].p, cells.at(-1)!.p);
    expect(km).toBeGreaterThan(38);
    expect(km).toBeLessThan(58);
    expect(headingOf(cells[0].p, cells.at(-1)!.p)).toBeGreaterThan(35);
    expect(headingOf(cells[0].p, cells.at(-1)!.p)).toBeLessThan(85);
    expect(cells[0].c).toBe("mixed");
    expect(cells[6].c).toBe("large");
    // Moderate storms never reach large hail.
    const moderate = generateStorm(
      {
        start: [9, 48.5],
        headingDeg: 60,
        speedKmh: 48,
        durationMin: 60,
        strength: "moderate",
        t0: T0,
        track: 0,
      },
      rng(1),
    );
    expect(moderate.some((c) => c.c === "large")).toBe(false);
  });

  it("starts random storms inside Germany and aimed storms over their target", () => {
    const random = generateOutbreak({
      seed: 7,
      storms: 12,
      strength: "severe",
      headingDeg: 55,
      t0: T0,
    });
    for (let track = 0; track < 12; track++) {
      const first = random.find((c) => c.track === track)!;
      expect(first.p[0]).toBeGreaterThanOrEqual(GERMANY_BBOX[0]);
      expect(first.p[0]).toBeLessThanOrEqual(GERMANY_BBOX[2]);
      expect(first.p[1]).toBeGreaterThanOrEqual(GERMANY_BBOX[1]);
      expect(first.p[1]).toBeLessThanOrEqual(GERMANY_BBOX[3]);
    }
    // Aimed at three dealerships: every one is reached.
    const targets: Array<[number, number]> = [
      [9.2, 48.5],
      [11.6, 48.1],
      [13.4, 52.5],
    ];
    for (const seed of [1, 2, 3, 4, 5]) {
      const cells = generateOutbreak({
        seed,
        storms: 3,
        strength: "severe",
        headingDeg: 85,
        t0: T0,
        targets,
      });
      const impact = computeHailEventImpact(
        cells,
        targets.map(([lon, lat], i) => ({
          id: String(i),
          lat,
          lon,
          exposureEur: 1,
        })),
        damage,
        0,
      );
      expect(impact.hits.map((h) => h.id).sort()).toEqual(["0", "1", "2"]);
    }
  });

  it("follows a drawn path from end to end", () => {
    const path: Array<[number, number]> = [
      [9, 48.5],
      [9.5, 48.6],
      move(9.5, 48.6, 90, 30),
    ];
    const cells = stormAlongPath(path, 60, "extreme", T0, 3);
    expect(groundKm(cells[0].p, path[0])).toBeLessThan(0.01);
    expect(groundKm(cells.at(-1)!.p, path[2])).toBeLessThan(0.01);
    // The whole path hails.
    expect(cells.every((c) => c.c !== "mixed")).toBe(true);
    expect(stormAlongPath([[9, 48]], 60, "severe", T0, 1)).toEqual([]);
  });
});

const SETTINGS: SimSettings = {
  strength: "severe",
  headingDeg: 55,
  speedKmh: 50,
  durationMin: 120,
  storms: 3,
};

describe("storm recipes", () => {
  const pool: Array<[number, number]> = [
    [9.2, 48.5],
    [11.6, 48.1],
    [13.4, 52.5],
    [8.7, 50.1],
  ];

  it("names a heading by its compass point", () => {
    expect(compassOf(0)).toBe("n");
    expect(compassOf(55)).toBe("ne");
    expect(compassOf(338)).toBe("n");
    expect(compassOf(270)).toBe("w");
    expect(compassOf(-45)).toBe("nw");
  });

  it("makes the same storm again for the same recipe and settings", () => {
    const recipes: SimRecipe[] = [
      { kind: "outbreak", seed: 4, t0: T0 },
      { kind: "outbreak", seed: 4, t0: T0, pool },
      { kind: "point", seed: 4, t0: T0, start: [9, 48.5] },
      { kind: "through", seed: 4, t0: T0, center: [9, 48.5] },
      {
        kind: "track",
        seed: 4,
        t0: T0,
        path: [
          [9, 48.5],
          [9.6, 48.7],
        ],
      },
    ];
    for (const recipe of recipes) {
      const cells = simulateRecipe(recipe, SETTINGS);
      expect(cells.length).toBeGreaterThan(1);
      expect(simulateRecipe(recipe, SETTINGS)).toEqual(cells);
    }
  });

  it("aims a storm day at the same locations whatever the strength", () => {
    expect(pickTargets(pool, 3, 9)).toEqual(pickTargets(pool, 3, 9));
    expect(pickTargets(pool, 9, 9)).toHaveLength(pool.length);
    const recipe: SimRecipe = { kind: "outbreak", seed: 9, t0: T0, pool };
    const severe = simulateRecipe(recipe, SETTINGS);
    const moderate = simulateRecipe(recipe, {
      ...SETTINGS,
      strength: "moderate",
    });
    // Same tracks at the same times; only the cells are narrower and weaker.
    expect(moderate.map((c) => [c.t, c.track, c.p])).toEqual(
      severe.map((c) => [c.t, c.track, c.p]),
    );
    expect(moderate.some((c) => c.c === "large")).toBe(false);
    expect(severe.some((c) => c.c === "large")).toBe(true);
  });

  it("turns, speeds up and prolongs a storm from a start point", () => {
    const recipe: SimRecipe = {
      kind: "point",
      seed: 2,
      t0: T0,
      start: [10, 50],
    };
    const east = simulateRecipe(recipe, { ...SETTINGS, headingDeg: 90 });
    const south = simulateRecipe(recipe, { ...SETTINGS, headingDeg: 180 });
    expect(east[0].p).toEqual(south[0].p);
    expect(east.at(-1)!.p[0]).toBeGreaterThan(10.5);
    expect(south.at(-1)!.p[1]).toBeLessThan(49.5);
    // 120 min in 5-minute steps; half the time is half the steps.
    expect(east).toHaveLength(25);
    expect(
      simulateRecipe(recipe, { ...SETTINGS, durationMin: 60 }),
    ).toHaveLength(13);
    const fast = simulateRecipe(recipe, { ...SETTINGS, speedKmh: 80 });
    expect(groundKm(fast[0].p, fast.at(-1)!.p)).toBeGreaterThan(
      groundKm(east[0].p, east.at(-1)!.p) * 1.3,
    );
  });

  it("centres a straight track on its point", () => {
    expect(trackLengthKm(50, 120)).toBe(100);
    const [from, to] = straightTrack([10, 50], 90, 100);
    expect(groundKm(from, to)).toBeCloseTo(100, 0);
    expect(groundKm(from, [10, 50])).toBeCloseTo(50, 0);
    const cells = simulateRecipe(
      { kind: "through", seed: 1, t0: T0, center: [10, 50] },
      { ...SETTINGS, headingDeg: 90 },
    );
    // The cell in the middle of the storm's life lies over the point.
    const mid = cells[Math.floor(cells.length / 2)];
    expect(groundKm(mid.p, [10, 50])).toBeLessThan(3);
  });
});

describe("least favourable track", () => {
  const site = (
    id: string,
    lat: number,
    lon: number,
    exposureEur: number,
  ): { id: string; lat: number; lon: number; exposureEur: number } => ({
    id,
    lat,
    lon,
    exposureEur,
  });
  // Three locations in a west–east row 25 km apart, a larger one 60 km
  // north of the row, and a small one far away.
  const row = [
    site("a", 51.0, 12.8, 2_000_000),
    site("b", 51.0, 13.15, 2_000_000),
    site("c", 51.0, 13.5, 2_000_000),
  ];
  const sites = [
    ...row,
    site("big", 51.55, 13.15, 3_000_000),
    site("far", 48.2, 9.0, 500_000),
  ];
  const options = { seed: 5, t0: T0, radiusKm: 1 };

  it("finds the track along the row instead of the largest single location", () => {
    const worst = findWorstTrack(sites, damage, SETTINGS, options)!;
    // Along the row: east or west, the same track either way.
    expect(Math.abs((worst.headingDeg % 180) - 90)).toBeLessThan(5);
    expect(worst.hits).toBe(3);
    expect(worst.lossEur).toBe(3 * 2_000_000 * 0.3);
    expect(worst.searched).toBeGreaterThan(5 * 12);

    // The storm shown for the result has the loss the search reports.
    const cells = simulateRecipe(
      { kind: "through", center: worst.center, ...options },
      { ...SETTINGS, headingDeg: worst.headingDeg },
    );
    const impact = computeHailEventImpact(cells, sites, damage, 1);
    expect(impact.totalLossEur).toBe(worst.lossEur);
    expect(impact.hits.map((h) => h.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("is deterministic and follows the settings", () => {
    expect(findWorstTrack(sites, damage, SETTINGS, options)).toEqual(
      findWorstTrack(sites, damage, SETTINGS, options),
    );
    // A short-lived storm (25 km of track) covers two of the row at most,
    // so the single large location's neighbourhood can win or tie; the
    // loss can only be smaller than with the long track.
    const short = findWorstTrack(
      sites,
      damage,
      { ...SETTINGS, durationMin: 30 },
      options,
    )!;
    expect(short.lossEur).toBeLessThan(3 * 2_000_000 * 0.3);
    expect(short.lossEur).toBeGreaterThanOrEqual(3_000_000 * 0.3);
    // Moderate storms carry hail, not large hail: the medium damage rate.
    const moderate = findWorstTrack(
      sites,
      damage,
      { ...SETTINGS, strength: "moderate" },
      options,
    )!;
    expect(moderate.lossEur).toBe(3 * 2_000_000 * 0.15);
  });

  it("has no answer without a location, and one for a single location", () => {
    expect(findWorstTrack([], damage, SETTINGS, options)).toBeNull();
    const one = findWorstTrack([row[0]], damage, SETTINGS, options)!;
    expect(one.hits).toBe(1);
    expect(one.searched).toBe(12);
  });
});
