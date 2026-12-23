import { z } from "zod";
import type {
  CandidateAssessment,
  ClusterRow,
  HailPortfolio,
} from "./portfolio";
import { returnLevels, portfolioTail } from "./portfolio";

/**
 * What crosses the process boundaries (hail engine worker → main →
 * renderer). Non-finite numbers become null: λ shares of a site without
 * events, the hazard index outside the model domain, an uncapped payout.
 */

export const HailSiteInputSchema = z.object({
  id: z.string().min(1).max(200),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  outdoorVehicles: z
    .number()
    .nonnegative()
    .max(1_000_000)
    .nullable()
    .optional(),
  deductibleEur: z.number().nonnegative().nullable().optional(),
  maxPayoutEur: z.number().nonnegative().nullable().optional(),
});

/** Sites per request: a large book has some thousand locations. */
export const HAIL_MAX_SITES = 50_000;
/** New-business sites per request (about a second each against a large book). */
export const HAIL_MAX_CANDIDATES = 100;
export const HailSitesSchema = z.array(HailSiteInputSchema).max(HAIL_MAX_SITES);

export const HailModelStatusSchema = z.object({
  installed: z.boolean(),
  /** Where the app looks for the model files. */
  directory: z.string(),
  modelVersion: z.string().nullable(),
  created: z.string().nullable(),
  /** Data sources and attribution, from the manifest. */
  provenance: z.string().nullable(),
  storms: z.number().int().nonnegative().nullable(),
  seasons: z.number().int().nonnegative().nullable(),
  /** Why an installed model could not be used (checksum, format). */
  error: z.string().nullable(),
});
export type HailModelStatus = z.infer<typeof HailModelStatusSchema>;

const AccumulationClassSchema = z.enum(["low", "mid", "high"]);
const ReturnPeriodsSchema = z.object({
  "10": z.number(),
  "50": z.number(),
  "100": z.number(),
  "200": z.number(),
});

export const HailClusterSummarySchema = z.object({
  /** Stable id from the sorted member ids. */
  clusterId: z.string(),
  memberIds: z.array(z.string()),
  vehicles: z.number().nonnegative(),
  stormsPerYear: z.number().nonnegative(),
  meanSitesHitPerStorm: z.number().nonnegative(),
  carsHit1in200: z.number().nonnegative(),
  oep200Eur: z.number().nonnegative(),
  tailEur: z.number().nonnegative(),
  shareOfPortfolioTail: z.number().nonnegative(),
  accumulationClass: AccumulationClassSchema,
});
export type HailClusterSummary = z.infer<typeof HailClusterSummarySchema>;

export const HailSiteSummarySchema = z.object({
  id: z.string(),
  clusterId: z.string(),
  lambda: z.number().nonnegative(),
  lambdaS: z.number().nonnegative(),
  lambdaM: z.number().nonnegative(),
  lambdaL: z.number().nonnegative(),
  pAnyEventPerYear: z.number().min(0).max(1),
  hazardIndex: z.number().nonnegative(),
});

export const HailPortfolioSummarySchema = z.object({
  modelVersion: z.string(),
  sites: z.array(HailSiteSummarySchema),
  /** Sites outside the model domain (not simulated). */
  offGridIds: z.array(z.string()),
  annualMeanEur: z.number().nonnegative(),
  aepEur: ReturnPeriodsSchema,
  oepEur: ReturnPeriodsSchema,
  /** Mean largest-storm loss of the worst tail share of seasons. */
  portfolioTailEur: z.number().nonnegative(),
  tailShareOfSeasons: z.number(),
  classThresholds: z.object({ mid: z.number(), high: z.number() }),
  clusters: z.array(HailClusterSummarySchema),
  computedAt: z.string(),
});
export type HailPortfolioSummary = z.infer<typeof HailPortfolioSummarySchema>;

export const HailCandidateAssessmentSchema = z.object({
  id: z.string(),
  onGrid: z.boolean(),
  hazardIndex: z.number().nullable(),
  lambda: z.number().nonnegative(),
  lambdaS: z.number().nonnegative(),
  lambdaM: z.number().nonnegative(),
  lambdaL: z.number().nonnegative(),
  pS: z.number().nullable(),
  pM: z.number().nullable(),
  pL: z.number().nullable(),
  pAnyEventPerYear: z.number().min(0).max(1),
  ealReferenceEur: z.number().nonnegative(),
  joinedClusterId: z.string().nullable(),
  joinedClusterMemberIds: z.array(z.string()),
  clusterClassBefore: AccumulationClassSchema.nullable(),
  clusterClassAfter: AccumulationClassSchema,
  clusterTailBeforeEur: z.number().nonnegative(),
  clusterTailAfterEur: z.number().nonnegative(),
  clusterShareOfPortfolio: z.number().nonnegative(),
  clusterOep200AfterEur: z.number().nonnegative(),
  portfolioOep200ChangeEur: z.number(),
  portfolioTailChangeEur: z.number(),
  tailContributionEur: z.number().nonnegative(),
  hazardFlag: z.boolean(),
  accumulationFlag: z.boolean(),
  light: z.enum(["green", "amber", "red"]),
});
export type HailCandidateAssessment = z.infer<
  typeof HailCandidateAssessmentSchema
