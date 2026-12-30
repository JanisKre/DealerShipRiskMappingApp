import { degreesAround } from "@shared/geo";
import type { BoundaryResult } from "@shared/types";
import { geometryBbox } from "@shared/boundary-geometry-utils";
import { DETECTION_ZOOM, TILE_SIZE } from "@shared/constants";
import {
  bestCaptureIndex,
  expectedYield,
  isDerivedState,
  IMAGERY_FULL_COVERAGE,
  IMAGERY_MIN_COVERAGE,
  lat2tile,
  lon2tile,
  OwnSourceGapSchema,
  rankImagery,
  resolutionYield,
  STATE_DOP_SERVICES,
  type ImageryCandidate,
  type ImageryGap,
  type ImagerySelection,
  type OwnSourceGap,
  type RankedImagery,
} from "@shared/imagery-sources";
import { throwIfJobAborted } from "../analysis/job-signal";
import { pruneExpired, trimCacheToSize } from "../core/cache.service";
import { reclaimCacheSpace } from "../../db/cache-database";
import {
  automaticInsteadOfOwnSource,
  ESRI_TILE_SOURCE,
  selectImageryForDetection,
  tileSourceForCandidate,
  type TileSource,
} from "./imagery-source.service";
import {
  isSourceDown,
  recordSourceDown,
  recordSourceUp,
} from "./source-health";
import { fetchTile, flatColour, loadTile, type TileAnswer } from "./tile-load";
import type { AerialImage } from "./detection.service";

/**
 * Aerial imagery acquisition in the main process: picks the imagery source
 * for the location (Esri or a state orthophoto, imagery-source.service),
 * loads its tiles over the bbox (tile-load.ts), and stitches them into a
 * single RGBA buffer. A source without an image here gives way to the next
 * one; one mosaic never mixes two sources. Georeference metadata (origin + spans) allow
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

/**
 * Upper bound of the tile cache in the cache database (tile bytes). Beyond it
 * the entries closest to expiry go first. Without a bound the cache grew
 * with every site analysed until it expired, 30 days later.
 */
export const TILE_CACHE_MAX_BYTES = 1_500 * 1024 * 1024;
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
   * Set when no source had half of the image at the zoom asked for and the
   * capture stepped down to `zoom`: the zoom first asked for.
   */
  requestedZoom?: number;
  /**
   * Number of tiles with valid imagery versus requested tiles. An image that
   * shows less than half of the place is passed on without any tile
   * (`seenOrGrey`), so 0 means "not seen" for every reader.
   */
  validTileCount: number;
  tileCount: number;
  /** Share (0 to 1) of real imagery found, also when it was too little. */
  coverage?: number;
  /** The same share for the middle of the capture alone, where the lot is. */
  centreCoverage?: number;
  /** Which source was used and why — provenance for the detection result. */
  imagery?: ImagerySelection;
  /**
   * The image, when the caller named it instead of having one selected
   * (image series, archived versions): then there is no `imagery`.
   */
  candidate?: ImageryCandidate;
}

/** West, south, east, north. */
type Bbox = [number, number, number, number];

function boundingBox(b: BoundaryResult): Bbox {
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
  const bbox: Bbox = boundary
    ? boundingBox(boundary)
    : [lon - 0.001, lat - 0.001, lon + 0.001, lat + 0.001];

  // No mosaic-level cache: the large RGBA buffer isn't JSON-friendly and
  // the individual tiles are already cached persistently (loadTileRgb).
  return captureWithSelectedSource(bbox, zoom, time);
}

/** Public bbox capture used by boundary surface segmentation and diagnostics. */
export async function aerialImageForBbox(
  bbox: Bbox,
  zoom = DETECTION_ZOOM,
  time?: string,
): Promise<AerialCapture> {
  return captureWithSelectedSource(bbox, zoom, time);
}

