/** Lot boundary results, candidates, quality signals and geometries. */
import { z } from "zod";
import { RiskEvidenceSchema } from "./evidence";

// --- Boundary -------------------------------------------------------------

export const BoundarySourceSchema = z.enum([
  "alkis",
  "osm",
  "overture",
  "aerial",
  /** Multi-source evidence fusion — the union several sources each describe partly. */
  "fused",
  "synthetic",
  "manual",
]);
export type BoundarySource = z.infer<typeof BoundarySourceSchema>;

/** What the polygon represents; a parcel/building is not automatically a lot. */
export const BoundaryGeometryRoleSchema = z.enum([
  "parcel",
  "building",
  "parkingSurface",
  "operationalLot",
  "synthetic",
]);
export type BoundaryGeometryRole = z.infer<typeof BoundaryGeometryRoleSchema>;

export const BoundaryPointRelationSchema = z.enum([
  "inside",
  "near",
  "outside",
  "unknown",
]);
export type BoundaryPointRelation = z.infer<typeof BoundaryPointRelationSchema>;

/**
 * Fine-grained outcome of asking one evidence source, so "no data here" (a
 * real, cacheable answer) is never confused with "could not ask" (which must
 * not silently reduce confidence or get cached as an absence).
 */
export const SourceStatusSchema = z.enum([
  /** The source was not asked for this result. */
  "notQueried",
  /** Answered with usable data. */
  "success",
  /** Answered successfully; nothing found at this location. */
  "successEmpty",
  /** Answered, but the response was capped/paginated before completion. */
  "partial",
  /** Reachable in principle, but this attempt failed (network, rate limit, breaker open). */
  "transientFailure",
  /** No service of this kind covers this location at all. */
  "unsupportedHere",
]);
export type SourceStatus = z.infer<typeof SourceStatusSchema>;

/** Lot boundary detection engine. See `Settings.boundaryEngine`. */
export const BoundaryEngineSchema = z.enum(["legacy", "fused", "cascade"]);
export type BoundaryEngine = z.infer<typeof BoundaryEngineSchema>;

/**
 * One evidence source's contribution to a fused boundary. Kept per-layer so a
 * reviewer can see *why* a polygon has the shape it has, and which sources were
 * unavailable when it was produced.
 */
export const BoundaryEvidenceLayerSchema = z.object({
  /** Stable slug, e.g. "osm-fence", "alkis-parcel", "yolo-vehicles". */
  layer: z.string().min(1).max(48),
  source: z.string().min(1).max(120),
  /** Signed score weight applied per covered cell; barriers use 0. */
  weight: z.number(),
  /** Grid cells this layer touched — 0 means "queried but contributed nothing". */
  cells: z.number().nonnegative(),
  available: z.boolean(),
  /** Richer than `available`: distinguishes empty/partial/unreachable/unsupported. */
  status: SourceStatusSchema.optional(),
  limitation: z.string().max(200).optional(),
});
export type BoundaryEvidenceLayer = z.infer<typeof BoundaryEvidenceLayerSchema>;

/** Why region growing stopped; anything but "exhausted" means the lot was truncated. */
export const BoundaryGrowthStopSchema = z.enum([
  "exhausted",
  "areaCap",
  "radiusCap",
]);
export type BoundaryGrowthStop = z.infer<typeof BoundaryGrowthStopSchema>;

