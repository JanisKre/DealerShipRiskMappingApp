import {
  ancestorTile,
  type TileCoords,
} from "../renderer/src/components/map/tileFallback";
import { buildStateTileUrl } from "@shared/imagery-sources";
import { candidateStateService } from "@shared/state-dop-archive";
import { parseStateTileUrl } from "@shared/state-tile-route";
import { tileKey } from "./hash";

/**
 * Map tiles of the web demo. The renderer builds tile URLs of the real
 * services (state orthophotos, cadastre, basemap.de); every image source the
 * page sets is turned into the recorded copy of that URL here, before the
 * browser requests it. A basemap tile that was not recorded is drawn from
 * the closest recorded tile above it, enlarged; any other becomes a local
 * miss, an empty image.
 *
 * Esri's imagery and the OpenStreetMap tile servers were never recorded.
 * Their tiles are drawn from basemap.de at the same position instead, so the
 * overview map and the "Streets" and "Terrain" choices show a map.
 */

const BASE = `${import.meta.env.BASE_URL}tiles/`;
const MISSING = `${BASE}missing.png`;
const BASEMAP_DE =
  "https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png";

const TILE_SIZE = 256;

/** The host is the domain itself or one of its subdomains. */
function onDomain(host: string, ...domains: string[]): boolean {
  return domains.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

/** z/x/y of an Esri or OpenStreetMap tile URL. */
function standardTile(url: URL): TileCoords | null {
  const coords = (z: string, x: string, y: string): TileCoords => ({
    z: Number(z),
    x: Number(x),
    y: Number(y),
  });
  const host = url.hostname;
  if (onDomain(host, "arcgisonline.com", "arcgis.com")) {
    const m = /\/tile\/(?:\d+\/)?(\d+)\/(\d+)\/(\d+)/.exec(url.pathname);
    return m ? coords(m[1], m[3], m[2]) : null;
  }
  if (onDomain(host, "tile.openstreetmap.org", "opentopomap.org")) {
    const m = /^\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url.pathname);
    return m ? coords(m[1], m[2], m[3]) : null;
  }
  return null;
}

/** The recorded basemap.de tile at a position, if there is one. */
function basemapTile(
  { z, x, y }: TileCoords,
  tiles: Readonly<Record<string, string>>,
): string | null {
  const key = tileKey(
    BASEMAP_DE.replace("{z}", String(z))
      .replace("{x}", String(x))
      .replace("{y}", String(y)),
  );
  return tiles[key] ? `${BASE}${key}.${tiles[key]}` : null;
}

/**
 * For a basemap position without a recorded tile: the closest recorded tile
 * above it and the square of that tile to enlarge, in its pixels.
 */
export function enlargedTile(
  original: string,
  tiles: Readonly<Record<string, string>>,
): { url: string; left: number; top: number; size: number } | null {
  if (!/^https?:\/\//i.test(original) || !URL.canParse(original)) return null;
  const coords = standardTile(new URL(original));
  if (!coords || basemapTile(coords, tiles)) return null;
  for (let levels = 1; levels <= coords.z; levels++) {
    const parent = ancestorTile(coords, levels, TILE_SIZE);
    const url = parent && basemapTile(parent.coords, tiles);
    if (!url) continue;
    const size = TILE_SIZE / 2 ** levels;
    return {
      url,
      left: (coords.x - parent.coords.x * 2 ** levels) * size,
      top: (coords.y - parent.coords.y * 2 ** levels) * size,
      size,
    };
  }
  return null;
}

/**
 * The app asks its own main process for state orthophoto tiles
 * (`app://bundle/state-tile/…`); a browser has none, and the recording holds
 * the services' tiles. This is the service's address of such a tile, and any
 * other address as it is.
 */
export function serviceTileUrl(url: string): string {
  const request = parseStateTileUrl(url);
  const service = request && candidateStateService(request.candidate);
  return service
    ? buildStateTileUrl(service, request.z, request.x, request.y)
    : url;
}

export function demoTileUrl(
  address: string,
  tiles: Readonly<Record<string, string>>,
): string {
  const original = serviceTileUrl(address);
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
  return (tile && basemapTile(tile, tiles)) ?? MISSING;
}

type SetSrc = (this: HTMLImageElement, value: string) => void;

/** Points every image the page loads at the recorded tiles. */
export async function rewriteImageUrls(): Promise<void> {
  const response = await fetch(`${import.meta.env.BASE_URL}tiles.json`);
  const tiles = (await response.json()) as Record<string, string>;
  const latest = new WeakMap<HTMLImageElement, string>();
  onImageSrc((image, value, setSrc) => {
    latest.set(image, value);
    const part = enlargedTile(value, tiles);
    if (!part) {
      setSrc.call(image, demoTileUrl(value, tiles));
      return;
    }
    // Drawn on a canvas: cropping by CSS (object-view-box) is Chromium only.
    const parent = new Image();
    parent.onload = () => {
      // Leaflet may have dropped or reused the image meanwhile.
      if (latest.get(image) !== value) return;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = TILE_SIZE;
      const { left, top, size } = part;
      canvas
        .getContext("2d")
        ?.drawImage(parent, left, top, size, size, 0, 0, TILE_SIZE, TILE_SIZE);
      setSrc.call(image, canvas.toDataURL());
    };
    parent.onerror = () => setSrc.call(image, MISSING);
    setSrc.call(parent, part.url);
  });
}

/** While recording, state tiles load from the services themselves. */
export function loadServiceTiles(): void {
  onImageSrc((image, value, setSrc) => {
    setSrc.call(image, serviceTileUrl(value));
  });
}

/** Hands every image address the page sets to `show` instead. */
function onImageSrc(
  show: (image: HTMLImageElement, value: string, setSrc: SetSrc) => void,
): void {
  const src = Object.getOwnPropertyDescriptor(
    HTMLImageElement.prototype,
    "src",
  );
  if (!src?.set || !src.get) return;
  const setSrc: SetSrc = src.set;
  Object.defineProperty(HTMLImageElement.prototype, "src", {
    ...src,
    set(this: HTMLImageElement, value: string) {
      show(this, String(value), setSrc);
    },
  });
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (
    this: Element,
    name: string,
    value: string,
  ) {
    if (this instanceof HTMLImageElement && name.toLowerCase() === "src") {
      show(this, String(value), setSrc);
      return;
    }
    setAttribute.call(this, name, value);
  };
}
