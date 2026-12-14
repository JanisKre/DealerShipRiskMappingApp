/** A fully analyzed dealership: input data plus boundary, detection and risk. */
import { z } from "zod";
import { AiCommentarySchema } from "../ai-commentary";
import { HandCountsSchema } from "../hand-count";
import { SiteAnswersSchema } from "../site-questions";
import {
  BOUNDARY_PERIODS_MAX,
  BoundaryPeriodSchema,
  BoundaryResultSchema,
} from "./boundary";
import { DealershipInputSchema } from "./dealership";
import { DetectionResultSchema } from "./detection";
import { HailZoneSchema, RiskAssessmentSchema } from "./risk";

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