/** One source's image at one zoom. */
interface Attempt extends RankedImagery {
  source: TileSource;
  zoom: number;
  /** The zoom first asked of this source. */
  startZoom: number;
  /** Share (0 to 1) of real imagery; see `mosaicCoverage`. */
  coverage: number;
  /** What was missing, when something was. */
  gap: ImageryGap;
  /** The service itself failed, so a lower zoom will not help. */
  down: boolean;
  /** The service answered now, not only the tile cache. */
  answered: boolean;
  /** Null when nothing was found around the centre. */
  capture: AerialCapture | null;
}

/** The levels a candidate is captured at, in the order they are tried. */
function captureZooms(candidate: ImageryCandidate, zoom: number): number[] {
  const start = Math.min(zoom, candidate.zoom);
  // The second endpoint can have its image only at a deeper level than the
  // one asked for (the report asks for z19).
  const deeper =
    candidate.endpoint === "alternate" && candidate.state
      ? (STATE_DOP_SERVICES[candidate.state]?.alternate?.drawZooms ?? [])
      : [];
  return [start, ...deeper.filter((z) => z > start && z <= candidate.zoom)];
}

/**
 * Captures from the source `selectImagery` chose at the bbox centre and, where
 * it has no (or not the whole) image, from the next ones in `rankImagery`'s
 * order. The first with a (nearly) complete image is used, else the one with
 * the best expected yield. A lower zoom is only tried when no source shows
 * half of the place. `imagery` records what was captured, what was tried
 * before it, and the share of real imagery.
 *
 * An Esri candidate carries the zoom its image lives at (z19 and z20 are
 * often different scenes), so the capture never exceeds it.
 */
