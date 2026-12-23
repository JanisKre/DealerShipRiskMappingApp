import {
  OLLAMA_CLOUD_ORIGIN,
  isLoopbackUrl,
  isOllamaCloudModel,
  urlOrigin,
} from "@shared/llm-config";
import { fetchWithResilience } from "../core/http.service";
import { aiJson } from "./ai-body";
import { assertAiEndpointAllowed } from "../core/policy.service";

/**
 * Finds out where a model behind an address on this computer really runs.
 * Ollama forwards requests for its cloud models to ollama.com, so for them
 * the loopback address is only the first hop. The name usually tells; a
 * copy under another name is recognised by the `remote_host` Ollama reports
 * for it. Any other local server that forwards requests by itself (a proxy
 * the user runs) cannot be recognised and counts as this computer.
 */

const SHOW_TIMEOUT_MS = 3_000;
/** A name can be pointed at another model at any time. */
const CACHE_MS = 60_000;

const cache = new Map<string, { at: number; origin: string | null }>();

/** For tests. */
export function clearRemoteModelCache(): void {
  cache.clear();
}

/**
 * The remote origin in an Ollama model description (`/api/show`, an entry
 * of `/api/tags`), or null for a model that runs on this computer.
 */
export function remoteOriginOf(model: unknown): string | null {
  if (typeof model !== "object" || model === null) return null;
  const { remote_host: host, remote_model: name } = model as {
    remote_host?: unknown;
    remote_model?: unknown;
  };
  if (typeof host === "string" && host.trim()) {
    const origin = urlOrigin(host);
    if (origin && isLoopbackUrl(origin)) return null;
    // Unreadable, but not here: name the usual destination.
    return origin ?? OLLAMA_CLOUD_ORIGIN;
  }
  return typeof name === "string" && name.trim() ? OLLAMA_CLOUD_ORIGIN : null;
}

/**
 * The origin a request to `model` at `baseUrl` is forwarded to, or null
 * when it stays where `baseUrl` points. Asks the local server only, and
 * only for the model's description.
 */
export async function remoteModelOrigin(
  baseUrl: string,
  model: string,
): Promise<string | null> {
  if (!model.trim() || !isLoopbackUrl(baseUrl)) return null;
  if (isOllamaCloudModel(model)) return OLLAMA_CLOUD_ORIGIN;
  const root = new URL(baseUrl).origin;
  const key = `${root}\n${model}`;
  const known = cache.get(key);
  if (known && Date.now() - known.at < CACHE_MS) return known.origin;
  try {
    const res = await fetchWithResilience(
      `${root}/api/show`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      },
      { retries: 0, timeoutMs: SHOW_TIMEOUT_MS },
    );
    // Not Ollama, or a model it does not know: nothing is forwarded.
    const origin = res.ok
      ? remoteOriginOf(await aiJson(res).catch(() => null))
      : null;
    if (res.status < 500) cache.set(key, { at: Date.now(), origin });
    return origin;
  } catch {
    // No answer: the request itself will report the unreachable server.
    return null;
  }
}

/**
 * Like {@link remoteModelOrigin}, and throws when the machine-wide policy
 * does not allow that destination. Called before every request to a model.
 */
export async function assertModelDestinationAllowed(
  baseUrl: string,
  model: string,
): Promise<string | null> {
  const origin = await remoteModelOrigin(baseUrl, model);
  if (origin) assertAiEndpointAllowed(origin);
  return origin;
}
