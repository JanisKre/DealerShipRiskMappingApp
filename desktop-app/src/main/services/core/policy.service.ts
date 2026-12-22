import { readFileSync, statSync } from "node:fs";
import {
  AI_BLOCKED_BY_POLICY,
  agentGatewayBlock,
  aiEndpointAllowed,
  parsePolicy,
  policyFilePath,
  type ManagedPolicy,
  type OpenMeteoPolicyMode,
  type PolicyStatus,
} from "@shared/policy";

/**
 * The machine-wide policy (shared/policy.ts, docs/admin-guide.md).
 *
 * Read once, synchronously, before the app is ready: proxy switches must be
 * on Chromium's command line before the network stack starts. The app never
 * writes the file and never re-reads it while running; a changed policy
 * applies at the next start. Missing file: no policy. Unreadable or invalid
 * file: logged and ignored as a whole (current behaviour).
 */

let status: PolicyStatus | null = null;

/** Size cap: a policy is a few hundred bytes. */
const MAX_POLICY_BYTES = 64 * 1024;

/** Owner and mode of the policy file (POSIX). */
export interface PolicyFileOwner {
  uid: number;
  mode: number;
}

/**
 * Why a POSIX policy file must not be trusted, or null. The policy can
 * point address data at another geocoder and hand integrated credentials
 * to listed servers, so only root may be able to write it: owned by root,
 * not writable by group or others. (Windows: the folder's ACL, see the
 * admin guide.)
 */
export function untrustedOwnership(owner: PolicyFileOwner): string | null {
  if (owner.uid !== 0) return "not owned by root";
  if ((owner.mode & 0o022) !== 0) return "writable by group or others";
  return null;
}

/** Reads the policy from `path` (default: the platform's location). */
export function loadPolicy(
  path: string = policyFilePath(process.platform, process.env),
  read: (path: string) => string = defaultRead,
  ownerOf: ((path: string) => PolicyFileOwner) | null = process.platform ===
  "win32"
    ? null
    : defaultOwner,
): PolicyStatus {
  let text: string;
  try {
    text = read(path);
    const owner = ownerOf?.(path);
    const untrusted = owner ? untrustedOwnership(owner) : null;
    if (untrusted) {
      const problem = `untrusted file (${untrusted})`;
      console.warn(`Managed policy at ${path} ignored: ${problem}`);
      status = { state: "invalid", path, policy: {}, problem };
      return status;
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      status = { state: "none", path, policy: {} };
      return status;
    }
    const problem = `unreadable (${code ?? "error"})`;
    console.warn(`Managed policy at ${path} ignored: ${problem}`);
    status = { state: "invalid", path, policy: {}, problem };
    return status;
  }
  if (text.length > MAX_POLICY_BYTES) {
    const problem = "larger than 64 KB";
    console.warn(`Managed policy at ${path} ignored: ${problem}`);
    status = { state: "invalid", path, policy: {}, problem };
    return status;
  }
  // A UTF-8 byte order mark (Notepad) is not part of the JSON.
  const parsed = parsePolicy(text.replace(/^\uFEFF/, ""));
  if (!parsed.ok) {
    console.warn(`Managed policy at ${path} ignored: ${parsed.problem}`);
    status = { state: "invalid", path, policy: {}, problem: parsed.problem };
    return status;
  }
  console.info(
    `Managed policy applied from ${path}: ${Object.keys(parsed.policy).join(", ") || "(empty)"}`,
  );
  status = { state: "active", path, policy: parsed.policy };
  return status;
}

function defaultRead(path: string): string {
  return readFileSync(path, { encoding: "utf-8", flag: "r" });
}

function defaultOwner(path: string): PolicyFileOwner {
  const stats = statSync(path);
  return { uid: stats.uid, mode: stats.mode };
}

/** For tests: forget the loaded policy, or set one directly. */
export function setPolicyForTests(policy: ManagedPolicy | null): void {
  status = policy
    ? { state: "active", path: "(test)", policy }
    : { state: "none", path: "(test)", policy: {} };
}

export function getPolicyStatus(): PolicyStatus {
  return status ?? loadPolicy();
}

export function getPolicy(): ManagedPolicy {
  return getPolicyStatus().policy;
}

// --- Gates -----------------------------------------------------------------

/**
 * Throws when the policy forbids an AI request to `url`. Called right
 * before every request to an AI provider or decision engine.
 */
export function assertAiEndpointAllowed(url: string): void {
  if (aiEndpointAllowed(getPolicy(), url)) return;
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    // Keep the raw value for the message.
  }
  throw new Error(
    `${AI_BLOCKED_BY_POLICY}: your organisation's policy does not allow AI requests to ${host}`,
  );
}

/**
 * false when the policy forbids the local agent gateway, directly or by
 * switching AI off (`agentGatewayBlock`).
 */
export function agentGatewayAllowed(): boolean {
  return agentGatewayBlock(getPolicy()) === null;
}

/** false when the policy forbids reading API keys from the environment. */
export function environmentKeysAllowed(): boolean {
  return getPolicy().environmentKeys !== false;
}

/**
 * The policy's say on update checks: undefined leaves it to the user's
 * setting, false forbids every check, true keeps automatic checks on.
 */
export function updateChecksPolicy(): boolean | undefined {
  return getPolicy().updateChecks;
}

export function openMeteoPolicy(): OpenMeteoPolicyMode {
  return getPolicy().openMeteo ?? "allowed";
}

export function nominatimSearchUrl(fallback: string): string {
  return getPolicy().geocoding?.nominatimUrl ?? fallback;
}

export function photonApiUrl(fallback: string): string {
  return getPolicy().geocoding?.photonUrl ?? fallback;
}

/** Days a geocoding answer may stay in the cache; undefined: the default. */
export function geocodingCacheDays(): number | undefined {
  return getPolicy().geocoding?.cacheDays;
}

/**
 * false when the policy switches the proxy credential prompt off
 * (`proxy.prompt`); a Basic or Digest proxy challenge is refused then.
 */
export function proxyPromptAllowed(): boolean {
  return getPolicy().proxy?.prompt !== false;
}

/** Extra hosts the window may load images from. */
export function policyWindowHosts(): string[] {
  return getPolicy().allowedHosts ?? [];
}

/**
 * Command-line switches for integrated authentication (NTLM, Kerberos,
 * Negotiate). Must run before the app is ready. Electron reads its own
 * switch names (`auth-server-whitelist`, `auth-negotiate-delegate-whitelist`;
 * the Chrome browser's `-allowlist` names are not read). Values were checked
 * against the allowlist syntax by the schema.
 */
export function applyProxyPolicy(
  appendSwitch: (name: string, value: string) => void,
): void {
  const proxy = getPolicy().proxy;
  if (proxy?.authServerAllowlist) {
    appendSwitch("auth-server-whitelist", proxy.authServerAllowlist);
  }
  if (proxy?.authNegotiateDelegateAllowlist) {
    appendSwitch(
      "auth-negotiate-delegate-whitelist",
      proxy.authNegotiateDelegateAllowlist,
    );
  }
}
