import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hailFrequency } from "@shared/hail-engine/frequency";
import {
  assessCandidates,
  buildPortfolio,
  clusterTable,
} from "@shared/hail-engine/portfolio";
import { prepareSite, type HailSiteInput } from "@shared/hail-engine/sites";
import { loadHailGrid, loadHailModel } from "./load";

/**
 * Parity with the Python engine on the real model (check E6) and timing
 * (E7). The model and the sample are calibrated on insurer data and never
 * part of the repository, so this suite only runs when both are given:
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
      ]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      console.info(
        `E6: model load ${(tLoad / 1000).toFixed(1)} s; 300-site build ${(tBuild / 1000).toFixed(1)} s ` +
          `(Python ${sample.python_seconds.toFixed(1)} s); worst relative difference lookup ${worstLookup.toExponential(1)}, ` +
          `simulated λ ${worstSim.toExponential(1)}; events ${got.length} vs ${sample.events.length}`,
      );
      expect(worstLookup).toBeLessThanOrEqual(1e-9);
      expect(worstSim).toBeLessThanOrEqual(1e-9);
      expect(got).toEqual(sample.events);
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