/**
 * Conditions the boundary engine (or the analysis) found that send a result
 * to review on their own, independent of its confidence.
 * - cadastreIncomplete: the cadastre answered, but the parcel at the point
 *   is missing.
 * - noLotAtPoint: vehicles were detected, but none form a lot at the point —
 *   the point may not be where the dealership is.
 * - winterImagery: the image was taken in winter; long shadows hide vehicles.
 * - anchorOffLot: the parcel at the point holds little of the vehicle lot —
 *   the point may be on a neighbouring plot. Since cascade v17: the site
 *   was started at the dealership's address across the road instead of at
 *   the point (cascade v15 and earlier set it as above; v16 not at all).
 * - staleImagery: the image is older than the review limit; the site may
 *   have changed since.
 * - pointOffSite: the point lies in woodland or open land with no building
 *   or vehicles near it — its position is almost certainly wrong.
 * Since cascade v18:
 * - addressImprecise: the geocoder knew only the street or the town, and
 *   the outline holds no parcel with the address.
 * - otherAddress: most of the outline carries other house numbers than the
 *   dealership's, next to a parcel with its own.
 * - noBuilding: buildings are known here, but none stands in the outline.
 * - roofVehicles: many vehicles inside the outline were left out because
 *   they stand on a building footprint.
 * - sourcesMissing: building footprints or the cadastre's address and
 *   land-use layer did not answer; the outline was decided without them.
 * Since cascade v19:
 * - cadastreUnavailable: the cadastre did not answer at all; the outline
 *   follows from the vehicles alone or is the circle.
 * - addressAmbiguous: the geocoder found a second place that matches the
 *   address about as well.
 * - addressElsewhere: a parcel with the dealership's house number lies
 *   outside the outline and holds a clearly larger vehicle lot.
 * Since cascade v20:
 * - osmMissing: OpenStreetMap had not answered where only its buildings or
 *   its dealer area could decide; a later analysis may differ.
 */
export const BoundaryReviewFlagSchema = z.enum([
  "cadastreIncomplete",
  "noLotAtPoint",
  "winterImagery",
  "anchorOffLot",
  "staleImagery",
  "pointOffSite",
  "addressImprecise",
  "otherAddress",
  "noBuilding",
  "roofVehicles",
  "sourcesMissing",
  "cadastreUnavailable",
  "addressAmbiguous",
  "addressElsewhere",
  "osmMissing",
]);
export type BoundaryReviewFlag = z.infer<typeof BoundaryReviewFlagSchema>;

/**
 * Explainable quality signals used for ranking and underwriting review.
 *
 * Everything below `reasons` is produced only by the fusion engine and is
 * therefore optional: sessions saved by earlier versions must keep parsing
 * unchanged, and the review rule must not fire on a field that is simply absent.
 */
export const BoundaryQualitySchema = z.object({
  geometryValid: z.boolean(),
  pointRelation: BoundaryPointRelationSchema,
  pointDistanceM: z.number().nonnegative().optional(),
  sourceAgreement: z.number().min(0).max(1),
  /**
   * Whether an outline from another dataset was there to compare with. A
   * `sourceAgreement` of 0 means "no overlap" only then. Absent in results
   * stored before it was recorded.
   */
  sourcesCompared: z.boolean().optional(),
  areaPlausibility: z.number().min(0).max(1),
  boundaryFit: z.number().min(0).max(1),
  top2Margin: z.number().min(0).max(1).optional(),
  reasons: z.array(z.string()).default([]),
  /** Per-source contributions to the fused geometry. */
  layers: z.array(BoundaryEvidenceLayerSchema).max(32).optional(),
  /** Bumped whenever fusion scoring changes, so cached results can be retired. */
  fusionVersion: z.number().int().nonnegative().optional(),
  /** Share of the outline backed by a physical or legal edge, not a colour threshold. */
  barrierSupport: z.number().min(0).max(1).optional(),
  /** Distance between the geocoded anchor and the growth seed. */
  anchorShiftM: z.number().nonnegative().optional(),
  cadastreSnapped: z.boolean().optional(),
  parcelCount: z.number().int().nonnegative().optional(),
  vehiclesInside: z.number().int().nonnegative().optional(),
  /** Vehicles just outside the ring — a strong sign the lot was clipped. */
  vehiclesOutsideNearby: z.number().int().nonnegative().optional(),
  /** Vehicles the cascade counted as the lot at the point (stage 1 or 2). */
  lotVehicles: z.number().int().nonnegative().optional(),
  /** Review conditions found by the engine or the analysis. */
  reviewFlags: z.array(BoundaryReviewFlagSchema).max(16).optional(),
  stoppedBy: BoundaryGrowthStopSchema.optional(),
  /** Engine selected by settings at the time of this result. */
  requestedEngine: BoundaryEngineSchema.optional(),
  /** Engine that actually produced this polygon — may differ from requested on fallback. */
  usedEngine: BoundaryEngineSchema.optional(),
  /** Set when `usedEngine` differs from `requestedEngine`: why fusion was not used. */
  fallbackReason: z.string().max(200).optional(),
  /** Version of whichever pipeline (`usedEngine`) produced this result, for rollback/diagnosis. */
  resultVersion: z.number().int().nonnegative().optional(),
  /**
   * The search space was expanded (P3) up to its budget and still hit the
   * radius cap — there may be supported evidence this result did not reach.
   */
  possiblyIncomplete: z.boolean().optional(),
  /** Source-cascade stage (1–5) that produced the result; see boundary/cascade.ts. */
  cascadeStage: z.number().int().min(1).max(5).optional(),
});
export type BoundaryQuality = z.infer<typeof BoundaryQualitySchema>;

