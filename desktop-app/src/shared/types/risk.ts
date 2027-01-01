/** Peril scores, hail zones and the hail EAL risk assessment of one site. */
import { z } from "zod";
import {
  NatCatAssessmentSchema,
  PERILS,
  PerilSchema,
  RiskEvidenceSchema,
} from "./evidence";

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

/** German postcode (five digits), the key of the hail tables. */
export const HailPostalCodeSchema = z.string().regex(/^\d{5}$/);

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
  /**
   * λ: damaging hail hits per vehicle and year at the site; from the hail
   * model: damaging hail events per year at the lot.
   */
  frequency: z.number().nonnegative(),
  /**
   * Where λ comes from: the installed hail model, the postcode loss table,
   * the zone's value on the parameters page, or a licensed provider. Absent
   * on results stored before screening-0.6.0, whose λ was the zone's or a
   * provider's.
   */
  frequencySource: z
    .enum(["hailModel", "postcode", "zone", "provider"])
    .optional(),
  /**
   * Version of the hail model that was installed at the time, also where it
   * does not cover the location. Absent when none was installed.
   */
  hailModelVersion: z.string().max(80).optional(),
  /**
   * What the hail model gave for the location: events per year by class,
   * class shares, and the loss per vehicle on the lot and event of each
   * class (EUR; an average over all vehicles, also undamaged ones). λ and S
   * of the model belong together: its S must never be combined with a λ per
   * vehicle, nor its λ with the severities of the parameters.
   */
  hailModel: z
    .object({
      lambdaS: z.number().nonnegative(),
      lambdaM: z.number().nonnegative(),
      lambdaL: z.number().nonnegative(),
      pS: z.number().min(0).max(1),
      pM: z.number().min(0).max(1),
      pL: z.number().min(0).max(1),
      severityEur: z.object({
        S: z.number().nonnegative(),
        M: z.number().nonnegative(),
        L: z.number().nonnegative(),
      }),
      /**
       * Only from a model with a scatter of the loss: `severityEur` is then
       * limited to the maximum payout per event, this one is after the
       * deductible as well, and `terms` says what both were computed with.
       */
      severityNetEur: z
        .object({
          S: z.number().nonnegative(),
          M: z.number().nonnegative(),
          L: z.number().nonnegative(),
        })
        .optional(),
      terms: z
        .object({
          deductibleEur: z.number().nonnegative(),
          limitEur: z.number().positive(),
          /** The site's own maximum indemnity, else the model's usual one. */
          ownLimit: z.boolean(),
        })
        .optional(),
    })
    .optional(),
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
  /**
   * Fingerprint of the parameters the result was computed with
   * (shared/risk-parameters-id.ts). Absent on results stored before it
   * existed: their parameter set is unknown.
   */
  parametersId: z.string().max(40).optional(),
  evidence: z.array(RiskEvidenceSchema).optional(),
  /** Provider assessment used to override the screening hail proxy. */
  natCat: NatCatAssessmentSchema.optional(),
  limitations: z.array(z.string()).optional(),
  computedAt: z.string(),
});
export type RiskAssessment = z.infer<typeof RiskAssessmentSchema>;