async function captureWithSelectedSource(
  bbox: Bbox,
  zoom: number,
  time?: string,
): Promise<AerialCapture> {
  const [west, south, east, north] = bbox;
  const lat = (south + north) / 2;
  const lon = (west + east) / 2;
  let selection: ImagerySelection;
  try {
    selection = await selectImageryForDetection(lat, lon);
  } catch {
    throwIfJobAborted();
    return captureStepping(bbox, zoom, ESRI_TILE_SOURCE, time);
  }
  // The lookups swallow a cancel as "not reachable".
  throwIfJobAborted();

  const attempts: Attempt[] = [];
  const tried = new Set<string>();
  const failed = new Set<string>();
  let answered = false;
  /** Tries a source at one zoom; undefined when that was done before. */
  const attempt = async (
    ranked: RankedImagery,
    z: number,
    startZoom: number,
  ): Promise<Attempt | undefined> => {
    const source = tileSourceForCandidate(ranked.candidate);
    const key = `${source.cacheId}:${z}`;
    if (tried.has(key)) return undefined;
    tried.add(key);
    const found = await captureAtZoom(bbox, z, source, time);
    if (found.down) failed.add(source.cacheId);
    else if (found.answered) {
      answered = true;
      failed.delete(source.cacheId);
      recordSourceUp(source.cacheId);
    }
    const result: Attempt = { ...ranked, source, zoom: z, startZoom, ...found };
    attempts.push(result);
    return result;
  };
  let network: Promise<boolean> | undefined;
  const networkWorks = (): Promise<boolean> =>
    (network ??= networkAnswers(lat, lon));
  const isFull = (a: Attempt | undefined): boolean =>
    a != null && a.coverage >= IMAGERY_FULL_COVERAGE;
  const isUsable = (a: Attempt | undefined): boolean =>
    a != null && a.coverage >= IMAGERY_MIN_COVERAGE;
  const trySource = async (ranked: RankedImagery): Promise<boolean> => {
    const zooms = captureZooms(ranked.candidate, zoom);
    for (const z of zooms) {
      if (isFull(await attempt(ranked, z, zooms[0]))) return true;
    }
    return false;
  };

  const finish = async (): Promise<AerialCapture> => {
    // Only failures while the network works: with it down, no source is to
    // be passed over once it is back. A re-analysis can have the other
    // sources in the cache, which proves nothing; then Esri is asked.
    if (
      failed.size > 0 &&
      (answered ||
        (!failed.has(ESRI_TILE_SOURCE.cacheId) && (await networkWorks())))
    )
      for (const id of failed) recordSourceDown(id, lat, lon);
    return withProvenance(bbox, selection, attempts);
  };

  if (selection.chosen.kind === "custom") {
    // The user's own source is used wherever it shows most of the place;
    // its check looked at one tile only.
    const own = { candidate: selection.chosen, reason: selection.reason };
    const start = Math.min(zoom, own.candidate.zoom);
    // Down to the level of that check: an own source may end at z18.
    for (let z = start; z >= Math.min(start, OWN_SOURCE_MIN_ZOOM); z--) {
      const found = await attempt(own, z, start);
      if (isUsable(found)) return finish();
      if (found?.down) break;
    }
    const best = attempts.reduce((a, b) => (b.coverage > a.coverage ? b : a));
    // "Partial" is no gap of the own source: `unavailable` names it then.
    const gap = OwnSourceGapSchema.safeParse(best.gap);
    selection = await automaticInsteadOfOwnSource(lat, lon, gap.data);
    throwIfJobAborted();
  }

  const bestYield = (): number =>
    Math.max(
      0,
      ...attempts
        .filter(isUsable)
        .map((a) => expectedYield(a.coverage, a.candidate.resolutionM)),
    );
  const ranked = rankImagery(selection);
  const skipped: RankedImagery[] = [];
  const unasked = new Set<string>();
  for (const next of ranked) {
    const source = tileSourceForCandidate(next.candidate);
    if (isSourceDown(source.cacheId, lat, lon)) {
      skipped.push(next);
      const z = Math.min(zoom, next.candidate.zoom);
      attempts.push({
        ...next,
        source,
        zoom: z,
        startZoom: z,
        coverage: 0,
        gap: "unreachable",
        down: true,
        answered: false,
        capture: null,
      });
      continue;
    }
    // With the network down, further guesses at the state only cost time.
    if (
      isDerivedState(next.candidate) &&
      !answered &&
      failed.size > 0 &&
      !(await networkWorks())
    ) {
      unasked.add(source.cacheId);
      continue;
    }
    // Even its complete image would not show more than what is there. An
    // image of less than half of the place is none to count on.
    const yields = resolutionYield(next.candidate.resolutionM);
    if (bestYield() >= yields) continue;
    // A sharper source may only have been away for a moment, and a coarse
    // image costs most of the vehicles: worth one short request.
    for (const sharper of skipped.filter(
      (s) => resolutionYield(s.candidate.resolutionM) > yields,
    )) {
      if (!(await answersAgain(sharper, zoom, lat, lon))) continue;
      // Its place in the record, and that of the sources ranked behind it,
      // is decided again.
      const again = skipped.splice(skipped.indexOf(sharper));
      for (const { candidate } of again) {
        const { cacheId } = tileSourceForCandidate(candidate);
        attempts.splice(
          attempts.findIndex((a) => a.source.cacheId === cacheId),
          1,
        );
      }
      for (const passed of again) if (await trySource(passed)) return finish();
      break;
    }
    if (bestYield() >= yields) continue;
    if (await trySource(next)) return finish();
  }
  // Rather a source that failed a moment ago than no image.
  if (!attempts.some(isUsable)) {
    for (const next of skipped) if (await trySource(next)) return finish();
  }
  // No source shows half of the place: a coarser level, from any of them.
  // A service that does not answer is not asked again.
  if (!attempts.some(isUsable)) {
    const starts = ranked.map((r) => Math.min(zoom, r.candidate.zoom));
    for (let z = Math.max(...starts) - 1; z >= MIN_FALLBACK_ZOOM; z--) {
      for (const [i, next] of ranked.entries()) {
        const { cacheId } = tileSourceForCandidate(next.candidate);
        if (starts[i] <= z || failed.has(cacheId) || unasked.has(cacheId))
          continue;
        if (isUsable(await attempt(next, z, starts[i]))) return finish();
      }
    }
  }
  return finish();
}

