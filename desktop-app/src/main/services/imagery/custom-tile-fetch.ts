import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import {
  HttpRequestError,
  fetchWithResilience,
  readBodyLimited,
} from "../core/http.service";

/**
 * Requests to the user's own tile server. Its address is whatever was typed
 * into the settings, so the main process must not become a way into places
 * a tile server never is: this computer (loopback), link-local addresses
 * (169.254.169.254 is the cloud metadata service) and unspecified or
 * multicast ones. Private networks stay allowed: a company WMS on the
 * intranet is a normal setup. The request follows no redirect (a public
 * template could otherwise bounce into those places) and its answer is
 * capped.
 */

export const CUSTOM_TILE_MAX_BYTES = 5 * 1024 * 1024;

/** Addresses a tile server can never legitimately have. */
export function isForbiddenTileAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 || // "this network", 0.0.0.0
      a === 127 || // loopback
      (a === 169 && b === 254) || // link-local, cloud metadata
      a >= 224 // multicast and reserved
    );
  }
  if (kind === 6) {
    const v6 = address.toLowerCase().replace(/^\[|\]$/g, "");
    if (v6 === "::" || v6 === "::1") return true;
    if (/^fe[89ab]/.test(v6)) return true; // link-local fe80::/10
    if (v6.startsWith("ff")) return true; // multicast
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
    return mapped ? isForbiddenTileAddress(mapped[1]) : false;
  }
  return false;
}

export type HostResolver = (host: string) => Promise<string[]>;

const resolveHost: HostResolver = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** Throws unless every address of the URL's host is allowed. */
export async function assertAllowedTileHost(
  rawUrl: string,
  resolve: HostResolver = resolveHost,
): Promise<void> {
  const host = new URL(rawUrl).hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new HttpRequestError("Tile server on this computer refused");
  }
  const addresses = isIP(host) ? [host] : await resolve(host);
  if (addresses.length === 0 || addresses.some(isForbiddenTileAddress)) {
    throw new HttpRequestError(
      "Tile server address refused (loopback, link-local or reserved)",
    );
  }
}

/** One tile from the user's own server, checked, without redirects, capped. */
export async function fetchCustomTile(
  url: string,
  options: { timeoutMs?: number; retries?: number } = {},
  resolve?: HostResolver,
): Promise<{
  status: number;
  ok: boolean;
  contentType: string;
  bytes: Buffer;
}> {
  await assertAllowedTileHost(url, resolve);
  const res = await fetchWithResilience(url, { redirect: "error" }, options);
  const contentType = res.headers.get("content-type") ?? "";
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return {
      status: res.status,
      ok: false,
      contentType,
      bytes: Buffer.alloc(0),
    };
  }
  const bytes = await readBodyLimited(res, CUSTOM_TILE_MAX_BYTES);
  return { status: res.status, ok: true, contentType, bytes };
}
