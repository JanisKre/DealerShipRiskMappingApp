import { degreesAround } from "@shared/geo";
import sharp from "sharp";
import type { BoundaryResult } from "@shared/types";
import { geometryBbox } from "@shared/boundary-geometry-utils";
import { DETECTION_ZOOM, TILE_SIZE } from "@shared/constants";
import {
  lat2tile,
  lon2tile,
  type ImageryCandidate,
  type ImagerySelection,
  type WmtsTilePart,
} from "@shared/imagery-sources";
import {
  pruneExpired,
  tileCacheGet,
  tileCacheDelete,
  tileCacheSet,
  trimCacheToSize,
} from "../core/cache.service";
import { reclaimCacheSpace } from "../../db/cache-database";
import { fetchCustomTile } from "./custom-tile-fetch";
import { decodeNetworkImage } from "./network-image";
import { fetchWithResilience, readBodyLimited } from "../core/http.service";

/** Larger than any real tile; a bigger answer is refused while it streams. */
const TILE_MAX_BYTES = 8 * 1024 * 1024;
import {
  ESRI_TILE_SOURCE,
  selectImageryForDetection,
  tileSourceForCandidate,
  type TileSource,
} from "./imagery-source.service";
import type { AerialImage } from "./detection.service";

/**
 * Aerial imagery acquisition in the main process: picks the imagery source
 * for the location (Esri or a state orthophoto, imagery-source.service),
 * loads its tiles over the bbox, decodes them with `sharp`, and stitches them
 * into a single RGBA buffer. Georeference metadata (origin + spans) allow
 * the detector to convert pixel boxes back to lon/lat.
 *
 * Ported from `src/lib/satelliteCapture.ts` (browser canvas → sharp/Node).
 */

// --- Tile math (Web Mercator) ---------------------------------------

