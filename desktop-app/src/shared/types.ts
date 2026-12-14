import { AgentGatewaySettingsSchema } from "./agent-gateway";
import { AiLogRetentionSchema } from "./ai-log";
import { AiCommentarySchema } from "./ai-commentary";
import { LlmCapabilitiesSchema } from "./llm-capabilities";
import { MCP_CLIENT_MAX_SERVERS, McpServerConfigSchema } from "./mcp-client";
import { z } from "zod";
import { A2uiSurfaceSchema } from "./a2ui";
import {
  DEALERSHIP_HISTORY_SCHEMA_MAX,
  DEALERSHIP_NOTES_MAX_LENGTH,
  EDITOR_SHORT_NAME_MAX_LENGTH,
  REVIEW_REASON_MAX_LENGTH,
  HAIL_FREQUENCY_BY_ZONE,
  HAIL_SEVERITY_CLASSES,
} from "./constants";
import { ImagerySelectionSchema } from "./imagery-sources";
import { ImportColumnSchema } from "./import-fields";
import { isHttpWebsiteUrl, WEBSITE_SOURCES } from "./website";
import { SiteAnswersSchema } from "./site-questions";
import { HandCountsSchema } from "./hand-count";
import { DecisionSettingsSchema } from "./decision-engines";

/**
 * Domain types + Zod schemas, shared between main and renderer.
 * The Zod schemas are the single source of truth: runtime validation at the
 * IPC boundary + derived TypeScript types.
 */

// --- Perils ---------------------------------------------------------------

/**
 * Scored perils. Since screening-0.5.0 the app models hail only; storm,
 * lightning, snow, flood and heat were removed (see `docs/risk-model.md`).
 */
export const PERILS = ["hail"] as const;
export const PerilSchema = z.enum(PERILS);
export type Peril = z.infer<typeof PerilSchema>;

// --- Evidence / provenance -------------------------------------------------

/** Machine-readable provenance attached to calculated or imported data. */
export const RiskEvidenceSchema = z.object({
  source: z.string().min(1),
  retrievedAt: z.string(),
  dataVersion: z.string().optional(),
  spatialResolution: z.string().optional(),
  method: z.string().min(1),
  confidence: z.number().min(0).max(1),
  fallbackUsed: z.boolean().default(false),
  limitations: z.array(z.string()).default([]),
});
export type RiskEvidence = z.infer<typeof RiskEvidenceSchema>;

// --- Hail history (context only) ---------------------------------------

/** Hail days observed at one DWD weather station near a location. */
export const HailHistoryStationSchema = z.object({
  stationId: z.string().regex(/^\d{5}$/),
  name: z.string().max(120),
  state: z.string().max(60).optional(),
  distanceKm: z.number().nonnegative(),
  /** First and last year with enough valid observations. */
  firstYear: z.number().int(),
  lastYear: z.number().int(),
  yearsObserved: z.number().int().nonnegative(),
  hailDays: z.number().int().nonnegative(),
  /** Mean hail days per observed year. */
  hailDaysPerYear: z.number().nonnegative(),
  /** Most recent days with hail, newest first (YYYY-MM-DD). */
  recentHailDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(10),
  hailDaysByYear: z
    .array(z.object({ year: z.number().int(), days: z.number().int() }))
    .max(200),
  /** Every hail day in the observed years, oldest first (YYYY-MM-DD). */
  hailDates: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .max(10_000)
    .optional(),
});
export type HailHistoryStation = z.infer<typeof HailHistoryStationSchema>;

/**
 * Observed hail days at the nearest DWD stations. Context for the
 * underwriter only: it does not enter the hail EAL.
 */
export const HailHistorySchema = z.object({
  searchRadiusKm: z.number().positive(),
  stations: z.array(HailHistoryStationSchema).max(5),
  evidence: RiskEvidenceSchema,
});
export type HailHistory = z.infer<typeof HailHistorySchema>;

// --- Natural-catastrophe provider data -------------------------------------

/**
 * Providers queried through the app's hazard API contract (see
 * `docs/risk-model.md`). Vendor APIs are reached through a customer endpoint
 * that answers in that contract; `custom-api` is any other such endpoint.
 */
export const NAT_CAT_API_PROVIDERS = [
  "swissre-catnet",
  "munichre-lri",
  "moodys-li",
  "verisk-li",
  "custom-api",
] as const;
export const NatCatApiProviderSchema = z.enum(NAT_CAT_API_PROVIDERS);
export type NatCatApiProvider = z.infer<typeof NatCatApiProviderSchema>;

/**
 * Sources removed with the hail-only model: the ZÜRS Geo import and the
 * flood specialists only ever delivered flood and heavy-rain values.
 */
export const RETIRED_NAT_CAT_PROVIDERS = [
  "zuers-geo",
  "jba-flood",
  "fathom-flood",
] as const;

/** A normalized provider observation; rawValue preserves the source class/value. */
export const NatCatHazardSchema = z.object({
  /** Scored peril ("hail"); other values from an endpoint are not used. */
  peril: z.string().min(1).max(64),
  score: z.number().min(0).max(100),
  hazardValue: z.number().optional(),
  unit: z.string().min(1),
  rawValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
  returnPeriodYears: z.number().positive().optional(),
  annualExceedanceProbability: z.number().positive().max(1).optional(),
  /** Source of this value; set when an assessment combines several providers. */
  provider: NatCatApiProviderSchema.optional(),
});
export type NatCatHazard = z.infer<typeof NatCatHazardSchema>;

export const NatCatAssessmentSchema = z.object({
  /** `composite` = assessments saved by older builds that combined providers. */
  provider: z.enum([...NAT_CAT_API_PROVIDERS, "composite"]),
  retrievedAt: z.string(),
  dataVersion: z.string().optional(),
  spatialResolution: z.string().optional(),
  hazards: z.array(NatCatHazardSchema),
  /** Provider-specific classifications that are not directly scoreable. */
  attributes: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .default({}),
  evidence: RiskEvidenceSchema,
});
export type NatCatAssessment = z.infer<typeof NatCatAssessmentSchema>;

