/** Aggregated portfolio metrics: PML, clusters, accumulation and scenarios. */
import { z } from "zod";
import { RiskEvidenceSchema } from "./evidence";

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
