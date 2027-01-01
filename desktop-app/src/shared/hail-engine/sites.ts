import { toLaea } from "./laea";
import type { HailGridModel } from "./model";
import { siteUid } from "./rng";

/** A location as the hail engine needs it. */
export interface HailSiteInput {
  id: string;
  lat: number;
  lon: number;
  /** Vehicles standing in the open (car detection or manual count). */
  outdoorVehicles?: number | null;
  /** Deductible per event (EUR). */
  deductibleEur?: number | null;
  /** Maximum payout per event (EUR). */
  maxPayoutEur?: number | null;
}

export type LotCategory =
  "0" | "1-10" | "11-50" | ">50" | "missing" | "unknown_book";

export interface PreparedSite {
  id: string;
  uid: number;
  /** EPSG:3035 coordinates in km. */
  xKm: number;
  yKm: number;
  /** Grid cell (column i, row j); onGrid false outside the model domain. */
  i: number;
  j: number;
  onGrid: boolean;
  vehicles: number;
  vehiclesKnown: boolean;
  lotCategory: LotCategory;
  lotFactor: number;
  deductibleEur: number;
  maxPayoutEur: number;
  /** Hazard index of the cell (1 = German vehicle-weighted mean). */
  hazardIndex: number;
  /** Scale of the background events: index^beta / norm. */
  backgroundScale: number;
}

/**
 * "book": existing portfolio, a missing maximum payout means no cap (as
 * recorded) and a missing vehicle count the factor calibrated on book sites
 * without a count; "new": a candidate, a missing maximum payout takes the
 * model default and a missing vehicle count the pooled factor. Without a
 * vehicle count a site has events but no loss.
 */
export function prepareSite(
  model: HailGridModel,
  input: HailSiteInput,
  mode: "book" | "new",
): PreparedSite {
  const m = model.manifest;
  // Whole millimetres: the Python reference uses PROJ, which differs from
  // toLaea by up to ~10 nm. The local field contains wavelengths of a few
  // centimetres, so unrounded positions would not reproduce it exactly.
  const p = toLaea(input.lat, input.lon);
  const x = Math.floor(p.x * 1000 + 0.5) / 1000;
  const y = Math.floor(p.y * 1000 + 0.5) / 1000;
  const i = Math.floor((x - model.x0) / model.cellM);
  const j = Math.floor((y - model.y0) / model.cellM);
  const onGrid = i >= 0 && i < model.nx && j >= 0 && j < model.ny;
  const n = input.outdoorVehicles;
  const vehiclesKnown = n != null && Number.isFinite(n);
  const vehicles = vehiclesKnown ? Math.max(0, n as number) : 0;
  let lotCategory: LotCategory = mode === "book" ? "unknown_book" : "missing";
  if (vehiclesKnown) {
    const [b0, b1, b2] = m.lot_size.bounds;
    lotCategory =
      vehicles <= b0
        ? "0"
        : vehicles <= b1
          ? "1-10"
          : vehicles <= b2
            ? "11-50"
            : ">50";
  }
  const hazardIndex = onGrid
    ? model.cells[(j * model.nx + i) * 4 + 3]
    : Number.NaN;
  const bg = m.background;
  return {
    id: input.id,
    uid: siteUid(input.id),
    xKm: x / 1000,
    yKm: y / 1000,
    i,
    j,
    onGrid,
    vehicles,
    vehiclesKnown,
    lotCategory,
    lotFactor: m.lot_size.factor[lotCategory],
    deductibleEur:
      input.deductibleEur != null && Number.isFinite(input.deductibleEur)
        ? input.deductibleEur
        : m.defaults.deductible_eur,
    maxPayoutEur:
      input.maxPayoutEur != null && Number.isFinite(input.maxPayoutEur)
        ? input.maxPayoutEur
        : mode === "book" && !m.loss_scatter
          ? Number.POSITIVE_INFINITY
          : m.defaults.max_payout_eur,
    hazardIndex,
    backgroundScale:
      hazardIndex > 0
        ? Math.pow(Math.max(hazardIndex, 1e-6), bg.hazard_exponent) / bg.norm
        : 0,
  };
}