// --- Dealership (input data) ------------------------------------------

/**
 * One entry of a location's change history: what a person (or a new
 * analysis) changed, and when. Kept with the portfolio for traceability.
 */
export const DealershipChangeKindSchema = z.enum([
  "analyzed",
  "boundaryConfirmed",
  "boundaryChanged",
  "vehicleCountChanged",
  "vehiclesReviewed",
  "businessTypeChanged",
  /** The underwriter marked the location's open review points as checked. */
  "reviewed",
  /**
   * A contract field changed (by hand or by a renewal import): `field`
   * names it, `before`/`after` hold the old and new value.
   */
  "contractChanged",
  /** The underwriter's own review decision changed (`value` = new status). */
  "reviewStatusChanged",
]);
export type DealershipChangeKind = z.infer<typeof DealershipChangeKindSchema>;

/** Contract fields whose changes the history records (`contractChanged`). */
export const CONTRACT_FIELDS = [
  "assetValue",
  "productLimitEur",
  "deductibleEur",
  "insured",
  "group",
  "salesPartner",
  "subPortfolio",
  "contractId",
] as const;
export const ContractFieldSchema = z.enum(CONTRACT_FIELDS);
export type ContractField = z.infer<typeof ContractFieldSchema>;

/** A recorded value of a contract field: an amount, a flag or a text. */
const ChangeValueSchema = z.union([
  z.number(),
  z.boolean(),
  z.string().max(200),
]);

export const DealershipChangeSchema = z.object({
  at: z.string().max(40),
  kind: DealershipChangeKindSchema,
  /** Boundary provider/source, or "existing"/"new" for the business type. */
  value: z.string().max(80).optional(),
  /** Boundary area in m². */
  area: z.number().nonnegative().optional(),
  /** Vehicle count before and after. */
  from: z.number().int().nonnegative().optional(),
  to: z.number().int().nonnegative().optional(),
  /** The contract field a `contractChanged` entry is about. */
  field: ContractFieldSchema.optional(),
  /** Contract value before and after (absent = not set). */
  before: ChangeValueSchema.optional(),
  after: ChangeValueSchema.optional(),
  /**
   * Short name of whoever made the change (the "Kürzel" from the settings;
   * the app is single-user and has no identity of its own).
   */
  editor: z.string().max(EDITOR_SHORT_NAME_MAX_LENGTH).optional(),
  /** Why, when the underwriter gave a reason. */
  reason: z.string().max(REVIEW_REASON_MAX_LENGTH).optional(),
});
export type DealershipChange = z.infer<typeof DealershipChangeSchema>;

/**
 * The underwriter's review status of a site: still open, write it, write
 * it with conditions, decline. The app never sets it on its own.
 */
export const REVIEW_STATUSES = [
  "open",
  "write",
  "conditions",
  "decline",
] as const;
export const ReviewStatusSchema = z.enum(REVIEW_STATUSES);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

export const ReviewDecisionSchema = z.object({
  status: ReviewStatusSchema,
  reason: z.string().max(REVIEW_REASON_MAX_LENGTH).optional(),
  editor: z.string().max(EDITOR_SHORT_NAME_MAX_LENGTH).optional(),
  /** ISO timestamp of the decision. */
  at: z.string().max(40),
});
export type ReviewDecision = z.infer<typeof ReviewDecisionSchema>;

/** Origin of a stored dealership website (see `WEBSITE_SOURCES`). */
export const WebsiteSourceSchema = z.enum(WEBSITE_SOURCES);

export const DealershipInputSchema = z.object({
  // Bounded: a 200 000-character name or id reached the services before.
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(2_000),
  address: z.string().max(2_000).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  /**
   * Declared value (sum insured, "Versicherungssumme") of the vehicles on
   * site, EUR. Sets the exposure only while no vehicle count exists (see
   * `exposureSource`); with a count it is compared with the counted
   * exposure (`declaredVsCounted`).
   */
  assetValue: z.number().nonnegative().optional(),
  /**
   * Mean value per vehicle at this site (EUR). Overrides the portfolio's
   * `vehicleValueCarEur` for this site's exposure and severity cap
   * (`siteRiskParameters`); unset uses the parameter.
   */
  vehicleValueEur: z.number().positive().max(10_000_000).optional(),
  // --- Portfolio membership (underwriting) --------------------------------
  /** Already insured / part of the book (vs. new customer/prospect). */
  insured: z.boolean().optional(),
  /** Sales partner / agency through which the contract runs. */
  salesPartner: z.string().optional(),
  /** Sub-portfolio / segment for grouping & filtering. */
  subPortfolio: z.string().optional(),
  /** Group/corporate membership (multiple locations of one customer). */
  group: z.string().optional(),
  /**
   * Contract number or site id from the customer's own system (optional
   * import field). A stable key: a renewal file is matched by it first.
   */
  contractId: z.string().trim().max(80).optional(),
  /**
   * Product limit / maximum indemnity (EUR) — hard coverage cap per
   * location.
   */
  productLimitEur: z.number().nonnegative().optional(),
  /**
   * Deductible per loss event (EUR). The screening EAL stays gross; the
   * net view (`siteNetHail`) subtracts it per event before the maximum
   * indemnity caps the loss.
   */
  deductibleEur: z.number().nonnegative().optional(),
  /**
   * Free-text underwriting notes (observations, follow-ups). Never sent to
   * the LLM; exports include them only when the user opts in.
   */
  notes: z.string().max(DEALERSHIP_NOTES_MAX_LENGTH).optional(),
  /** ISO timestamp of the last notes change. */
  notesUpdatedAt: z.string().optional(),
  /**
   * The underwriter's own review decision for this site. A record of a
   * human decision, not a recommendation of the app; never sent to the LLM.
   */
  review: ReviewDecisionSchema.optional(),
  /**
   * Change history, oldest first. The store keeps the last
   * DEALERSHIP_HISTORY_MAX entries; the schema allows more so an older or
   * hand-edited portfolio still loads.
   */
  history: z
    .array(DealershipChangeSchema)
    .max(DEALERSHIP_HISTORY_SCHEMA_MAX)
    .optional(),
  /** Dealership website (absolute http(s) URL). */
  website: z
    .string()
    .refine(isHttpWebsiteUrl, "Website must be an http(s) URL")
    .optional(),
  /**
   * Where `website` came from: found automatically via OpenStreetMap,
   * entered by the underwriter ("manual"), or read from the imported
   * portfolio file ("import"). Manual and imported links are never
   * overwritten by an automatic lookup.
   */
  websiteSource: WebsiteSourceSchema.optional(),
  /** Hail assessment of the NatCat source chosen in the settings, if any. */
  natCat: NatCatAssessmentSchema.optional(),
});
export type DealershipInput = z.infer<typeof DealershipInputSchema>;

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
 * - cadastreIncomplete: the cadastre answer was capped and lacks the parcel
 *   at the point.
 * - noLotAtPoint: vehicles were detected, but none form a lot at the point —
 *   the point may not be where the dealership is.
 * - winterImagery: the image was taken in winter; long shadows hide vehicles.
 * - anchorOffLot: the parcel at the point holds little of the vehicle lot —
 *   the point may be on a neighbouring plot. Not set since cascade v16;
 *   kept so that stored results keep parsing.
 * - staleImagery: the image is older than the review limit; the site may
 *   have changed since.
 * - pointOffSite: the point lies in woodland or open land with no building
 *   or vehicles near it — its position is almost certainly wrong.
 */
