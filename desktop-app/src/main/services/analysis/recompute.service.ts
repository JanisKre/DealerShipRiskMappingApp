import type { RiskAssessment, RiskParameters } from "@shared/types";
import {
  scoreSite,
  type RecomputeDeps,
  type SiteRiskInputs,
} from "@shared/recompute-site";
import { scoreRisk } from "./risk.service";

/**
 * The main process's binding of "recompute site" (shared/recompute-site.ts)
 * and the portfolio rescore that a parameter change runs.
 */
export const mainScoreDeps: Pick<RecomputeDeps, "score"> = {
  score: (inputs, parameters) =>
    scoreRisk(
      inputs.lat,
      inputs.lon,
      inputs.assetValue,
      inputs.detection,
      inputs.boundary,
      inputs.hailZone,
      parameters,
      inputs.natCat,
      inputs.hailPostalCode,
      {
        deductibleEur: inputs.deductibleEur,
        maxPayoutEur: inputs.productLimitEur,
      },
    ),
};

/**
 * Sites scored at once. A score is local arithmetic unless the site has no
 * hail zone and no provider, when it asks Open-Meteo; the bound keeps that
 * case from opening hundreds of requests at once.
 */
export const RESCORE_CONCURRENCY = 8;

export type SiteScoreResult =
  { id: string; risk: RiskAssessment } | { id: string; error: string };

/**
 * Scores every site with the portfolio's parameters (each site's own
 * vehicle value applied), in input order. A site that fails keeps its
 * error; the others are scored.
 */
export async function scoreSites(
  sites: readonly SiteRiskInputs[],
  parameters: RiskParameters,
  deps: Pick<RecomputeDeps, "score"> = mainScoreDeps,
  concurrency: number = RESCORE_CONCURRENCY,
): Promise<SiteScoreResult[]> {
  const results = new Array<SiteScoreResult>(sites.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < sites.length) {
      const index = next++;
      const site = sites[index];
      try {
        results[index] = {
          id: site.id,
          risk: await scoreSite(site, parameters, deps),
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        results[index] = { id: site.id, error: message.slice(0, 2_000) };
      }
    }
  }
  await Promise.all(
    Array.from(
      { length: Math.min(Math.max(1, concurrency), sites.length) },
      () => worker(),
    ),
  );
  return results;
}
