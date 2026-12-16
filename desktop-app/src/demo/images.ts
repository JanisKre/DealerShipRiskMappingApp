import { tileKey } from "./hash";

/**
 * Map tiles of the web demo. The renderer builds tile URLs of the real
 * services (state orthophotos, cadastre, basemap.de); every image source the
 * page sets is turned into the recorded copy of that URL here, before the
 * browser requests it. A tile that was not recorded becomes a local miss:
 * the map's fallback then draws its recorded parent, cropped, or nothing.
 *
 * Esri's imagery and the OpenStreetMap tile servers were never recorded.
 * Their tiles are drawn from basemap.de at the same position instead, so the
 * overview map and the "Streets" and "Terrain" choices show a map.
 */

const BASE = `${import.meta.env.BASE_URL}tiles/`;
const MISSING = `${BASE}missing.png`;
const BASEMAP_DE =
  "https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png";

/** The host is the domain itself or one of its subdomains. */
function onDomain(host: string, ...domains: string[]): boolean {
  return domains.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

/** z/x/y of an Esri or OpenStreetMap tile URL. */
function standardTile(url: URL): { z: string; x: string; y: string } | null {
  const host = url.hostname;
  if (onDomain(host, "arcgisonline.com", "arcgis.com")) {
    const m = /\/tile\/(?:\d+\/)?(\d+)\/(\d+)\/(\d+)/.exec(url.pathname);
    return m ? { z: m[1], y: m[2], x: m[3] } : null;
  }
  if (onDomain(host, "tile.openstreetmap.org", "opentopomap.org")) {
    const m = /^\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url.pathname);
    return m ? { z: m[1], x: m[2], y: m[3] } : null;
  }
  return null;
}

export function demoTileUrl(
  original: string,
  tiles: Readonly<Record<string, string>>,
): string {
  if (!/^https?:\/\//i.test(original)) return original;
  let parsed: URL;
  try {
    parsed = new URL(original);
  } catch {
    return MISSING;
  }
  // Compare whole origins: a prefix would let example.github.io.evil.test in.
  if (parsed.origin === location.origin) return original;
  const own = tileKey(original);
  if (tiles[own]) return `${BASE}${own}.${tiles[own]}`;
  const tile = standardTile(parsed);
  if (tile) {
    const key = tileKey(
      BASEMAP_DE.replace("{z}", tile.z)
        .replace("{x}", tile.x)
        .replace("{y}", tile.y),
    );
    if (tiles[key]) return `${BASE}${key}.${tiles[key]}`;
  }
  return MISSING;
}

/** Points every image the page loads at the recorded tiles. */
export async function rewriteImageUrls(): Promise<void> {
  const response = await fetch(`${import.meta.env.BASE_URL}tiles.json`);
  const tiles = (await response.json()) as Record<string, string>;
  const src = Object.getOwnPropertyDescriptor(
    HTMLImageElement.prototype,
    "src",
  );
  if (!src?.set || !src.get) return;
  const setSrc = src.set;
  Object.defineProperty(HTMLImageElement.prototype, "src", {
    ...src,
    set(this: HTMLImageElement, value: string) {
      setSrc.call(this, demoTileUrl(String(value), tiles));
    },
  });
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (
    this: Element,
    name: string,
    value: string,
  ) {
    if (this instanceof HTMLImageElement && name.toLowerCase() === "src") {
      setAttribute.call(this, name, demoTileUrl(String(value), tiles));
      return;
    }
    setAttribute.call(this, name, value);
  };
}
