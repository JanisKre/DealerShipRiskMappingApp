import {
  eventLossEur,
  outsideHitScatter,
  stormHitScatter,
  stormOfOutsideHit,
} from "./loss";
import { BIN_TO_CLASS, type HailModel } from "./model";
import { normal, poissonInverse, uniform } from "./rng";
import type { PreparedSite } from "./sites";

/**
 * Storm-by-storm hail events of a set of sites over the whole storm
 * catalogue (the engine's simulation; identical draws to the Python
 * reference). In a storm a site's lot is damaged with probability
 * 1 − exp(−rate_class × S_season × Z_storm × U_local × lot factor); a hit
 * costs N × S_class × W − deductible, capped at the maximum payout (W: the
 * scatter of the loss, loss.ts). Events outside every storm footprint
 * ("background", class S) are drawn per season and site; a model may assign
 * a share of them to the storms of the season. Methodology: docs/risk-model.md, "Hail engine".
 */
export interface SimulationResult {
  /** Expected events per year by class (simulated; background in S). */
  lambdaS: Float64Array;
  lambdaM: Float64Array;
  lambdaL: Float64Array;
  /** Share of seasons with at least one event (storm or background). */
  pAnyEventPerYear: Float64Array;
  /** Storms putting the site in the damaging zone (bin ≥ exposed_min_bin). */
  nExposed: Float64Array;
  /** Realised events: storm, site position, class (1 S, 2 M, 3 L), EUR. */
  events: {
    storm: Int32Array;
    site: Int32Array;
    cls: Uint8Array;
    eur: Float64Array;
  };
  /** Background loss per season, summed over the sites. */
  backgroundSeason: Float64Array;
  /** Per site, the storms in which it was exposed (ascending). */
  exposedStorms: Int32Array[];
  /** Co-exposure counts of site pairs within coexposure_max_km (if requested). */
  pairs?: Map<number, number>;
}

/** Per-storm random Fourier features of the local field (hash draws). */
export function fieldFeatures(
  model: HailModel,
  storm: number,
): { ox: Float64Array; oy: Float64Array; b: Float64Array } {
  const f = model.manifest.field;
  const seed = model.manifest.seeds.field;
  const M = f.features;
  const ox = new Float64Array(M);
  const oy = new Float64Array(M);
  const b = new Float64Array(M);
  for (let m = 0; m < M; m++) {
    const z1 = normal(seed, storm, 8 * m);
    const z2 = normal(seed, storm, 8 * m + 2);
    const z3 = normal(seed, storm, 8 * m + 4);
    const scale = f.range_km * Math.abs(z3);
    ox[m] = z1 / scale;
    oy[m] = z2 / scale;
    b[m] = 2 * Math.PI * uniform(seed, storm, 8 * m + 6);
  }
  return { ox, oy, b };
}

/** Local field multiplier exp(U − log E[exp U]) at (xKm, yKm). */
export function fieldMultiplier(
  model: HailModel,
  feat: { ox: Float64Array; oy: Float64Array; b: Float64Array },
  xKm: number,
  yKm: number,
): number {
  const f = model.manifest.field;
  let s = 0;
  for (let m = 0; m < feat.b.length; m++)
    s += Math.cos(xKm * feat.ox[m] + yKm * feat.oy[m] + feat.b[m]);
  return Math.exp(Math.sqrt((f.sigma2 * 2) / f.features) * s - f.log_norm);
}

/**
 * Simulation results of one site. They depend only on the site's own
 * position, id and lot-size category (never on other sites), so they can be
 * cached per site and combined into any portfolio.
 */
export interface SiteSimulation {
  /** Σ over storms of the event probability, by class (S, M, L). */
  pSum: [number, number, number];
  /** Realised storm events in loop order: storm and class (1 S, 2 M, 3 L). */
  eventStorm: Int32Array;
  eventCls: Uint8Array;
  /** Storms with the site in the damaging zone (bin ≥ exposed_min_bin), ascending. */
  exposedStorms: Int32Array;
  /** Background events: seasons with at least one, and their count. */
  backgroundSeason: Uint16Array;
  backgroundCount: Uint8Array;
}

/**
 * Simulates a batch of sites over the whole storm catalogue. The storm loop
 * runs by template, storms ascending; the field features of a storm are
 * computed once per batch.
 */
