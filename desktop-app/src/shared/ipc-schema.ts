import { z } from "zod";
import { RunIdSchema, RunUsageSchema } from "./agent-runs";
import { A2UI_MAX_TOWNS, A2uiSurfaceSchema } from "./a2ui";
import {
  ADDRESS_REPAIR_MAX_ROWS,
  AddressRepairRowSchema,
} from "./address-repair";
import { AgentCommandResultSchema } from "./agent-control";
import { ProxyAuthAnswerSchema } from "./proxy-auth";
import {
  AgentGatewayStatusSchema,
  GATEWAY_SETUP_MAX_CHARS,
  GATEWAY_TOKEN_PLACEHOLDER,
} from "./agent-gateway";
import { AiLogDetailSchema, AiLogPageSchema } from "./ai-log";
import {
  ANALYSIS_JOB_MAX_SITES,
  AnalysisJobAckSchema,
  AnalysisJobIdSchema,
  AnalysisJobParametersSchema,
  AnalysisJobStartSchema,
  AnalysisJobStateRequestSchema,
  AnalysisJobStateSchema,
  AnalysisJobSummarySchema,
} from "./analysis-job";
import {
  AsIfHistorySchema,
  AsIfRequestSchema,
  CandidateDaysRequestSchema,
  CandidateDaysSchema,
} from "./as-if-history";
import {
  BuildingOverlayRequestSchema,
  BuildingOverlaySchema,
} from "./building-overlay";
import { CHAT_TOOL_MAX_LOCATIONS, ChatToolCallSchema } from "./chat-tools";
import { INSTALLABLE_MODEL_IDS } from "./model-catalog";
import { QUESTION_IDS } from "./dealer-questionnaire";
import { EventShiftSchema, GeneratedStormSchema } from "./event-export";
import { EvidenceMemoSchema } from "./evidence-memo";
import {
  HailEventCellSchema,
  HailEventDetailSchema,
  HailEventListSchema,
  MAX_EVENT_CELLS,
  HailEventSummarySchema,
  MAX_FOOTPRINT_BYTES,
} from "./hail-events";
import {
  HAIL_MAX_CANDIDATES,
  HailAssessmentResultSchema,
  HailModelStatusSchema,
  HailPortfolioSummarySchema,
  HailSitesSchema,
} from "./hail-engine/contract";
import {
  ImageryCandidateSchema,
  ImagerySelectionSchema,
  ImageryViewRequestSchema,
} from "./imagery-sources";
import { ImageryTimelineSchema, PinnedWaybackSchema } from "./imagery-wayback";
import {
  ColumnOverridesSchema,
  ImportColumnSchema,
  MAPPING_MAX_COLUMNS,
} from "./import-fields";
import { HF_REPO_ID_PATTERN } from "./llm-config";
import { McpServerToolsSchema } from "./mcp-client";
import { AddressParcelsSchema, ParcelsAroundSchema } from "./parcel-picker";
import { GOAL_SENTENCE_MAX, GoalPlanSchema } from "./goal-plan";
import { PolicyStatusSchema } from "./policy";
import {
  PortfolioQueryContextSchema,
  PortfolioQuerySchema,
} from "./portfolio-query";
import {
  QuestionnaireAnswerSchema,
  REPLY_MAX_CHARS,
} from "./questionnaire-answers";
import {
  PhotoFindingSchema,
  REPLY_PHOTOS_MAX,
  ReplyPhotoSchema,
} from "./reply-photos";
import { RadarHailResultSchema } from "./radar-hail";
import { RiskBoundarySchema, SiteRiskInputsSchema } from "./recompute-site";
import {
  REVIEW_PLAN_MAX_ITEMS,
  ReviewPlanItemSchema,
  ReviewPlanSchema,
} from "./review-plan";
import { ScenarioDraftSchema } from "./scenario-draft";
import { BoundaryOpinionSchema, SiteCheckResultSchema } from "./site-check";
import {
  DecisionEngineSchema,
  DecisionRunSchema,
  ExampleQuestionSchema,
  SiteQuestionExampleSchema,
} from "./site-questions";
import {
  StockSceneBoxesSchema,
  StockScanProgressSchema,
  StockSeriesSchema,
  UsedAreaSchema,
} from "./stock-series";
import {
  AnalyzedDealershipSchema,
  BoundaryResultSchema,
  ConversationSchema,
  DashboardSchema,
  DealershipInputSchema,
  DetectionResultSchema,
  VehicleSweepSchema,
  VehicleTimelineSchema,
  HailHistorySchema,
  HailPostalCodeSchema,
  HailZoneSchema,
  ImportResultSchema,
  LlmProviderSchema,
  NatCatApiProviderSchema,
  NatCatAssessmentSchema,
  HailZoneOverlaySchema,
  OsmDetailsSchema,
  RiskParametersSchema,
  RiskAssessmentSchema,
  SessionSchema,
  SettingsSchema,
} from "./types";
import {
  UpdateStatusSchema,
  NatCatConnectorTestSchema,
  ImagerySourceTestSchema,
  LlmConnectionTestSchema,
  LocalRuntimeStatusSchema,
  HfModelSortSchema,
  HfModelSummarySchema,
  HfModelFilesSchema,
} from "./ipc-schema/provider-setup";
import {
  DealerDirectoryStatusSchema,
  DealerDirectoryUpdateSchema,
  PlaceSuggestionSchema,
} from "./ipc-schema/places";
import {
  McpServerIdSchema,
  HailEventIdSchema,
  DetectVehiclesRequestSchema,
  StockSiteIdSchema,
  StockSiteRequestSchema,
  StockSeriesRequestSchema,
  StockScanRequestSchema,
  StockSceneBoxesRequestSchema,
  StockUsedAreaRequestSchema,
  StockSceneReviewRequestSchema,
  StockRangeRequestSchema,
  CLIPBOARD_TEXT_MAX_CHARS,
  ExportLocaleSchema,
  ExportSessionIdSchema,
  ExportSiteIdsSchema,
  SettingsUpdateSchema,
  API_KEY_MAX_CHARS,
  LatitudeSchema,
  LongitudeSchema,
  IMPORT_TEXT_MAX_CHARS,
  IMPORT_BASE64_MAX_CHARS,
  LlmRequestIdSchema,
} from "./ipc-schema/request-parts";

