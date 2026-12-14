/** User-tunable risk model parameters and the portfolio parameter change log. */
import { z } from "zod";
import { HAIL_FREQUENCY_BY_ZONE, HAIL_SEVERITY_CLASSES } from "../constants";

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
