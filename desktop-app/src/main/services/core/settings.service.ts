import { safeStorage } from "electron";
import { randomBytes } from "node:crypto";
import { validateMcpServerUrl } from "@shared/mcp-client";
import type { LlmProvider, NatCatApiProvider, Settings } from "@shared/types";
import { NAT_CAT_API_PROVIDERS, SettingsSchema } from "@shared/types";
import { effectiveNatCatRouting } from "@shared/natcat-routing";
import { validateTileTemplate } from "@shared/tile-template";
import { validateOverpassUrl } from "@shared/overpass-url";
import {
  GOOGLE_DECISIONS_BASE_URL,
  SYSTEMONE_DEFAULT_BASE_URL,
  validateDecisionEndpoint,
  validateOllamaOrigin,
} from "@shared/decision-engines";
import {
  OFFICIAL_LLM_BASE_URLS,
  isLoopbackUrl,
  isOpenAiApiUrl,
  isSecureLlmBaseUrl,
  llmEndpointOrigin,
  urlOrigin,
} from "@shared/llm-config";
import { getDb } from "../../db/database";
import { environmentKeysAllowed } from "./policy.service";

/**
 * Settings persistence. Regular settings as JSON in the settings table.
 * LLM API keys are encrypted via safeStorage (OS keychain) —
 * never in plaintext, never in the renderer.
 */

const SETTINGS_KEY = "app.settings";

// The fusion engine is the supported operational detector. Legacy stays in the
// schema so benchmarks and tests can still compare both engines.
const DEFAULTS: Settings = { language: "de", boundaryEngine: "cascade" };

export function getSettings(): Settings {
  const row = getDb()
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(SETTINGS_KEY) as { value: string } | undefined;
  if (!row) return DEFAULTS;
  let raw: unknown;
  try {
    raw = JSON.parse(row.value);
  } catch {
    // A damaged settings row must not prevent the application from starting.
    return DEFAULTS;
  }
  const parsed = SettingsSchema.safeParse(raw);
  if (!parsed.success) return DEFAULTS;
  // The engine is no longer user-selectable; a value saved by an older build
  // ("legacy", "fused") must not pin a retired detector with no way to undo it.
  return withKeyPresence({ ...parsed.data, boundaryEngine: "cascade" });
}