export const BoundaryReviewFlagSchema = z.enum([
  "cadastreIncomplete",
  "noLotAtPoint",
  "winterImagery",
  "anchorOffLot",
  "staleImagery",
  "pointOffSite",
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
  reviewFlags: z.array(BoundaryReviewFlagSchema).max(8).optional(),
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

// --- Additional OSM info (location details from OpenStreetMap tags) -------

export const OsmDetailsSchema = z.object({
  name: z.string().optional(),
  /** shop=... or amenity=... of the nearest OSM object. */
  category: z.string().optional(),
  website: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  openingHours: z.string().optional(),
  brand: z.string().optional(),
  /** OSM `operator`: often the dealer group behind a branch. */
  operator: z.string().max(300).optional(),
  /** OSM `second_hand`: "only" (used cars only), "yes" or "no". */
  secondHand: z.string().max(20).optional(),
  /** OSM `service:vehicle:*=yes` keys, e.g. "repairs", "tyres". */
  vehicleServices: z.array(z.string().max(60)).max(20).optional(),
  address: z
    .object({
      road: z.string().optional(),
      houseNumber: z.string().optional(),
      postcode: z.string().optional(),
      city: z.string().optional(),
    })
    .optional(),
});
export type OsmDetails = z.infer<typeof OsmDetailsSchema>;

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
});
export type DetectionResult = z.infer<typeof DetectionResultSchema>;

export const PerilScoreSchema = z.object({
  peril: PerilSchema,
  score: z.number().min(0).max(100),
  hazardValue: z.number(),
  unit: z.string(),
});
export type PerilScore = z.infer<typeof PerilScoreSchema>;

/**
 * Peril scores; sessions saved before the hail-only model also carry storm,
 * lightning, snow, flood and heat scores, which are dropped when parsed.
 */
const PerilScoresSchema = z.preprocess(
  (value) =>
    Array.isArray(value)
      ? value.filter((score: { peril?: unknown }) =>
          (PERILS as readonly unknown[]).includes(score?.peril),
        )
      : value,
  z.array(PerilScoreSchema),
);

export const HailZoneSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
]);
export type HailZone = z.infer<typeof HailZoneSchema>;

/** One postcode area of the hail zone map overlay (simplified outline). */
export const HailZoneOverlayAreaSchema = z.object({
  postcode: z.string(),
  zone: HailZoneSchema,
  /** MultiPolygon coordinates: polygons → rings → [lon, lat]. */
  polygons: z.array(z.array(z.array(z.tuple([z.number(), z.number()])))),
});
export type HailZoneOverlayArea = z.infer<typeof HailZoneOverlayAreaSchema>;

export const HailZoneOverlaySchema = z.object({
  areas: z.array(HailZoneOverlayAreaSchema),
  /** Attribution and licence of the postcode outlines (OpenStreetMap, ODbL). */
  attribution: z.string(),
  /** Publication time of the outline data. */
  dataDate: z.string().nullable(),
});
export type HailZoneOverlay = z.infer<typeof HailZoneOverlaySchema>;

/**
 * Inputs of the hail EAL (`EAL = N × λ_z × Σ p_k·S_k`), kept with the result
 * so the figure stays traceable to its vehicle count and hail-zone source.
 */
/**
 * The hail EAL over the vehicle stock seen on several archived images of the
 * lot (`DetectionResult.timeline`). The point EAL keeps the current count;
 * this range shows how much a typical day differs (docs/risk-model.md,
 * "Stock range").
 */
export const HailStockRangeSchema = z.object({
  /** Archived images counted. */
  images: z.number().int().positive(),
  /** Oldest and newest capture date of the counted images, if known. */
  from: z.string().nullable(),
  to: z.string().nullable(),
  /** Vehicles (N) at the lowest, median and highest count. */
  vehiclesLow: z.number().nonnegative(),
  vehiclesMedian: z.number().nonnegative(),
  vehiclesHigh: z.number().nonnegative(),
  ealLow: z.number().nonnegative(),
  ealMedian: z.number().nonnegative(),
  ealHigh: z.number().nonnegative(),
  /**
   * True when the counts were scaled by manual ÷ machine count on the
   * analysed image, so they match a manually reviewed N.
   */
  scaledToManual: z.boolean(),
  /** Where the current N lies against the archived median. */
  snapshot: z.enum(["typical", "high", "low"]),
});
export type HailStockRange = z.infer<typeof HailStockRangeSchema>;

