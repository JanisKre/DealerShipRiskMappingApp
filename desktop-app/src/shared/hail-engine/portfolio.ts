import { severityForLot } from "./frequency";
import { coexposureClusters } from "./cluster";
import type { HailModel } from "./model";
import { prepareSite, type HailSiteInput, type PreparedSite } from "./sites";
import {
  combineSites,
  simulateBatch,
  type SimulationResult,
  type SiteSimulation,
} from "./simulate";

/**
 * Storm-based accumulation of a portfolio (existing business) and the
 * effect of candidate sites on it. Losses per storm are added over the
 * sites a storm hits; per season the largest single storm counts. The tail
 * loss is the mean of the largest storm over the worst `tail_share_of_seasons`
 * of the seasons; a cluster's class compares its tail loss with the
 * portfolio's. Methodology: docs/risk-model.md, "Hail engine".
 */
export interface HailPortfolio {
  model: HailModel;
  sites: PreparedSite[];
  /** Per-site simulation results (cacheable, see SiteSimulation). */
  perSite: SiteSimulation[];
  sim: SimulationResult;
  /** Cluster label per site (0 … clusters − 1). */
  cluster: Int32Array;
}

export const RETURN_PERIODS = [10, 50, 100, 200] as const;

export interface ReturnLevels {
  annualMean: number;
  aep: Record<(typeof RETURN_PERIODS)[number], number>;
  oep: Record<(typeof RETURN_PERIODS)[number], number>;
}

export type AccumulationClass = "low" | "mid" | "high";

export interface ClusterRow {
  cluster: number;
  memberIndices: number[];
  memberIds: string[];
  vehicles: number;
  /** Storms per year that damage at least one member. */
  stormsPerYear: number;
  /** Mean number of members damaged in such a storm. */
  meanSitesHitPerStorm: number;
  /** Cars on damaged lots in the 1-in-200 largest storm (per season). */
  carsHit1in200: number;
  oep200Eur: number;
  /** Mean largest-storm loss of the worst tail share of seasons. */
  tailEur: number;
  shareOfPortfolioTail: number;
  accumulationClass: AccumulationClass;
}

/** Portfolio sites inside the model domain, prepared as existing business. */
export function preparePortfolioSites(
  model: HailModel,
  inputs: HailSiteInput[],
): PreparedSite[] {
  return inputs
    .map((s) => prepareSite(model, s, "book"))
    .filter((s) => s.onGrid);
}

/** The portfolio from per-site simulation results (e.g. from a cache). */
export function portfolioFromSimulations(
  model: HailModel,
  sites: PreparedSite[],
  perSite: SiteSimulation[],
): HailPortfolio {
  const sim = combineSites(model, sites, perSite, { coexposure: true });
  const cluster = coexposureClusters(
    sites.length,
    sim.pairs ?? new Map(),
    sim.nExposed,
    model.manifest.accumulation.coexposure_cut,
  );
  return { model, sites, perSite, sim, cluster };
}

export function buildPortfolio(
  model: HailModel,
  inputs: HailSiteInput[],
): HailPortfolio {
  const sites = preparePortfolioSites(model, inputs);
  return portfolioFromSimulations(model, sites, simulateBatch(model, sites));
}

/** numpy.quantile, linear interpolation. */
export function quantileLinear(values: ArrayLike<number>, q: number): number {
  const v = Float64Array.from(values).sort();
  if (v.length === 0) return 0;
  const h = (v.length - 1) * q;
  const lo = Math.floor(h);
  const hi = Math.min(lo + 1, v.length - 1);
  return v[lo] + (h - lo) * (v[hi] - v[lo]);
}

/** Mean of the largest `share` of the seasons (missing seasons count as 0). */
export function tailMean(
  model: HailModel,
  seasonValues: ArrayLike<number>,
  share?: number,
): number {
  const nSeasons = model.seasonS.length;
  const k = Math.ceil(
    (share ?? model.manifest.accumulation.tail_share_of_seasons) * nSeasons,
  );
  const v = new Float64Array(Math.max(nSeasons, seasonValues.length));
  v.set(Float64Array.from(seasonValues));
  v.sort();
  let s = 0;
  for (let i = v.length - k; i < v.length; i++) s += v[i];
  return s / k;
}

