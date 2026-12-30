import sharp from "sharp";
import { TILE_SIZE } from "@shared/constants";
import type { OwnSourceGap, WmtsTilePart } from "@shared/imagery-sources";
import { throwIfJobAborted } from "../analysis/job-signal";
import {
  tileCacheDelete,
  tileCacheGet,
  tileCacheSet,
} from "../core/cache.service";
import {
  fetchWithResilience,
  readBodyLimited,
  type HttpRequestOptions,
} from "../core/http.service";
import { fetchCustomTile } from "./custom-tile-fetch";
import type { TileSource } from "./imagery-source.service";
import { decodeNetworkImage, isJpeg } from "./network-image";

/**
 * One imagery tile: fetched, decoded and told apart from an answer without
 * an image. State services answer plain white tiles with HTTP 200 where they
 * have nothing (Baden-Württemberg's WMS at 60 of 65 sample sites in December
 * 2026, Berlin's beyond the state border). Taken for imagery, such a tile
 * turns into "no vehicles" and a loss of zero.
 */

/** Larger than any real tile; a bigger answer is refused while it streams. */
const TILE_MAX_BYTES = 8 * 1024 * 1024;

const TILE_TTL = 30 * 24 * 60 * 60 * 1000; // 30 days — orthophotos rarely change
/**
 * Esri's live mosaic changes without notice, and its capture date is
 * re-read after `TTL.imageryMetadata` (7 days). Its tiles expire with it,
 * so a stored image never sits next to a newer date. State orthophotos and
 * archived Wayback versions are fixed and keep 30 days.
 */
const LIVE_ESRI_TILE_TTL = 7 * 24 * 60 * 60 * 1000;

/**
 * Bumped when cached tile bytes become invalid. v2: Esri placeholder tiles
 * ("Map data not yet available") were cached as imagery before
 * `blankTile=false`. White tiles cached up to 0.8.2 need no new version:
 * they are recognised when read and asked for again.
 */
const TILE_CACHE_VERSION = 2;

/** Channel spread (0–255) below which a tile counts as one flat colour. */
const FLAT_STDEV = 1;
const WHITE_MEAN = 254;
const BLACK_MEAN = 1;

export type TileAnswer =
  | { ok: true; data: Buffer; bytes: Buffer; remembered?: true }
  | {
      ok: false;
      gap: OwnSourceGap;
      /** The service itself failed (no answer, 5xx, rate limit). */
      down: boolean;
      /** From the caches, as with `ok`: says nothing about the network. */
      remembered?: true;
    };

const missing = (gap: OwnSourceGap, down = false): TileAnswer => ({
  ok: false,
  gap,
  down,
});

/**
 * Whether RGB pixels are one flat extreme colour: pure white or black, which
 * is what services draw where they have no image. A real photo carries noise,
 * also on an overexposed roof or on snow.
 */
export function isBlankRgb(data: Uint8Array): boolean {
  const pixels = Math.floor(data.length / 3);
  if (pixels === 0) return true;
  const means: number[] = [];
  for (let channel = 0; channel < 3; channel++) {
    let sum = 0;
    let squares = 0;
    for (let i = channel; i < pixels * 3; i += 3) {
      const v = data[i];
      sum += v;
      squares += v * v;
    }
    const mean = sum / pixels;
    if (mean < WHITE_MEAN && mean > BLACK_MEAN) return false;
    if (squares / pixels - mean * mean >= FLAT_STDEV ** 2) return false;
    means.push(mean);
  }
  return (
    means.every((m) => m >= WHITE_MEAN) || means.every((m) => m <= BLACK_MEAN)
  );
}

/** Channel spread below which an own service's tile is one flat colour. */
const OWN_FLAT_STDEV = 2;

/** The colour of a tile that has only one ("r,g,b"), else null. */
export function flatColour(data: Uint8Array): string | null {
  const pixels = Math.floor(data.length / 3);
  if (pixels === 0) return null;
  const means: number[] = [];
  for (let channel = 0; channel < 3; channel++) {
    let sum = 0;
    let squares = 0;
    for (let i = channel; i < pixels * 3; i += 3) {
      sum += data[i];
      squares += data[i] * data[i];
    }
    const mean = sum / pixels;
    if (squares / pixels - mean * mean >= OWN_FLAT_STDEV ** 2) return null;
    means.push(Math.round(mean));
  }
  return means.join(",");
}

