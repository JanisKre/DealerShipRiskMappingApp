import { STATE_CADASTRE_SERVICES } from "./cadastre-sources";
import { STATE_DOP_SERVICES } from "./imagery-sources";
import { STATE_DOP_ARCHIVES } from "./state-dop-archive";
import { WAYBACK_HOST } from "./imagery-wayback";
import { isUsableTileTemplate } from "./tile-template";

/**
 * The servers the app window may load images from. The window's Content
 * Security Policy has to allow `img-src https:` because the user can add an
 * own tile server; on its own that would let injected markup send data
 * anywhere as an image URL. The main process therefore lets a window
 * request through only to these hosts (`session.webRequest` in index.ts):
 * the basemaps, the state orthophoto services and archives, the cadastre
 * services, the Esri Wayback archive and the user's own tile template.
 */

/** Basemap tile servers (renderer `basemapTiles.ts`), matched exactly. */
export const BASEMAP_IMAGE_HOSTS = [
  "server.arcgisonline.com",
  "services.arcgisonline.com",
  "sgx.geodatenzentrum.de",
  WAYBACK_HOST,
] as const;

/** Tile servers with `{s}` subdomains (a., b., c.), matched by suffix. */
export const BASEMAP_IMAGE_HOST_SUFFIXES = [
  "tile.openstreetmap.org",
  "tile.opentopomap.org",
] as const;

/** Every string under a `url` key, however deeply nested (service variants). */
function urlsIn(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) urlsIn(item, out);
  } else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      if (key === "url" && typeof entry === "string") out.push(entry);
      else urlsIn(entry, out);
    }
  }
  return out;
}

function hostOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** The fixed part of the list; computed once. */
const STATIC_HOSTS: ReadonlySet<string> = new Set(
  [
    ...BASEMAP_IMAGE_HOSTS,
    ...urlsIn(STATE_DOP_SERVICES).map(hostOf),
    ...urlsIn(STATE_DOP_ARCHIVES).map(hostOf),
    ...urlsIn(STATE_CADASTRE_SERVICES).map(hostOf),
  ].filter((host): host is string => host != null),
);

/** The host of the user's own tile template, if it is a usable one. */
export function customTemplateHost(template: unknown): string | null {
  if (!isUsableTileTemplate(template)) return null;
  // Placeholders sit in path and query only (validateTileTemplate).
  const authority = /^https:\/\/([^/?#]+)/i.exec(template)?.[1];
  return authority ? hostOf(`https://${authority}/`) : null;
}

/**
 * Whether the window may load `rawUrl`. `data:`, `blob:` and the app's own
 * scheme are always fine; other http(s) URLs only to the hosts above or to
 * `extraHosts` (the custom tile server, the dev server).
 */
export function isAllowedRendererImageUrl(
  rawUrl: string,
  extraHosts: readonly string[] = [],
): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(url.protocol)) return true;
  const host = url.hostname.toLowerCase();
  if (extraHosts.includes(host)) return true;
  if (url.protocol !== "https:") return false;
  if (STATIC_HOSTS.has(host)) return true;
  return BASEMAP_IMAGE_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}
