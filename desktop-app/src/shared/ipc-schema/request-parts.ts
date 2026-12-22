/**
 * Building blocks of the IPC request schemas in `../ipc-schema.ts`: shared
 * ids, coordinates, limits and the explicitly typed request schemas that
 * keep `ipcRequest` below the compiler's serialization limit (TS7056).
 * Only the names that were public before the split are re-exported by
 * `../ipc-schema.ts`.
 */
import { z } from "zod";
import { ANALYSIS_JOB_MAX_SITES } from "../analysis-job";
import {
  ImageryCandidateSchema,
  type ImageryCandidate,
} from "../imagery-sources";
import { WaybackImageSchema, type WaybackImage } from "../imagery-wayback";
import {
  StockOutlinesSchema,
  StockSceneKeySchema,
  StockSceneReviewSchema,
  type StockOutlines,
  type StockSceneReview,
} from "../stock-series";
import {
  BoundaryResultSchema,
  CaptureFrameSchema,
  RiskParametersSchema,
  SettingsSchema,
  type BoundaryResult,
  type CaptureFrame,
  type RiskParameters,
} from "../types";

/** Id of a connected MCP server (see McpServerConfigSchema). */
export const McpServerIdSchema = z.string().regex(/^[a-z0-9-]{1,40}$/);

/** Ids of radar events, imports, saved scenarios and historic days. */
export const HailEventIdSchema = z
  .string()
  .regex(/^(radar|import|saved|radklim)-[0-9A-Za-z]{1,40}$/);

/** Location, optional boundary and parameters of a vehicle count. */
export interface DetectVehiclesRequest {
  lat: number;
  lon: number;
  boundary?: BoundaryResult;
  parameters?: RiskParameters;
  /**
   * Count on this archived Esri version instead of the automatic choice
   * (the image the map shows when a version is pinned). Only the version and
   * the zoom it is seen at are sent; the main process resolves its tiles.
   */
  wayback?: WaybackImage;
  /** The capture of the stored count, so the recount cuts the same image. */
  capture?: CaptureFrame;
}

// Explicitly typed and shared by two channels: inlining the boundary and
// parameter types twice pushes `ipcRequest` past the compiler's
// serialization limit (TS7056).
export const DetectVehiclesRequestSchema: z.ZodType<
  DetectVehiclesRequest,
  unknown
> = z.object({
  lat: z.number(),
  lon: z.number(),
  boundary: BoundaryResultSchema.optional(),
  parameters: RiskParametersSchema.optional(),
  wayback: WaybackImageSchema.optional(),
  capture: CaptureFrameSchema.optional(),
});

export interface StockSiteRequest {
  sessionId: string;
  siteId: string;
}
export const StockSiteIdSchema = z.string().min(1).max(200);
export const StockSiteRequestSchema = z.object({
  sessionId: StockSiteIdSchema,
  siteId: StockSiteIdSchema,
});

export interface StockSeriesRequest extends StockSiteRequest {
  lat: number;
  lon: number;
  outlines: StockOutlines;
}

export interface StockScanRequest extends StockSeriesRequest {
  parameters?: RiskParameters;
  /** Only these images (a retry, "count this image"); default: all due. */
  keys?: string[];
  /** Images to add first (the one the map shows), so no lookup is needed. */
  images?: ImageryCandidate[];
}

// Explicitly typed like the detection request (TS7056).
export const StockSeriesRequestSchema: z.ZodType<StockSeriesRequest, unknown> =
  StockSiteRequestSchema.extend({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    outlines: StockOutlinesSchema,
  });

export const StockScanRequestSchema: z.ZodType<StockScanRequest, unknown> =
  StockSiteRequestSchema.extend({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
    outlines: StockOutlinesSchema,
    parameters: RiskParametersSchema.optional(),
    keys: z.array(StockSceneKeySchema).min(1).max(300).optional(),
    images: z.array(ImageryCandidateSchema).min(1).max(10).optional(),
  });

export const StockSceneBoxesRequestSchema: z.ZodType<
  StockSiteRequest & { key: string; outlines: StockOutlines },
  unknown
> = StockSiteRequestSchema.extend({
  key: StockSceneKeySchema,
  outlines: StockOutlinesSchema,
});

export const StockUsedAreaRequestSchema: z.ZodType<
  StockSeriesRequest & { threshold: number | null },
  unknown
> = StockSiteRequestSchema.extend({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  outlines: StockOutlinesSchema,
  threshold: z.number().min(0).max(1).nullable(),
});

export const StockSceneReviewRequestSchema: z.ZodType<
  StockSiteRequest & { key: string; review: StockSceneReview | null },
  unknown
> = StockSiteRequestSchema.extend({
  key: StockSceneKeySchema,
  review: StockSceneReviewSchema.nullable(),
});

export const StockRangeRequestSchema: z.ZodType<
  StockSiteRequest & { boundary?: BoundaryResult },
  unknown
> = StockSiteRequestSchema.extend({
  boundary: BoundaryResultSchema.optional(),
});

/** Longest text the renderer may put on the clipboard (a long chat answer). */
export const CLIPBOARD_TEXT_MAX_CHARS = 100_000;

/** UI language passed to exports so files and dialogs match the app. */
export const ExportLocaleSchema = z.enum(["de", "en", "fr"]);

/** The saved portfolio an export reads (main loads it from the database). */
export const ExportSessionIdSchema = z.string().min(1).max(200);
/** The sites of a filtered selection, by id. */
export const ExportSiteIdsSchema = z
  .array(z.string().min(1).max(200))
  .max(ANALYSIS_JOB_MAX_SITES);

/**
 * A settings update names only the fields it changes. `partial()` alone
 * keeps the default of `language`, so an update without a language would
 * carry "de" and reset the stored language on every other save.
 */
export const SettingsUpdateSchema = SettingsSchema.partial().extend({
  language: SettingsSchema.shape.language.unwrap().optional(),
});

/** Longest API key accepted for the key store (real keys are far shorter). */
export const API_KEY_MAX_CHARS = 4_000;

/** Coordinates in a request: a point on the globe, nothing else. */
export const LatitudeSchema = z.number().min(-90).max(90);
export const LongitudeSchema = z.number().min(-180).max(180);

/** Largest import the main process parses (about 20 MB of text). */
export const IMPORT_TEXT_MAX_CHARS = 20_000_000;
export const IMPORT_BASE64_MAX_CHARS = 28_000_000;

/** Random id the window gives an AI request so it can cancel it. */
export const LlmRequestIdSchema = z.string().uuid();