function tile2lon(x: number, zoom: number): number {
  return (x / 2 ** zoom) * 360 - 180;
}
function tile2lat(y: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** zoom;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

const TILE_TTL = 30 * 24 * 60 * 60 * 1000; // 30 days — orthophotos rarely change
/**
 * Esri's live mosaic changes without notice, and its capture date is
 * re-read after `TTL.imageryMetadata` (7 days). Its tiles expire with it,
 * so a stored image never sits next to a newer date. State orthophotos and
 * archived Wayback versions are fixed and keep 30 days.
 */
const LIVE_ESRI_TILE_TTL = 7 * 24 * 60 * 60 * 1000;

/**
 * Upper bound of the tile cache in the cache database (tile bytes). Beyond it
 * the entries closest to expiry go first. Without a bound the cache grew
 * with every site analysed until it expired, 30 days later.
 */
export const TILE_CACHE_MAX_BYTES = 1_500 * 1024 * 1024;
/**
 * Bumped when cached tile bytes become invalid. v2: Esri placeholder tiles
 * ("Map data not yet available") were cached as imagery before
 * `blankTile=false`.
 */
const TILE_CACHE_VERSION = 2;

const TILE_PRUNE_PAUSE_MS = 250;

/**
 * Removes expired imagery tiles in small batches. Tiles are by far the
 * largest cache entries and an expired one is never read again, yet it used
 * to stay in the database until the same tile was requested once more.
 */
export function pruneExpiredTiles(): void {
  let removed: number;
  try {
    removed = pruneExpired("tile_cache", "tile:");
  } catch (error) {
    console.warn("Pruning expired imagery tiles failed:", error);
    return;
  }
  if (removed > 0) {
    setTimeout(pruneExpiredTiles, TILE_PRUNE_PAUSE_MS).unref();
    return;
  }
  // Expired ones are gone: keep the rest under the size bound.
  let trimmed: number;
  try {
    trimmed = trimCacheToSize("tile_cache", "tile:", TILE_CACHE_MAX_BYTES);
  } catch (error) {
    console.warn("Trimming the imagery tile cache failed:", error);
    return;
  }
  if (trimmed > 0) {
    setTimeout(pruneExpiredTiles, TILE_PRUNE_PAUSE_MS).unref();
    return;
  }
  // Done: give the freed pages back, so the file shrinks with the cache.
  try {
    reclaimCacheSpace();
  } catch (error) {
    console.warn("Shrinking the cache file failed:", error);
  }
}

/**
 * One XYZ tile drawn from the WMTS tiles it overlaps (each placed at its
 * offset, clipped to the tile), encoded for the tile cache. Null when a
 * part is missing: a tile with a hole must not count as imagery.
 */
async function composeTileParts(
  parts: readonly WmtsTilePart[],
): Promise<Buffer | null> {
  if (parts.length === 0) return null;
  const layers = await Promise.all(
    parts.map(async (part) => {
      const res = await fetchWithResilience(part.url, {});
      if (!res.ok) return null;
      const bytes = await readBodyLimited(res, TILE_MAX_BYTES);
      const left = Math.max(0, part.dx);
      const top = Math.max(0, part.dy);
      const input = await decodeNetworkImage(bytes)
        .resize(TILE_SIZE, TILE_SIZE, { fit: "fill" })
        .extract({
          left: left - part.dx,
          top: top - part.dy,
          width: Math.min(TILE_SIZE, part.dx + TILE_SIZE) - left,
          height: Math.min(TILE_SIZE, part.dy + TILE_SIZE) - top,
        })
        .png()
        .toBuffer();
      return { input, left, top };
    }),
  );
  if (layers.some((layer) => layer == null)) return null;
  return sharp({
    create: {
      width: TILE_SIZE,
      height: TILE_SIZE,
      channels: 3,
      background: { r: 128, g: 128, b: 128 },
    },
  })
    .composite(layers.filter((layer) => layer != null))
    .jpeg({ quality: 92 })
    .toBuffer();
}

/** Loads a single tile as a raw RGB buffer (persistent cache as bytes). */
async function loadTileRgb(
  z: number,
  y: number,
  x: number,
  source: TileSource,
  time?: string,
): Promise<{ data: Buffer; ok: boolean }> {
  // `cacheId` encodes the actual endpoint (state service, custom template);
  // without it, switching sources would keep serving tiles cached from the
  // previous one.
  const cacheKey = `tile:v${TILE_CACHE_VERSION}:${source.cacheId}:${time ?? "live"}:${z}/${y}/${x}`;
  // Gray blank tile as fallback (prevents holes in the mosaic)
  const blank = (): { data: Buffer; ok: boolean } => ({
    data: Buffer.alloc(TILE_SIZE * TILE_SIZE * 3, 128),
    ok: false,
  });

  const cachedBytes = tileCacheGet(cacheKey);
  if (cachedBytes) {
    const data = await decodeTile(cachedBytes);
    if (data) return { data, ok: true };
    // Not an image (stored before answers were decoded first): drop it.
    tileCacheDelete(cacheKey);
    return blank();
  }

  try {
    const url = source.url(z, y, x, time);
    let fetched: Buffer | null = null;
    if (source.parts) {
      fetched = await composeTileParts(source.parts(z, y, x));
    } else if (source.userConfigured) {
      const res = await fetchCustomTile(url);
      if (res.ok) fetched = res.bytes;
    } else {
      const res = await fetchWithResilience(url, {});
      if (res.ok) fetched = await readBodyLimited(res, TILE_MAX_BYTES);
    }
    if (!fetched) return blank();
    // Decoded before it is cached: a status-200 answer that is no image (a
    // WMS ServiceException, an HTML error page, an empty body) is a missing
    // tile, not imagery to keep for 30 days.
    const data = await decodeTile(fetched);
    if (!data) return blank();
    tileCacheSet(
      cacheKey,
      fetched,
      source.cacheId === "esri" ? LIVE_ESRI_TILE_TTL : TILE_TTL,
    );
    return { data, ok: true };
  } catch {
    return blank();
  }
}

/** Tile bytes as raw RGB at tile size; null when they are not an image. */
async function decodeTile(bytes: Buffer): Promise<Buffer | null> {
  try {
    return await decodeNetworkImage(bytes)
      .resize(TILE_SIZE, TILE_SIZE, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer();
  } catch {
    return null;
  }
}

export interface AerialCapture extends AerialImage {
  /** Longitude of the mosaic's left edge */
  originLon: number;
  /** Latitude of the mosaic's top edge */
  originLat: number;
  /** Total longitude span of the mosaic (degrees) */
  lonSpan: number;
  /** Total latitude span of the mosaic (degrees) */
  latSpan: number;
  zoom: number;
  /**
   * Set when fewer than half the tiles loaded at the zoom asked for and the
   * capture stepped down to `zoom`: the zoom first asked for.
   */
  requestedZoom?: number;
  /** Number of tiles with valid imagery versus requested tiles. */
  validTileCount: number;
  tileCount: number;
  /** Which source was used and why — provenance for the detection result. */
  imagery?: ImagerySelection;
  /**
   * The image, when the caller named it instead of having one selected
   * (image series, archived versions): then there is no `imagery`.
   */
  candidate?: ImageryCandidate;
}

function boundingBox(b: BoundaryResult): [number, number, number, number] {
  return geometryBbox(b.polygon);
}

/**
 * Loads & mosaics the tiles over the boundary bbox (with 1 tile of overlap
 * at the edge) into an RGBA buffer. Result is memoized via `cached`.
 */
export async function aerialImageForBoundary(
  lat: number,
  lon: number,
  boundary?: BoundaryResult,
  zoom = DETECTION_ZOOM,
  time?: string,
): Promise<AerialCapture> {
  const bbox: [number, number, number, number] = boundary
    ? boundingBox(boundary)
    : [lon - 0.001, lat - 0.001, lon + 0.001, lat + 0.001];

  // No mosaic-level cache: the large RGBA buffer isn't JSON-friendly and
  // the individual tiles are already cached persistently (loadTileRgb).
  return captureWithSelectedSource(bbox, zoom, time);
}

/** Public bbox capture used by boundary surface segmentation and diagnostics. */
export async function aerialImageForBbox(
  bbox: [number, number, number, number],
  zoom = DETECTION_ZOOM,
  time?: string,
): Promise<AerialCapture> {
  return captureWithSelectedSource(bbox, zoom, time);
}

/**
 * Resolves the imagery source at the bbox centre, then captures from it. An
 * Esri candidate carries the zoom its image lives at (z19 and z20 are often
 * different scenes), so the capture never exceeds it.
 */
async function captureWithSelectedSource(
  bbox: [number, number, number, number],
  zoom: number,
  time?: string,
): Promise<AerialCapture> {
  const [west, south, east, north] = bbox;
  let imagery: ImagerySelection | undefined;
  try {
    imagery = await selectImageryForDetection(
      (south + north) / 2,
      (west + east) / 2,
    );
  } catch {
    imagery = undefined;
  }
  const source = imagery
    ? tileSourceForCandidate(imagery.chosen)
    : ESRI_TILE_SOURCE;
  const captureZoom = imagery ? Math.min(zoom, imagery.chosen.zoom) : zoom;
  const capture = await captureMosaic(bbox, captureZoom, source, time);
  if (!imagery) return capture;
  // Too few tiles at the chosen zoom: the capture stepped down, and the
  // provenance names the zoom the image really has.
  return capture.requestedZoom != null
    ? {
        ...capture,
        imagery: {
          ...imagery,
          chosen: { ...imagery.chosen, zoom: capture.zoom },
          requestedZoom: capture.requestedZoom,
        },
      }
    : { ...capture, imagery };
}

/**
 * Radius, independent of any boundary result. Real detected lots are
 * typically well under 150 m across, so this only needs to be modestly
 * wider than that to catch a vehicle just outside an underestimated
 * boundary — not `parameters.boundaryGridExtentM`-sized: at zoom
 * `DETECTION_ZOOM` a 400+ m capture is several hundred tiles, and doing
 * that unconditionally on every analysis (this used to be an occasional
 * refinement step, not a per-analysis one) made a normal run visibly stall.
 */
// 125 m since cascade v2: the vehicles in this image decide how far the lot
// reaches, so it must hold a large dealer centre with its yards. 150 m would
// cost about 2.3× the tiles and inference time of the old 100 m.
export const CONTEXT_CAPTURE_RADIUS_M = 125;

/**
 * Wider capture for a lot that reaches the edge of the normal one (cascade
 * v3): the lot may continue up to 160 m from the point (`extendedReachM`),
 * plus the outline margin. Taken only when needed, since it costs about 2.3×
 * the tiles and inference time.
 */
export const WIDE_CONTEXT_CAPTURE_RADIUS_M = 190;

/** Background prefetches allowed at once; analyses themselves come first. */
const MAX_PREFETCHES = 2;
const prefetching = new Set<string>();

/**
 * Loads the context image of a location into the persistent tile cache
 * without keeping the mosaic, so the analysis that follows finds every tile
 * cached. Fire and forget: a failed prefetch only means the analysis loads
 * the tiles itself.
 */
export function prefetchContextImagery(lat: number, lon: number): void {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (prefetching.has(key) || prefetching.size >= MAX_PREFETCHES) return;
  prefetching.add(key);
  void aerialImageForContext(lat, lon)
    .catch(() => undefined)
    .finally(() => prefetching.delete(key));
}

/**
 * Captures around the geocoded point with a fixed, boundary-independent
 * radius — deliberately not sized from a detected boundary
 * (docs/boundary-improvement-plan.md P5). Vehicle detection run on this
 * image sees the full context; a too-tight boundary can then be caught by
 * vehicles it would otherwise have hidden from the model entirely.
 */
export async function aerialImageForContext(
  lat: number,
  lon: number,
  time?: string,
  radiusM: number = CONTEXT_CAPTURE_RADIUS_M,
): Promise<AerialCapture> {
  return aerialImageForBbox(
    contextBbox(lat, lon, radiusM),
    DETECTION_ZOOM,
    time,
  );
}

/**
 * The same context capture from one given imagery candidate instead of the
 * automatic choice — used to count vehicles on archived (Wayback) images
 * exactly like the analysis counts on the current one.
 */
export async function aerialImageForContextFrom(
  candidate: ImageryCandidate,
  lat: number,
  lon: number,
  radiusM: number = CONTEXT_CAPTURE_RADIUS_M,
): Promise<AerialCapture> {
  const capture = await captureMosaic(
    contextBbox(lat, lon, radiusM),
    Math.min(DETECTION_ZOOM, candidate.zoom),
    tileSourceForCandidate(candidate),
  );
  return { ...capture, candidate };
}

function contextBbox(
  lat: number,
  lon: number,
  radiusM: number = CONTEXT_CAPTURE_RADIUS_M,
): [number, number, number, number] {
  const { dLat, dLon } = degreesAround(lat, radiusM);
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

// Below this fraction of valid tiles, retry one zoom level down. Some
// orthophoto providers don't publish their sharpest imagery everywhere, and
// that failure mode (a region capped at a lower max zoom) is indistinguishable
// from a plain network outage by ratio alone — but it's the more important
// case to recover from here, since it's the direct risk of raising
// DETECTION_ZOOM. A genuine outage just costs a few extra fast-failing
// requests down to the floor below.
const MIN_VALID_TILE_RATIO = 0.5;
const MIN_FALLBACK_ZOOM = 15;

/**
 * Tile requests used to be fired all at once. That was harmless while capture
 * boxes were ~200 m wide, but the boundary evidence raster covers 400 m, and an
 * unbounded fan-out there means hundreds of simultaneous requests to a public
 * imagery service — which gets rate-limited, not served faster.
 */
const TILE_FETCH_CONCURRENCY = 8;

/** Runs `worker` over `items` with at most `limit` in flight, preserving no order. */
async function mapWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++;
        await worker(items[index]);
      }
    },
  );
  await Promise.all(runners);
}