/** Loss per storm over the sites in `members` (all when null), plus `extra`. */
export function stormTotals(
  pf: HailPortfolio,
  members: Set<number> | null = null,
  extra?: Float64Array,
): Float64Array {
  const tot = new Float64Array(pf.model.stormZ.length);
  const ev = pf.sim.events;
  for (let k = 0; k < ev.storm.length; k++) {
    if (members && !members.has(ev.site[k])) continue;
    tot[ev.storm[k]] += ev.eur[k];
  }
  if (extra) for (let e = 0; e < tot.length; e++) tot[e] += extra[e];
  return tot;
}

export function seasonAggregate(
  model: HailModel,
  perStorm: Float64Array,
  how: "sum" | "max",
): Float64Array {
  const out = new Float64Array(model.seasonS.length);
  for (let e = 0; e < perStorm.length; e++) {
    const s = model.stormSeason[e];
    out[s] =
      how === "sum" ? out[s] + perStorm[e] : Math.max(out[s], perStorm[e]);
  }
  return out;
}

export function returnLevels(
  pf: HailPortfolio,
  extraStorm?: Float64Array,
  extraBackground?: Float64Array,
): ReturnLevels {
  const ev = stormTotals(pf, null, extraStorm);
  const annual = seasonAggregate(pf.model, ev, "sum");
  for (let s = 0; s < annual.length; s++)
    annual[s] +=
      pf.sim.backgroundSeason[s] + (extraBackground ? extraBackground[s] : 0);
  const occ = seasonAggregate(pf.model, ev, "max");
  const rp = (a: Float64Array): ReturnLevels["aep"] =>
    Object.fromEntries(
      RETURN_PERIODS.map((y) => [y, quantileLinear(a, 1 - 1 / y)]),
    ) as ReturnLevels["aep"];
  return {
    annualMean: annual.reduce((a, b) => a + b, 0) / annual.length,
    aep: rp(annual),
    oep: rp(occ),
  };
}

export function portfolioTail(
  pf: HailPortfolio,
  extraStorm?: Float64Array,
): number {
  return tailMean(
    pf.model,
    seasonAggregate(pf.model, stormTotals(pf, null, extraStorm), "max"),
  );
}

export function classify(share: number, model: HailModel): AccumulationClass {
  const th = model.manifest.accumulation.class_thresholds;
  return share >= th.high ? "high" : share >= th.mid ? "mid" : "low";
}

export function clusterTable(pf: HailPortfolio): ClusterRow[] {
  const { model, sites, sim, cluster } = pf;
  const nClusters = cluster.reduce((m, c) => Math.max(m, c + 1), 0);
  const nSeasons = model.seasonS.length;
  // per (cluster, storm): EUR, cars, sites hit
  const byKey = new Map<number, { eur: number; cars: number; sites: number }>();
  const ev = sim.events;
  const nStorms = model.stormZ.length;
  for (let k = 0; k < ev.storm.length; k++) {
    const c = cluster[ev.site[k]];
    const key = c * nStorms + ev.storm[k];
    const r = byKey.get(key) ?? { eur: 0, cars: 0, sites: 0 };
    r.eur += ev.eur[k];
    r.cars += sites[ev.site[k]].vehicles;
    r.sites += 1;
    byKey.set(key, r);
  }
  const seasonMaxEur = Array.from(
    { length: nClusters },
    () => new Float64Array(nSeasons),
  );
  const seasonMaxCars = Array.from(
    { length: nClusters },
    () => new Float64Array(nSeasons),
  );
  const stormCount = new Float64Array(nClusters);
  const sitesHit = new Float64Array(nClusters);
  for (const [key, r] of byKey) {
    const c = Math.floor(key / nStorms);
    const s = model.stormSeason[key - c * nStorms];
    seasonMaxEur[c][s] = Math.max(seasonMaxEur[c][s], r.eur);
    seasonMaxCars[c][s] = Math.max(seasonMaxCars[c][s], r.cars);
    stormCount[c] += 1;
    sitesHit[c] += r.sites;
  }
  const port = portfolioTail(pf);
  const rows: ClusterRow[] = [];
  for (let c = 0; c < nClusters; c++) {
    const memberIndices: number[] = [];
    for (let i = 0; i < sites.length; i++)
      if (cluster[i] === c) memberIndices.push(i);
    const tailEur = tailMean(model, seasonMaxEur[c]);
    const share = port > 0 ? tailEur / port : 0;
    rows.push({
      cluster: c,
      memberIndices,
      memberIds: memberIndices.map((i) => sites[i].id),
      vehicles: memberIndices.reduce((s, i) => s + sites[i].vehicles, 0),
      stormsPerYear: stormCount[c] / nSeasons,
      meanSitesHitPerStorm: stormCount[c] > 0 ? sitesHit[c] / stormCount[c] : 0,
      carsHit1in200: quantileLinear(seasonMaxCars[c], 0.995),
      oep200Eur: quantileLinear(seasonMaxEur[c], 0.995),
      tailEur,
      shareOfPortfolioTail: share,
      accumulationClass: classify(share, model),
    });
  }
  return rows;
}

