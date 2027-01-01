import type { RiskAssessment, RiskParameters } from "@shared/types";
import {
  scoreSite,
  type RecomputableSite,
  type RecomputeDeps,
  type SiteChange,
} from "@shared/recompute-site";

/**
 * The window's binding of "recompute site" (shared/recompute-site.ts):
 * scores go to `risk:score` without the outline, recounts to
 * `detect:vehicles`. Every single-site rescore of the store goes through
 * here, so boundary → count → risk is decided in one place.
 */
export const rendererRecompute: RecomputeDeps = {
  score: (inputs, parameters) =>
    window.api.scoreRisk(
      inputs.lat,
      inputs.lon,
      inputs.assetValue,
      inputs.detection,
      inputs.boundary,
      parameters,
      inputs.natCat,
      inputs.hailZone,
      inputs.hailPostalCode,
      {
        deductibleEur: inputs.deductibleEur,
        maxPayoutEur: inputs.productLimitEur,
      },
    ),
  recount: (site, boundary, parameters) =>
    window.api.detectVehicles(
      site.lat,
      site.lon,
      boundary,
      parameters,
      undefined,
      site.detection?.capture,
    ),
};

/** The site's risk on its stored inputs with `change` applied. */
export function scoreStoredSite(
  site: RecomputableSite,
  parameters: RiskParameters,
  change: SiteChange = {},
): Promise<RiskAssessment> {
  return scoreSite(site, parameters, rendererRecompute, change);
}