// Schemas that are not channel maps live in `./ipc-schema/`, one module per
// topic; they are re-exported here so imports from "…/ipc-schema" keep working.
export * from "./ipc-schema/provider-setup";
export * from "./ipc-schema/places";
export * from "./ipc-schema/streams";
export {
  CLIPBOARD_TEXT_MAX_CHARS,
  ExportLocaleSchema,
  SettingsUpdateSchema,
  IMPORT_TEXT_MAX_CHARS,
  IMPORT_BASE64_MAX_CHARS,
  type DetectVehiclesRequest,
} from "./ipc-schema/request-parts";

/**
 * Request/response schemas per IPC channel.
 * Requests are validated at the boundary in the main process with .parse(),
 * before any handler code runs.
 */

export const ipcRequest = {
  /** Only paths the main process remembered from a save dialog are shown. */
  "file:showExported": z.object({ path: z.string().min(1).max(4096) }),
  "csv:parse": z.object({
    // Bounded: the file is parsed in the main process, and tens of
    // megabytes of rows blocked it for half a minute.
    content: z.string().max(IMPORT_TEXT_MAX_CHARS),
    /** Columns assigned by hand in the import dialog. */
    overrides: ColumnOverridesSchema.optional(),
  }),
  "xlsx:parse": z.object({
    base64: z.string().max(IMPORT_BASE64_MAX_CHARS),
    overrides: ColumnOverridesSchema.optional(),
    /** Sheet to read; the one with the clearest header without it. */
    sheet: z.string().max(200).optional(),
  }),
  "geocode:search": z.object({
    query: z.string().min(1),
    /**
     * Dealership name: the hits are then ranked the way an analysis picks
     * its anchor (postcode, house number, name), so the import preview
     * shows the point the analysis will use. Never sent to the geocoder.
     */
    name: z.string().max(500).optional(),
  }),
  "places:autocomplete": z.object({
    query: z.string().min(1).max(200),
    /** Map viewport the results are biased towards. */
    near: z
      .object({
        lat: z.number().min(-90).max(90),
        lon: z.number().min(-180).max(180),
        zoom: z.number().min(0).max(22).optional(),
      })
      .optional(),
  }),
  "boundary:detect": z.object({
    lat: LatitudeSchema,
    lon: LongitudeSchema,
    name: z.string().optional(),
    address: z.string().optional(),
    // Without this the renderer's own detections silently ran on
    // DEFAULT_RISK_PARAMETERS, ignoring every boundary threshold the user had
    // set on the parameters page — unlike the analyze pipeline, which passes
    // session parameters through.
    parameters: RiskParametersSchema.optional(),
  }),
  "parcels:around": z.object({
    lat: LatitudeSchema,
    lon: LongitudeSchema,
  }),
  "parcels:forAddress": z.object({
    /** As typed, e.g. "Kirchstraße 4"; the site's town completes it. */
    address: z.string().trim().min(3).max(200),
    lat: LatitudeSchema,
    lon: LongitudeSchema,
    /** The site's own address, for its postcode and town. */
    siteAddress: z.string().max(500).optional(),
  }),
  "osm:details": z.object({
    lat: LatitudeSchema,
    lon: LongitudeSchema,
    name: z.string().optional(),
    address: z.string().optional(),
  }),
  "hail:history": z.object({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
  }),
  "hail:radar": z.object({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
  }),
  "hailEvents:list": z.void(),
  "hailEvents:get": z.object({ id: HailEventIdSchema }),
  "hailEvents:import": z.object({
    name: z.string().max(200),
    content: z.string().min(1).max(MAX_FOOTPRINT_BYTES),
  }),
  "hailEvents:delete": z.object({ id: HailEventIdSchema }),
  "hailEvents:loadHistoric": z.object({
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  "hailEvents:save": z.object({
    name: z.string().max(200),
    source: z.enum(["simulation", "drawn"]),
    cells: z.array(HailEventCellSchema).min(1).max(MAX_EVENT_CELLS),
  }),
  "hailEvents:asIf": AsIfRequestSchema,
  "hailEvents:suggestDays": CandidateDaysRequestSchema,
  "hailModel:status": z.void(),
  "hailModel:install": z.void(),
  "hailModel:remove": z.void(),
  "hailModel:portfolio": z.object({ sites: HailSitesSchema }),
  "hailModel:assess": z.object({
    book: HailSitesSchema,
    candidates: HailSitesSchema.max(HAIL_MAX_CANDIDATES),
  }),
  "detect:vehicles": DetectVehiclesRequestSchema,
  "detect:vehiclesSweep": DetectVehiclesRequestSchema,
  "stockSeries:scan": StockScanRequestSchema,
  "stockSeries:cancel": StockSiteRequestSchema,
  /** The site was moved to another lot: its images show the old one. */
  "stockSeries:reset": StockSiteRequestSchema,
  "stockSeries:get": StockSeriesRequestSchema,
  "stockSeries:boxes": StockSceneBoxesRequestSchema,
  "stockSeries:review": StockSceneReviewRequestSchema,
  "stockSeries:usedArea": StockUsedAreaRequestSchema,
  "stockSeries:sites": z.object({ sessionId: StockSiteIdSchema }),
  "stockSeries:stockRange": StockRangeRequestSchema,
  "weather:fetch": z.object({ lat: LatitudeSchema, lon: z.number() }),
  "risk:score": z.object({
    lat: LatitudeSchema,
    lon: LongitudeSchema,
    assetValue: z.number().nonnegative().optional(),
    detection: DetectionResultSchema.optional(),
    /** The outline is not needed for a score (shared/recompute-site.ts). */
    boundary: RiskBoundarySchema.optional(),
    parameters: RiskParametersSchema.optional(),
    natCat: NatCatAssessmentSchema.optional(),
    /** Postcode hail zone from the analysis; hail score and fallback λ. */
    hailZone: HailZoneSchema.optional(),
    /** Postcode of the site; its λ in the hail loss table. */
    hailPostalCode: HailPostalCodeSchema.optional(),
    /** Contract terms per event, for a hail model with loss scatter. */
    terms: z
      .object({
        deductibleEur: z.number().nonnegative().optional(),
        maxPayoutEur: z.number().nonnegative().optional(),
      })
      .optional(),
  }),
  /** One rescore of many sites (a parameter change): counts, no geometry. */
  "risk:scoreSites": z.object({
    sites: z.array(SiteRiskInputsSchema).max(ANALYSIS_JOB_MAX_SITES),
    parameters: RiskParametersSchema,
  }),
  "natcat:resolve": z.object({
    lat: z.number().finite().min(-90).max(90),
    lon: z.number().finite().min(-180).max(180),
  }),
  "natcat:testConnector": z.object({ provider: NatCatApiProviderSchema }),
  "analyze:dealership": z.object({
    dealership: DealershipInputSchema,
    parameters: RiskParametersSchema.optional(),
    /** The open portfolio: the site's scanned image series is read. */
    sessionId: z.string().min(1).max(200).optional(),
  }),
  "analysisJob:start": AnalysisJobStartSchema,
  "analysisJob:cancel": AnalysisJobIdSchema,
  "analysisJob:parameters": AnalysisJobParametersSchema,
  "analysisJob:ack": AnalysisJobAckSchema,
  "analysisJob:attach": AnalysisJobStateRequestSchema,
  "sessions:list": z.void(),
  "sessions:load": z.object({ id: z.string() }),
  "sessions:save": z.object({ session: SessionSchema }),
  // Only the locations that changed since the save of `baseRevision`.
  "sessions:saveChanges": z.object({
    session: SessionSchema.omit({ dealerships: true }),
    baseRevision: z.number().int().nonnegative(),
    order: z.array(z.string().max(200)).max(50_000),
    upserts: z.array(AnalyzedDealershipSchema).max(50_000),
    removed: z.array(z.string().max(200)).max(50_000),
  }),
  "sessions:delete": z.object({ id: z.string() }),
  "conversations:list": z.void(),
  "conversations:load": z.object({ id: z.string() }),
  "conversations:save": z.object({ conversation: ConversationSchema }),
  "conversations:delete": z.object({ id: z.string() }),
  "llm:chatIntent": z.object({
    message: z.string().trim().min(1).max(2_000),
    dashboardTitle: z.string().max(120).nullable(),
  }),
  "llm:scenarioDraft": z.object({
    description: z.string().trim().min(3).max(500),
    fallbackName: z.string().trim().min(1).max(80),
  }),
  "llm:chatTools": z.object({
    question: z.string().trim().min(1).max(2_000),
    locations: z
      .array(z.object({ id: z.string().max(100), name: z.string().max(200) }))
      .max(CHAT_TOOL_MAX_LOCATIONS),
    selectedId: z.string().max(100).nullable(),
  }),
  "llm:columnMapping": z.object({
    columns: z.array(ImportColumnSchema).min(1).max(MAPPING_MAX_COLUMNS),
    /** Names the request for its cancel button (`llm:cancel`). */
    requestId: LlmRequestIdSchema.optional(),
  }),
  "llm:reviewPlan": z.object({
    items: z.array(ReviewPlanItemSchema).min(1).max(REVIEW_PLAN_MAX_ITEMS),
  }),
  "llm:addressRepair": z.object({
    rows: z.array(AddressRepairRowSchema).min(1).max(ADDRESS_REPAIR_MAX_ROWS),
    /**
     * The origin of the cloud provider the user agreed to send addresses
     * to for this run; not needed for a model on this computer.
     */
    consentOrigin: z.string().url().max(300).optional(),
    requestId: LlmRequestIdSchema.optional(),
  }),
  "llm:dashboardSurface": z.object({
    prompt: z.string().trim().min(1).max(2_000),
    current: A2uiSurfaceSchema.nullable(),
    context: z.object({
      locationCount: z.number().int().nonnegative(),
      salesPartners: z.array(z.string().max(120)).max(40),
      subPortfolios: z.array(z.string().max(120)).max(40),
      groups: z.array(z.string().max(120)).max(40),
      towns: z.array(z.string().max(120)).max(A2UI_MAX_TOWNS),
    }),
  }),
  "dashboards:list": z.void(),
  "dashboards:load": z.object({ id: z.string() }),
  "dashboards:save": z.object({ dashboard: DashboardSchema }),
  "dashboards:delete": z.object({ id: z.string() }),
  /** Exports read the saved portfolio by id; the window saves first. */
  "portfolio:export": z.object({
    sessionId: ExportSessionIdSchema,
    locale: ExportLocaleSchema.optional(),
    /** Include notes, review reasons and the history (opt-in). */
    includeNotes: z.boolean().optional(),
    /** A filtered selection: only these sites (default: all). */
    siteIds: ExportSiteIdsSchema.optional(),
  }),
  /** Optional for callers that predate the localised dialog title. */
  "portfolio:import": z
    .object({ locale: ExportLocaleSchema.optional() })
    .optional(),
  "report:export": z.object({
    sessionId: ExportSessionIdSchema,
    format: z.enum(["csv", "pdf", "excel"]),
    /** Language of the report, its headers and the save dialog. */
    locale: ExportLocaleSchema.optional(),
    /** Include notes, review reasons and the history (opt-in). */
    includeNotes: z.boolean().optional(),
    /** A filtered selection: only these sites (default: all). */
    siteIds: ExportSiteIdsSchema.optional(),
  }),
  "report:comparison": z.object({
    /** The active portfolio and the saved state it is compared with. */
    currentId: ExportSessionIdSchema,
    baselineId: ExportSessionIdSchema,
    locale: ExportLocaleSchema.optional(),
  }),
  "report:hailEvent": z.object({
    /** The saved portfolio; main computes every row from it. */
    sessionId: ExportSessionIdSchema,
    format: z.enum(["csv", "excel"]),
    locale: ExportLocaleSchema.optional(),
    /** A stored event by id, or a storm that exists only in the window. */
    event: z.union([
      z.strictObject({ id: HailEventIdSchema }),
      GeneratedStormSchema.strict(),
    ]),
    shift: EventShiftSchema,
    radiusKm: z.number().min(0).max(10),
    includeNewBusiness: z.boolean(),
  }),
  "report:asIfHistory": z.object({
    sessionId: ExportSessionIdSchema,
    format: z.enum(["csv", "excel"]),
    locale: ExportLocaleSchema.optional(),
    radiusKm: z.number().min(0).max(10),
    /** The sites the tile shows (default: all). */
    siteIds: ExportSiteIdsSchema.optional(),
  }),
  "report:locations": z.object({
    /** One combined PDF (with a contents page) instead of one file per site. */
    combined: z.boolean().optional(),
    items: z
      .array(
        z.object({
          dealership: AnalyzedDealershipSchema,
          reviewNotes: z.array(z.string().min(1).max(300)).max(12),
        }),
      )
      .min(1)
      .max(500),
    locale: z.enum(["de", "en", "fr"]),
    sessionId: StockSiteIdSchema.optional(),
    includeNotes: z.boolean().optional(),
    /** The portfolio's parameters: value per vehicle and the net view. */
    parameters: RiskParametersSchema.optional(),
  }),
  "report:readonlyView": z.object({
    sessionId: ExportSessionIdSchema,
    locale: ExportLocaleSchema.optional(),
    /** A filtered selection: only these sites (default: all). */
    siteIds: ExportSiteIdsSchema.optional(),
  }),
  "report:location": z.object({
    dealership: AnalyzedDealershipSchema,
    locale: z.enum(["de", "en", "fr"]),
    /** Localized titles of the open review points. */
    reviewNotes: z.array(z.string().min(1).max(300)).max(12),
    /** The portfolio: the report then prints the site's state flights. */
    sessionId: StockSiteIdSchema.optional(),
    /** Include notes, review reason and the history (opt-in). */
    includeNotes: z.boolean().optional(),
    /** The portfolio's parameters: value per vehicle and the net view. */
    parameters: RiskParametersSchema.optional(),
  }),
  "llm:testConnection": z.void(),
  "llm:listModels": z.void(),
  "llm:detectLocal": z.void(),
  "hf:searchModels": z.object({
    query: z.string().trim().max(100),
    sort: HfModelSortSchema,
  }),
  "hf:modelFiles": z.object({
    repoId: z.string().regex(HF_REPO_ID_PATTERN),
  }),
  "settings:get": z.void(),
  "settings:set": z.object({ settings: SettingsUpdateSchema }),
  "settings:setLlmApiKey": z.object({
    provider: LlmProviderSchema,
    apiKey: z.string().max(API_KEY_MAX_CHARS),
  }),
  "settings:deleteLlmApiKey": z.object({
    provider: LlmProviderSchema,
  }),
  "settings:setNatCatApiKey": z.object({
    provider: NatCatApiProviderSchema,
    apiKey: z.string().min(1).max(API_KEY_MAX_CHARS),
  }),
  "settings:deleteNatCatApiKey": z.object({
    provider: NatCatApiProviderSchema,
  }),
  "clipboard:writeText": z.object({
    /** Plain text only, bounded: no HTML, images or file references. */
    text: z.string().min(1).max(CLIPBOARD_TEXT_MAX_CHARS),
  }),
  "map:capture": z.object({
    locale: ExportLocaleSchema.optional(),
    /** Optional crop rect in CSS pixels (renderer coordinates). */
    rect: z
      .object({
        x: z.number(),
        y: z.number(),
        width: z.number(),
        height: z.number(),
      })
      .optional(),
    /** "save" -> save dialog; "clipboard" -> copy to clipboard. */
    mode: z.enum(["save", "clipboard"]),
  }),
  "imagery:select": ImageryViewRequestSchema,
  "imagery:testCustom": z.object({
    /** Where to request the sample tile; a fixed point when omitted. */
    point: z
      .object({
        lat: z.number().finite().min(-90).max(90),
        lon: z.number().finite().min(-180).max(180),
      })
      .optional(),
  }),
  "imagery:timeline": ImageryViewRequestSchema.extend({
    /** Return the versions at once; capture dates may follow (pendingIds). */
    quick: z.boolean().optional(),
    /**
     * Every image of a site, at the detection zoom and one below (where
     * Esri's satellite scenes end), by capture date (`waybackSiteHistory`).
     */
    site: z.boolean().optional(),
  }),
  "imagery:waybackImage": ImageryViewRequestSchema.extend({
    version: PinnedWaybackSchema,
  }),
  "imagery:prefetch": z.object({
    lat: z.number().finite().min(-90).max(90),
    lon: z.number().finite().min(-180).max(180),
  }),
  "model:status": z.void(),
  "model:import": z.void(),
  "hailZones:overlay": z.void(),
  "buildings:overlay": BuildingOverlayRequestSchema,
  "dealerDirectory:status": z.void(),
  "dealerDirectory:update": z.void(),
  "update:status": z.void(),
  "update:check": z.void(),
  "app:flushDone": z.void(),
  "update:download": z.void(),
  "update:install": z.void(),
  "diagnostics:export": z.void(),
  // An explicit literal, so no malformed or replayed call can wipe the data.
  "data:resetAll": z.object({ confirm: z.literal("delete-all-data") }),
  "policy:get": z.void(),
  "backup:create": z.void(),
  // An explicit literal, like the data reset: a restore replaces all data.
  "backup:restore": z.object({ confirm: z.literal("restore-backup") }),
  "geocoding:clearCache": z.void(),
  // Empty removes the key.
  "weather:setApiKey": z.object({ apiKey: z.string().max(500) }),
  "aiLog:list": z.object({ offset: z.number().int().min(0).max(100_000) }),
  "aiLog:get": z.object({ id: z.number().int().nonnegative() }),
  // An explicit literal, like the data reset: the record book is evidence.
  "aiLog:clear": z.object({ confirm: z.literal("clear-ai-log") }),
  // Without a format: JSON (as before the CSV export existed).
  "aiLog:export": z.object({ format: z.enum(["json", "csv"]) }).optional(),
  "gateway:status": z.void(),
  "gateway:rotateToken": z.void(),
  "gateway:saveDesktopPackage": z.void(),
  "gateway:copySetup": z.object({
    text: z
      .string()
      .min(1)
      .max(GATEWAY_SETUP_MAX_CHARS)
      .refine((text) => text.includes(GATEWAY_TOKEN_PLACEHOLDER), {
        message: "setup text without the token placeholder",
      }),
  }),
  // The window's answer to a remote-control command. The renderer is
  // untrusted: the answer is validated before it leaves the app.
  "agent:commandResult": z.object({
    id: z.string().uuid(),
    result: AgentCommandResultSchema,
  }),
  // The user's answer to a proxy credential prompt (null: cancelled).
  "proxy:authAnswer": ProxyAuthAnswerSchema,
  "mcp:serverTools": z.object({ serverId: McpServerIdSchema }),
  "mcp:setServerToken": z.object({
    serverId: McpServerIdSchema,
    /** Empty removes the stored token. */
    token: z.string().max(4_000),
  }),
  "mcp:chatLookup": z.object({ question: z.string().trim().min(1).max(2_000) }),
  "llm:siteCheck": z.object({
    /** The location, for the AI record book. */
    siteId: z.string().max(200).optional(),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    boundary: BoundaryResultSchema.optional(),
    /** Also look at archived images ("since when"). */
    history: z.boolean(),
  }),
  "llm:boundaryOpinion": z.object({
    /** The location, for the AI record book. */
    siteId: z.string().max(200).optional(),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    boundary: BoundaryResultSchema,
  }),
  // Site questions on the aerial image (shared/site-questions.ts).
  "decisions:answer": z.object({
    /** The location, for the AI record book. */
    siteId: z.string().max(200).optional(),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    boundary: BoundaryResultSchema.optional(),
    /** Another engine than the configured one (comparison). */
    engine: DecisionEngineSchema.optional(),
    /** The run that asks, for its budget and the record book. */
    runId: RunIdSchema.optional(),
  }),
  "ai:runUsage": z.object({ runId: RunIdSchema }),
  "decisions:test": z.object({ engine: DecisionEngineSchema.optional() }),
  "decisions:engine": z.void(),
  "decisions:localModels": z.void(),
  "decisions:setKey": z.object({
    kind: z.enum(["google", "systemone"]),
    /** Empty removes the stored key. */
    key: z.string().max(4_000),
  }),
  "decisions:examples": z.void(),
  "decisions:setExample": z.object({
    question: ExampleQuestionSchema,
    name: z.string().max(300),
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    boundary: BoundaryResultSchema.optional(),
  }),
  "decisions:removeExample": z.object({ question: ExampleQuestionSchema }),
  "llm:evidenceMemo": z.object({
    dealership: AnalyzedDealershipSchema,
    parameters: RiskParametersSchema.optional(),
    /** Names the request for its cancel button (`llm:cancel`). */
    requestId: LlmRequestIdSchema.optional(),
  }),
  "llm:questionnaireAnswers": z.object({
    /** The location, for the AI record book. */
    siteId: z.string().max(200).optional(),
    questions: z
      .array(
        z.object({
          id: z.enum(QUESTION_IDS),
          text: z.string().min(1).max(600),
        }),
      )
      .min(1)
      .max(QUESTION_IDS.length),
    reply: z.string().trim().min(20).max(REPLY_MAX_CHARS),
    /** Names the request for its cancel button (`llm:cancel`). */
    requestId: LlmRequestIdSchema.optional(),
  }),
  "llm:replyPhotos": z.object({
    /** The location, for the AI record book. */
    siteId: z.string().max(200).optional(),
    questions: z
      .array(
        z.object({
          id: z.enum(QUESTION_IDS),
          text: z.string().min(1).max(600),
        }),
      )
      .min(1)
      .max(QUESTION_IDS.length),
    photos: z.array(ReplyPhotoSchema).min(1).max(REPLY_PHOTOS_MAX),
    /** Names the request for its cancel button (`llm:cancel`). */
    requestId: LlmRequestIdSchema.optional(),
  }),
  /** Aborts a running AI request started with this `requestId`. */
  "llm:cancel": z.object({ requestId: LlmRequestIdSchema }),
  // A chat question over the whole portfolio; the app computes the answer.
  "llm:portfolioQuery": z.object({
    question: z.string().trim().min(1).max(2_000),
    context: PortfolioQueryContextSchema,
    requestId: LlmRequestIdSchema.optional(),
  }),
  // A goal in one sentence; the user starts every step it names.
  "llm:goalPlan": z.object({
    sentence: z.string().trim().min(3).max(GOAL_SENTENCE_MAX),
    context: PortfolioQueryContextSchema,
    requestId: LlmRequestIdSchema.optional(),
  }),
} as const;

export const ipcResponse = {
  "file:showExported": z.object({ ok: z.boolean() }),
  "csv:parse": ImportResultSchema,
  "xlsx:parse": ImportResultSchema,
  "geocode:search": z.array(
    z.object({ label: z.string(), lat: LatitudeSchema, lon: z.number() }),
  ),
  "places:autocomplete": z.object({
    suggestions: z.array(PlaceSuggestionSchema),
    /** Photon unreachable: suggestions are local (directory, portfolios). */
    onlineUnavailable: z.boolean(),
    /** Photon not asked: the proxy sign-in is missing or was cancelled. */
    proxySignInMissing: z.boolean(),
  }),
  "boundary:detect": BoundaryResultSchema,
  "parcels:around": ParcelsAroundSchema,
  "parcels:forAddress": AddressParcelsSchema,
  "osm:details": OsmDetailsSchema,
  "hail:history": HailHistorySchema,
  "hail:radar": RadarHailResultSchema,
  "hailEvents:list": HailEventListSchema,
  "hailEvents:get": HailEventDetailSchema.nullable(),
  "hailEvents:import": HailEventSummarySchema,
  "hailEvents:delete": z.boolean(),
  "hailEvents:loadHistoric": HailEventSummarySchema,
  "hailEvents:save": HailEventSummarySchema,
  "hailEvents:asIf": AsIfHistorySchema,
  "hailEvents:suggestDays": CandidateDaysSchema,
  "hailModel:status": HailModelStatusSchema,
  "hailModel:install": HailModelStatusSchema.nullable(),
  "hailModel:remove": HailModelStatusSchema,
  "hailModel:portfolio": HailPortfolioSummarySchema,
  "hailModel:assess": HailAssessmentResultSchema,
  "detect:vehicles": DetectionResultSchema,
  "detect:vehiclesSweep": VehicleSweepSchema,
  "stockSeries:scan": StockScanProgressSchema,
  "stockSeries:cancel": z.void(),
  "stockSeries:reset": z.void(),
  "stockSeries:get": StockSeriesSchema,
  "stockSeries:boxes": StockSceneBoxesSchema.nullable(),
  "stockSeries:review": z.void(),
  "stockSeries:usedArea": UsedAreaSchema,
  /** Sites of the portfolio with at least one counted image. */
  "stockSeries:sites": z.array(StockSiteIdSchema).max(10_000),
  "stockSeries:stockRange": VehicleTimelineSchema.nullable(),
  "weather:fetch": z.record(z.string(), z.number()),
  "risk:score": RiskAssessmentSchema,
  "natcat:resolve": NatCatAssessmentSchema.nullable(),
  "natcat:testConnector": NatCatConnectorTestSchema,
  "analyze:dealership": AnalyzedDealershipSchema,
  "risk:scoreSites": z.object({
    results: z
      .array(
        z.union([
          z.object({ id: z.string(), risk: RiskAssessmentSchema }),
          z.object({ id: z.string(), error: z.string().max(2_000) }),
        ]),
      )
      .max(ANALYSIS_JOB_MAX_SITES),
  }),
  "analysisJob:start": AnalysisJobSummarySchema,
  "analysisJob:cancel": z.void(),
  "analysisJob:parameters": z.void(),
  "analysisJob:ack": z.void(),
  "analysisJob:attach": AnalysisJobStateSchema,
  "sessions:list": z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      updatedAt: z.string(),
      /** Saved state of this portfolio id (see `Session.snapshotOf`). */
      snapshotOf: z.string().optional(),
    }),
  ),
  "sessions:load": SessionSchema.nullable(),
  "sessions:save": z.object({
    ok: z.boolean(),
    revision: z.number().int().nonnegative(),
  }),
  "sessions:saveChanges": z.union([
    z.object({ ok: z.literal(true), revision: z.number().int().nonnegative() }),
    z.object({ ok: z.literal(false) }),
  ]),
  "sessions:delete": z.object({ ok: z.boolean() }),
  "conversations:list": z.array(
    z.object({ id: z.string(), name: z.string(), updatedAt: z.string() }),
  ),
  "conversations:load": ConversationSchema.nullable(),
  "conversations:save": z.object({ ok: z.boolean() }),
  "conversations:delete": z.object({ ok: z.boolean() }),
  "llm:chatIntent": z.object({ intent: z.enum(["create", "edit", "chat"]) }),
  "llm:reviewPlan": ReviewPlanSchema,
  "llm:columnMapping": ColumnOverridesSchema,
  "llm:addressRepair": z
    .array(AddressRepairRowSchema)
    .max(ADDRESS_REPAIR_MAX_ROWS),
  "llm:chatTools": z.object({ calls: z.array(ChatToolCallSchema) }),
  "llm:scenarioDraft": ScenarioDraftSchema,
  "llm:dashboardSurface": z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      surface: A2uiSurfaceSchema,
      repaired: z.boolean(),
    }),
    z.object({
      ok: z.literal(false),
      issues: z.array(z.object({ path: z.string(), message: z.string() })),
    }),
  ]),
  "dashboards:list": z.array(
    z.object({ id: z.string(), name: z.string(), updatedAt: z.string() }),
  ),
  "dashboards:load": DashboardSchema.nullable(),
  "dashboards:save": z.object({ ok: z.boolean() }),
  "dashboards:delete": z.object({ ok: z.boolean() }),
  "portfolio:export": z.object({ path: z.string().nullable() }),
  "portfolio:import": SessionSchema.nullable(),
  "report:export": z.object({ path: z.string().nullable() }),
  "report:readonlyView": z.object({ path: z.string().nullable() }),
  "report:location": z.object({ path: z.string().nullable() }),
  "report:comparison": z.object({ path: z.string().nullable() }),
  "report:hailEvent": z.object({ path: z.string().nullable() }),
  "report:asIfHistory": z.object({ path: z.string().nullable() }),
  "report:locations": z.object({
    /** The folder (the PDF file for a combined report); null when cancelled. */
    path: z.string().nullable(),
    count: z.number().int().nonnegative(),
  }),
  "llm:testConnection": LlmConnectionTestSchema,
  "llm:listModels": z.object({
    models: z.array(z.object({ id: z.string(), label: z.string().optional() })),
  }),
  "llm:detectLocal": z.array(LocalRuntimeStatusSchema),
  "hf:searchModels": z.array(HfModelSummarySchema),
  "hf:modelFiles": HfModelFilesSchema,
  "settings:get": SettingsSchema,
  "settings:set": SettingsSchema,
  "settings:setLlmApiKey": z.object({ ok: z.boolean() }),
  "settings:deleteLlmApiKey": z.object({ ok: z.boolean() }),
  "settings:setNatCatApiKey": z.object({ ok: z.boolean() }),
  "settings:deleteNatCatApiKey": z.object({ ok: z.boolean() }),
  "map:capture": z.object({
    locale: ExportLocaleSchema.optional(),
    path: z.string().nullable(),
    ok: z.boolean(),
  }),
  "clipboard:writeText": z.object({ ok: z.boolean() }),
  "imagery:select": ImagerySelectionSchema,
  "imagery:testCustom": ImagerySourceTestSchema,
  "imagery:timeline": ImageryTimelineSchema,
  "imagery:waybackImage": ImageryCandidateSchema.nullable(),
  "imagery:prefetch": z.null(),
  "dealerDirectory:status": DealerDirectoryStatusSchema.nullable(),
  "dealerDirectory:update": DealerDirectoryUpdateSchema.nullable(),
  "hailZones:overlay": HailZoneOverlaySchema,
  "buildings:overlay": BuildingOverlaySchema,
  "model:status": z.object({
    available: z.boolean(),
    /** Target folder where the install wizard places/expects the model. */
    installDir: z.string(),
    /** Whether a download source is configured (otherwise manual instructions only). */
    downloadConfigured: z.boolean(),
    /** The model the next count is made with; null without a usable one. */
    active: z
      .object({
        name: z.string(),
        version: z.string(),
        kind: z.enum(["recommended", "previous", "alternative", "custom"]),
        /** Its entry in the wizard's list; null for an own or earlier model. */
        id: z.enum(INSTALLABLE_MODEL_IDS).nullable(),
        /** Its own detection threshold, used while the parameter is default. */
        defaultConfidence: z.number().min(0).max(1).nullable(),
      })
      .nullable(),
    /** The model the app recommends and the wizard installs. */
    recommended: z.object({ name: z.string(), version: z.string() }),
  }),
  // `canceled`: the file dialog was closed. The other reasons say why the
  // picked file was not taken over; the window words them.
  "model:import": z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), name: z.string(), version: z.string() }),
    z.object({
      ok: z.literal(false),
      reason: z.enum([
        "canceled",
        "noManifest",
        "invalidManifest",
        "noChecksum",
        "checksumMismatch",
        "tooLarge",
      ]),
    }),
  ]),
  "update:status": UpdateStatusSchema,
  "update:check": UpdateStatusSchema,
  "app:flushDone": z.object({ ok: z.boolean() }),
  "update:download": UpdateStatusSchema,
  "update:install": z.object({ ok: z.boolean() }),
  "diagnostics:export": z.object({ path: z.string().nullable() }),
  "data:resetAll": z.object({ ok: z.boolean() }),
  "policy:get": PolicyStatusSchema,
  "backup:create": z.object({ path: z.string().nullable() }),
  "backup:restore": z.discriminatedUnion("state", [
    z.object({ state: z.literal("cancelled") }),
    z.object({ state: z.literal("restarting") }),
    z.object({
      state: z.literal("rejected"),
      problem: z.enum([
        "not-a-database",
        "not-this-app",
        "newer-schema",
        "damaged",
      ]),
      schemaVersion: z.number().int().optional(),
    }),
  ]),
  "geocoding:clearCache": z.object({ removed: z.number().int().min(0) }),
  "weather:setApiKey": z.object({ ok: z.boolean() }),
  "aiLog:list": AiLogPageSchema,
  "aiLog:get": AiLogDetailSchema.nullable(),
  "aiLog:clear": z.object({ ok: z.boolean() }),
  "aiLog:export": z.object({ path: z.string().nullable() }),
  "gateway:status": AgentGatewayStatusSchema,
  "gateway:rotateToken": AgentGatewayStatusSchema,
  // null: the save dialog was cancelled.
  "gateway:saveDesktopPackage": z.object({ path: z.string().nullable() }),
  "gateway:copySetup": z.object({ ok: z.boolean() }),
  "agent:commandResult": z.object({ ok: z.boolean() }),
  "proxy:authAnswer": z.object({ ok: z.boolean() }),
  "mcp:serverTools": McpServerToolsSchema,
  "mcp:setServerToken": z.object({ ok: z.boolean() }),
  "mcp:chatLookup": z.object({
    results: z.string(),
    used: z.array(
      z.object({ server: z.string(), tool: z.string(), ok: z.boolean() }),
    ),
    needsApproval: z.array(z.object({ server: z.string(), tool: z.string() })),
  }),
  "llm:siteCheck": SiteCheckResultSchema,
  "llm:boundaryOpinion": BoundaryOpinionSchema,
  "decisions:answer": DecisionRunSchema,
  "ai:runUsage": RunUsageSchema,
  "decisions:test": z.object({
    ok: z.boolean(),
    engine: DecisionEngineSchema,
    model: z.string(),
    probability: z.number().min(0).max(1).nullable(),
    error: z.string().optional(),
  }),
  "decisions:engine": z.object({
    /** null: nothing is set up that could answer. */
    engine: DecisionEngineSchema.nullable(),
    model: z.string(),
    /** False when the image would leave this computer. */
    local: z.boolean(),
  }),
  "decisions:localModels": z.object({
    reachable: z.boolean(),
    installed: z.array(z.string()),
    /** Installed names that Ollama forwards to its cloud. */
    remote: z.array(z.string()),
  }),
  "decisions:setKey": z.object({ ok: z.boolean() }),
  "decisions:examples": z.array(SiteQuestionExampleSchema),
  "decisions:setExample": z.array(SiteQuestionExampleSchema),
  "decisions:removeExample": z.array(SiteQuestionExampleSchema),
  // `model`: the model that wrote it, named in the note when adopted.
  "llm:evidenceMemo": EvidenceMemoSchema.extend({
    model: z.string().max(200).optional(),
    /** Prompt template and version, kept with a report commentary. */
    promptId: z.string().max(120).optional(),
  }),
  "llm:questionnaireAnswers": z.object({
    answers: z.array(QuestionnaireAnswerSchema),
    model: z.string().max(200).optional(),
  }),
  "llm:replyPhotos": z.object({
    findings: z.array(PhotoFindingSchema),
    model: z.string().max(200).optional(),
  }),
  // false: nothing with this id was running (already done or cancelled).
  "llm:cancel": z.object({ ok: z.boolean() }),
  // null: the question is not a query over the portfolio.
  "llm:portfolioQuery": z.object({ query: PortfolioQuerySchema.nullable() }),
  // null: the app has no step for it, or it is left to a person.
  "llm:goalPlan": z.object({ plan: GoalPlanSchema.nullable() }),
} as const;

export type IpcRequest = {
  [K in keyof typeof ipcRequest]: z.infer<(typeof ipcRequest)[K]>;
};
export type IpcResponse = {
  [K in keyof typeof ipcResponse]: z.infer<(typeof ipcResponse)[K]>;
};