export const HailEalDetailSchema = z.object({
  /** Vehicles on site (N) before the roof-cover reduction. */
  vehicles: z.number().nonnegative(),
  /** Vehicles parked in the open: vehicles × exposure ratio. */
  exposedVehicles: z.number().nonnegative(),
  /** `estimated`: area ÷ m² per vehicle, no detection model ran. */
  vehicleSource: z.enum([
    "manual",
    "detected",
    "estimated",
    "assetValue",
    "none",
  ]),
  zone: HailZoneSchema,
  /** postcode table, licensed provider score, or estimated from weather data. */
  zoneSource: z.enum(["postcode", "provider", "estimated"]),
  /** λ_z: damaging hail events per year at the site. */
  frequency: z.number().nonnegative(),
  /** Σ p_k·S_k: expected loss per exposed vehicle and event (EUR). */
  meanSeverityEur: z.number().nonnegative(),
  /** EAL over the stock on archived images; absent without a timeline. */
  stockRange: HailStockRangeSchema.optional(),
});
export type HailEalDetail = z.infer<typeof HailEalDetailSchema>;

/**
 * Hail-only EAL. Older portfolios also stored per-peril EALs for storm,
 * flood, lightning, snow and heat; parsing strips those keys.
 */
export const EalBreakdownSchema = z.object({
  hail: z.number().nonnegative(),
  total: z.number().nonnegative(),
  hailDetail: HailEalDetailSchema.optional(),
});
export type EalBreakdown = z.infer<typeof EalBreakdownSchema>;

export const RiskAssessmentSchema = z.object({
  /** Primary dealership score; currently the hail score. */
  overallScore: z.number().min(0).max(100),
  perils: PerilScoresSchema,
  eal: z.number().nonnegative(), // Expected Annual Loss from hail (EUR)
  ealBreakdown: EalBreakdownSchema.optional(),
  exposureEur: z.number().nonnegative().optional(), // estimated vehicle value on-site
  utilisation: z.number().min(0).optional(), // utilisation 0..1+ (vehicles / capacity)
  capacityEstimate: z.number().nonnegative().optional(), // estimated parking capacity
  /** Overall reliability of the result, separate from hazard severity. */
  confidence: z.number().min(0).max(1).optional(),
  modelVersion: z.string().optional(),
  evidence: z.array(RiskEvidenceSchema).optional(),
  /** Provider assessment used to override the screening hail proxy. */
  natCat: NatCatAssessmentSchema.optional(),
  limitations: z.array(z.string()).optional(),
  computedAt: z.string(),
});
export type RiskAssessment = z.infer<typeof RiskAssessmentSchema>;

// --- Complete analyzed dataset ---------------------------------------------

export const HAIL_RISK_TIERS = [
  "Very Low",
  "Low",
  "Moderate",
  "High",
  "Very High",
] as const;
export type HailRiskTier = (typeof HAIL_RISK_TIERS)[number];

export const AnalyzedDealershipSchema = DealershipInputSchema.extend({
  // A located site is a point on the globe; lat 999 was stored before.
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  boundary: BoundaryResultSchema.optional(),
  /** Original boundary kept so a manual edit can be reverted after restart. */
  boundaryBeforeManualEdit: BoundaryResultSchema.optional(),
  /** Outlines of earlier periods, for the image series (oldest first). */
  boundaryPeriods: z
    .array(BoundaryPeriodSchema)
    .max(BOUNDARY_PERIODS_MAX)
    .optional(),
  detection: DetectionResultSchema.optional(),
  risk: RiskAssessmentSchema.optional(),
  /**
   * Hail zone 1-6 from the project's own postcode zoning model
   * (`HAIL_ZONE_MODEL` in hail-zones.ts) — not a GDV or tariff zone.
   */
  hailZone: HailZoneSchema.optional(),
  /** Risk tier derived from the hail zone (Very Low ... Very High). */
  hailRiskTier: z.enum(HAIL_RISK_TIERS).optional(),
  /**
   * Answers to the site questions (shared/site-questions.ts) from the
   * underwriter, the dealer and image models. Observations: they change
   * neither the count, the boundary nor the hail EAL.
   */
  siteAnswers: SiteAnswersSchema.optional(),
  /**
   * AI commentary the user took into the site report (shared/ai-commentary.ts):
   * checked memo sentences with model, prompt id and dates. Printed as
   * AI-generated, and only while it describes the current result.
   */
  aiCommentary: AiCommentarySchema.optional(),
  /**
   * Hand counts of the site's images next to the detector's count
   * (shared/hand-count.ts), copied from the image series for the review
   * queue. They change no figure.
   */
  handCounts: HandCountsSchema.optional(),
});
export type AnalyzedDealership = z.infer<typeof AnalyzedDealershipSchema>;

// --- Session / Portfolio ---------------------------------------------------

/** Undo steps kept per location; older steps are dropped. */
export const BOUNDARY_UNDO_LIMIT = 20;

export const BoundaryEditStateSchema = z.object({
  history: z.array(BoundaryResultSchema).max(BOUNDARY_UNDO_LIMIT),
  unsaved: z.boolean(),
});
export type BoundaryEditState = z.infer<typeof BoundaryEditStateSchema>;

/**
 * User-tunable model parameters. Keeping the schema in the shared domain
 * layer makes the values safe at the IPC boundary and backwards compatible
 * with sessions created before the parameter tab existed.
 */
