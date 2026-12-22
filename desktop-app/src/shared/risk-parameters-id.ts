import { siteRiskParameters } from "./risk-math";
import type { RiskParameters } from "./types";

/**
 * Parameter-set fingerprint of a risk result (KR-5).
 *
 * Every `RiskAssessment` carries `parametersId`: a short hash over the
 * parameters the site score reads, as they applied to that site (its own
 * vehicle value included, `siteRiskParameters`). Comparing it with the id of
 * the parameters in force tells a result computed with other parameters
 * (a failed or overtaken rescore, an analysis that started before a
 * parameter change) from a current one. Results stored before the field
 * existed have no id: their parameter set is unknown, and they are not
 * reported as stale on that ground alone.
 */

/**
 * The parameters `scoreRisk` (main/services/analysis/risk.service.ts) reads.
 * Changing any other parameter (accumulation radius, PML fractions, review
 * thresholds, boundary engine) leaves every site's score unchanged, so it
 * does not change the id. A test checks that perturbing a parameter outside
 * this list leaves the score as it is.
 */
export const RISK_SCORE_PARAMETER_KEYS = [
  "vehicleValueCarEur",
  "vehicleValueDefaultEur",
  "capacitySqmPerVehicle",
  "hailFrequencyZone1",
  "hailFrequencyZone2",
  "hailFrequencyZone3",
  "hailFrequencyZone4",
  "hailFrequencyZone5",
  "hailFrequencyZone6",
  "hailShareSmall",
  "hailShareMedium",
  "hailShareLarge",
  "hailSeveritySmallEur",
  "hailSeverityMediumEur",
  "hailSeverityLargeEur",
  "hailCalibrationStatus",
  "hailCalibrationSource",
  "hailCalibrationDate",
] as const satisfies readonly (keyof RiskParameters)[];

/** Version prefix: a change of the hashed key list starts a new one. */
const ID_PREFIX = "p1-";

/** Stable 32-bit hash (djb2), base 36. */
function djb2(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/**
 * The id of the parameters a site score was (or would be) computed with.
 * Pass the parameters as they apply to the site (see `siteParametersId`).
 */
export function riskParametersId(parameters: RiskParameters): string {
  const values = RISK_SCORE_PARAMETER_KEYS.map((key) => [
    key,
    parameters[key] ?? null,
  ]);
  return `${ID_PREFIX}${djb2(JSON.stringify(values))}`;
}

/** The id a site's risk has when it is scored with `parameters` now. */
export function siteParametersId(
  site: { vehicleValueEur?: number },
  parameters: RiskParameters,
): string {
  return riskParametersId(siteRiskParameters(site, parameters));
}

/**
 * Whether a site's stored risk was computed with other parameters than
 * `parameters` (its own vehicle value applied). False without a risk and
 * for a risk without `parametersId` (stored before the id existed: unknown).
 */
export function riskParametersStale(
  site: {
    vehicleValueEur?: number;
    risk?: { parametersId?: string } | undefined;
  },
  parameters: RiskParameters,
): boolean {
  const id = site.risk?.parametersId;
  if (id == null) return false;
  return id !== siteParametersId(site, parameters);
}

/** Ids of the sites whose risk was computed with other parameters. */
export function staleRiskIds(
  sites: ReadonlyArray<{
    id: string;
    vehicleValueEur?: number;
    risk?: { parametersId?: string } | undefined;
  }>,
  parameters: RiskParameters,
): string[] {
  return sites
    .filter((site) => riskParametersStale(site, parameters))
    .map((site) => site.id);
}
