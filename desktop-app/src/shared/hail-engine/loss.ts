import { severityForLot } from "./frequency";
import type { HailModel, HailModelManifest, LossScatter } from "./model";
import { uniform } from "./rng";
import type { PreparedSite } from "./sites";

/**
 * The loss of one hit (docs/risk-model.md, "Hail engine"):
 *
 *   loss = min(maximum payout, max(0, N × S_class(N) × W − deductible))
 *
 * W scatters around 1 (model format 3): most hits cost far less than the
 * mean, a few many times as much. Without scatter W is 1.
 */

/** Position of the first cumulative weight that is at least `target`. */
function lowerBound(cumulative: ArrayLike<number>, target: number): number {
  let lo = 0;
  let hi = cumulative.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const cumulativeWeights = new WeakMap<LossScatter, Float64Array>();

function cumulativeOf(scatter: LossScatter): Float64Array {
  let c = cumulativeWeights.get(scatter);
  if (!c) {
    c = new Float64Array(scatter.weight.length);
    let sum = 0;
    for (let k = 0; k < c.length; k++) {
      sum += scatter.weight[k];
      c[k] = sum;
    }
    cumulativeWeights.set(scatter, c);
  }
  return c;
}

/** W of a hit from the hash draw (seed, a, b); 1 without scatter. */
function scatterDraw(
  scatter: LossScatter | undefined,
  seed: number,
  a: number,
  b: number,
): number {
  if (!scatter) return 1;
  const c = cumulativeOf(scatter);
  const k = lowerBound(c, uniform(seed, a, b) * c[c.length - 1]);
  return scatter.ratio[Math.min(k, c.length - 1)];
}

/** Offset of the seeds for hits outside every footprint. */
const OUTSIDE = 1_000;

/** W of a site's hit in a storm that covers it. */
export function stormHitScatter(
  m: HailModelManifest,
  storm: number,
  uid: number,
): number {
  return scatterDraw(m.loss_scatter, m.seeds.scatter ?? 0, storm, uid);
}

/** W of the `index`-th hit of a season outside the footprints. */
export function outsideHitScatter(
  m: HailModelManifest,
  index: number,
  uid: number,
): number {
  return scatterDraw(
    m.loss_scatter,
    (m.seeds.scatter ?? 0) + OUTSIDE,
    index,
    uid,
  );
}

/**
 * The storm a hit outside the footprints belongs to, or -1 for none: with
 * the model's share a storm of its season, by storm weight.
 */
export function stormOfOutsideHit(
  model: HailModel,
  season: number,
  index: number,
  uid: number,
): number {
  const picker = model.stormPicker;
  const share = model.manifest.outside_storms?.share ?? 0;
  const seed = model.manifest.seeds.outside_storm;
  if (!picker || !share || seed == null) return -1;
  const a = picker.start[season];
  const b = picker.start[season + 1];
  const size = picker.cumulative[b] - picker.cumulative[a];
  if (!(uniform(seed, index, uid) < share) || !(size > 0)) return -1;
  const target =
    picker.cumulative[a] + uniform(seed + OUTSIDE, index, uid) * size;
  // Last position whose summed weight is not above the target.
  let lo = 0;
  let hi = picker.cumulative.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (picker.cumulative[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return picker.order[Math.min(Math.max(lo - 1, a), b - 1)];
}

export function eventLossEur(
  model: HailModel,
  site: PreparedSite,
  cls: number,
  w = 1,
  severity: { S: number; M: number; L: number } = severityForLot(
    model.manifest,
    site.vehicles,
  ),
): number {
  const s = cls === 3 ? severity.L : cls === 2 ? severity.M : severity.S;
  return Math.min(
    site.maxPayoutEur,
    Math.max(0, site.vehicles * s * w - site.deductibleEur),
  );
}

/** Mean loss of a hit with mean `meanEur`, after deductible and limit. */
export function expectedHitLossEur(
  meanEur: number,
  scatter: LossScatter | undefined,
  deductibleEur: number,
  limitEur: number,
): number {
  const net = (loss: number): number =>
    Math.min(limitEur, Math.max(0, loss - deductibleEur));
  if (!scatter) return net(meanEur);
  let sum = 0;
  for (let k = 0; k < scatter.ratio.length; k++)
    sum += scatter.weight[k] * net(meanEur * scatter.ratio[k]);
  return sum;
}

/** Deductible and maximum payout of a site; absent: not known. */
export interface SiteTerms {
  deductibleEur?: number;
  maxPayoutEur?: number;
}

/**
 * Mean loss per vehicle and hit by class for a lot with `vehicles` vehicles,
 * for the EAL. In a model with scatter the loss of a hit is limited to the
 * maximum payout (missing: the model's usual one), because the claims behind
 * it show nothing beyond it; `net` is after the deductible as well. Null
 * for models without scatter, whose S needs no limit.
 */
export function limitedSeverity(
  m: HailModelManifest,
  vehicles: number | null,
  terms: SiteTerms = {},
): {
  gross: { S: number; M: number; L: number };
  net: { S: number; M: number; L: number };
  limitEur: number;
  deductibleEur: number;
} | null {
  if (!m.loss_scatter) return null;
  const s = severityForLot(m, vehicles);
  const n = Math.max(
    1,
    vehicles ?? m.severity_lot_size?.reference_vehicles ?? 1,
  );
  const limitEur =
    terms.maxPayoutEur != null && terms.maxPayoutEur > 0
      ? terms.maxPayoutEur
      : m.defaults.max_payout_eur;
  const deductibleEur = Math.max(0, terms.deductibleEur ?? 0);
  const of = (deductible: number): { S: number; M: number; L: number } => {
    const one = (mean: number): number =>
      expectedHitLossEur(n * mean, m.loss_scatter, deductible, limitEur) / n;
    return { S: one(s.S), M: one(s.M), L: one(s.L) };
  };
  return { gross: of(0), net: of(deductibleEur), limitEur, deductibleEur };
}
