/**
 * Results of the app update check and of the connection tests in the
 * settings: NatCat connector, custom imagery source, AI provider, local
 * runtimes and the Hugging Face model search.
 */
import { z } from "zod";
import { LlmCapabilitiesSchema } from "../llm-capabilities";

// --- App updates ---------------------------------------------------------------

/**
 * Update state shown in the settings and as a notification. `canAutoInstall`
 * is true only where the app can update itself (Windows installer builds).
 * `canDownload` is true where it can fetch and check the installer but the
 * user installs it (unsigned macOS builds: a disk image). Elsewhere an
 * update is offered as a link to the release page.
 */
export const UpdateStatusSchema = z.object({
  state: z.enum([
    "unsupported", // development build: no update checks
    "idle",
    "checking",
    "up-to-date",
    "available",
    "downloading",
    // Downloaded and checked: installs on restart (`canAutoInstall`), or
    // the user installs the opened disk image.
    "ready",
    "error",
  ]),
  currentVersion: z.string(),
  latestVersion: z.string().optional(),
  releaseUrl: z.string().url().optional(),
  canAutoInstall: z.boolean(),
  canDownload: z.boolean().optional(),
  /** Download progress 0..1 while `downloading`. */
  progress: z.number().min(0).max(1).optional(),
  checkedAt: z.string().optional(),
  message: z.string().optional(),
  /** `error`: a cause the user need not worry about, with its own text. */
  problem: z.literal("not-signed-yet").optional(),
});
export type UpdateStatus = z.infer<typeof UpdateStatusSchema>;

// --- NatCat connectors --------------------------------------------------------

/** Outcome of a connector test: which perils the endpoint answered. */
export const NatCatConnectorTestSchema = z.object({
  ok: z.boolean(),
  perils: z.array(z.string()),
  message: z.string().optional(),
  latencyMs: z.number().nonnegative(),
});
export type NatCatConnectorTest = z.infer<typeof NatCatConnectorTestSchema>;

/**
 * Outcome of "Test connection" for the custom tile source: one sample tile.
 * `blank` is a reachable source that answers with one flat colour, as
 * services do outside their coverage.
 */
export const ImagerySourceTestSchema = z.object({
  ok: z.boolean(),
  code: z.enum([
    "ok",
    "not-configured",
    "unreachable",
    "http-error",
    "not-an-image",
    "blank",
  ]),
  /** HTTP status for `http-error`. */
  status: z.number().int().optional(),
  /** Start of the server's answer or the network error, for diagnosis. */
  detail: z.string().max(300).optional(),
  /** The sample tile as a PNG data URL. */
  preview: z.string().startsWith("data:image/png;base64,").optional(),
  /** Where the sample tile was requested. */
  lat: z.number(),
  lon: z.number(),
  zoom: z.number().int(),
  latencyMs: z.number().nonnegative(),
});
export type ImagerySourceTest = z.infer<typeof ImagerySourceTestSchema>;

// --- AI provider setup -------------------------------------------------------

/**
 * Outcome of "Test connection". `code` tells the renderer which hint to show;
 * `detail` carries the (truncated) provider response for diagnosis.
 */
export const LlmConnectionTestSchema = z.object({
  ok: z.boolean(),
  code: z.enum([
    "ok",
    "not_configured",
    "auth",
    "not_found",
    "unreachable",
    "error",
  ]),
  detail: z.string().optional(),
  latencyMs: z.number().nonnegative(),
  /** What the model can serve (capability probe after a passed test). */
  capabilities: LlmCapabilitiesSchema.optional(),
});
export type LlmConnectionTest = z.infer<typeof LlmConnectionTestSchema>;

/** Whether a known local runtime answers on its default port. */
export const LocalRuntimeStatusSchema = z.object({
  runtime: z.enum(["ollama", "lmstudio", "llamacpp"]),
  baseUrl: z.string(),
  reachable: z.boolean(),
  modelCount: z.number().optional(),
});
export type LocalRuntimeStatus = z.infer<typeof LocalRuntimeStatusSchema>;

export const HfModelSortSchema = z.enum(["trending", "downloads", "likes"]);
export type HfModelSort = z.infer<typeof HfModelSortSchema>;

/** One GGUF text-generation repository from the Hugging Face Hub search. */
export const HfModelSummarySchema = z.object({
  id: z.string(),
  downloads: z.number(),
  likes: z.number(),
  createdAt: z.string().optional(),
});
export type HfModelSummary = z.infer<typeof HfModelSummarySchema>;

/** Pullable GGUF quantizations of one repository. */
export const HfModelFilesSchema = z.object({
  repoId: z.string(),
  gated: z.boolean(),
  parameters: z.number().optional(),
  contextLength: z.number().optional(),
  quants: z.array(
    z.object({
      tag: z.string(),
      file: z.string(),
      sizeBytes: z.number().optional(),
    }),
  ),
});
export type HfModelFiles = z.infer<typeof HfModelFilesSchema>;