export function simulateBatch(
  model: HailModel,
  sites: PreparedSite[],
): SiteSimulation[] {
  if (sites.some((s) => !s.onGrid))
    throw new Error("simulateBatch: sites outside the model domain");
  const m = model.manifest;
  const n = sites.length;
  const nSeasons = model.seasonS.length;
  const rate = [
    0,
    m.event_rate_per_site_storm.S,
    m.event_rate_per_site_storm.M,
    m.event_rate_per_site_storm.L,
  ];
  const pSum = sites.map(() => [0, 0, 0, 0]);
  const evStorm: number[][] = sites.map(() => []);
  const evCls: number[][] = sites.map(() => []);
  const exposed: number[][] = sites.map(() => []);
  const minBin = m.accumulation.exposed_min_bin;
  const nCells = model.nx * model.ny;
  const hitBin = new Int8Array(n);
  for (let t = 0; t < model.stormsByTemplate.length; t++) {
    const base = t * nCells;
    for (const e of model.stormsByTemplate[t]) {
      const di = model.stormDi[e];
      const dj = model.stormDj[e];
      let any = false;
      for (let s = 0; s < n; s++) {
        const ii = sites[s].i - di;
        const jj = sites[s].j - dj;
        hitBin[s] =
          ii >= 0 && ii < model.nx && jj >= 0 && jj < model.ny
            ? model.templates[base + jj * model.nx + ii]
            : 0;
        if (hitBin[s] > 0) any = true;
      }
      if (!any) continue;
      const feat = fieldFeatures(model, e);
      const sSeason = model.seasonS[model.stormSeason[e]];
      const zStorm = model.stormZ[e];
      for (let s = 0; s < n; s++) {
        const bin = hitBin[s];
        if (bin <= 0) continue;
        const site = sites[s];
        const cls = BIN_TO_CLASS[bin];
        // same multiplication order as the Python reference (bit-identical p)
        const r =
          rate[cls] *
          sSeason *
          zStorm *
          fieldMultiplier(model, feat, site.xKm, site.yKm) *
          site.lotFactor;
        const p = -Math.expm1(-r);
        pSum[s][cls] += p;
        if (uniform(m.seeds.event, e, site.uid) < p) {
          evStorm[s].push(e);
          evCls[s].push(cls);
        }
        if (bin >= minBin) exposed[s].push(e);
      }
    }
  }
  // background events: per season and site
  const bg = m.background;
  const bgRate = bg.rate_per_site_day * bg.season_days;
  return sites.map((site, s) => {
    const g = site.lotFactor * site.backgroundScale;
    const seasons: number[] = [];
    const counts: number[] = [];
    for (let q = 0; q < nSeasons; q++) {
      const k = poissonInverse(
        bgRate * g * model.seasonS[q],
        uniform(m.seeds.background, q, site.uid),
      );
      if (k > 0) {
        seasons.push(q);
        counts.push(k);
      }
    }
    return {
      pSum: [pSum[s][1], pSum[s][2], pSum[s][3]],
      eventStorm: Int32Array.from(evStorm[s]),
      eventCls: Uint8Array.from(evCls[s]),
      exposedStorms: Int32Array.from(exposed[s]).sort(),
      backgroundSeason: Uint16Array.from(seasons),
      backgroundCount: Uint8Array.from(counts),
    };
  });
}

/**
 * Combines per-site results into the portfolio view: λ by class, share of
 * seasons with an event, events with their loss, background loss per season
 * and (optionally) the co-exposure counts of site pairs within
 * coexposure_max_km. Losses come from the sites' current vehicles,
 * deductible and maximum payout.
 */
export function combineSites(
  model: HailModel,
  sites: PreparedSite[],
  perSite: SiteSimulation[],
  opts: { coexposure?: boolean } = {},
): SimulationResult {
  const m = model.manifest;
  const n = sites.length;
  const nSeasons = model.seasonS.length;
  const bg = m.background;
  const bgRate = bg.rate_per_site_day * bg.season_days;
  const lambdaS = new Float64Array(n);
  const lambdaM = new Float64Array(n);
  const lambdaL = new Float64Array(n);
  const pAny = new Float64Array(n);
  const nExposed = new Float64Array(n);
  const outside = outsideHits(model, sites, perSite);
  let nEvents = outside.storm.length;
  for (const r of perSite) nEvents += r.eventStorm.length;
  const events = {
    storm: new Int32Array(nEvents),
    site: new Int32Array(nEvents),
    cls: new Uint8Array(nEvents),
    eur: new Float64Array(nEvents),
  };
  const hit = new Uint8Array(nSeasons);
  let k = 0;
  for (let s = 0; s < n; s++) {
    const site = sites[s];
    const r = perSite[s];
    const g = site.lotFactor * site.backgroundScale;
    lambdaS[s] = r.pSum[0] / nSeasons + bgRate * g;
    lambdaM[s] = r.pSum[1] / nSeasons;
    lambdaL[s] = r.pSum[2] / nSeasons;
    nExposed[s] = r.exposedStorms.length;
    hit.fill(0);
    for (let q = 0; q < r.eventStorm.length; q++) {
      const e = r.eventStorm[q];
      events.storm[k] = e;
      events.site[k] = s;
      events.cls[k] = r.eventCls[q];
      events.eur[k] = eventLossEur(
        model,
        site,
        r.eventCls[q],
        stormHitScatter(m, e, site.uid),
      );
      hit[model.stormSeason[e]] = 1;
      k++;
    }
    for (const season of r.backgroundSeason) hit[season] = 1;
    let c = 0;
    for (let q = 0; q < nSeasons; q++) c += hit[q];
    pAny[s] = c / nSeasons;
  }
  // Hits outside the footprints that belong to a storm count as its events.
  for (let q = 0; q < outside.storm.length; q++, k++) {
    events.storm[k] = outside.storm[q];
    events.site[k] = outside.site[q];
    events.cls[k] = 1;
    events.eur[k] = outside.eur[q];
  }
  return {
    lambdaS,
    lambdaM,
    lambdaL,
    pAnyEventPerYear: pAny,
    nExposed,
    events,
    backgroundSeason: outside.season,
    exposedStorms: perSite.map((r) => r.exposedStorms),
    pairs: opts.coexposure ? coexposurePairs(model, sites, perSite) : undefined,
  };
}

