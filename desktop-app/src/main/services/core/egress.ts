import { isEgressAllowed } from "@shared/egress-hosts";

/**
 * The state behind the HTTP service's host check (`@shared/egress-hosts`):
 * who supplies the hosts from the settings and the policy, and which
 * refusals were already logged. Kept apart from http.service.ts so the
 * test setup can switch the check off without loading the HTTP stack.
 */

let enforced = true;
let configuredHosts: (() => readonly string[]) | null = null;
const reported = new Set<string>();
/**
 * A capture asks a custom tile server for hundreds of tiles; the settings
 * are not read from the database for each one. Only a "yes" is taken from
 * the cache: a refusal reads the settings anew, so an address saved a
 * moment ago works at once.
 */
const CACHE_MS = 2_000;
let cache: { at: number; hosts: readonly string[] } | null = null;

function readConfigured(): readonly string[] {
  let hosts: readonly string[] = [];
  try {
    hosts = configuredHosts?.() ?? [];
  } catch {
    // Unreadable settings: built-in services only.
  }
  cache = { at: Date.now(), hosts };
  return hosts;
}

/**
 * The hosts of the addresses saved in the settings and the policy, read
 * anew for a request to a host that is not built in. Installed by the main
 * process at start-up; a worker has none and reaches built-in services
 * only. A supplier that throws (unreadable settings) allows nothing more.
 */
export function setConfiguredEgressHosts(
  next: (() => readonly string[]) | null,
): void {
  configuredHosts = next;
  cache = null;
}

/**
 * Off only in unit tests, which send requests to made-up hosts through a
 * stubbed fetch (`egress.test-setup.ts`). The app never turns it off.
 */
export function setEgressEnforced(on: boolean): void {
  enforced = on;
}

/**
 * The host of `rawUrl` when the request must not be sent, else null.
 * Logs each refused host once: a refusal means a missing entry in the
 * built-in list or an address that is not in the settings.
 */
export function refusedEgressHost(rawUrl: string): string | null {
  if (!enforced) return null;
  if (isEgressAllowed(rawUrl)) return null;
  if (
    cache &&
    Date.now() - cache.at < CACHE_MS &&
    isEgressAllowed(rawUrl, cache.hosts)
  )
    return null;
  if (isEgressAllowed(rawUrl, readConfigured())) return null;
  let host = "invalid URL";
  try {
    host = new URL(rawUrl).host || host;
  } catch {
    // Keep the placeholder.
  }
  if (!reported.has(host)) {
    reported.add(host);
    console.warn(
      `Refused a request to ${host}: not a built-in service and not an address from the settings or the policy.`,
    );
  }
  return host;
}