export const RiskParametersSchema = z.object({
  vehicleValueCarEur: z.number().nonnegative(),
  vehicleValueDefaultEur: z.number().nonnegative(),
  capacitySqmPerVehicle: z.number().positive(),
  // --- Hail EAL: EAL = N × λ_z × (p_S·S_S + p_M·S_M + p_L·S_L) ----------
  // Defaults are uncalibrated screening placeholders (see docs/risk-model.md).
  // They carry Zod defaults so sessions saved before screening-0.4.0 load.
  /** λ_z: damaging hail events per year at a site in hail zone z. */
  hailFrequencyZone1: z
    .number()
    .nonnegative()
    .default(HAIL_FREQUENCY_BY_ZONE[1]),
  hailFrequencyZone2: z
    .number()
    .nonnegative()
    .default(HAIL_FREQUENCY_BY_ZONE[2]),
  hailFrequencyZone3: z
    .number()
    .nonnegative()
    .default(HAIL_FREQUENCY_BY_ZONE[3]),
  hailFrequencyZone4: z
    .number()
    .nonnegative()
    .default(HAIL_FREQUENCY_BY_ZONE[4]),
  hailFrequencyZone5: z
    .number()
    .nonnegative()
    .default(HAIL_FREQUENCY_BY_ZONE[5]),
  hailFrequencyZone6: z
    .number()
    .nonnegative()
    .default(HAIL_FREQUENCY_BY_ZONE[6]),
  /** p_k: share of events in each severity class (weights, normalized by their sum). */
  hailShareSmall: z
    .number()
    .min(0)
    .max(1)
    .default(HAIL_SEVERITY_CLASSES.small.share),
  hailShareMedium: z
    .number()
    .min(0)
    .max(1)
    .default(HAIL_SEVERITY_CLASSES.medium.share),
  hailShareLarge: z
    .number()
    .min(0)
    .max(1)
    .default(HAIL_SEVERITY_CLASSES.large.share),
  /** S_k: loss per exposed vehicle in an event of each severity class (EUR). */
  hailSeveritySmallEur: z
    .number()
    .nonnegative()
    .default(HAIL_SEVERITY_CLASSES.small.lossEur),
  hailSeverityMediumEur: z
    .number()
    .nonnegative()
    .default(HAIL_SEVERITY_CLASSES.medium.lossEur),
  hailSeverityLargeEur: z
    .number()
    .nonnegative()
    .default(HAIL_SEVERITY_CLASSES.large.lossEur),
  /**
   * Calibration status of λ, p and S: the shipped placeholders, the
   * underwriter's own (uncalibrated) values, or values calibrated against
   * loss data. Drives the placeholder notice and the confidence cap
   * (`hailCalibration` in risk-math.ts). Source and date document it.
   */
  hailCalibrationStatus: z
    .enum(["placeholder", "own", "calibrated"])
    .default("placeholder"),
  hailCalibrationSource: z.string().max(500).default(""),
  /** ISO date (YYYY-MM-DD) of the calibration, or "". */
  hailCalibrationDate: z
    .string()
    .regex(/^(\d{4}-\d{2}-\d{2})?$/)
    .default(""),
  pmlDamageFraction10: z.number().min(0).max(1),
  pmlDamageFraction50: z.number().min(0).max(1),
  pmlDamageFraction100: z.number().min(0).max(1),
  pmlClusterRadiusKm: z.number().positive(),
  accumulationRadiusKm: z.number().positive(),
  accumulationReinsureThresholdEur: z.number().nonnegative(),
  /**
   * Capacity per hail zone (EUR exposure); 0 = none set. With Zod defaults,
   * so portfolios saved before these fields still load.
   */
  capacityZone1Eur: z.number().nonnegative().default(0),
  capacityZone2Eur: z.number().nonnegative().default(0),
  capacityZone3Eur: z.number().nonnegative().default(0),
  capacityZone4Eur: z.number().nonnegative().default(0),
  capacityZone5Eur: z.number().nonnegative().default(0),
  capacityZone6Eur: z.number().nonnegative().default(0),
  scenarioDamageLow: z.number().min(0).max(1),
  scenarioDamageMedium: z.number().min(0).max(1),
  scenarioDamageHigh: z.number().min(0).max(1),
  scenarioDamageExtreme: z.number().min(0).max(1),
  /** Locations in this hail zone or above get a "high hail zone" review note. */
  alertHailZone: z.number().int().min(1).max(6).default(5),
  alertOvercapacity: z.number().nonnegative(),
  alertLowBoundaryConfidence: z.number().min(0).max(1),
  alertEalPortfolioShare: z.number().min(0).max(1),
  boundaryReviewConfidence: z.number().min(0).max(1),
  boundaryReviewTop2Margin: z.number().min(0).max(1),
  boundaryReviewSourceAgreement: z.number().min(0).max(1),
  boundaryNearPointDistanceM: z.number().nonnegative(),
  syntheticBoundaryRadiusM: z.number().positive(),
  detectionConfidence: z.number().min(0).max(1),
  // --- Boundary fusion engine -------------------------------------------
  // These carry Zod defaults on purpose: every stored session is re-parsed
  // with this schema, so a new *required* field would break loading every
  // portfolio saved before this release.
  /** Evidence raster cell size. 0.5 m matches z18 imagery at German latitudes. */
  boundaryGridResolutionM: z.number().positive().default(0.5),
  /** Square evidence window around the anchor. */
  boundaryGridExtentM: z.number().positive().default(400),
  /** A grown region must contain at least one cell at or above this score. */
  boundaryGrowHighThreshold: z.number().default(0.6),
  /** Growth continues through cells at or above this score (hysteresis). */
  boundaryGrowLowThreshold: z.number().default(0.4),
  /** Hard area cap; hitting it flags the result for review. */
  boundaryMaxAreaSqm: z.number().positive().default(60_000),
  /** Share of a cadastral parcel that must be covered before it is snapped in. */
  boundaryParcelSnapOverlap: z.number().min(0).max(1).default(0.6),
  /** Scales how strongly detected vehicles pull the boundary outwards. */
  boundaryVehicleEvidenceWeight: z.number().nonnegative().default(1),
  /** Below this share of barrier-backed outline the result needs review. */
  boundaryBarrierSupportReview: z.number().min(0).max(1).default(0.35),
  /** Segments within this angle of the dominant axis are snapped square. */
  boundaryRegularizeAngleToleranceDeg: z.number().min(0).max(45).default(12),
});
export type RiskParameters = z.infer<typeof RiskParametersSchema>;