/** A PNG or WebP with nothing in it: every pixel fully transparent. */
async function isTransparent(bytes: Buffer): Promise<boolean> {
  if (isJpeg(bytes)) return false;
  const { channels } = await decodeNetworkImage(bytes).stats();
  return (
    (channels.length === 4 || channels.length === 2) &&
    channels[channels.length - 1].max === 0
  );
}

/** Tile bytes as raw RGB at tile size, or why they are no image. */
export async function readTile(bytes: Buffer): Promise<TileAnswer> {
  try {
    const data = await decodeNetworkImage(bytes)
      .resize(TILE_SIZE, TILE_SIZE, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer();
    if (isBlankRgb(data) || (await isTransparent(bytes)))
      return missing("blank");
    return { ok: true, data, bytes };
  } catch {
    return missing("not-an-image");
  }
}

function httpGap(status: number): TileAnswer {
  // "There is no such tile" is an answer about the place, not a failure.
  if (status === 404) return missing("blank");
  return missing("http-error", status >= 500 || status === 429);
}

/** One image of a built-in service. */
async function fetchImage(
  url: string,
  request: HttpRequestOptions,
): Promise<TileAnswer> {
  const res = await fetchWithResilience(url, {}, request);
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return httpGap(res.status);
  }
  return readTile(await readBodyLimited(res, TILE_MAX_BYTES));
}

/**
 * One XYZ tile drawn from the WMTS tiles it overlaps (each placed at its
 * offset, clipped to the tile), encoded for the tile cache. A tile with a
 * missing or blank part is missing: one with a hole must not count as
 * imagery. The parts are judged before they are clipped, because a narrow
 * strip of a white roof can be flat.
 */
async function composeTileParts(
  parts: readonly WmtsTilePart[],
  request: HttpRequestOptions,
): Promise<TileAnswer> {
  if (parts.length === 0) return missing("blank");
  const answers = await Promise.all(
    parts.map(async (part) => ({
      part,
      answer: await fetchImage(part.url, request),
    })),
  );
  const layers: Array<{ input: Buffer; left: number; top: number }> = [];
  for (const { part, answer } of answers) {
    if (!answer.ok) return answer;
    const left = Math.max(0, part.dx);
    const top = Math.max(0, part.dy);
    const input = await sharp(answer.data, {
      raw: { width: TILE_SIZE, height: TILE_SIZE, channels: 3 },
    })
      .extract({
        left: left - part.dx,
        top: top - part.dy,
        width: Math.min(TILE_SIZE, part.dx + TILE_SIZE) - left,
        height: Math.min(TILE_SIZE, part.dy + TILE_SIZE) - top,
      })
      .png()
      .toBuffer();
    layers.push({ input, left, top });
  }
  const bytes = await sharp({
    create: {
      width: TILE_SIZE,
      height: TILE_SIZE,
      channels: 3,
      background: { r: 128, g: 128, b: 128 },
    },
  })
    .composite(layers)
    .jpeg({ quality: 92 })
    .toBuffer();
  return readTile(bytes);
}

export interface TileRequest {
  time?: string;
  timeoutMs?: number;
  retries?: number;
}

/**
 * Fetches one tile, past every cache. Never throws for a failed request, but
 * for a cancelled job: a cancel is not a gap in the imagery. A request that
 * ran out of time is not repeated here; a capture asks for single missing
 * tiles once more at its end.
 */
export async function fetchTile(
  source: TileSource,
  z: number,
  y: number,
  x: number,
  { time, ...options }: TileRequest = {},
): Promise<TileAnswer> {
  const request: HttpRequestOptions = { retryTimeouts: false, ...options };
  try {
    if (source.parts)
      return await composeTileParts(source.parts(z, y, x), request);
    const url = source.url(z, y, x, time);
    if (!source.userConfigured) return await fetchImage(url, request);
    const res = await fetchCustomTile(url, request);
    return res.ok ? await readTile(res.bytes) : httpGap(res.status);
  } catch {
    throwIfJobAborted();
    return missing("unreachable", true);
  }
}

