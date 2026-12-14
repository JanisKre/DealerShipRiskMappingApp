import type {
  DetectionResult,
  RiskAssessment,
  RiskParameters,
} from "@shared/types";
import {
  recomputeSite,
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
    ),
  recount: (site, boundary, parameters) =>
    window.api.detectVehicles(site.lat, site.lon, boundary, parameters),
};

/** The site's risk on its stored inputs with `change` applied. */
export function scoreStoredSite(
  site: RecomputableSite,
  parameters: RiskParameters,
  change: SiteChange = {},
): Promise<RiskAssessment> {
  return scoreSite(site, parameters, rendererRecompute, change);
}

/** Boundary → count → risk for one site (see `recomputeSite`). */
export function recomputeStoredSite(
  site: RecomputableSite,
  change: SiteChange,
  parameters: RiskParameters,
): Promise<{ detection?: DetectionResult; risk: RiskAssessment }> {
  return recomputeSite(site, change, parameters, rendererRecompute);
}
