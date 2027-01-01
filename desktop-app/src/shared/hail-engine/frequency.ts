import type { HailGridModel, HailModelManifest } from "./model";
import type { PreparedSite } from "./sites";

/** Hail events per year at a lot, by severity class, and the severity mix. */
export interface HailFrequency {
  lambdaS: number;
  lambdaM: number;
  lambdaL: number;
  /** λ_z: expected damaging hail events per year at the lot. */
  lambda: number;
  pS: number;
  pM: number;
  pL: number;
}

/**
 * λ_z and p for one location from the model's per-cell table (the
 * expectation over the storm catalogue, no simulation):
 *
 *   λ_class = f_class(lot) × storms per season in that class at the cell
 *   λ_S    += background rate × season days × lot factor × index^β / norm
 *
 * f(x) = E[1 − exp(−x·S·Z·U)] averages the season factor S, the storm
 * factor Z and the local hail field U. Null outside the model domain.
 */
export function hailFrequency(
  model: HailGridModel,
  site: PreparedSite,
): HailFrequency | null {
  if (!site.onGrid) return null;
  const m = model.manifest;
  const c = (site.j * model.nx + site.i) * 4;
  const cat = site.lotCategory;
  const bg = m.background;
  const lambdaS =
    m.f_table.S[cat] * model.cells[c] +
    bg.rate_per_site_day *
      bg.season_days *
      m.lot_size.factor[cat] *
      site.backgroundScale;
  const lambdaM = m.f_table.M[cat] * model.cells[c + 1];
  const lambdaL = m.f_table.L[cat] * model.cells[c + 2];
  const lambda = lambdaS + lambdaM + lambdaL;
  return {
    lambdaS,
    lambdaM,
    lambdaL,
    lambda,
    pS: lambda > 0 ? lambdaS / lambda : 0,
    pM: lambda > 0 ? lambdaM / lambda : 0,
    pL: lambda > 0 ? lambdaL / lambda : 0,
  };
}

/**
 * S by class in EUR per vehicle and event for a lot with `vehicles` vehicles
 * (null: unknown, the values at the reference size).
 */
export function severityForLot(
  manifest: HailModelManifest,
  vehicles: number | null,
): { S: number; M: number; L: number } {
  const base = manifest.severity_eur_per_car_and_event;
  const lot = manifest.severity_lot_size;
  if (!lot || vehicles == null) return base;
  const n = Math.min(lot.max_vehicles, Math.max(lot.min_vehicles, vehicles));
  const scale = Math.pow(n / lot.reference_vehicles, lot.exponent);
  return { S: base.S * scale, M: base.M * scale, L: base.L * scale };
}

/** Σ p_k·S_k with the model's (or edited) severities in EUR per car and event. */
export function meanSeverityEur(
  f: Pick<HailFrequency, "pS" | "pM" | "pL">,
  severity: { S: number; M: number; L: number },
): number {
  return f.pS * severity.S + f.pM * severity.M + f.pL * severity.L;
}