export function setSettings(partial: Partial<Settings>): Settings {
  // The custom tile template is fetched by the main process; reject it here
  // rather than at use, so the user sees why it was not saved.
  // An empty value disconnects the source (an undefined key would not
  // survive IPC); what was stated about it goes with it.
  if (partial.wmsTileUrl !== undefined) {
    if (partial.wmsTileUrl.trim() === "") {
      partial = { ...partial, wmsTileUrl: undefined, customImagery: undefined };
    } else {
      const check = validateTileTemplate(partial.wmsTileUrl);
      if (!check.ok) {
        throw new Error(`Invalid tile template (${check.problem})`);
      }
      partial = { ...partial, wmsTileUrl: check.template };
    }
  }
  // The AI endpoint: an http(s) address without embedded credentials, as
  // the settings form requires. (A "user:pw@" address would sit in the
  // settings file in clear text; the key belongs in the key store.)
  const baseUrl = partial.llm?.baseUrl?.trim();
  if (baseUrl) {
    let url: URL | null;
    try {
      url = new URL(baseUrl);
    } catch {
      url = null;
    }
    if (!url || !["http:", "https:"].includes(url.protocol))
      throw new Error("Invalid AI base URL (http or https address expected)");
    if (url.username || url.password)
      throw new Error("Invalid AI base URL (must not contain credentials)");
    // Key and portfolio data travel encrypted, except on this computer.
    if (!isSecureLlmBaseUrl(url.toString()))
      throw new Error(
        "Invalid AI base URL (HTTPS required except on this computer)",
      );
  }
  // The Overpass server is queried by the main process: same rule.
  // An empty value clears it (an undefined key would not survive IPC).
  if (partial.overpassUrl !== undefined) {
    if (partial.overpassUrl.trim() === "") {
      partial = { ...partial, overpassUrl: undefined };
    } else {
      const check = validateOverpassUrl(partial.overpassUrl);
      if (!check.ok) {
        throw new Error(`Invalid Overpass server (${check.problem})`);
      }
      partial = { ...partial, overpassUrl: check.url };
    }
  }
  // Decision endpoints are fetched by the main process: a SystemOne server
  // over HTTPS or on this computer, Ollama on this computer only. An empty
  // value clears the address.
  if (partial.decisions !== undefined) {
    const decisions = { ...partial.decisions };
    if (decisions.systemoneBaseUrl !== undefined) {
      if (decisions.systemoneBaseUrl.trim() === "") {
        delete decisions.systemoneBaseUrl;
      } else {
        const check = validateDecisionEndpoint(decisions.systemoneBaseUrl);
        if (!check.ok)
          throw new Error(`Invalid decision server (${check.problem})`);
        decisions.systemoneBaseUrl = check.url;
      }
    }
    if (decisions.ollamaBaseUrl !== undefined) {
      if (decisions.ollamaBaseUrl.trim() === "") {
        delete decisions.ollamaBaseUrl;
      } else {
        const check = validateOllamaOrigin(decisions.ollamaBaseUrl);
        if (!check.ok)
          throw new Error(
            `Invalid Ollama address (${check.problem}; this computer only)`,
          );
        decisions.ollamaBaseUrl = check.url;
      }
    }
    // Presence flags are computed, never stored.
    delete decisions.hasGoogleKey;
    delete decisions.hasSystemoneKey;
    partial = { ...partial, decisions };
  }
  // MCP servers are contacted by the main process: HTTPS, or HTTP on this
  // computer only; ids must be unique. Tools the user allowed belong to
  // the address they were allowed for.
  if (partial.mcpServers !== undefined) {
    const ids = new Set<string>();
    const before = new Map(
      (getSettings().mcpServers ?? []).map((s) => [s.id, s]),
    );
    partial = {
      ...partial,
      mcpServers: partial.mcpServers.map((server) => {
        const check = validateMcpServerUrl(server.url);
        if (!check.ok) {
          throw new Error(`Invalid MCP server URL (${check.problem})`);
        }
        if (ids.has(server.id)) throw new Error("Duplicate MCP server id");
        ids.add(server.id);
        const old = before.get(server.id);
        const moved = old != null && old.url !== check.url;
        return {
          ...server,
          url: check.url,
          ...(moved ? { allowedTools: [] } : {}),
        };
      }),
    };
  }
  const previous = getSettings();
  const merged = { ...previous, ...partial };
  if (merged.weather) {
    // The key's presence is computed, never stored.
    const { hasApiKey: _computed, ...weather } = merged.weather;
    merged.weather = weather;
  }
  const validated = SettingsSchema.parse(merged);
  bindNatCatKeys(previous);
  getDb()
    .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
    .run(SETTINGS_KEY, JSON.stringify(validated));
  forgetSecretsOfChangedEndpoints(previous, validated);
  // Recompute key presence: after a provider switch the merged flag still
  // describes the previous provider's key.
  return withKeyPresence(validated);
}

/**
 * A token or key saved for one server must not travel to another: when a
 * server's address changes, or the server is removed, its secret goes.
 */
function forgetSecretsOfChangedEndpoints(
  previous: Settings,
  next: Settings,
): void {
  const now = new Map((next.mcpServers ?? []).map((s) => [s.id, s.url]));
  for (const server of previous.mcpServers ?? []) {
    if (now.get(server.id) !== server.url) {
      deleteSecret(mcpServerTokenKey(server.id));
    }
  }
  const systemone = (s: Settings): string =>
    s.decisions?.systemoneBaseUrl || SYSTEMONE_DEFAULT_BASE_URL;
  if (systemone(previous) !== systemone(next)) {
    deleteSecret(decisionKeyName("systemone"));
  }
}

/**
 * Fills the `has*ApiKey` flags. Only inspects presence: decrypting during
 * startup accesses the macOS Keychain before the user actually needs an API.
 */
