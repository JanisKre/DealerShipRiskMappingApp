/**
 * Perils, provenance (RiskEvidence), observed hail history and normalized
 * NatCat provider data.
 */
import { z } from "zod";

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
