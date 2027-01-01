import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isForbiddenTileHost } from "@shared/tile-address";
import {
  HttpRequestError,
  fetchWithResilience,
  readBodyLimited,
  type HttpRequestOptions,
} from "../core/http.service";

/**
 * Requests to the user's own tile server. Its address is whatever was typed
 * into the settings, so the main process must not become a way into places
 * a tile server never is (`isForbiddenTileHost`: this computer, link-local
 * and reserved addresses; a company intranet stays allowed). The request follows no redirect (a public
 * template could otherwise bounce into those places) and its answer is
 * capped.
 */

export const CUSTOM_TILE_MAX_BYTES = 5 * 1024 * 1024;

export type HostResolver = (host: string) => Promise<string[]>;

const resolveHost: HostResolver = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** Throws unless every address of the URL's host is allowed. */
export async function assertAllowedTileHost(
  rawUrl: string,
  resolve: HostResolver = resolveHost,
): Promise<void> {
  const host = new URL(rawUrl).hostname.replace(/^\[|\]$/g, "");
  // A refused name is not even looked up.
  const addresses =
    isIP(host) || isForbiddenTileHost(host) ? [host] : await resolve(host);
  if (addresses.length === 0 || addresses.some(isForbiddenTileHost)) {
    throw new HttpRequestError(
      "Tile server address refused (loopback, link-local or reserved)",
    );
  }
}

/** One tile from the user's own server, checked, without redirects, capped. */
export async function fetchCustomTile(
  url: string,
  options: Pick<
    HttpRequestOptions,
    "timeoutMs" | "retries" | "retryTimeouts"
  > = {},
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
