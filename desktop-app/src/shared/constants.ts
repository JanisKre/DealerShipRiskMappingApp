/**
 * Shared domain constants (main + renderer). Ported from the original
 * (`src/lib/constants.ts`), reduced to what this app uses.
 */

import { fillTileTemplate } from "./imagery-sources";
import { validateTileTemplate } from "./tile-template";

/** The website documentation (GitHub Pages, `website/`). */
export const DOCS_URL =
  "https://janiskre.github.io/DealerShipRiskMappingApp/docs/";

/**
 * A documentation page in the app's language. `page` is a docs slug with
 * an optional anchor (`settings#ai-assistant`); the website reads `?lang=`
 * before its stored language and is English otherwise.
 */
export function docsUrl(page: string, lang: string): string {
  const [slug, anchor] = page.split("#");
  const url = new URL(slug ? `${slug}/` : "", DOCS_URL);
  const base = lang.slice(0, 2);
  if (base === "de" || base === "en" || base === "fr")
    url.searchParams.set("lang", base);
  if (anchor) url.hash = anchor;
  return url.href;
}

// --- Vehicle exposure -------------------------------------------------------

/**
 * Average vehicle value in EUR (portfolio exposure). The detector reports
 * one underwriting category regardless of the source model's vehicle class
 * (see detection.service.ts's `finalize()`), so exposure is valued
 * uniformly rather than per class.
 */
export const VEHICLE_VALUE_CAR_EUR = 25_000;
export const VEHICLE_VALUE_DEFAULT_EUR = 25_000;

/** Assumed parking area per vehicle (sqm) — for capacity/utilisation. */
export const CAPACITY_SQM_PER_VEHICLE = 25;

/**
 * Version of the risk model that produced a RiskAssessment. The dashboard
 * offers a recalculation for results stored with an older version.
 */
export const RISK_MODEL_VERSION = "screening-0.6.0";

// --- Dealership notes ------------------------------------------------------

/** Upper bound for a dealership's free-text underwriting notes. */
export const DEALERSHIP_NOTES_MAX_LENGTH = 10_000;

/**
 * Change-history entries kept per location; older ones drop off. Sized for
 * several years of renewals, edits and review decisions per site.
 */
export const DEALERSHIP_HISTORY_MAX = 500;

/**
 * Entries the schema accepts per location: more than the store keeps, so an
 * older or hand-edited portfolio still loads (the store trims on change).
 */
export const DEALERSHIP_HISTORY_SCHEMA_MAX = 2_000;

/** Upper bound for the reason of a review decision or a change. */
export const REVIEW_REASON_MAX_LENGTH = 2_000;

/** Upper bound for the editor's short name ("Kürzel"). */
export const EDITOR_SHORT_NAME_MAX_LENGTH = 12;

/** Entries kept in a portfolio's parameter change log. */
export const PARAMETER_LOG_MAX = 200;

// --- Hail EAL: EAL = N × λ_z × (p_S·S_S + p_M·S_M + p_L·S_L) -------------
//
// Defaults of a supplied postcode loss table (hail-loss-table.ts, price level
// 2025) whose data source is not documented: not confirmed as calibrated. All
// are editable on the parameters page; see docs/risk-model.md.

/**
 * λ_z: damaging hail hits per vehicle and year, by hail zone 1–6. The mean of
 * the loss table over the postcodes of the zone; used where the table has no
 * value for the site. A value the user changes applies to the whole zone.
 */
export const HAIL_FREQUENCY_BY_ZONE: Record<1 | 2 | 3 | 4 | 5 | 6, number> = {
  1: 0.0014,
  2: 0.0021,
  3: 0.0046,
  4: 0.0057,
  5: 0.0077,
  6: 0.0116,
};

/** p_k (share of damages) and S_k (EUR loss per damaged vehicle) per class. */
export const HAIL_SEVERITY_CLASSES = {
  small: { share: 0.5, lossEur: 2_119 },
  medium: { share: 0.39975, lossEur: 5_621 },
  large: { share: 0.10025, lossEur: 13_991 },
} as const;

// --- PML / cluster / scenario -----------------------------------------------

export const PML_DAMAGE_FRACTION: Record<10 | 50 | 100, number> = {
  10: 0.15,
  50: 0.35,
  100: 0.55,
};
export const PML_CLUSTER_RADIUS_KM = 100;

// --- Accumulation (neighborhood of a single location) ----------------------