/** The largest storm of each of the worst tail-share seasons (seasons with storms). */
export function tailStorms(model: HailModel, perStorm: Float64Array): number[] {
  const nSeasons = model.seasonS.length;
  const k = Math.ceil(
    model.manifest.accumulation.tail_share_of_seasons * nSeasons,
  );
  const best = new Int32Array(nSeasons).fill(-1);
  const bestV = new Float64Array(nSeasons).fill(-1);
  for (let e = 0; e < perStorm.length; e++) {
    const s = model.stormSeason[e];
    if (perStorm[e] > bestV[s]) {
      bestV[s] = perStorm[e];
      best[s] = e;
    }
  }
  const seasons = [...best.keys()].filter((s) => best[s] >= 0);
  seasons.sort((a, b) => bestV[b] - bestV[a] || a - b);
  return seasons.slice(0, k).map((s) => best[s]);
}

export interface CandidateAssessment {
  id: string;
  onGrid: boolean;
  hazardIndex: number;
  lambdaS: number;
  lambdaM: number;
  lambdaL: number;
  lambda: number;
  pS: number;
  pM: number;
  pL: number;
  pAnyEventPerYear: number;
  /** N × Σ λ_k S_k with the model's severities (reference for the formula). */
  ealReferenceEur: number;
  /** Members of the existing cluster the site joins; empty: a new single-site cluster. */
  joinedClusterMemberIds: string[];
  clusterClassBefore: AccumulationClass | null;
  clusterClassAfter: AccumulationClass;
  clusterTailBeforeEur: number;
  clusterTailAfterEur: number;
  clusterShareOfPortfolio: number;
  clusterOep200AfterEur: number;
  portfolioOep200ChangeEur: number;
  /**
   * Change of the portfolio's tail loss. Unlike the 1-in-200 loss, which is a
   * step function of whole-lot losses in a small portfolio, it reacts to every
   * storm the site makes larger.
   */
  portfolioTailChangeEur: number;
  /** Mean loss of the site in the portfolio's tail storms. */
  tailContributionEur: number;
  hazardFlag: boolean;
  accumulationFlag: boolean;
  light: "green" | "amber" | "red";
}

/**
 * Each candidate on its own against the existing portfolio. `simulations`
 * may hold the candidates' simulation results (same order; computed when
 * absent).
 */