async function captureMosaic(
  bbox: [number, number, number, number],
  zoom: number,
  source: TileSource,
  time?: string,
): Promise<AerialCapture> {
  const capture = await captureMosaicOnce(bbox, zoom, source, time);
  const ratio =
    capture.tileCount === 0 ? 1 : capture.validTileCount / capture.tileCount;
  if (ratio < MIN_VALID_TILE_RATIO && zoom > MIN_FALLBACK_ZOOM) {
    const lower = await captureMosaic(bbox, zoom - 1, source, time);
    return { ...lower, requestedZoom: zoom };
  }
  return capture;
}

async function captureMosaicOnce(
  bbox: [number, number, number, number],
  zoom: number,
  source: TileSource,
  time?: string,
): Promise<AerialCapture> {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const overlap = 1;

  const xMin = lon2tile(minLon, zoom) - overlap;
  const xMax = lon2tile(maxLon, zoom) + overlap;
  const yMin = lat2tile(maxLat, zoom) - overlap; // y is inverted in Web Mercator
  const yMax = lat2tile(minLat, zoom) + overlap;

  const cols = xMax - xMin + 1;
  const rows = yMax - yMin + 1;
  const width = cols * TILE_SIZE;
  const height = rows * TILE_SIZE;

  // RGBA destination buffer
  const rgba = new Uint8Array(width * height * 4);
  // Pre-fill alpha with 255
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;

  const tiles: Array<{ tx: number; ty: number }> = [];
  for (let ty = yMin; ty <= yMax; ty++) {
    for (let tx = xMin; tx <= xMax; tx++) tiles.push({ tx, ty });
  }

  let validTileCount = 0;
  await mapWithConcurrency(
    tiles,
    TILE_FETCH_CONCURRENCY,
    async ({ tx, ty }) => {
      const { data, ok } = await loadTileRgb(zoom, ty, tx, source, time);
      if (ok) validTileCount += 1;
      const px0 = (tx - xMin) * TILE_SIZE;
      const py0 = (ty - yMin) * TILE_SIZE;
      for (let row = 0; row < TILE_SIZE; row++) {
        for (let col = 0; col < TILE_SIZE; col++) {
          const src = (row * TILE_SIZE + col) * 3;
          const dst = ((py0 + row) * width + (px0 + col)) * 4;
          rgba[dst] = data[src];
          rgba[dst + 1] = data[src + 1];
          rgba[dst + 2] = data[src + 2];
          rgba[dst + 3] = 255;
        }
      }
    },
  );

  const originLon = tile2lon(xMin, zoom);
  const originLat = tile2lat(yMin, zoom);
  const lonSpan = tile2lon(xMax + 1, zoom) - originLon;
  const latSpan = originLat - tile2lat(yMax + 1, zoom);

  return {
    rgba,
    width,
    height,
    bbox,
    originLon,
    originLat,
    lonSpan,
    latSpan,
    zoom,
    validTileCount,
    tileCount: tiles.length,
  };
}
