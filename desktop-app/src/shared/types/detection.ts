/** Vehicle detection results, manual review points and image timelines. */
import { z } from "zod";
import { ImagerySelectionSchema } from "../imagery-sources";
import { RiskEvidenceSchema } from "./evidence";

// --- Vehicle detection ------------------------------------------------------

/**
 * Legacy model classes accepted when loading older sessions. New detection
 * results normalize every supported class to `car` for underwriting.
 */
export const VEHICLE_CLASSES = ["car", "van", "truck", "bus"] as const;
export const VehicleClassSchema = z.enum(VEHICLE_CLASSES);
export type VehicleClass = z.infer<typeof VehicleClassSchema>;

export const DetectionBoxSchema = z.object({
  // Normalized canvas coordinates [0..1] (origin top left)
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  score: z.number(),
  classLabel: VehicleClassSchema.optional(),
  // Geographic center point of the box (if georeferenced)
  lon: z.number().optional(),
  lat: z.number().optional(),
  /**
   * Georeferenced corners of the (possibly rotated) box as [lon, lat], in
   * drawing order. Only display geometry: counts and risk use the center.
   * Missing on detections saved before the map could draw boxes.
   */
  corners: z
    .array(z.tuple([z.number(), z.number()]))
    .length(4)
    .optional(),
});
export type DetectionBox = z.infer<typeof DetectionBoxSchema>;

/** A manually added or removed vehicle location on the map. */
export const ManualVehiclePointSchema = z.object({
  lat: z.number(),
  lon: z.number(),
});
export type ManualVehiclePoint = z.infer<typeof ManualVehiclePointSchema>;

export const ClassCountsSchema = z.object({
  car: z.number().int().nonnegative(),
  // Kept for backwards compatibility with sessions created before the
  // product switched to one generic vehicle category.
  van: z.number().int().nonnegative(),
  truck: z.number().int().nonnegative(),
  bus: z.number().int().nonnegative(),
});
export type ClassCounts = z.infer<typeof ClassCountsSchema>;

export const DetectionEvaluationSchema = z.object({
  dataset: z.string(),
  evaluatedSamples: z.number().int().nonnegative(),
  countMae: z.number().nonnegative(),
  countBias: z.number(),
  within10PctRate: z.number().min(0).max(1),
  evaluatedAt: z.string(),
});
export type DetectionEvaluation = z.infer<typeof DetectionEvaluationSchema>;

/** Machine count on one archived image of the lot (Esri Wayback). */
export const VehicleTimelineCountSchema = z.object({
  candidateId: z.string(),
  capturedAt: z.string().nullable(),
  resolutionM: z.number().nullable(),
  /** Wayback version the image was taken from. */
  publishedAt: z.string().optional(),
  vehicleCount: z.number().int().nonnegative(),
  /**
   * Whether building footprints were at hand to drop roof detections. Without
   * them the count is not comparable with masked ones (absent: older counts).
   */
  roofMask: z.boolean().optional(),
  /** Share of image tiles that loaded; below 1 part of the lot was blank. */
  tileCoverage: z.number().min(0).max(1).optional(),
  /**
   * Zoom the image was captured at; below the image's own zoom the capture
   * fell back to a coarser level (too many tiles failed).
   */
  zoom: z.number().int().optional(),
  /**
   * The count at each threshold of `VehicleTimeline.thresholds`, clipped to
   * the boundary and roof-masked like `vehicleCount` (absent: counted
   * before thresholds were swept).
   */
  thresholdCounts: z.array(z.number().int().nonnegative()).optional(),
});
export type VehicleTimelineCount = z.infer<typeof VehicleTimelineCountSchema>;

/**
 * Vehicle counts on several dated images of the same lot. The exposure and
 * the point EAL use the single count above; the hail EAL detail derives a
 * range from these counts (`HailEalDetail.stockRange`).
 */
