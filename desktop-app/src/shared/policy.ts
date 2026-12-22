import { z } from "zod";
import { isLoopbackUrl } from "./llm-config";
import { validateOverpassUrl } from "./overpass-url";
import { ScreeningBudgetPolicySchema } from "./screening-budget";

/**
 * Machine-wide policy set by an administrator (docs/admin-guide.md).
 *
 * The app reads one JSON file at start-up from a location only
 * administrators can write to; it is never written by the app. Every key is
 * optional: a key that is missing leaves the user's setting (or the app's
 * default behaviour) in charge. A policy value beats the user's setting, and
 * the settings page shows the control as locked.
 *
 * A missing file means "no policy". A file that cannot be read or does not
 * match this schema is logged and ignored as a whole, so a typo never
 * half-applies a policy.
 */

export const POLICY_FILE_NAME = "policy.json";
/** Folder name under the OS's machine-wide locations (the product name). */
export const POLICY_APP_FOLDER = "Dealership Risk Mapping";

/** A host name as it appears in a URL (no scheme, port or path). */
const HostNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .regex(
    /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/,
    "host name expected (e.g. ai.example.com or *.example.com)",
  );

/** A base URL the main process fetches: HTTPS, or HTTP on this computer. */
const ServiceUrlSchema = z.string().transform((value, ctx) => {
  const check = validateOverpassUrl(value);
  if (!check.ok) {
    ctx.addIssue({ code: "custom", message: `invalid URL (${check.problem})` });
    return z.NEVER;
  }
  return check.url;
});

/** Chromium host allowlist syntax, e.g. "*.corp.example,proxy.corp.example". */
const ChromiumAllowlistSchema = z
  .string()
  .trim()
  .max(1000)
  .regex(/^[a-zA-Z0-9*.,\-_:]*$/, "comma-separated host patterns expected");

export const AI_POLICY_MODES = ["off", "local-only", "allowed-hosts"] as const;
export type AiPolicyMode = (typeof AI_POLICY_MODES)[number];

export const OPEN_METEO_POLICY_MODES = [
  "off",
  "commercial-only",
  "allowed",
] as const;
export type OpenMeteoPolicyMode = (typeof OPEN_METEO_POLICY_MODES)[number];

export const ManagedPolicySchema = z
  .object({
    /** Schema version of the file; only 1 exists. */
    version: z.literal(1).optional(),
    /**
     * Release checks against GitHub. false: no automatic and no manual
     * check (IT rolls out versions). true: automatic checks stay on.
     */
    updateChecks: z.boolean().optional(),
    /**
     * Which AI endpoints the app may contact (chat, memos, site questions,
     * every optional AI feature). "off": none. "local-only": only runtimes
     * on this computer (loopback). "allowed-hosts": this computer and the
     * hosts listed in `allowedHosts`.
     */
    ai: z
      .object({
        mode: z.enum(AI_POLICY_MODES),
        allowedHosts: z.array(HostNameSchema).max(50).optional(),
      })
      .strict()
      .optional(),
    /**
     * false: the local agent gateway (MCP, A2A, AG-UI) cannot be started.
     * Unset under `ai.mode: "off"`: also off; true: allowed even then.
     */
    agentGateway: z.boolean().optional(),
    /**
     * false: API keys in environment variables (OPENAI_API_KEY,
     * ANTHROPIC_API_KEY, LLM_API_KEY, GEMINI_API_KEY, …) are ignored; only
     * keys stored through the settings (OS keychain) are used.
     */
    environmentKeys: z.boolean().optional(),
    /** Own geocoder instances instead of the public OSM services. */
    geocoding: z
      .object({
        /** Nominatim search endpoint, e.g. https://nominatim.corp/search */
        nominatimUrl: ServiceUrlSchema.optional(),
        /** Photon API endpoint, e.g. https://photon.corp/api */
        photonUrl: ServiceUrlSchema.optional(),
        /** Days a geocoding answer stays in the local cache (1–30). */
        cacheDays: z.number().int().min(1).max(30).optional(),
      })
      .strict()
      .optional(),
    /**
     * Open-Meteo, the weather service behind the hail proxy for sites
     * without a postcode zone. "off": never contacted. "commercial-only":
     * only through the customer API with a key stored in the settings.
     * "allowed": the user decides (free API or customer API).
     */
    openMeteo: z.enum(OPEN_METEO_POLICY_MODES).optional(),
    /**
     * Extra hosts the app window may load map images from (an in-house
     * tile server). Added to the window's existing image-host allowlist.
     */
    allowedHosts: z.array(HostNameSchema).max(50).optional(),
    /**
     * Proxy authentication: integrated (NTLM/Kerberos) credentials for
     * servers and proxies, and whether a proxy that asks for a user name
     * and password (Basic, Digest) gets a prompt.
     */
    proxy: z
      .object({
        /** Hosts allowed to receive integrated credentials (Electron `auth-server-whitelist`). */
        authServerAllowlist: ChromiumAllowlistSchema.optional(),
        /** Hosts Kerberos credentials may be delegated to (`auth-negotiate-delegate-whitelist`). */
        authNegotiateDelegateAllowlist: ChromiumAllowlistSchema.optional(),
        /**
         * false: no credential prompt; a Basic or Digest proxy challenge is
         * refused and logged. Unset or true: the window asks the user.
         */
        prompt: z.boolean().optional(),
      })
      .strict()
      .optional(),
    /**
     * Upper limits for the screening run's AI step. Each key lowers the
     * user's own budget (shared/screening-budget.ts); it never raises it.
     */
    screeningRun: ScreeningBudgetPolicySchema.optional(),
  })
  .strict();