/** The best of the attempts with the record of how it came to be used. */
function withProvenance(
  bbox: Bbox,
  selection: ImagerySelection,
  attempts: readonly Attempt[],
): AerialCapture {
  const index = usedAttempt(attempts);
  const used = attempts[index];
  const capture = seenOrGrey(bbox, used.zoom, used.coverage, used.capture);
  // The own source can still be the best there is after it was given up.
  const { fallbackFrom, ...selected } = selection;
  const instead =
    fallbackFrom && used.candidate.kind !== "custom" ? { fallbackFrom } : {};
  const stepped = used.zoom < used.startZoom;
  const same = (a: Attempt): boolean =>
    a.candidate.id === used.candidate.id &&
    a.candidate.endpoint === used.candidate.endpoint;
  const unavailable: NonNullable<ImagerySelection["unavailable"]> = [];
  for (const a of attempts.slice(0, index)) {
    const { id, label, endpoint } = a.candidate;
    // An own source without any image is in `fallbackFrom` already.
    if (same(a) || (a.candidate.kind === "custom" && a.gap !== "partial"))
      continue;
    if (unavailable.some((u) => u.id === id && u.endpoint === endpoint))
      continue;
    unavailable.push({
      id,
      label,
      ...(endpoint ? { endpoint } : {}),
      gap: a.gap,
    });
  }
  return {
    ...capture,
    ...(stepped ? { requestedZoom: used.startZoom } : {}),
    imagery: {
      ...selected,
      ...instead,
      chosen: stepped ? { ...used.candidate, zoom: used.zoom } : used.candidate,
      reason: used.reason,
      ...(unavailable.length > 0 ? { unavailable } : {}),
      coverage: Math.round(used.coverage * 1000) / 1000,
      ...(stepped ? { requestedZoom: used.startZoom } : {}),
    },
  };
}