/**
 * Losses of the hits outside every footprint: those that belong to a storm
 * one by one, the others summed per season.
 */
function outsideHits(
  model: HailModel,
  sites: PreparedSite[],
  perSite: SiteSimulation[],
): { storm: number[]; site: number[]; eur: number[]; season: Float64Array } {
  const out = {
    storm: [] as number[],
    site: [] as number[],
    eur: [] as number[],
    season: new Float64Array(model.seasonS.length),
  };
  const m = model.manifest;
  sites.forEach((site, s) => {
    const { backgroundSeason, backgroundCount } = perSite[s];
    const mean = eventLossEur(model, site, 1);
    for (let q = 0; q < backgroundSeason.length; q++) {
      const season = backgroundSeason[q];
      if (!m.loss_scatter) {
        out.season[season] += backgroundCount[q] * mean;
        continue;
      }
      for (let j = 0; j < backgroundCount[q]; j++) {
        const index = season * 64 + j;
        const eur = eventLossEur(
          model,
          site,
          1,
          outsideHitScatter(m, index, site.uid),
        );
        const storm = stormOfOutsideHit(model, season, index, site.uid);
        if (storm < 0) out.season[season] += eur;
        else {
          out.storm.push(storm);
          out.site.push(s);
          out.eur.push(eur);
        }
      }
    }
  });
  return out;
}

/**
 * Co-exposure counts of site pairs within coexposure_max_km: key a·n + c
 * (a < c) → storms in which both are in the damaging zone. Storms in the
 * engine's loop order, sites ascending within a storm.
 */
export function coexposurePairs(
  model: HailModel,
  sites: PreparedSite[],
  perSite: SiteSimulation[],
): Map<number, number> {
  const n = sites.length;
  const nStorms = model.stormZ.length;
  const maxKm2 = model.manifest.accumulation.coexposure_max_km ** 2;
  // storm → exposed sites (CSR), sites ascending
  const start = new Int32Array(nStorms + 1);
  for (const r of perSite) for (const e of r.exposedStorms) start[e + 1]++;
  for (let e = 0; e < nStorms; e++) start[e + 1] += start[e];
  const fill = start.slice(0, nStorms);
  const members = new Int32Array(start[nStorms]);
  for (let s = 0; s < n; s++)
    for (const e of perSite[s].exposedStorms) members[fill[e]++] = s;
  const pairs = new Map<number, number>();
  for (let t = 0; t < model.stormsByTemplate.length; t++) {
    for (const e of model.stormsByTemplate[t]) {
      const a0 = start[e];
      const a1 = start[e + 1];
      if (a1 - a0 < 2) continue;
      for (let a = a0; a < a1; a++) {
        const sa = sites[members[a]];
        for (let c = a + 1; c < a1; c++) {
          const sc = sites[members[c]];
          const dx = sa.xKm - sc.xKm;
          const dy = sa.yKm - sc.yKm;
          if (dx * dx + dy * dy <= maxKm2) {
            const key = members[a] * n + members[c];
            pairs.set(key, (pairs.get(key) ?? 0) + 1);
          }
        }
      }
    }
  }
  return pairs;
}

/** Batch simulation and combination in one step. */
export function simulateSites(
  model: HailModel,
  sites: PreparedSite[],
  opts: { coexposure?: boolean } = {},
): SimulationResult {
  return combineSites(model, sites, simulateBatch(model, sites), opts);
}
