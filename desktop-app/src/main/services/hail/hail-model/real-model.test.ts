import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hailFrequency } from "@shared/hail-engine/frequency";
import {
  assessCandidates,
  buildPortfolio,
  clusterTable,
  portfolioTail,
} from "@shared/hail-engine/portfolio";
import { prepareSite, type HailSiteInput } from "@shared/hail-engine/sites";
import { loadHailGrid, loadHailModel } from "./load";

/**
 * Parity with the Python engine on a full model (check E6) and timing (E7).
 * Model files and samples are not part of the repository, so this suite only
 * runs when both are given:
 *
 *   HAIL_MODEL_DIR=<model dir> HAIL_E6_SAMPLE=<sample.json> npx vitest run real-model
 */
const dir = process.env.HAIL_MODEL_DIR;
const samplePath = process.env.HAIL_E6_SAMPLE;

interface Raw {
  id: string;
  lat: number;
  lon: number;
  outdoor_vehicles: number | null;
  deductible: number | null;
  max_payout: number | null;
}
const toInput = (r: Raw): HailSiteInput => ({
  id: r.id,
  lat: r.lat,
  lon: r.lon,
  outdoorVehicles: r.outdoor_vehicles,
  deductibleEur: r.deductible,
  maxPayoutEur: r.max_payout,
});
const rel = (a: number, b: number): number =>
  Math.abs(a - b) / Math.max(1e-12, Math.abs(b));

describe.skipIf(!dir || !samplePath)(
  "hail engine on the real model (local only)",
  () => {
    it("E6: lookup, simulated λ and events match Python", async () => {
      const sample = JSON.parse(readFileSync(samplePath!, "utf8"));
      const book: HailSiteInput[] = sample.book.map(toInput);
      const grid = await loadHailGrid(dir!);
      const t0 = performance.now();
      const model = await loadHailModel(dir!);
      const tLoad = performance.now() - t0;
      let worstLookup = 0;
      sample.sites.forEach((e: Record<string, number>, k: number) => {
        const f = hailFrequency(grid, prepareSite(grid, book[k], "book"))!;
        worstLookup = Math.max(
          worstLookup,
          rel(f.lambdaS, e.lookup_S),
          rel(f.lambdaM, e.lookup_M),
          rel(f.lambdaL, e.lookup_L),
        );
      });
      const t1 = performance.now();
      const pf = buildPortfolio(model, book);
      const tBuild = performance.now() - t1;
      let worstSim = 0;
      sample.sites.forEach((e: Record<string, number>, k: number) => {
        worstSim = Math.max(
          worstSim,
          rel(pf.sim.lambdaS[k], e.lambda_S),
          rel(pf.sim.lambdaM[k], e.lambda_M),
          rel(pf.sim.lambdaL[k], e.lambda_L),
        );
        expect(pf.sim.nExposed[k]).toBe(e.n_exposed);
      });
      const ev = pf.sim.events;
      const got = Array.from(ev.storm, (s, k) => [
        s,
        ev.site[k],
        ev.cls[k],
        ev.eur[k],
      ]).sort(
        (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3],
      );
      let worstEur = 0;
      got.forEach((g, k) => {
        const e: number[] = sample.events[k] ?? [];
        // Samples of an older export have no losses.
        if (e.length > 3)
          worstEur = Math.max(
            worstEur,
            Math.abs(g[3] - e[3]) / Math.max(1, e[3]),
          );
      });
      console.info(
        `E6: model load ${(tLoad / 1000).toFixed(1)} s; 300-site build ${(tBuild / 1000).toFixed(1)} s ` +
          `(Python ${sample.python_seconds.toFixed(1)} s); worst relative difference lookup ${worstLookup.toExponential(1)}, ` +
          `simulated λ ${worstSim.toExponential(1)}; events ${got.length} vs ${sample.events.length}, worst loss ${worstEur.toExponential(1)}`,
      );
      expect(worstLookup).toBeLessThanOrEqual(1e-9);
      expect(worstSim).toBeLessThanOrEqual(1e-9);
      expect(worstEur).toBeLessThanOrEqual(1e-9);
      expect(got.map((g) => g.slice(0, 3))).toEqual(
        sample.events.map((e: number[]) => e.slice(0, 3)),
      );
      if (sample.portfolio_tail != null) {
        expect(rel(portfolioTail(pf), sample.portfolio_tail)).toBeLessThan(
          1e-9,
        );
        expect(
          rel(
            pf.sim.backgroundSeason.reduce((a, b) => a + b, 0),
            sample.bg_season_total,
          ),
        ).toBeLessThan(1e-9);
      }
    }, 600_000);

    it("E7: timing of one candidate against the book", async () => {
      const sample = JSON.parse(readFileSync(samplePath!, "utf8"));
      const book: HailSiteInput[] = sample.book.map(toInput);
      const model = await loadHailModel(dir!);
      const pf = buildPortfolio(model, book);
      const clusters = clusterTable(pf);
      const cand: HailSiteInput = {
        ...book[0],
        id: "candidate-e7",
        outdoorVehicles: 80,
      };
      const t0 = performance.now();
      assessCandidates(pf, [cand], clusters);
      console.info(
        `E7: one candidate ${((performance.now() - t0) / 1000).toFixed(2)} s (book of ${book.length})`,
      );
    }, 600_000);
  },
);