/** One changed parameter of a portfolio-wide parameter change. */
export const ParameterChangeSchema = z.object({
  key: z.string().max(80),
  before: z.union([z.number(), z.string().max(500), z.boolean()]).optional(),
  after: z.union([z.number(), z.string().max(500), z.boolean()]).optional(),
});
export type ParameterChange = z.infer<typeof ParameterChangeSchema>;

/**
 * Portfolio-level change log entry: who changed which risk parameters
 * when (old → new), and the hail calibration status valid afterwards.
 * Written when the parameters change, never edited; the log keeps the last
 * `PARAMETER_LOG_MAX` entries.
 */
export const ParameterLogEntrySchema = z.object({
  at: z.string().max(40),
  /** Editor short name ("Kürzel") at the time, if one is set. */
  editor: z.string().max(40).optional(),
  changes: z.array(ParameterChangeSchema).min(1).max(200),
  /** Calibration status of the hail EAL parameters after the change. */
  calibrationStatus: z.enum(["placeholder", "own", "calibrated"]),
  /** Source and date of the calibration after the change, as stored. */
  calibrationSource: z.string().max(500).optional(),
  calibrationDate: z.string().max(10).optional(),
});
export type ParameterLogEntry = z.infer<typeof ParameterLogEntrySchema>;

export const SessionSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(1_000),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
  dealerships: z.array(AnalyzedDealershipSchema),
  /** Optional for backwards compatibility with older saved sessions. */
  parameters: RiskParametersSchema.optional(),
  /**
   * Revision of the parameter defaults the session was saved under (see
   * `PARAMETERS_REVISION`); absent on sessions from before the retune.
   */
  parametersRevision: z.number().int().nonnegative().max(1000).optional(),
  /**
   * Inputs of a batch analysis that had not finished when the session was
   * last saved (app closed or crashed mid-import); offered for resuming.
   */
  pendingAnalysis: z.array(DealershipInputSchema).max(50_000).optional(),
  /**
   * Why queued inputs failed (address not found, …), by input id, so a
   * failed row is shown as failed after a restart, not as "queued".
   */
  pendingErrors: z.record(z.string().max(200), z.string().max(500)).optional(),
  /**
   * Manual boundary edits per location id: the undo steps (oldest first)
   * and whether the edit still waits for "Save & update car detection".
   * Kept with the session so both survive closing the app.
   */
  boundaryEdits: z.record(z.string(), BoundaryEditStateSchema).optional(),
  /**
   * Set on a saved state ("Stand speichern"): the id of the portfolio it
   * was taken from. Such a session is a comparison point; it is never
   * opened as the active portfolio at start-up (UW-09).
   */
  snapshotOf: z.string().min(1).max(200).optional(),
  /** Portfolio-wide parameter changes, oldest first (see ParameterLogEntry). */
  parameterLog: z.array(ParameterLogEntrySchema).max(500).optional(),
});
export type Session = z.infer<typeof SessionSchema>;

// --- LLM --------------------------------------------------------------------

export const LlmProviderSchema = z.enum([
  "openai",
  "claude",
  "custom",
  "local",
]);
export type LlmProvider = z.infer<typeof LlmProviderSchema>;

export const LlmSettingsSchema = z.object({
  provider: LlmProviderSchema,
  model: z.string(),
  baseUrl: z.string().optional(),
  hasApiKey: z.boolean().optional(),
});
export type LlmSettings = z.infer<typeof LlmSettingsSchema>;

/** An HTTPS address without embedded credentials ("user:pw@host"). */
function httpsUrlProblem(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Endpoint must be a valid URL";
  }
  if (url.protocol !== "https:") return "Endpoint must use HTTPS";
  if (url.username || url.password)
    return "Endpoint must not contain embedded credentials";
  return null;
}

const HttpsUrlSchema = z.string().superRefine((value, ctx) => {
  const problem = httpsUrlProblem(value);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});

/** A connected hazard API; the key lives in safeStorage, not here. */
export const NatCatConnectorSchema = z.object({
  /** Exact contracted endpoint; no vendor URL is assumed by the app. */
  endpoint: HttpsUrlSchema,
  hasApiKey: z.boolean().optional(),
});
export type NatCatConnector = z.infer<typeof NatCatConnectorSchema>;

/**
 * Settings saved before the hail-only model may carry per-peril overrides and
 * flood-only sources. The hail override becomes the primary source and
 * retired sources fall back to screening, so a stored row still parses — a
 * failed parse would reset every setting to its default.
 */
function migrateNatCatSettings(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const { perilSources, ...settings } = value as Record<string, unknown>;
  const retired = (id: unknown): boolean =>
    (RETIRED_NAT_CAT_PROVIDERS as readonly unknown[]).includes(id);
  const hail = (perilSources as Record<string, unknown> | undefined)?.hail;
  if (
    hail === "screening" ||
    (NAT_CAT_API_PROVIDERS as readonly unknown[]).includes(hail)
  ) {
    settings.primary = hail;
  }
  if (retired(settings.primary)) settings.primary = "screening";
  if (retired(settings.provider)) settings.provider = "screening";
  if (settings.connectors && typeof settings.connectors === "object") {
    settings.connectors = Object.fromEntries(
      Object.entries(settings.connectors).filter(([id]) => !retired(id)),
    );
  }
  return settings;
}

export const NatCatSettingsSchema = z.preprocess(
  migrateNatCatSettings,
  z.object({
    /** Legacy single-provider switch; read only when `primary` is unset. */
    provider: z
      .enum(["screening", ...NAT_CAT_API_PROVIDERS])
      .default("screening"),
    /** Legacy CatNet endpoint; superseded by `connectors["swissre-catnet"]`. */
    catnetEndpoint: HttpsUrlSchema.optional(),
    catnetHasApiKey: z.boolean().optional(),
    /** Source of the hail score. Default: screening. */
    primary: z.enum(["screening", ...NAT_CAT_API_PROVIDERS]).optional(),
    // Partial on purpose: only configured providers have a connector. zod 4
    // made enum-keyed `record` exhaustive, which would reject saved settings.
    connectors: z
      .partialRecord(NatCatApiProviderSchema, NatCatConnectorSchema)
      .optional(),
  }),
);
export type NatCatSettings = z.infer<typeof NatCatSettingsSchema>;