/**
 * Distance threshold within which already-insured locations count as
 * accumulation risk for a subject (a local hail event typically affects an
 * area of this order of magnitude). Overridable in settings.
 */
export const ACCUMULATION_RADIUS_KM = 10;

/**
 * Accumulated exposure (EUR) within the radius above which reinsurance is
 * recommended. Below it -> a deductible is acceptable; above it -> the
 * accumulation risk is too high.
 */
export const ACCUMULATION_REINSURE_THRESHOLD_EUR = 50_000_000;

export const SCENARIO_INTENSITY_DAMAGE = {
  LOW: 0.05,
  MEDIUM: 0.15,
  HIGH: 0.3,
  EXTREME: 0.55,
} as const;

// --- Detection / tiles (main process only, but centralized here) ----------

// Sliding windows are the model's input size (from its manifest). 30% overlap
// (192 px of a 640 px window at 0.10 m/px) already exceeds the longest
// plausible vehicle (VEHICLE_MAX_LENGTH_M, 16 m = 160 px), so every vehicle is fully
// inside at least one window; seam duplicates are merged by NMS. windowStride
// raises the overlap for small model inputs where 30% would be too little.
export const DETECTION_WINDOW_OVERLAP = 0.3;
// 20 ≈ 0.09–0.11 m/pixel at German dealership latitudes (was 19, ≈0.19m).
// Densely parked rows in industrial/dealership lots put vehicles only 1-2
// pixels apart at zoom 19, which starves the model of separable edges and
// under-counts; the extra resolution directly targets that. tiles.service
// falls back one zoom level when a region doesn't publish imagery this
// sharp, so coverage in lower-resolution areas is unaffected.
export const DETECTION_ZOOM = 20;
export const DETECTION_CONFIDENCE = 0.22;
export const TILE_SIZE = 256;

// Real-world vehicle size sanity bounds (meters), used to reject
// implausible detection boxes. Deliberately expressed in meters rather than
// model-input pixels so the check stays correct regardless of capture zoom,
// crop size, or letterboxing — a fixed pixel threshold silently miscalibrates
// whenever any of those change (e.g. it used to reject real buses once
// DETECTION_ZOOM increased, since the same real-world length then covers
// more pixels).
export const VEHICLE_MIN_WIDTH_M = 1.2;
export const VEHICLE_MAX_LENGTH_M = 16;
export const VEHICLE_MAX_ASPECT_RATIO = 5;

/**
 * Esri World Imagery — tile order is z/y/x. `blankTile=false` makes Esri
 * answer 404 where a zoom level has no imagery; by default it serves a gray
 * "Map data not yet available" JPEG with status 200, which the mosaic would
 * count as valid imagery and the detector would run on. Large parts of
 * Germany have no z20 (DETECTION_ZOOM) coverage, so this matters.
 */
export function buildEsriTileUrl(z: number, y: number, x: number): string {
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?blankTile=false`;
}

/** Available satellite/aerial imagery tile sources. */
export type SatelliteProvider = "auto" | "esri" | "wms";

/**
 * Builds the tile URL for a fixed provider. `esri` is keyless; `wms` uses a
 * user-defined template with {z}/{x}/{y} or, for plain WMS GetMap URLs,
 * {bbox-epsg-3857} (JOSM/iD convention). `auto` is resolved per location in
 * the main process (imagery-source.service) and lands here as Esri only when
 * no state source is chosen. An optional {time} placeholder allows a
 * time dimension (e.g. Sentinel-2/aerial imagery history) for temporal change
 * detection. Falls back to Esri if the template is missing/invalid.
 */
export function buildTileUrl(
  provider: SatelliteProvider,
  z: number,
  y: number,
  x: number,
  opts: { wmsTemplate?: string; time?: string } = {},
): string {
  const custom =
    provider === "wms" && opts.wmsTemplate
      ? validateTileTemplate(opts.wmsTemplate)
      : null;
  if (custom?.ok) {
    return fillTileTemplate(custom.template, z, x, y).replaceAll(
      "{time}",
      encodeURIComponent(opts.time ?? ""),
    );
  }
  return buildEsriTileUrl(z, y, x);
}

/**
 * Error code of `portfolio:import` for a file that is not a portfolio
 * (damaged, empty, another format). The window shows its own sentence.
 */
export const PORTFOLIO_FILE_INVALID = "PORTFOLIO_FILE_INVALID";

/** Error code of `portfolio:import` for a file over the size limit. */
export const PORTFOLIO_FILE_TOO_LARGE = "PORTFOLIO_FILE_TOO_LARGE";