function withKeyPresence(settings: Settings): Settings {
  if (settings.llm) {
    settings.llm.hasApiKey = hasLlmApiKey(
      settings.llm.provider,
      llmEndpointOrigin(settings.llm.provider, settings.llm.baseUrl),
    );
  }
  for (const server of settings.mcpServers ?? []) {
    server.hasToken = hasSecret(mcpServerTokenKey(server.id));
  }
  if (settings.decisions) {
    settings.decisions.hasGoogleKey =
      hasSecret(decisionKeyName("google")) || googleEnvKey() != null;
    settings.decisions.hasSystemoneKey = hasSecret(
      decisionKeyName("systemone"),
    );
  }
  // Only where there is something to say: unset means no key.
  const weatherKey = hasSecret(WEATHER_KEY);
  if (settings.weather || weatherKey) {
    settings.weather = { ...settings.weather, hasApiKey: weatherKey };
  }
  if (settings.natCat) {
    settings.natCat.catnetHasApiKey = hasNatCatApiKey(
      "swissre-catnet",
      settings,
    );
    for (const [provider, connector] of Object.entries(
      settings.natCat.connectors ?? {},
    )) {
      connector.hasApiKey = hasNatCatApiKey(
        provider as NatCatApiProvider,
        settings,
      );
    }
  }
  return settings;
}

// --- Secrets via safeStorage ---------------------------------------------

export const KEYCHAIN_MISSING = "safeStorage (OS keychain) not available";
export const KEYCHAIN_WEAK =
  "No OS keyring found (Linux): secrets would be stored with a fixed password. Install and unlock a keyring (GNOME Keyring, KWallet) and restart the app.";

/**
 * Whether secrets can be encrypted with a key the OS protects. On Linux
 * without a keyring Electron falls back to `basic_text`, a fixed password
 * built into Chromium: anyone with the database could decrypt the keys.
 * `allowWeak` is for secrets the app generates itself and can replace
 * (the local gateway token), never for keys the user brings.
 */
function assertKeychain(allowWeak = false): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error(KEYCHAIN_MISSING);
  if (allowWeak || process.platform !== "linux") return;
  const backend = safeStorage.getSelectedStorageBackend?.();
  if (backend === "basic_text" || backend === "unknown") {
    throw new Error(KEYCHAIN_WEAK);
  }
}

function setSecret(key: string, value: string, allowWeak = false): void {
  assertKeychain(allowWeak);
  const enc = safeStorage.encryptString(value).toString("base64");
  setPlain(key, enc);
}

function setPlain(key: string, value: string): void {
  getDb()
    .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
    .run(key, value);
}