export const VehicleTimelineSchema = z.object({
  counts: z.array(VehicleTimelineCountSchema),
  median: z.number().nonnegative(),
  min: z.number().int().nonnegative(),
  max: z.number().int().nonnegative(),
  computedAt: z.string(),
  /**
   * Base confidence thresholds every image was counted at, ascending, from
   * one detector run per image. Lets a view recount at another threshold
   * without the detector (`timelineAtThreshold`).
   */
  thresholds: z.array(z.number().min(0).max(1)).optional(),
  /**
   * The threshold behind `vehicleCount`, median, minimum and maximum: the
   * one the analysis itself uses. The risk model reads only these.
   */
  threshold: z.number().min(0).max(1).optional(),
});
export type VehicleTimeline = z.infer<typeof VehicleTimelineSchema>;

/**
 * A detected vehicle of a threshold sweep: the box, plus the sweep
 * thresholds it is counted at (after boundary filter and roof mask), as a
 * bitset over `VehicleSweep.thresholds`, 32 thresholds per word.
 */
export const VehicleSweepBoxSchema = DetectionBoxSchema.extend({
  kept: z.array(z.number().int().min(0).max(0xffffffff)).max(8),
});
export type VehicleSweepBox = z.infer<typeof VehicleSweepBoxSchema>;

/**
 * One image counted at every sweep threshold, for the map's threshold
 * preview. A view: it is not stored with the site.
 */
export const VehicleSweepSchema = z.object({
  /** Base thresholds, ascending. */
  thresholds: z.array(z.number().min(0).max(1)).min(1).max(256),
  /** The analysis's own threshold; one of `thresholds`. */
  threshold: z.number().min(0).max(1),
  /** Every box counted at one threshold at least. */
  boxes: z.array(VehicleSweepBoxSchema),
  /** The count at each threshold, in the order of `thresholds`. */
  counts: z.array(z.number().int().nonnegative()),
  /** The image counted on. */
  imagery: ImagerySelectionSchema.optional(),
});
export type VehicleSweep = z.infer<typeof VehicleSweepSchema>;

/** A square image capture: its centre and half width. */
export const CaptureFrameSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
  radiusM: z.number().positive().max(1_000),
});
export type CaptureFrame = z.infer<typeof CaptureFrameSchema>;

export const DetectionResultSchema = z.object({
  vehicleCount: z.number().int().nonnegative(),
  /** Optional human-reviewed count used for underwriting calculations. */
  manualVehicleCount: z.number().int().nonnegative().optional(),
  confidence: z.number().min(0).max(1),
  model: z.string(),
  classCounts: ClassCountsSchema.optional(),
  inferenceMs: z.number().optional(),
  boxes: z.array(DetectionBoxSchema).optional(),
  /** Points added by an underwriter during map-based detection review. */
  manualVehiclePoints: z.array(ManualVehiclePointSchema).optional(),
  /** Machine points hidden by an underwriter during map-based review. */
  manualVehicleRemovedPoints: z.array(ManualVehiclePointSchema).optional(),
  evidence: RiskEvidenceSchema.optional(),
  evaluation: DetectionEvaluationSchema.optional(),
  /** Imagery the vehicles were counted on: source, capture date, alternatives. */
  imagery: ImagerySelectionSchema.optional(),
  /** Counts on earlier images of the lot, when requested. */
  timeline: VehicleTimelineSchema.optional(),
  /**
   * The roof mask applied to this count: footprint sources and how many
   * detections it removed (absent: no footprints, or an older count).
   */
  roofMask: z
    .object({
      sources: z.string(),
      removed: z.number().int().nonnegative(),
    })
    .optional(),
  /**
   * The capture the vehicles were counted on. A recount takes the same one:
   * another frame cuts the detector's windows elsewhere and finds a few
   * vehicles more or fewer in the very same lot. Absent on older counts.
   */
  capture: CaptureFrameSchema.optional(),
});
export type DetectionResult = z.infer<typeof DetectionResultSchema>;