>;

export const HailAssessmentResultSchema = z.object({
  modelVersion: z.string(),
  assessments: z.array(HailCandidateAssessmentSchema),
});
export type HailAssessmentResult = z.infer<typeof HailAssessmentResultSchema>;

/** Progress of a portfolio simulation (sites done of total). */
export const HailProgressSchema = z.object({
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type HailProgress = z.infer<typeof HailProgressSchema>;

const finiteOrNull = (v: number): number | null =>
  Number.isFinite(v) ? v : null;

/** djb2 of the sorted member ids, as the 10 km clusters' ids. */
export function hailClusterId(memberIds: string[]): string {
  const s = [...memberIds].sort().join("|");
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return `HC-${h.toString(36)}`;
}

export function summarizePortfolio(
  pf: HailPortfolio,
  rows: ClusterRow[],
  offGridIds: string[],
): HailPortfolioSummary {
  const m = pf.model.manifest;
  const rl = returnLevels(pf);
  const idOf = rows.map((r) => hailClusterId(r.memberIds));
  const clusterOfSite = new Map<number, string>();
  rows.forEach((r, k) =>
    r.memberIndices.forEach((i) => clusterOfSite.set(i, idOf[k])),
  );
  const rp = (r: Record<number, number>): HailPortfolioSummary["aepEur"] => ({
    "10": r[10],
    "50": r[50],
    "100": r[100],
    "200": r[200],
  });
  return {
    modelVersion: m.modelVersion,
    sites: pf.sites.map((s, i) => ({
      id: s.id,
      clusterId: clusterOfSite.get(i) ?? "",
      lambda: pf.sim.lambdaS[i] + pf.sim.lambdaM[i] + pf.sim.lambdaL[i],
      lambdaS: pf.sim.lambdaS[i],
      lambdaM: pf.sim.lambdaM[i],
      lambdaL: pf.sim.lambdaL[i],
      pAnyEventPerYear: pf.sim.pAnyEventPerYear[i],
      hazardIndex: s.hazardIndex,
    })),
    offGridIds,
    annualMeanEur: rl.annualMean,
    aepEur: rp(rl.aep),
    oepEur: rp(rl.oep),
    portfolioTailEur: portfolioTail(pf),
    tailShareOfSeasons: m.accumulation.tail_share_of_seasons,
    classThresholds: m.accumulation.class_thresholds,
    clusters: rows
      .map((r, k) => ({
        clusterId: idOf[k],
        memberIds: r.memberIds,
        vehicles: r.vehicles,
        stormsPerYear: r.stormsPerYear,
        meanSitesHitPerStorm: r.meanSitesHitPerStorm,
        carsHit1in200: r.carsHit1in200,
        oep200Eur: r.oep200Eur,
        tailEur: r.tailEur,
        shareOfPortfolioTail: r.shareOfPortfolioTail,
        accumulationClass: r.accumulationClass,
      }))
      .sort((a, b) => b.tailEur - a.tailEur),
    computedAt: new Date().toISOString(),
  };
}

export function summarizeAssessment(
  a: CandidateAssessment,
): HailCandidateAssessment {
  return {
    id: a.id,
    onGrid: a.onGrid,
    hazardIndex: finiteOrNull(a.hazardIndex),
    lambda: a.lambda,
    lambdaS: a.lambdaS,
    lambdaM: a.lambdaM,
    lambdaL: a.lambdaL,
    pS: finiteOrNull(a.pS),
    pM: finiteOrNull(a.pM),
    pL: finiteOrNull(a.pL),
    pAnyEventPerYear: a.pAnyEventPerYear,
    ealReferenceEur: a.ealReferenceEur,
    joinedClusterId: a.joinedClusterMemberIds.length
      ? hailClusterId(a.joinedClusterMemberIds)
      : null,
    joinedClusterMemberIds: a.joinedClusterMemberIds,
    clusterClassBefore: a.clusterClassBefore,
    clusterClassAfter: a.clusterClassAfter,
    clusterTailBeforeEur: a.clusterTailBeforeEur,
    clusterTailAfterEur: a.clusterTailAfterEur,
    clusterShareOfPortfolio: a.clusterShareOfPortfolio,
    clusterOep200AfterEur: a.clusterOep200AfterEur,
    portfolioOep200ChangeEur: a.portfolioOep200ChangeEur,
    portfolioTailChangeEur: a.portfolioTailChangeEur,
    tailContributionEur: a.tailContributionEur,
    hazardFlag: a.hazardFlag,
    accumulationFlag: a.accumulationFlag,
    light: a.light,
  };
}