// GeoJSON polygon (rings of [lon, lat] pairs). Keeping holes makes an edited
// operational lot faithfully represent courtyards, ponds and excluded yards.
export const PolygonSchema = z.object({
  type: z.literal("Polygon"),
  coordinates: z
    .array(z.array(z.tuple([z.number(), z.number()])).min(4))
    .min(1),
});
export type Polygon = z.infer<typeof PolygonSchema>;

/** GeoJSON multipart geometry for operational sites split by a public road. */
export const MultiPolygonSchema = z.object({
  type: z.literal("MultiPolygon"),
  coordinates: z
    .array(z.array(z.array(z.tuple([z.number(), z.number()])).min(4)).min(1))
    .min(1),
});
export type MultiPolygon = z.infer<typeof MultiPolygonSchema>;

export const BoundaryGeometrySchema = z.union([
  PolygonSchema,
  MultiPolygonSchema,
]);
export type BoundaryGeometry = z.infer<typeof BoundaryGeometrySchema>;

/** A geometry considered during automatic boundary resolution. */
export const BoundaryCandidateSchema = z.object({
  source: BoundarySourceSchema,
  role: BoundaryGeometryRoleSchema.optional(),
  provider: z.string().optional(),
  polygon: BoundaryGeometrySchema,
  areaSqm: z.number().nonnegative(),
  confidence: z.number().min(0).max(1),
  label: z.string().optional(),
  quality: BoundaryQualitySchema.optional(),
  evidence: RiskEvidenceSchema.optional(),
  /** Vehicles inside it on the image of the analysis (since cascade v19). */
  vehicleCount: z.number().int().nonnegative().optional(),
});
export type BoundaryCandidate = z.infer<typeof BoundaryCandidateSchema>;

export const BoundaryResultSchema = z.object({
  source: BoundarySourceSchema,
  role: BoundaryGeometryRoleSchema.optional(),
  provider: z.string().optional(),
  gersId: z.string().optional(),
  label: z.string().optional(),
  polygon: BoundaryGeometrySchema,
  areaSqm: z.number().nonnegative(),
  confidence: z.number().min(0).max(1),
  quality: BoundaryQualitySchema.optional(),
  evidence: RiskEvidenceSchema.optional(),
  /** Alternative geometries retained for human review and future fusion. */
  candidates: z.array(BoundaryCandidateSchema).max(10).optional(),
  /** True when the result should be checked before it is used for underwriting. */
  reviewRequired: z.boolean().optional(),
  /** ISO timestamp of the user's visual confirmation that the geometry covers the lot. */
  confirmedAt: z.string().datetime().optional(),
});
export type BoundaryResult = z.infer<typeof BoundaryResultSchema>;

/**
 * The lot's outline in an earlier period, drawn by the user on an archived
 * image: the image series counts images taken before `until` inside it
 * instead of today's outline. Only the series reads it; the risk model
 * keeps today's outline.
 */
export const BoundaryPeriodSchema = z.object({
  /** Images taken before this date (YYYY-MM-DD) are counted inside it. */
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  polygon: BoundaryGeometrySchema,
  areaSqm: z.number().nonnegative(),
  createdAt: z.string(),
});
export type BoundaryPeriod = z.infer<typeof BoundaryPeriodSchema>;

/** Earlier outlines kept per site. */
export const BOUNDARY_PERIODS_MAX = 12;