export function assessCandidates(
  pf: HailPortfolio,
  candidates: HailSiteInput[],
  clusters?: ClusterRow[],
  simulations?: (SiteSimulation | undefined)[],
): CandidateAssessment[] {
  const { model, sites } = pf;
  const acc = model.manifest.accumulation;
  const rows = clusters ?? clusterTable(pf);
  const baseEv = stormTotals(pf);
  const base = returnLevels(pf);
  const baseTail = portfolioTail(pf);
  const maxKm2 = acc.coexposure_max_km ** 2;
  const out: CandidateAssessment[] = [];
  candidates.forEach((input, q) => {
    const site = prepareSite(model, input, "new");
    if (!site.onGrid) {
      out.push({ ...emptyAssessment(input.id), onGrid: false });
      return;
    }
    const simOne = simulations?.[q] ?? simulateBatch(model, [site])[0];
    const one = combineSites(model, [site], [simOne]);
    const eNew = simOne.exposedStorms;
    const evNew = new Float64Array(model.stormZ.length);
    for (let k = 0; k < one.events.storm.length; k++)
      evNew[one.events.storm[k]] += one.events.eur[k];
    // co-exposure with existing sites within the distance
    const near: number[] = [];
    for (let i = 0; i < sites.length; i++) {
      const dx = sites[i].xKm - site.xKm;
      const dy = sites[i].yKm - site.yKm;
      if (dx * dx + dy * dy <= maxKm2) near.push(i);
    }
    const cn = new Float64Array(sites.length);
    if (near.length && eNew.length) {
      const setNew = new Set(eNew);
      near.forEach((pos) => {
        const evs = pf.sim.exposedStorms[pos];
        if (!evs.length) return;
        let both = 0;
        for (const e of evs) if (setNew.has(e)) both += 1;
        cn[pos] = both / Math.max(eNew.length, evs.length);
      });
    }
    let joined: ClusterRow | null = null;
    let bestMean = -1;
    for (const row of rows) {
      if (!row.memberIndices.some((i) => near.includes(i))) continue;
      if (row.memberIndices.every((i) => cn[i] >= acc.coexposure_cut)) {
        const mean =
          row.memberIndices.reduce((s, i) => s + cn[i], 0) /
          row.memberIndices.length;
        if (mean > bestMean) {
          bestMean = mean;
          joined = row;
        }
      }
    }
    const members = new Set(joined?.memberIndices ?? []);
    const portAfter = returnLevels(pf, evNew, one.backgroundSeason);
    const portTailAfter = tailMean(
      model,
      seasonAggregate(model, addArrays(baseEv, evNew), "max"),
    );
    const clEv = joined ? stormTotals(pf, members, evNew) : evNew;
    const clSeasonMax = seasonAggregate(model, clEv, "max");
    const tailAfter = tailMean(model, clSeasonMax);
    const share = portTailAfter > 0 ? tailAfter / portTailAfter : 0;
    const clsAfter = classify(share, model);
    const tail = tailStorms(model, addArrays(baseEv, evNew));
    const hazardFlag =
      site.hazardIndex >= model.manifest.defaults.hazard_flag_index;
    const accumulationFlag = clsAfter === "high";
    const lS = one.lambdaS[0];
    const lM = one.lambdaM[0];
    const lL = one.lambdaL[0];
    const l = lS + lM + lL;
    const sev = severityForLot(model.manifest, site.vehicles);
    out.push({
      id: input.id,
      onGrid: true,
      hazardIndex: site.hazardIndex,
      lambdaS: lS,
      lambdaM: lM,
      lambdaL: lL,
      lambda: l,
      pS: l > 0 ? lS / l : Number.NaN,
      pM: l > 0 ? lM / l : Number.NaN,
      pL: l > 0 ? lL / l : Number.NaN,
      pAnyEventPerYear: one.pAnyEventPerYear[0],
      ealReferenceEur: site.vehicles * (lL * sev.L + lM * sev.M + lS * sev.S),
      joinedClusterMemberIds: joined ? joined.memberIds : [],
      clusterClassBefore: joined ? joined.accumulationClass : null,
      clusterClassAfter: clsAfter,
      clusterTailBeforeEur: joined ? joined.tailEur : 0,
      clusterTailAfterEur: tailAfter,
      clusterShareOfPortfolio: share,
      clusterOep200AfterEur: quantileLinear(clSeasonMax, 0.995),
      portfolioOep200ChangeEur: portAfter.oep[200] - base.oep[200],
      portfolioTailChangeEur: portTailAfter - baseTail,
      tailContributionEur: tail.length
        ? tail.reduce((s, e) => s + evNew[e], 0) / tail.length
        : 0,
      hazardFlag,
      accumulationFlag,
      light:
        hazardFlag && accumulationFlag
          ? "red"
          : hazardFlag || accumulationFlag
            ? "amber"
            : "green",
    });
  });
  return out;
}

function addArrays(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] + b[i];
  return out;
}

function emptyAssessment(id: string): CandidateAssessment {
  return {
    id,
    onGrid: false,
    hazardIndex: Number.NaN,
    lambdaS: 0,
    lambdaM: 0,
    lambdaL: 0,
    lambda: 0,
    pS: Number.NaN,
    pM: Number.NaN,
    pL: Number.NaN,
    pAnyEventPerYear: 0,
    ealReferenceEur: 0,
    joinedClusterMemberIds: [],
    clusterClassBefore: null,
    clusterClassAfter: "low",
    clusterTailBeforeEur: 0,
    clusterTailAfterEur: 0,
    clusterShareOfPortfolio: 0,
    clusterOep200AfterEur: 0,
    portfolioOep200ChangeEur: 0,
    portfolioTailChangeEur: 0,
    tailContributionEur: 0,
    hazardFlag: false,
    accumulationFlag: false,
    light: "green",
  };
}