// --- Loading with the caches -------------------------------------------------

/**
 * How long "no image here" is remembered, in memory only: long enough for
 * the wider second capture of a site and for its other readers, short enough
 * that a service that was repaired is seen the same day. A refused tile (4xx)
 * is remembered alike: Baden-Württemberg's WMTS answers HTTP 400 where it has
 * no tile, at Lake Constance for instance.
 */
const BLANK_MEMORY_MS = 10 * 60 * 1000;
const BLANK_MEMORY_MAX = 5_000;
const blankUntil = new Map<string, { gap: OwnSourceGap; until: number }>();

function rememberBlank(key: string, gap: OwnSourceGap): void {
  blankUntil.delete(key);
  blankUntil.set(key, { gap, until: Date.now() + BLANK_MEMORY_MS });
  if (blankUntil.size > BLANK_MEMORY_MAX) {
    const oldest = blankUntil.keys().next();
    if (!oldest.done) blankUntil.delete(oldest.value);
  }
}

function rememberedGap(key: string): OwnSourceGap | null {
  const known = blankUntil.get(key);
  if (!known) return null;
  if (known.until > Date.now()) return known.gap;
  blankUntil.delete(key);
  return null;
}

/** Forgets the blank tiles (tests). */
export function forgetBlankTiles(): void {
  blankUntil.clear();
}

/**
 * `cacheId` encodes the actual endpoint (state service, custom template);
 * without it, switching sources would keep serving tiles cached from the
 * previous one.
 */
function cacheKey(
  source: TileSource,
  z: number,
  y: number,
  x: number,
  time?: string,
): string {
  return `tile:v${TILE_CACHE_VERSION}:${source.cacheId}:${time ?? "live"}:${z}/${y}/${x}`;
}

/** What the caches know about a tile; null when the service must be asked. */
export async function storedTile(
  source: TileSource,
  z: number,
  y: number,
  x: number,
  time?: string,
): Promise<TileAnswer | null> {
  const key = cacheKey(source, z, y, x, time);
  const gap = rememberedGap(key);
  if (gap) return { ...missing(gap), remembered: true };
  const stored = tileCacheGet(key);
  if (stored) {
    const answer = await readTile(stored);
    if (answer.ok) return { ...answer, remembered: true };
    // No image, or a white tile an earlier version kept: ask again.
    tileCacheDelete(key);
  }
  return null;
}

/** Keeps the bytes of a tile that is an image. */
export function storeTile(
  source: TileSource,
  z: number,
  y: number,
  x: number,
  bytes: Buffer,
  time?: string,
): void {
  tileCacheSet(
    cacheKey(source, z, y, x, time),
    bytes,
    source.cacheId === "esri" ? LIVE_ESRI_TILE_TTL : TILE_TTL,
  );
}

/** Asks the service for a tile and keeps the answer. */
export async function fetchAndStoreTile(
  source: TileSource,
  z: number,
  y: number,
  x: number,
  request: TileRequest = {},
): Promise<TileAnswer> {
  const answer = await fetchTile(source, z, y, x, request);
  // Only what decoded as an image is kept: a WMS ServiceException, an HTML
  // error page or a white tile is a missing tile.
  if (answer.ok) storeTile(source, z, y, x, answer.bytes, request.time);
  else if (
    answer.gap === "blank" ||
    (answer.gap === "http-error" && !answer.down)
  )
    rememberBlank(cacheKey(source, z, y, x, request.time), answer.gap);
  return answer;
}

/** One tile as raw RGB, from the persistent tile cache or the service. */
export async function loadTile(
  source: TileSource,
  z: number,
  y: number,
  x: number,
  time?: string,
  request: Omit<TileRequest, "time"> = {},
): Promise<TileAnswer> {
  return (
    (await storedTile(source, z, y, x, time)) ??
    (await fetchAndStoreTile(source, z, y, x, { ...request, time }))
  );
}
