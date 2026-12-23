import { z } from "zod";
import {
  BoundaryResultSchema,
  DealershipInputSchema,
  DetectionResultSchema,
  HailZoneSchema,
  type AnalyzedDealership,
  type DealershipInput,
  type RiskParameters,
} from "./types";
import { haversineM } from "./geo";
import { recomputeSite, scoreSite, type RecomputeDeps } from "./recompute-site";

/**
 * Re-analysis of a site that is already in the portfolio: the analysis runs
 * again (boundary sources, imagery, detection, hazard), but a human's
 * corrections survive it (docs/boundary-improvement-plan.md P7):
 *
 * - a manual or confirmed boundary is kept; vehicles are counted and the
 *   risk scored on it, with the hazard inputs of the new run;
 * - the underwriter's manual count and map points are kept, and the risk is
 *   scored with that count;
 * - a site that stands only near its address may be found elsewhere by the
 *   run: a count made at the old place is then not carried over;
 * - if counting or scoring on the kept inputs fails, the site keeps its
 *   previous count and risk (`recountError`), never the fresh detection's
 *   next to the kept boundary.
 *
 * Notes, the review decision, site answers, the history, a stored
 * website, hand counts, earlier outlines and the AI commentary (stored,
 * but outdated once the risk changed) are the window's state and are put
 * back when the result is stored (renderer store, `storeReanalysis`).
 *
 * The window's single-site re-analysis and the main-process job
 * (analysis-queue.service.ts) both run `keepCorrections`, bound to their
 * own recount and score calls.
 */

/** The underwriter's manual count and map points of a detection. */
export const ManualCountSchema = DetectionResultSchema.pick({
  manualVehicleCount: true,
  manualVehiclePoints: true,
  manualVehicleRemovedPoints: true,
});
export type ManualCount = z.infer<typeof ManualCountSchema>;

/** What a re-analysis keeps of the stored site (see module doc). */
export const ReanalysisKeepSchema = z.object({
  /** A manual or confirmed boundary: the run counts and scores on it. */
  boundary: BoundaryResultSchema.optional(),
  /** The outline before the manual edit, kept for "revert". */
  boundaryBeforeManualEdit: BoundaryResultSchema.optional(),
  manual: ManualCountSchema.optional(),
  /**
   * Where the count was made, for a site that stands only near its address:
   * the run may find the house elsewhere, and the count stays behind then.
   */
  manualAt: z
    .object({
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
    })
    .optional(),
  /** Hail zone scored on the kept boundary when the run finds none. */
  hailZone: HailZoneSchema.optional(),
});
export type ReanalysisKeep = z.infer<typeof ReanalysisKeepSchema>;

/** One site of a re-analysis job: its input and what the run keeps. */
export const ReanalysisRequestSchema = z.object({
  input: DealershipInputSchema,
  keep: ReanalysisKeepSchema,
});
export type ReanalysisRequest = z.infer<typeof ReanalysisRequestSchema>;

const INPUT_KEYS = Object.keys(DealershipInputSchema.shape) as Array<
  keyof DealershipInput
>;

/**
 * The analysis input of a stored site: only the input fields, so the
 * detection boxes and outlines do not travel over IPC with it.
 */
export function analysisInputOf(site: DealershipInput): DealershipInput {
  const input: Record<string, unknown> = {};
  for (const key of INPUT_KEYS) {
    if (site[key] !== undefined) input[key] = site[key];
  }
  return input as DealershipInput;
}

/** Whether a re-analysis keeps the site's boundary. */
export function keepsBoundary(
  site: Pick<AnalyzedDealership, "boundary">,
): boolean {
  return (
    site.boundary?.source === "manual" || site.boundary?.confirmedAt != null
  );
}

/** What a re-analysis of `site` keeps. */
export function reanalysisKeepOf(site: AnalyzedDealership): ReanalysisKeep {
  const detection = site.detection;
  const manual: ManualCount = {
    ...(detection?.manualVehicleCount != null
      ? { manualVehicleCount: detection.manualVehicleCount }
      : {}),
    ...(detection?.manualVehiclePoints
      ? { manualVehiclePoints: detection.manualVehiclePoints }
      : {}),
    ...(detection?.manualVehicleRemovedPoints
      ? { manualVehicleRemovedPoints: detection.manualVehicleRemovedPoints }
      : {}),
  };
  const boundary = keepsBoundary(site) ? site.boundary : undefined;
  return {
    ...(boundary ? { boundary } : {}),
    ...(boundary && site.boundaryBeforeManualEdit
      ? { boundaryBeforeManualEdit: site.boundaryBeforeManualEdit }
      : {}),
    ...(Object.keys(manual).length > 0
      ? {
          manual,
          ...(site.positionImprecise && !boundary
            ? { manualAt: { lat: site.lat, lon: site.lon } }
            : {}),
        }
      : {}),
    ...(boundary && site.hailZone != null ? { hailZone: site.hailZone } : {}),
  };
}

/** The re-analysis request of a stored site. */
export function reanalysisRequestOf(
  site: AnalyzedDealership,
): ReanalysisRequest {
  const input = analysisInputOf(site);
  // A boundary the user drew or confirmed settles where the site is: the
  // address is not looked up again.
  if (keepsBoundary(site)) delete input.positionImprecise;
  return { input, keep: reanalysisKeepOf(site) };
}

export interface KeptReanalysis {
  site: AnalyzedDealership;
  /**
   * Counting or scoring on the kept inputs failed: the window stores the
   * site's previous detection and risk with this error.
   */
  recountError?: string;
}

/** A run that moves the site this far has found another lot. */
const SAME_LOT_M = 30;

/** Whether the hand count still describes the place the run analysed. */
function countStays(
  result: Pick<AnalyzedDealership, "lat" | "lon">,
  keep: ReanalysisKeep,
): boolean {
  return (
    !keep.manualAt ||
    haversineM(keep.manualAt.lat, keep.manualAt.lon, result.lat, result.lon) <=
      SAME_LOT_M
  );
}

function isAbort(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error != null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * Puts what a re-analysis keeps back into the fresh `result` (see module
 * doc). A cancel (AbortError) is passed on, not turned into a failed count.
 */
export async function keepCorrections(
  result: AnalyzedDealership,
  keep: ReanalysisKeep,
  parameters: RiskParameters,
  deps: RecomputeDeps,
): Promise<KeptReanalysis> {
  const manual = countStays(result, keep) ? keep.manual : undefined;
  const detection =
    result.detection && manual
      ? { ...result.detection, ...manual }
      : result.detection;
  let site: AnalyzedDealership = { ...result, detection };
  try {
    if (keep.boundary) {
      site = {
        ...site,
        boundary: keep.boundary,
        boundaryBeforeManualEdit: keep.boundaryBeforeManualEdit,
      };
      // Boundary → count → risk on the kept outline, with the hazard
      // inputs this run resolved.
      const recomputed = await recomputeSite(
        site,
        {
          boundary: keep.boundary,
          natCat: result.natCat,
          hailZone: result.hailZone ?? keep.hailZone,
        },
        parameters,
        deps,
      );
      return {
        site: {
          ...site,
          detection: recomputed.detection ?? site.detection,
          risk: recomputed.risk,
        },
      };
    }
    // The run scored its own count; the stored manual count is the one
    // the risk uses (`effectiveVehicleCount`).
    if (manual?.manualVehicleCount != null && detection) {
      return {
        site: { ...site, risk: await scoreSite(site, parameters, deps) },
      };
    }
    return { site };
  } catch (error) {
    if (isAbort(error)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return { site, recountError: message.slice(0, 2_000) };
  }
}
