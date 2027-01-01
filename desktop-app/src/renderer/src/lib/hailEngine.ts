import { HAIL_MAX_CANDIDATES } from "@shared/hail-engine/contract";
import type { HailSiteInput } from "@shared/hail-engine/sites";
import { withoutDeclined } from "@shared/review-scope";
import {
  contractTerms,
  hailVehicleBasis,
  isAssumedLotEstimate,
} from "@shared/risk-math";
import { knownInGermany } from "@shared/german-site";
import type { AnalyzedDealership } from "@shared/types";

/**
 * A location as the hail engine takes it: vehicles counted on the lot (none
 * counted: unknown, and so is what was detected in a fallback circle, which
 * enters no sum), deductible and maximum indemnity per event (0 is none, as
 * in the net view). Null without coordinates.
 */
export function hailSiteInput(d: AnalyzedDealership): HailSiteInput | null {
  if (d.lat == null || d.lon == null) return null;
  const basis = hailVehicleBasis(d.detection);
  return {
    id: d.id,
    lat: d.lat,
    lon: d.lon,
    outdoorVehicles:
      basis.source === "none" || isAssumedLotEstimate(d)
        ? null
        : basis.vehicles,
    deductibleEur: d.deductibleEur ?? null,
    maxPayoutEur: contractTerms(d).limitEur,
  };
}

/**
 * Existing business and new business for the engine. As everywhere in the
 * app a site not marked as existing is new business, and declined sites do
 * not count. New business is assessed site by site, highest hail EAL first,
 * up to `HAIL_MAX_CANDIDATES`; `candidateTotal` says how many there are.
 * The model holds for Germany only: `notInGermany` counts the sites left out
 * because no German postcode is known for them.
 */
export function hailEngineSplit(dealerships: readonly AnalyzedDealership[]): {
  book: HailSiteInput[];
  candidates: HailSiteInput[];
  candidateTotal: number;
  notInGermany: number;
} {
  const inputs = (sites: AnalyzedDealership[]): HailSiteInput[] =>
    sites.map(hailSiteInput).filter((s): s is HailSiteInput => s != null);
  const active = withoutDeclined(dealerships);
  const counted = active.filter(knownInGermany);
  const candidates = inputs(
    counted
      .filter((d) => d.insured !== true)
      .sort(
        (a, b) =>
          (b.risk?.eal ?? 0) - (a.risk?.eal ?? 0) || (a.id < b.id ? -1 : 1),
      ),
  );
  return {
    book: inputs(counted.filter((d) => d.insured === true)),
    candidates: candidates.slice(0, HAIL_MAX_CANDIDATES),
    candidateTotal: candidates.length,
    notInGermany: active.length - counted.length,
  };
}

/** Changes whenever an input of the engine changes. */
export function hailEngineInputKey(
  book: HailSiteInput[],
  candidates: HailSiteInput[],
): string {
  return JSON.stringify([book, candidates]);
}