function getPlain(key: string): string | null {
  const row = getDb()
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

function getSecret(key: string): string | null {
  const value = getPlain(key);
  if (value == null) return null;
  try {
    return safeStorage.decryptString(Buffer.from(value, "base64"));
  } catch {
    return null;
  }
}

function hasSecret(key: string): boolean {
  return (
    getDb()
      .prepare("SELECT 1 AS present FROM settings WHERE key = ?")
      .get(key) != null
  );
}

function deleteSecret(key: string): void {
  getDb().prepare("DELETE FROM settings WHERE key = ?").run(key);
}

const GATEWAY_TOKEN_KEY = "gateway.token";

/** Bearer token of the agent gateway; null until it was enabled once. */
export function getGatewayToken(): string | null {
  return getSecret(GATEWAY_TOKEN_KEY);
}

/** Whether a gateway token exists, without decrypting it. */
export function hasGatewayToken(): boolean {
  return hasSecret(GATEWAY_TOKEN_KEY);
}

/** Creates the gateway token on first use; `rotate` replaces it. */
export function ensureGatewayToken(rotate = false): string {
  const existing = rotate ? null : getGatewayToken();
  if (existing) return existing;
  const token = randomBytes(32).toString("base64url");
  // Generated here and replaceable with one click: a weak Linux keyring
  // must not switch the local gateway off.
  setSecret(GATEWAY_TOKEN_KEY, token, true);
  return token;
}

function mcpServerTokenKey(id: string): string {
  return `mcp.token.${id}`;
}

/** Stores the bearer token of an external MCP server; empty removes it. */
export function setMcpServerToken(id: string, token: string): void {
  if (token.trim()) setSecret(mcpServerTokenKey(id), token.trim());
  else deleteSecret(mcpServerTokenKey(id));
}

export function getMcpServerToken(id: string): string | null {
  return getSecret(mcpServerTokenKey(id));
}

// --- Open-Meteo customer API -----------------------------------------------

const WEATHER_KEY = "weather.apikey.open-meteo";

/** Stores the Open-Meteo customer API key; empty removes it. */
export function setWeatherApiKey(apiKey: string): void {
  if (apiKey.trim()) setSecret(WEATHER_KEY, apiKey.trim());
  else deleteSecret(WEATHER_KEY);
}

export function getWeatherApiKey(): string | null {
  return getSecret(WEATHER_KEY);
}

// --- Decision endpoints ---------------------------------------------------

export type DecisionKeyKind = "google" | "systemone";

function decisionKeyName(kind: DecisionKeyKind): string {
  return `decisions.apikey.${kind}`;
}

/** Stores the key of a decision endpoint; empty removes it. */
export function setDecisionApiKey(kind: DecisionKeyKind, key: string): void {
  if (key.trim()) setSecret(decisionKeyName(kind), key.trim());
  else deleteSecret(decisionKeyName(kind));
}

/**
 * The stored key, else the environment. The environment is read only for
 * the vendor's own endpoint: a self-hosted SystemOne server at another
 * address never receives TypeSafe's key unasked.
 */
export function getDecisionApiKey(kind: DecisionKeyKind): string | null {
  const stored = getSecret(decisionKeyName(kind));
  if (stored) return stored;
  // The Gemini key of the AI settings belongs to the same Google endpoint.
  if (kind === "google")
    return (
      storedLlmApiKey("gemini", urlOrigin(GOOGLE_DECISIONS_BASE_URL)) ??
      googleEnvKey()
    );
  const base = getSettings().decisions?.systemoneBaseUrl;
  if (base && base !== SYSTEMONE_DEFAULT_BASE_URL) return null;
  return envValue("TYPESAFE_AI_API_KEY");
}

function googleEnvKey(): string | null {
  return envValue("GEMINI_API_KEY") ?? envValue("GOOGLE_API_KEY");
}

/**
 * An API key from the environment, unless the machine-wide policy forbids
 * environment keys (`environmentKeys: false`). Every environment fallback
 * of this module goes through here.
 */
function envValue(name: string): string | null {
  if (!environmentKeysAllowed()) return null;
  return process.env[name]?.trim() || null;
}

// --- API-Keys via safeStorage --------------------------------------------

function keyName(provider: LlmProvider): string {
  return `llm.apikey.${provider}`;
}

/** The origin a stored key was saved for (plain text, not a secret). */
function keyOriginName(provider: LlmProvider): string {
  return `llm.apikey.${provider}.origin`;
}

/** Where the provider's requests go with the current settings. */
function currentLlmOrigin(provider: LlmProvider): string | null {
  const llm = getSettings().llm;
  return llmEndpointOrigin(
    provider,
    llm?.provider === provider ? llm.baseUrl : undefined,
  );
}

/**
 * Stores the key for the provider's current endpoint. It is sent only to
 * that origin: a base URL changed later (by the user, an imported setting
 * or a compromised window) does not receive it.
 */
export function setLlmApiKey(provider: LlmProvider, apiKey: string): void {
  setSecret(keyName(provider), apiKey);
  const origin = currentLlmOrigin(provider);
  if (origin) setPlain(keyOriginName(provider), origin);
  else deleteSecret(keyOriginName(provider));
}

/**
 * Removes the stored key and the origin it was bound to. An environment
 * key (OPENAI_API_KEY, …) is not touched: it is not stored by the app.
 */
export function deleteLlmApiKey(provider: LlmProvider): void {
  deleteSecret(keyName(provider));
  deleteSecret(keyOriginName(provider));
}

/**
 * The origin a stored key belongs to. Keys saved before keys were bound
 * are bound on first use to the endpoint configured at that moment.
 */
function storedKeyOrigin(provider: LlmProvider): string | null {
  const bound = getPlain(keyOriginName(provider));
  if (bound) return bound;
  const origin = currentLlmOrigin(provider);
  // Only where an old key surely belonged: the vendor's endpoint or this
  // computer. A key saved before keys were bound, under a base URL that
  // was changed since, must not bind itself to the new server; it is
  // entered once more instead.
  if (!origin || !isTrustedUnboundOrigin(provider, origin)) return null;
  setPlain(keyOriginName(provider), origin);
  return origin;
}

/** The provider's official endpoint, or an address on this computer. */
function isTrustedUnboundOrigin(
  provider: LlmProvider,
  origin: string,
): boolean {
  if (isLoopbackUrl(origin)) return true;
  return (
    (provider === "openai" && isOpenAiApiUrl(origin)) ||
    ((provider === "claude" || provider === "gemini") &&
      origin === urlOrigin(OFFICIAL_LLM_BASE_URLS[provider]))
  );
}

/**
 * The key for a request to `endpoint`: the stored key if it was saved for
 * this origin, else an environment key that belongs there.
 */
export function getLlmApiKey(
  provider: LlmProvider,
  endpoint: string,
): string | null {
  const target = urlOrigin(endpoint);
  if (!target) return null;
  // Not stored or not decryptable: fall back to the environment.
  return storedLlmApiKey(provider, target) ?? envApiKey(provider, target);
}

/** The stored key if it was saved for `target`, without the environment. */
function storedLlmApiKey(
  provider: LlmProvider,
  target: string | null,
): string | null {
  return target &&
    hasSecret(keyName(provider)) &&
    storedKeyOrigin(provider) === target
    ? getSecret(keyName(provider))
    : null;
}

function hasLlmApiKey(provider: LlmProvider, origin: string | null): boolean {
  if (!origin) return false;
  if (hasSecret(keyName(provider))) {
    const bound = getPlain(keyOriginName(provider));
    if (bound === origin) return true;
    // Not yet bound: bound to this endpoint on first use, if it may be.
    if (bound == null && isTrustedUnboundOrigin(provider, origin)) return true;
  }
  return envApiKey(provider, origin) != null;
}

// One key per hazard API provider. The CatNet name predates the generic
// connectors and is kept so existing installations keep their key.
function natCatKeyName(provider: NatCatApiProvider): string {
  return `natcat.apikey.${provider}`;
}

/** The origin a stored key was saved for (plain text, not a secret). */
function natCatKeyOriginName(provider: NatCatApiProvider): string {
  return `${natCatKeyName(provider)}.origin`;
}

/** Where the provider's requests go with these settings. */
function natCatOrigin(
  provider: NatCatApiProvider,
  settings: Settings,
): string | null {
  return urlOrigin(
    effectiveNatCatRouting(settings.natCat).connectors[provider]?.endpoint,
  );
}

/**
 * Binds the keys saved before keys were bound to the address they have been
 * used with so far. Called with the settings in force before every change,
 * so a changed address never becomes the one an old key is bound to. An old
 * key without any address was never used and would be handed to whichever
 * address comes next: it goes, and the settings ask for it.
 */
function bindNatCatKeys(current: Settings): void {
  for (const provider of NAT_CAT_API_PROVIDERS) {
    if (!hasSecret(natCatKeyName(provider))) continue;
    if (getPlain(natCatKeyOriginName(provider)) != null) continue;
    const origin = natCatOrigin(provider, current);
    if (origin) setPlain(natCatKeyOriginName(provider), origin);
    else deleteSecret(natCatKeyName(provider));
  }
}

/** Environment fallback for managed deployments (CatNet only, as before). */
function natCatEnvKey(provider: NatCatApiProvider): string | null {
  if (provider !== "swissre-catnet") return null;
  return envValue("SWISSRE_CATNET_API_KEY");
}

/**
 * Stores the key for the provider's saved endpoint. It is sent only to that
 * origin, like the AI keys, so the endpoint has to be saved first.
 */
export function setNatCatApiKey(
  provider: NatCatApiProvider,
  apiKey: string,
): void {
  if (!apiKey.trim()) throw new Error("NatCat API key cannot be empty");
  const origin = natCatOrigin(provider, getSettings());
  if (!origin)
    throw new Error("Save the provider's endpoint before its API key");
  setSecret(natCatKeyName(provider), apiKey);
  setPlain(natCatKeyOriginName(provider), origin);
}

export function deleteNatCatApiKey(provider: NatCatApiProvider): void {
  deleteSecret(natCatKeyName(provider));
  deleteSecret(natCatKeyOriginName(provider));
}

/**
 * The stored key if it was saved for the origin of the endpoint in
 * `settings`. A key not bound yet belongs to that endpoint: any change of
 * the settings would have bound it to the one before (`bindNatCatKeys`).
 */
function storedNatCatKeyFits(
  provider: NatCatApiProvider,
  settings: Settings,
): boolean {
  const origin = natCatOrigin(provider, settings);
  if (!origin || !hasSecret(natCatKeyName(provider))) return false;
  return (getPlain(natCatKeyOriginName(provider)) ?? origin) === origin;
}

/** The key for the provider's saved endpoint: stored, else the environment. */
export function getNatCatApiKey(provider: NatCatApiProvider): string | null {
  const stored = storedNatCatKeyFits(provider, getSettings())
    ? getSecret(natCatKeyName(provider))
    : null;
  return stored ?? natCatEnvKey(provider);
}

/**
 * The origin the stored key was saved for when the provider's endpoint is
 * another one now, else null: it says why there is no key to send.
 */
export function natCatKeyOtherOrigin(
  provider: NatCatApiProvider,
): string | null {
  if (!hasSecret(natCatKeyName(provider))) return null;
  return storedNatCatKeyFits(provider, getSettings())
    ? null
    : getPlain(natCatKeyOriginName(provider));
}

function hasNatCatApiKey(
  provider: NatCatApiProvider,
  settings: Settings,
): boolean {
  return (
    storedNatCatKeyFits(provider, settings) || natCatEnvKey(provider) != null
  );
}

/**
 * Where the generic LLM_API_KEY may go: the address in LLM_BASE_URL when
 * that is set, else a proxy on this computer or the provider's official
 * endpoint. A remote proxy needs LLM_BASE_URL, so a base URL changed in
 * the settings never receives the key.
 */
function genericKeyMayGo(provider: LlmProvider, origin: string): boolean {
  const paired = urlOrigin(process.env.LLM_BASE_URL);
  if (paired) return origin === paired;
  return isTrustedUnboundOrigin(provider, origin);
}

/**
 * Environment fallback for the API key, so auth can run entirely via a
 * (proxy) env token. A vendor's variable is sent only where it belongs:
 * to the vendor's official endpoint, or to the address its companion
 * base-URL variable names (`ANTHROPIC_BASE_URL`, `OPENAI_BASE_URL`,
 * `GEMINI_BASE_URL`). The
 * generic `LLM_API_KEY` goes where genericKeyMayGo allows.
 */
function envApiKey(provider: LlmProvider, origin: string): string | null {
  // Local runtimes never get a key: a cloud token must not be sent to
  // whatever listens on a local port.
  if (provider === "local") return null;
  const generic = envValue("LLM_API_KEY");
  if (generic && genericKeyMayGo(provider, origin)) return generic;
  // A custom URL is whatever the user typed: a vendor's key from the
  // environment must never be sent there unasked.
  if (provider === "custom") return null;
  const vendor = {
    openai: { keys: ["OPENAI_API_KEY"], baseUrl: "OPENAI_BASE_URL" },
    claude: {
      keys: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"],
      baseUrl: "ANTHROPIC_BASE_URL",
    },
    gemini: {
      keys: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
      baseUrl: "GEMINI_BASE_URL",
    },
  }[provider];
  const allowed = new Set(
    [
      urlOrigin(OFFICIAL_LLM_BASE_URLS[provider]),
      urlOrigin(process.env[vendor.baseUrl]),
    ].filter((o): o is string => o != null),
  );
  // OpenAI's regional addresses (eu.api.openai.com) are OpenAI too.
  const ownRegion = provider === "openai" && isOpenAiApiUrl(origin);
  if (!allowed.has(origin) && !ownRegion) return null;
  for (const name of vendor.keys) {
    const value = envValue(name);
    if (value) return value;
  }
  return null;
}