// --- Settings ---------------------------------------------------------------

/**
 * The user's own statements about the custom tile source (`wmsTileUrl`). The
 * app cannot read them from a tile service, so they are stored as stated and
 * carried into the provenance of every count made on that source.
 */
export const CustomImagerySchema = z.object({
  /** Shown as the source in the legend, reports and provenance. */
  name: z.string().trim().min(1).max(80).optional(),
  /** Copyright line the source's licence asks for; shown on the map. */
  attribution: z.string().trim().min(1).max(200).optional(),
  /** Ground resolution in metres per pixel. */
  resolutionM: z.number().positive().max(100).optional(),
});
export type CustomImagery = z.infer<typeof CustomImagerySchema>;

export const SettingsSchema = z.object({
  language: z.enum(["en", "de", "fr"]).default("de"),
  llm: LlmSettingsSchema.optional(),
  natCat: NatCatSettingsSchema.optional(),
  /**
   * Satellite/aerial imagery tile source for the map & detection. "auto"
   * (the default when unset) picks Esri or the state orthophoto per location;
   * see shared/imagery-sources.ts.
   */
  satelliteProvider: z.enum(["auto", "esri", "wms"]).optional(),
  /** XYZ/WMS tile template with {z}/{x}/{y} placeholders (for provider 'wms'). */
  wmsTileUrl: z.string().optional(),
  /** What the user states about the custom tile source (see the schema). */
  customImagery: CustomImagerySchema.optional(),
  /**
   * Own Overpass server (e.g. a local instance with a regional extract). Asked
   * first; the public servers stay the fallback. Unset: public servers only.
   */
  overpassUrl: z.string().max(500).optional(),
  /**
   * Lot boundary engine. "legacy" ranks candidate polygons and picks one;
   * "fused" rasterizes every source into one evidence grid and grows the site
   * out of the combination. Unset is treated as "legacy" by the detector
   * (`boundary.service.ts`'s `tryFusedBoundary`), which is what makes an
   * upgraded install without this key keep its prior behaviour; new installs
   * get an explicit "fused" default from `settings.service.ts`.
   */
  boundaryEngine: BoundaryEngineSchema.optional(),
  /** Install wizard for the vehicle detection model permanently dismissed. */
  modelWizardDismissed: z.boolean().optional(),
  /** First-run installation wizard completed by the user. */
  setupWizardCompleted: z.boolean().optional(),
  /**
   * Look for a new release on GitHub at start-up and once a day. Unset means
   * on; administrators who roll out versions themselves switch it off.
   */
  autoUpdateCheck: z.boolean().optional(),
  /**
   * Open-Meteo, the weather service behind the hail proxy for sites without
   * a postcode zone. `openMeteo: false` never contacts it (unset means on).
   * With a stored key the commercial customer API is used. `hasApiKey` is
   * computed, never stored. A machine-wide policy can override both.
   */
  weather: z
    .object({
      openMeteo: z.boolean().optional(),
      hasApiKey: z.boolean().optional(),
    })
    .optional(),
  /**
   * Keep the AI record book (every request sent to an AI provider, stored
   * locally). Unset means on.
   */
  aiLogEnabled: z.boolean().optional(),
  /** How long the AI record book keeps entries; unset: the defaults. */
  aiLogRetention: AiLogRetentionSchema.optional(),
  /**
   * What the configured AI model can serve, from the last "Test connection"
   * (shared/llm-capabilities.ts); applies only while provider, model and
   * address are unchanged.
   */
  llmCapabilities: LlmCapabilitiesSchema.optional(),
  /** Local agent gateway (MCP, A2A, AG-UI); off unless enabled here. */
  agentGateway: AgentGatewaySettingsSchema.optional(),
  /**
   * Named parameter sets to start a portfolio from (parameters page and
   * import). App-wide; each portfolio still keeps its own copy.
   */
  parameterTemplates: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        savedAt: z.string().max(40),
        parameters: RiskParametersSchema,
      }),
    )
    .max(20)
    .optional(),
  /** Engine for the site questions (shared/decision-engines.ts). */
  decisions: DecisionSettingsSchema.optional(),
  /** External MCP servers whose read-only tools the chat may use. */
  mcpServers: z
    .array(McpServerConfigSchema)
    .max(MCP_CLIENT_MAX_SERVERS)
    .optional(),
  /**
   * The underwriter's short name ("Kürzel") written into the change
   * history and the review decision. Free text: the app has no identity.
   */
  editorShortName: z
    .string()
    .trim()
    .max(EDITOR_SHORT_NAME_MAX_LENGTH)
    .optional(),
  /** Optional columns shown in the dashboard's site table, by id. */
  tableColumns: z.array(z.string().max(40)).max(30).optional(),
  /** Reports and Excel include notes, review reasons and history. Unset: off. */
  exportIncludeNotes: z.boolean().optional(),
});
export type Settings = z.infer<typeof SettingsSchema>;

// --- Aggregated portfolio metrics (renderer math) ---------------------------

// Probable Maximum Loss for a return period
export const PmlResultSchema = z.object({
  returnPeriod: z.union([z.literal(10), z.literal(50), z.literal(100)]),
  estimatedLossEur: z.number().nonnegative(),
  dealershipsInScenario: z.number().int().nonnegative(),
  clusterRadiusKm: z.number().positive(),
});
export type PmlResult = z.infer<typeof PmlResultSchema>;

