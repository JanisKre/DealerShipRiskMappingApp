import { METRES_PER_DEGREE } from "./geo";
import { z } from "zod";

/**
 * Building footprints around the selected site, as the roof mask of the
 * vehicle count sees them (main/services/imagery/detection/roof-mask.ts). A display
 * aid that explains why detections on roofs were removed; it changes no
 * count and no risk figure. Methodology: docs/official-buildings.md,
 * "Map overlay".
 */

/**
 * - `roof`: detections on it are removed from the count,
 * - `parking`: a car park by cadastral function or OSM tag, never masked,
 * - `deck`: a roof whose detections are kept because they are packed like
 *   on a parking deck,
 * - `canopy`: roof beyond a footprint (canopy, overhang) found in height
 *   data; drawn only, the mask does not use it
 *   (main/services/imagery/detection/roof-extension.ts).
 */
export const BUILDING_OVERLAY_ROLES = [
  "roof",
  "parking",
  "deck",
  "canopy",
] as const;
export const BuildingOverlayRoleSchema = z.enum(BUILDING_OVERLAY_ROLES);
export type BuildingOverlayRole = z.infer<typeof BuildingOverlayRoleSchema>;

/**
 * The sources a lookup asks: footprints from the building tiles, the
 * state's service and OSM, and the state's height models for canopies.
 */
export const BUILDING_OVERLAY_SOURCES = [
  "tiles",
  "state",
  "osm",
  "heights",
] as const;
export const BuildingOverlaySourceSchema = z.enum(BUILDING_OVERLAY_SOURCES);
export type BuildingOverlaySource = z.infer<typeof BuildingOverlaySourceSchema>;

/**
 * Longest wait one lookup may ask for (Overpass's own budget is 60 s). A
 * lookup answers as soon as a source the caller does not have yet has
 * answered, so this only bounds the wait for the slowest one.
 */
export const BUILDING_OVERLAY_MAX_WAIT_MS = 60_000;

/** Smallest and largest area (half side, metres) one lookup may cover. */
export const BUILDING_OVERLAY_MIN_RADIUS_M = 250;
export const BUILDING_OVERLAY_MAX_RADIUS_M = 600;

/** Most stored vehicle points one request may carry (IPC guard). */
export const MAX_BUILDING_OVERLAY_VEHICLES = 5_000;
/** Most footprints one answer may carry; a dense city block stays below. */
export const MAX_BUILDING_OVERLAY_BUILDINGS = 3_000;

const LonLatSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
const RingSchema = z.array(LonLatSchema).min(4).max(5_000);

export const BuildingOverlayRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** The site's stored machine detections (box centres), for the deck rule. */
  vehicles: z.array(LonLatSchema).max(MAX_BUILDING_OVERLAY_VEHICLES),
  /**
   * Sources whose answer the caller already has. The lookup answers when
   * one of the others has answered, or after `waitMs`.
   */
  have: z
    .array(BuildingOverlaySourceSchema)
    .max(BUILDING_OVERLAY_SOURCES.length),
  /** Longest wait for a new answer. */
  waitMs: z.number().int().min(0).max(BUILDING_OVERLAY_MAX_WAIT_MS),
  /** Half side of the area to cover: the lot with a margin. */
  radiusM: z
    .number()
    .min(BUILDING_OVERLAY_MIN_RADIUS_M)
    .max(BUILDING_OVERLAY_MAX_RADIUS_M),
});
export type BuildingOverlayRequest = z.infer<
  typeof BuildingOverlayRequestSchema
>;

export const BuildingOverlayBuildingSchema = z.object({
  ring: RingSchema,
  /** Courtyards: open ground inside the footprint, not masked. */
  holes: z.array(RingSchema).max(100).optional(),
  /**
   * OSM, the nationwide building tiles (BKG), the state's own service, or
   * (canopies) the state's height models.
   */
  source: z.enum(["osm", "bkg", "state", "heights"]),
  role: BuildingOverlayRoleSchema,
  /** Building function as the cadastre names it, where known. */
  label: z.string().max(80).optional(),
});
export type BuildingOverlayBuilding = z.infer<
  typeof BuildingOverlayBuildingSchema
>;

/**
 * `answered`, `missing` (unreachable, or no service for this place), or
 * `pending` (not in within the wait; the request carries on).
 */
export const BuildingOverlaySourceStatusSchema = z.enum([
  "answered",
  "missing",
  "pending",
]);
export type BuildingOverlaySourceStatus = z.infer<
  typeof BuildingOverlaySourceStatusSchema
>;

export const BuildingOverlaySchema = z.object({
  buildings: z
    .array(BuildingOverlayBuildingSchema)
    .max(MAX_BUILDING_OVERLAY_BUILDINGS),
  /** What each source answered within the wait. */
  sources: z.object({
    tiles: BuildingOverlaySourceStatusSchema,
    state: BuildingOverlaySourceStatusSchema,
    osm: BuildingOverlaySourceStatusSchema,
    /** `answered` also where no state service exists: nothing is missing. */
    heights: BuildingOverlaySourceStatusSchema,
  }),
  /** State whose own building service answered, null when none did. */
  stateName: z.string().max(200).nullable(),
  /** Required attributions of the official footprints drawn. */
  attributions: z.array(z.string().max(200)).max(5),
  /**
   * Stored detections of the site that lie on a roof drawn here: the mask
   * of their count lacked that footprint, and a new count would remove them.
   */
  vehiclesOnRoofs: z.number().int().nonnegative(),
  /** The cadastre capped its answer: some buildings may be missing. */
  truncated: z.boolean(),
  /** Half side of the area covered. */
  radiusM: z.number().positive(),
});
export type BuildingOverlay = z.infer<typeof BuildingOverlaySchema>;

/** Beyond the farthest point of the lot, so its surroundings are drawn too. */
const RADIUS_MARGIN_M = 60;

/**
 * Half side of the area the overlay covers for a site: far enough to hold
 * every given point of the lot (boundary corners, counted vehicles) plus a
 * margin, within the limits one lookup may ask for.
 */
export function buildingOverlayRadiusM(
  lat: number,
  lon: number,
  points: readonly (readonly [number, number])[],
): number {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  let reach = 0;
  for (const [pLon, pLat] of points) {
    reach = Math.max(
      reach,
      Math.abs(pLon - lon) * METRES_PER_DEGREE * cosLat,
      Math.abs(pLat - lat) * METRES_PER_DEGREE,
    );
  }
  return Math.min(
    BUILDING_OVERLAY_MAX_RADIUS_M,
    Math.max(BUILDING_OVERLAY_MIN_RADIUS_M, Math.ceil(reach + RADIUS_MARGIN_M)),
  );
}
