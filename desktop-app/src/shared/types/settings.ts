/** App settings: LLM, NatCat connectors, imagery, boundary engine and more. */
import { AgentGatewaySettingsSchema } from "../agent-gateway";
import { AiLogRetentionSchema } from "../ai-log";
import { EDITOR_SHORT_NAME_MAX_LENGTH } from "../constants";
import { DecisionSettingsSchema } from "../decision-engines";
import { LlmCapabilitiesSchema } from "../llm-capabilities";
import { MCP_CLIENT_MAX_SERVERS, McpServerConfigSchema } from "../mcp-client";
import { ScreeningBudgetSettingsSchema } from "../screening-budget";
import { z } from "zod";
import { BoundaryEngineSchema } from "./boundary";
import {
  NAT_CAT_API_PROVIDERS,
  NatCatApiProviderSchema,
  RETIRED_NAT_CAT_PROVIDERS,
} from "./evidence";
import { RiskParametersSchema } from "./risk-parameters";

// --- LLM --------------------------------------------------------------------

export const LlmProviderSchema = z.enum([
  "openai",
  "claude",
  "gemini",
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
  /**
   * Budget of the screening run's AI step (shared/screening-budget.ts);
   * a missing key keeps the default, the policy can only lower it.
   */
  screeningBudget: ScreeningBudgetSettingsSchema.optional(),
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