// A grid-cell entry of the cluster heatmap
export const ClusterRiskEntrySchema = z.object({
  cellId: z.string(),
  centerLat: z.number(),
  centerLon: z.number(),
  totalEalEur: z.number().nonnegative(),
  dealershipCount: z.number().int().nonnegative(),
  maxScore: z.number().min(0).max(100),
});
export type ClusterRiskEntry = z.infer<typeof ClusterRiskEntrySchema>;

// An accumulation cluster: dealerships that fall within the distance
// threshold of each other. Stable clusterId (deterministic from the member
// IDs), aggregates for size/value/hail + a nat-cat KPI as the sort metric.
export const AccumulationClusterSchema = z.object({
  clusterId: z.string(),
  memberIds: z.array(z.string()),
  count: z.number().int().nonnegative(),
  centerLat: z.number(),
  centerLon: z.number(),
  totalVehicles: z.number().int().nonnegative(),
  totalExposureEur: z.number().nonnegative(),
  totalEalEur: z.number().nonnegative(),
  /** Hail score of the area (maximum over the cluster members, 0..100). */
  maxHailScore: z.number().min(0).max(100),
  meanHailScore: z.number().min(0).max(100),
  /**
   * Loss scenario of the cluster (gross, EUR): exposure × the medium
   * scenario damage fraction (`scenarioDamageMedium`) — sort metric. The
   * field keeps its historic name.
   */
  natCatKpiEur: z.number().nonnegative(),
  /**
   * The same scenario net of each member's deductible and maximum
   * indemnity (`netEventLossEur` in risk-math.ts); absent in clusters
   * stored before it existed.
   */
  natCatKpiNetEur: z.number().nonnegative().optional(),
  /** Dominant sales partner in the cluster (most frequent), if any. */
  dominantSalesPartner: z.string().optional(),
});
export type AccumulationCluster = z.infer<typeof AccumulationClusterSchema>;

// Hailstorm scenario (corridor along a path)
export const HailstormScenarioSchema = z.object({
  id: z.string(),
  name: z.string(),
  // Path coordinates as [lon, lat] pairs
  pathCoordinates: z.array(z.tuple([z.number(), z.number()])).min(2),
  widthKm: z.number().positive(),
  intensityLevel: z.enum(["LOW", "MEDIUM", "HIGH", "EXTREME"]),
  returnPeriodYears: z
    .union([z.literal(10), z.literal(50), z.literal(100)])
    .optional(),
  exposureMultiplier: z.number().positive().optional(),
  modelVersion: z.string().optional(),
  assumptions: z.array(z.string()).optional(),
});
export type HailstormScenario = z.infer<typeof HailstormScenarioSchema>;

export const ScenarioImpactSchema = z.object({
  affectedDealershipIds: z.array(z.string()),
  totalExposureEur: z.number().nonnegative(),
  estimatedLossEur: z.number().nonnegative(),
  scenario: HailstormScenarioSchema,
  modelVersion: z.string().optional(),
  assumptions: z.array(z.string()).optional(),
  evidence: z.array(RiskEvidenceSchema).optional(),
});
export type ScenarioImpact = z.infer<typeof ScenarioImpactSchema>;

// --- Import quality --------------------------------------------------------

export const ImportIssueSchema = z.object({
  row: z.number().int().positive(),
  message: z.string().min(1),
  field: z.string().optional(),
  severity: z.enum(["error", "warning"]),
});
export type ImportIssue = z.infer<typeof ImportIssueSchema>;

export const ImportReportSchema = z.object({
  format: z.enum(["csv", "tsv", "xlsx"]),
  totalRows: z.number().int().nonnegative(),
  importedRows: z.number().int().nonnegative(),
  skippedRows: z.number().int().nonnegative(),
  duplicateRows: z.number().int().nonnegative(),
  columnMapping: z.record(z.string(), z.string().nullable()),
  /**
   * Every column of the header row with a local type hint and the field it
   * feeds. Missing in reports from before manual column assignment.
   */
  columns: z.array(ImportColumnSchema).max(500).optional(),
  issues: z.array(ImportIssueSchema),
  warnings: z.array(z.string()),
  createdAt: z.string(),
});
export type ImportReport = z.infer<typeof ImportReportSchema>;

export const ImportResultSchema = z.object({
  rows: z.array(DealershipInputSchema),
  /** Source row of each entry in `rows` (1-based, the header is row 1). */
  rowNumbers: z.array(z.number().int().positive()).optional(),
  report: ImportReportSchema,
});
export type ImportResult = z.infer<typeof ImportResultSchema>;

// --- LLM agents: structured results -----------------------------------------

/** Longest single chat message (question or answer) that is stored or sent. */
export const CHAT_MESSAGE_MAX_CHARS = 200_000;

// Chat message (for portfolio chat with history)
export const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant", "system"]),
  /** Bounded: a pasted file of megabytes is not a chat message. */
  content: z.string().max(CHAT_MESSAGE_MAX_CHARS),
  /**
   * "app": the app wrote this reply itself after running a command (built a
   * dashboard, opened a location …), not the chat model.
   */
  source: z.literal("app").optional(),
  /**
   * The model that wrote an assistant answer, as the provider reported it
   * (or as configured when it reported none). Kept with the conversation
   * so an answer can be traced to its model; never sent to a provider.
   */
  model: z.string().max(200).optional(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

// Persisted chat conversation (multi-thread history).
// Structure analogous to Session; `messages` stored as a JSON blob in SQLite.
export const ConversationSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().max(300),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
  messages: z.array(ChatMessageSchema).max(5_000),
});
export type Conversation = z.infer<typeof ConversationSchema>;

// --- AI dashboards (A2UI surfaces, see shared/a2ui.ts) --------------------
// The model only composes catalog components and picks catalog functions;
// the renderer computes every value from the portfolio.

/** Persisted AI dashboard: the request it was built from and its surface. */
export const DashboardSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(120),
  createdAt: z.string(),
  updatedAt: z.string(),
  prompt: z.string().max(4000),
  surface: A2uiSurfaceSchema,
});
export type Dashboard = z.infer<typeof DashboardSchema>;
