import { z } from "zod";
import {
  BoundaryResultSchema,
  DetectionResultSchema,
  HailPostalCodeSchema,
  HailZoneSchema,
  NatCatAssessmentSchema,
  type BoundaryResult,
  type DetectionResult,
  type HailZone,
  type NatCatAssessment,
  type RiskAssessment,
  type RiskParameters,
} from "./types";
import { germanPostalCode } from "./german-postcode";
import { siteRiskParameters } from "./risk-math";

/**
 * "Recompute site": the one place that says what follows a change of a
 * site's inputs. Boundary → count → risk:
 *
 * - a new boundary is counted again (manual counts and points are kept)
 *   and then scored;
 * - a new count, hazard source, hail zone, declared value or parameter set
 *   is scored on the stored boundary and count;
 * - every score uses the site's own vehicle value (`siteRiskParameters`).
 *
 * The renderer (single-site edits) and the main process (batch analysis,
 * parameter rescoring) bind it to their own recount and score calls.
 */

/** The detection fields the risk model reads: counts and sources, no boxes. */
export const RiskDetectionSchema = DetectionResultSchema.omit({
  boxes: true,
  manualVehiclePoints: true,
  manualVehicleRemovedPoints: true,
});
export type RiskDetection = z.infer<typeof RiskDetectionSchema>;

/** The boundary fields the risk model reads: area and quality, no outline. */
export const RiskBoundarySchema = BoundaryResultSchema.omit({
  polygon: true,
  candidates: true,
});
export type RiskBoundary = z.infer<typeof RiskBoundarySchema>;

/**
 * What a site's risk is computed from. The vehicle boxes, manual points
 * and outlines are left out: the score reads only counts, areas and
 * sources (main/services/analysis/risk), so a portfolio rescore does not carry
 * megabytes of geometry over IPC.
 */
export const SiteRiskInputsSchema = z.object({
  id: z.string().min(1).max(200),
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
  assetValue: z.number().nonnegative().optional(),
  vehicleValueEur: z.number().positive().max(10_000_000).optional(),
  detection: RiskDetectionSchema.optional(),
  boundary: RiskBoundarySchema.optional(),
  natCat: NatCatAssessmentSchema.optional(),
  hailZone: HailZoneSchema.optional(),
  /** German postcode of the site; finds its value in the hail loss table. */
  hailPostalCode: HailPostalCodeSchema.optional(),
  /** Contract terms per event; a hail model with loss scatter needs them. */
  deductibleEur: z.number().nonnegative().optional(),
  productLimitEur: z.number().nonnegative().optional(),
});
export type SiteRiskInputs = z.infer<typeof SiteRiskInputsSchema>;

/** A boundary with or without its outline. */
type AnyBoundary = RiskBoundary &
  Partial<Pick<BoundaryResult, "polygon" | "candidates">>;

/**
 * A site as the store and the database hold it (the fields read here), or
 * its scoring inputs (`SiteRiskInputs`).
 */
export interface RecomputableSite {
  id: string;
  lat: number;
  lon: number;
  assetValue?: number;
  vehicleValueEur?: number;
  detection?: DetectionResult;
  boundary?: AnyBoundary;
  natCat?: NatCatAssessment;
  hailZone?: HailZone;
  hailPostalCode?: string;
  address?: string;
  deductibleEur?: number;
  productLimitEur?: number;
}

/** Inputs that replace the stored ones for this computation. */
export interface SiteChange {
  boundary?: BoundaryResult;
  detection?: DetectionResult;
  natCat?: NatCatAssessment;
  hailZone?: HailZone;
}