/** Which attempt is used: `bestCaptureIndex`, with the coarser levels last. */
function usedAttempt(attempts: readonly Attempt[]): number {
  const last = attempts.length - 1;
  const stepped = (a: Attempt): boolean => a.zoom < a.startZoom;
  // A capture that stepped down ends at the first level with half the image.
  if (
    stepped(attempts[last]) &&
    attempts[last].coverage >= IMAGERY_MIN_COVERAGE
  )
    return last;
  const seen = attempts.filter((a) => a.coverage > 0);
  // Nothing anywhere: the last source stands for "not seen", grey.
  if (seen.length === 0) return last;
  const sharp = seen.filter((a) => !stepped(a));
  const pool = sharp.length > 0 ? sharp : seen;
  const best = bestCaptureIndex(
    pool.map((a) => ({
      coverage: a.coverage,
      resolutionM: a.candidate.resolutionM,
    })),
  );
  return attempts.indexOf(pool[best]);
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
  const capture = await captureStepping(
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
): Bbox {
  const { dLat, dLon } = degreesAround(lat, radiusM);
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

/** The own source is checked at this zoom before it is used (TEST_ZOOM). */
const OWN_SOURCE_MIN_ZOOM = 18;

/**
 * Lowest zoom a capture steps down to where no level above has an image:
 * about 0.4 m per pixel in Germany. Below it a pixel is wider than
 * `IMAGERY_MAX_RESOLUTION_M`, no single car can be told, and "0 vehicles"
 * would be certain whatever stands there (z15 until December 2026).
 */
const MIN_FALLBACK_ZOOM = 18;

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

/**
 * The capture from one given source, stepping down while it shows less than
 * half of the place: some services do not publish their sharpest level
 * everywhere. A service that does not answer is not asked at other levels.
 */
async function captureStepping(
  bbox: Bbox,
  zoom: number,
  source: TileSource,
  time?: string,
): Promise<AerialCapture> {
  let most = 0;
  for (let z = zoom; ; z--) {
    const found = await captureAtZoom(bbox, z, source, time);
    most = Math.max(most, found.coverage);
    const usable = found.coverage >= IMAGERY_MIN_COVERAGE;
    if (!usable && !found.down && z > MIN_FALLBACK_ZOOM) continue;
    const capture = usable
      ? seenOrGrey(bbox, z, found.coverage, found.capture)
      : seenOrGrey(bbox, z, most, null);
    return z < zoom ? { ...capture, requestedZoom: zoom } : capture;
  }
}

/**
 * The one place that decides whether an image is enough to count on. Below
 * half of the place it is not: a service that drops in the middle of a
 * capture leaves a grey mosaic with a few tiles, and "0 vehicles" on it would
 * be a zero nobody saw. Such a capture is passed on without a single tile, so
 * detection, report, site check and image series all read "no image".
 */
function seenOrGrey(
  bbox: Bbox,
  zoom: number,
  coverage: number,
  capture: AerialCapture | null,
): AerialCapture {
  return capture && coverage >= IMAGERY_MIN_COVERAGE
    ? capture
    : { ...greyCapture(bbox, zoom), coverage, centreCoverage: 0 };
}

const RETURNED_REQUEST = { timeoutMs: 4_000, retries: 0 } as const;

/** Whether a source passed over from memory answers by now (one tile). */
async function answersAgain(
  { candidate }: RankedImagery,
  zoom: number,
  lat: number,
  lon: number,
): Promise<boolean> {
  const source = tileSourceForCandidate(candidate);
  const z = Math.min(zoom, candidate.zoom);
  const answer = await fetchTile(
    source,
    z,
    lat2tile(lat, z),
    lon2tile(lon, z),
    RETURNED_REQUEST,
  );
  return answer.ok || !answer.down;
}

/** Whether the network works, from one coarse Esri tile past the cache. */
async function networkAnswers(lat: number, lon: number): Promise<boolean> {
  const answer = await fetchTile(
    ESRI_TILE_SOURCE,
    NETWORK_CHECK_ZOOM,
    lat2tile(lat, NETWORK_CHECK_ZOOM),
    lon2tile(lon, NETWORK_CHECK_ZOOM),
    { timeoutMs: 3_000, retries: 0 },
  );
  return answer.ok || !answer.down;
}
const NETWORK_CHECK_ZOOM = 10;

interface Tile {
  tx: number;
  ty: number;
}

interface TileGrid {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

/** The tiles a bbox touches; `overlap` adds rows and columns around them. */
function tileGrid(bbox: Bbox, zoom: number, overlap = 0): TileGrid {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return {
    xMin: lon2tile(minLon, zoom) - overlap,
    xMax: lon2tile(maxLon, zoom) + overlap,
    yMin: lat2tile(maxLat, zoom) - overlap, // y is inverted in Web Mercator
    yMax: lat2tile(minLat, zoom) + overlap,
  };
}

function tilesOf(grid: TileGrid): Tile[] {
  const tiles: Tile[] = [];
  for (let ty = grid.yMin; ty <= grid.yMax; ty++) {
    for (let tx = grid.xMin; tx <= grid.xMax; tx++) tiles.push({ tx, ty });
  }
  return tiles;
}

const tileKey = (tx: number, ty: number): string => `${tx}/${ty}`;

/** Half the edge of the middle of a capture, where the lot is. */
const CENTRE_HALF_M = 60;
/** How far from the centre the first tiles are asked for. */
const PROBE_HALF_M = 40;

/** A box around the centre of `bbox`, no larger than `bbox` itself. */
function centreBox(bbox: Bbox, halfM: number): Bbox {
  const [west, south, east, north] = bbox;
  const lat = (south + north) / 2;
  const lon = (west + east) / 2;
  const { dLat, dLon } = degreesAround(lat, halfM);
  return [
    Math.max(west, lon - dLon),
    Math.max(south, lat - dLat),
    Math.min(east, lon + dLon),
    Math.min(north, lat + dLat),
  ];
}

/**
 * Share of real imagery in a capture: the smaller of the share over the
 * requested box and the share over its middle, because the lot is in the
 * middle and a hole there costs more than one at the edge.
 */
export function mosaicCoverage(
  bbox: Bbox,
  zoom: number,
  isValid: (tx: number, ty: number) => boolean,
): number {
  return Math.min(
    tileShare(bbox, zoom, isValid),
    centreShare(bbox, zoom, isValid),
  );
}

/** The share over the middle alone. */
function centreShare(
  bbox: Bbox,
  zoom: number,
  isValid: (tx: number, ty: number) => boolean,
): number {
  return tileShare(centreBox(bbox, CENTRE_HALF_M), zoom, isValid);
}

function tileShare(
  box: Bbox,
  zoom: number,
  isValid: (tx: number, ty: number) => boolean,
): number {
  const tiles = tilesOf(tileGrid(box, zoom));
  return tiles.filter((t) => isValid(t.tx, t.ty)).length / tiles.length;
}

/** The tile at the centre and those diagonally around it (at most five). */
function probeTiles(bbox: Bbox, zoom: number): Tile[] {
  const [west, south, east, north] = centreBox(bbox, PROBE_HALF_M);
  const points = [
    [(west + east) / 2, (south + north) / 2],
    [west, south],
    [east, south],
    [west, north],
    [east, north],
  ];
  const tiles = new Map(
    points.map(([lon, lat]) => {
      const tx = lon2tile(lon, zoom);
      const ty = lat2tile(lat, zoom);
      return [tileKey(tx, ty), { tx, ty }];
    }),
  );
  return [...tiles.values()];
}

/** The gap that stands for several missing tiles. */
function commonGap(answers: readonly TileAnswer[]): OwnSourceGap {
  const gaps = answers.flatMap((a) => (a.ok ? [] : [a.gap]));
  return gaps.includes("blank") ? "blank" : (gaps[0] ?? "blank");
}

/** After this many failures in a row a capture stops asking the service. */
const MAX_FAILURES_IN_A_ROW = 12;

/**
 * The image of one source at one zoom. The tiles around the centre come
 * first: when none of them has an image the source is given up, so one
 * without coverage, or one that is down, costs a handful of requests.
 */
async function captureAtZoom(
  bbox: Bbox,
  zoom: number,
  source: TileSource,
  time?: string,
): Promise<
  Pick<Attempt, "coverage" | "gap" | "down" | "answered" | "capture">
> {
  const answers = new Map<string, TileAnswer>();
  const colours: Array<string | null> = [];
  const capture = greyCapture(bbox, zoom);
  const load = async ({ tx, ty }: Tile): Promise<void> => {
    const answer = await loadTile(source, zoom, ty, tx, time);
    if (!answer.ok) {
      answers.set(tileKey(tx, ty), answer);
      return;
    }
    if (source.userConfigured) colours.push(flatColour(answer.data));
    // Drawn at once: a wide capture holds hundreds of tiles.
    drawTile(capture, tx, ty, answer.data);
    answers.set(tileKey(tx, ty), {
      ...answer,
      data: NO_BYTES,
      bytes: NO_BYTES,
    });
  };
  const probes = probeTiles(bbox, zoom);
  await mapWithConcurrency(probes, TILE_FETCH_CONCURRENCY, load);
  const probed = [...answers.values()];
  const answered = probed.some((a) => !a.remembered && (a.ok || !a.down));
  if (probed.every((a) => !a.ok)) {
    return {
      coverage: 0,
      gap: commonGap(probed),
      down: probed.every((a) => !a.ok && a.down),
      answered,
      capture: null,
    };
  }
  // An own service may answer any colour outside its coverage. Its check
  // (`customImageryCoverage`) reads one flat tile as "no image" too.
  if (colours[0] != null && colours.every((c) => c === colours[0])) {
    return { coverage: 0, gap: "blank", down: false, answered, capture: null };
  }

  const tiles = tilesOf(tileGrid(bbox, zoom, 1));
  let failuresInARow = 0;
  const loadRest = async (tile: Tile): Promise<void> => {
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW) return;
    await load(tile);
    const answer = answers.get(tileKey(tile.tx, tile.ty));
    failuresInARow =
      answer && !answer.ok && answer.down ? failuresInARow + 1 : 0;
  };
  await mapWithConcurrency(
    tiles.filter((t) => !answers.has(tileKey(t.tx, t.ty))),
    TILE_FETCH_CONCURRENCY,
    loadRest,
  );
  // Single tiles that failed (a rendering that took too long is often ready
  // by now) get a second chance; a service that went down does not.
  const again = tiles.filter((t) => {
    const answer = answers.get(tileKey(t.tx, t.ty));
    return answer && !answer.ok && answer.down;
  });
  if (failuresInARow < MAX_FAILURES_IN_A_ROW && again.length > 0)
    await mapWithConcurrency(again, TILE_FETCH_CONCURRENCY, loadRest);

  const isValid = (tx: number, ty: number): boolean =>
    answers.get(tileKey(tx, ty))?.ok === true;
  const coverage = mosaicCoverage(bbox, zoom, isValid);
  const centreCoverage = centreShare(bbox, zoom, isValid);
  const wentDown = failuresInARow >= MAX_FAILURES_IN_A_ROW;
  return {
    coverage,
    gap: wentDown ? "unreachable" : "partial",
    down: wentDown,
    answered,
    capture: { ...capture, coverage, centreCoverage },
  };
}

const NO_BYTES = Buffer.alloc(0);

/** A capture before its first tile: grey, "not seen", never "no vehicles". */
function greyCapture(bbox: Bbox, zoom: number): AerialCapture {
  const grid = tileGrid(bbox, zoom, 1);
  const cols = grid.xMax - grid.xMin + 1;
  const rows = grid.yMax - grid.yMin + 1;
  const width = cols * TILE_SIZE;
  const height = rows * TILE_SIZE;
  const rgba = new Uint8Array(width * height * 4).fill(128);
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
  const originLon = tile2lon(grid.xMin, zoom);
  const originLat = tile2lat(grid.yMin, zoom);
  return {
    rgba,
    width,
    height,
    bbox,
    originLon,
    originLat,
    lonSpan: tile2lon(grid.xMax + 1, zoom) - originLon,
    latSpan: originLat - tile2lat(grid.yMax + 1, zoom),
    zoom,
    validTileCount: 0,
    tileCount: cols * rows,
  };
}

/** Draws one tile into the mosaic and counts it. */
function drawTile(
  capture: AerialCapture,
  tx: number,
  ty: number,
  data: Buffer,
): void {
  const { rgba, width, bbox, zoom } = capture;
  if (!rgba) return;
  const { xMin, yMin } = tileGrid(bbox, zoom, 1);
  const px0 = (tx - xMin) * TILE_SIZE;
  const py0 = (ty - yMin) * TILE_SIZE;
  for (let row = 0; row < TILE_SIZE; row++) {
    let src = row * TILE_SIZE * 3;
    let dst = ((py0 + row) * width + px0) * 4;
    for (let col = 0; col < TILE_SIZE; col++, src += 3, dst += 4) {
      rgba[dst] = data[src];
      rgba[dst + 1] = data[src + 1];
      rgba[dst + 2] = data[src + 2];
    }
  }
  capture.validTileCount += 1;
}