export type ManagedPolicy = z.infer<typeof ManagedPolicySchema>;

/** What the app found at start-up (the `policy:get` answer). */
export const PolicyStatusSchema = z.object({
  /** "none": no file; "active": read and applied; "invalid": ignored. */
  state: z.enum(["none", "active", "invalid"]),
  /** Where the app looked. */
  path: z.string(),
  /** The applied policy; empty unless `state` is "active". */
  policy: ManagedPolicySchema,
  /** Why the file was ignored (state "invalid"); never file contents. */
  problem: z.string().max(500).optional(),
});
export type PolicyStatus = z.infer<typeof PolicyStatusSchema>;

/** The policy file's location on this platform. */
export function policyFilePath(
  platform: NodeJS.Platform | string,
  env: Record<string, string | undefined> = {},
): string {
  if (platform === "darwin") {
    return `/Library/Application Support/${POLICY_APP_FOLDER}/${POLICY_FILE_NAME}`;
  }
  if (platform === "win32") {
    const base = (
      env["ProgramData"] ||
      env["PROGRAMDATA"] ||
      "C:\\ProgramData"
    ).replace(/[\\/]+$/, "");
    return `${base}\\${POLICY_APP_FOLDER}\\${POLICY_FILE_NAME}`;
  }
  return `/etc/${POLICY_APP_FOLDER.toLowerCase().replace(/\s+/g, "-")}/${POLICY_FILE_NAME}`;
}

/** Parses the file's text; never throws. */
export function parsePolicy(
  text: string,
): { ok: true; policy: ManagedPolicy } | { ok: false; problem: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, problem: "not valid JSON" };
  }
  const parsed = ManagedPolicySchema.safeParse(raw);
  if (!parsed.success) {
    const problem = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    return { ok: false, problem: problem.slice(0, 500) };
  }
  return { ok: true, policy: parsed.data };
}

/** True when `host` matches a pattern ("ai.example.com" or "*.example.com"). */
export function hostMatches(
  host: string,
  patterns: readonly string[],
): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, "");
  return patterns.some((pattern) => {
    const p = pattern.toLowerCase();
    if (p.startsWith("*.")) {
      const suffix = p.slice(1);
      return name.endsWith(suffix) && name.length > suffix.length;
    }
    return name === p;
  });
}

/** Thrown (as the message prefix) when the policy blocks an AI request. */
export const AI_BLOCKED_BY_POLICY = "AI_BLOCKED_BY_POLICY";

/**
 * Whether the policy lets the app send an AI request to `url`. Without an
 * `ai` key every endpoint the settings allow stays allowed.
 */
export function aiEndpointAllowed(policy: ManagedPolicy, url: string): boolean {
  const ai = policy.ai;
  if (!ai) return true;
  if (ai.mode === "off") return false;
  if (isLoopbackUrl(url)) return true;
  if (ai.mode === "local-only") return false;
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return hostMatches(host, ai.allowedHosts ?? []);
}

/** Whether any AI feature can run at all under the policy. */
export function aiAllowedAtAll(policy: ManagedPolicy): boolean {
  return policy.ai?.mode !== "off";
}

/**
 * Why the policy keeps the local agent gateway off, or null when it may
 * run. "forbidden": `agentGateway: false`. "aiOff": `ai.mode: "off"`
 * without an explicit `agentGateway: true`; the gateway hands portfolio
 * data to whatever AI tool connects, so AI switched off includes it.
 */
export function agentGatewayBlock(
  policy: ManagedPolicy,
): "forbidden" | "aiOff" | null {
  if (policy.agentGateway === false) return "forbidden";
  if (policy.agentGateway === true) return null;
  return policy.ai?.mode === "off" ? "aiOff" : null;
}