/** The scoring inputs of a site, with `change` applied; no geometry. */
export function riskInputsOf(
  site: RecomputableSite,
  change: SiteChange = {},
): SiteRiskInputs {
  const detection = "detection" in change ? change.detection : site.detection;
  const boundary = "boundary" in change ? change.boundary : site.boundary;
  const natCat = "natCat" in change ? change.natCat : site.natCat;
  const hailZone = "hailZone" in change ? change.hailZone : site.hailZone;
  // Sites analysed before the postcode was stored: a hail zone shows that the
  // site is in Germany, so the postcode of its address can be read.
  const hailPostalCode =
    site.hailPostalCode ??
    (hailZone != null && site.address
      ? (germanPostalCode(site.address) ?? undefined)
      : undefined);
  return {
    id: site.id,
    lat: site.lat,
    lon: site.lon,
    ...(site.assetValue != null ? { assetValue: site.assetValue } : {}),
    ...(site.vehicleValueEur != null
      ? { vehicleValueEur: site.vehicleValueEur }
      : {}),
    ...(detection ? { detection: riskDetectionOf(detection) } : {}),
    ...(boundary ? { boundary: riskBoundaryOf(boundary) } : {}),
    ...(natCat ? { natCat } : {}),
    ...(hailZone != null ? { hailZone } : {}),
    ...(hailPostalCode ? { hailPostalCode } : {}),
    ...(site.deductibleEur != null
      ? { deductibleEur: site.deductibleEur }
      : {}),
    ...(site.productLimitEur != null
      ? { productLimitEur: site.productLimitEur }
      : {}),
  };
}

function riskDetectionOf(detection: DetectionResult): RiskDetection {
  const {
    boxes: _boxes,
    manualVehiclePoints: _added,
    manualVehicleRemovedPoints: _removed,
    ...rest
  } = detection;
  return rest;
}

function riskBoundaryOf(boundary: AnyBoundary): RiskBoundary {
  const { polygon: _polygon, candidates: _candidates, ...rest } = boundary;
  return rest;
}

/** A new count keeps the underwriter's manual count and points. */
export function withManualCount(
  detected: DetectionResult,
  previous: DetectionResult | undefined,
): DetectionResult {
  if (previous?.manualVehicleCount == null) return detected;
  return {
    ...detected,
    manualVehicleCount: previous.manualVehicleCount,
    manualVehiclePoints: previous.manualVehiclePoints,
    manualVehicleRemovedPoints: previous.manualVehicleRemovedPoints,
  };
}

/** How a process scores and counts; bound by the renderer and main. */
export interface RecomputeDeps {
  /** Scores one site; `parameters` already carry the site's own values. */
  score(
    inputs: SiteRiskInputs,
    parameters: RiskParameters,
  ): Promise<RiskAssessment>;
  /** Counts the vehicles inside `boundary` (only needed for new outlines). */
  recount?(
    site: { lat: number; lon: number; detection?: DetectionResult },
    boundary: BoundaryResult,
    parameters: RiskParameters,
  ): Promise<DetectionResult>;
}

/** The site's risk on its stored inputs with `change` applied. */
export function scoreSite(
  site: RecomputableSite,
  parameters: RiskParameters,
  deps: Pick<RecomputeDeps, "score">,
  change: SiteChange = {},
): Promise<RiskAssessment> {
  return deps.score(
    riskInputsOf(site, change),
    siteRiskParameters(site, parameters),
  );
}

/**
 * Boundary → count → risk for one site. With a new boundary and a
 * `recount`, the vehicles inside it are counted again first (manual
 * corrections kept); otherwise the stored count is scored. Returns the
 * detection only when it was recounted.
 */
export async function recomputeSite(
  site: RecomputableSite,
  change: SiteChange,
  parameters: RiskParameters,
  deps: RecomputeDeps,
): Promise<{ detection?: DetectionResult; risk: RiskAssessment }> {
  if (change.boundary && deps.recount && !("detection" in change)) {
    const detection = withManualCount(
      await deps.recount(site, change.boundary, parameters),
      site.detection,
    );
    const risk = await scoreSite(site, parameters, deps, {
      ...change,
      detection,
    });
    return { detection, risk };
  }
  return { risk: await scoreSite(site, parameters, deps, change) };
}
