import { deflateSync, inflateSync } from "node:zlib";
import { statesForPoint } from "./alkis-endpoints";
import { tileCacheGet, tileCacheSet } from "../core/cache.service";
import { readFloatTiff } from "./float-tiff";
import { fetchWithResilience, readBodyLimited } from "../core/http.service";
import { toUtm } from "../boundary/utm";

/**
 * Heights of objects above the ground (normalised surface model, nDOM) from
 * the open height services of the states: surface model (DOM1, airborne
 * laser scan) minus terrain model (DGM1), on a 1 m grid. Read to find the
 * parts of a roof that stick out over its footprint, such as canopies and
 * roof overhangs, which no footprint source contains
 * (detection/roof-extension.ts, docs/official-buildings.md, "Canopies from
 * height data").
 *
 * Only states whose services answer for any box (WCS) are listed; elsewhere
 * the models are published as tile downloads of 1 km² or not at all.
 * Verified live on 26 November 2026: GetCapabilities and a GetCoverage at a
 * site in each state returned uncompressed 32-bit float GeoTIFFs.
 *
 * Limits: the models show the state of their survey flight, which can be
 * several years old (NRW flies every five years); what stood or parked then
 * is in them, and later buildings are not.
 */

export type HeightSourceId = "nrw" | "hessen" | "berlin-brandenburg";

interface HeightCoverage {
  /** WCS 2.0.1 endpoint without query string. */
  url: string;
  coverageId: string;
  /** Axis labels for SUBSET, easting first. */
  axes: [string, string];
  /** Extra query parameters. */
  extra?: string;
}

export interface HeightSource {
  id: HeightSourceId;
  /** State names as `statesForPoint` gives them. */
  states: string[];
  /** UTM zone of the service's grid (EPSG:25832 or 25833). */
  zone: 32 | 33;
  surface: HeightCoverage;
  terrain: HeightCoverage;
  /** Required attribution; `{year}` is replaced with the current year. */
  attribution: string;
}

/** The source's attribution for the map, with the current year. */
export function heightAttribution(source: HeightSource): string {
  return source.attribution.replace("{year}", String(new Date().getFullYear()));
}

export const HEIGHT_SOURCES: readonly HeightSource[] = [
  {
    id: "nrw",
    states: ["NRW"],
    zone: 32,
    surface: {
      url: "https://www.wcs.nrw.de/geobasis/wcs_nw_dom",
      coverageId: "nw_dom",
      axes: ["x", "y"],
      // The terrain model comes LZW-compressed unless asked otherwise.
      extra: "GEOTIFF:COMPRESSION=None",
    },
    terrain: {
      url: "https://www.wcs.nrw.de/geobasis/wcs_nw_dgm",
      coverageId: "nw_dgm",
      axes: ["x", "y"],
      extra: "GEOTIFF:COMPRESSION=None",
    },
    attribution: "Höhen © GeoBasis-DE / NRW ({year}), dl-de/zero-2-0",
  },
  {
    id: "hessen",
    states: ["Hessen"],
    zone: 32,
    surface: {
      url: "https://inspire-hessen.de/raster/dom1/ows",
      coverageId: "dom1",
      axes: ["E", "N"],
    },
    terrain: {
      url: "https://inspire-hessen.de/raster/dgm1/ows",
      coverageId: "he_dgm1",
      axes: ["E", "N"],
    },
    attribution: "Höhen © HVBG Hessen ({year}), dl-de/zero-2-0",
  },
  {
    id: "berlin-brandenburg",
    states: ["Berlin", "Brandenburg"],
    zone: 33,
    surface: {
      url: "https://inspire.brandenburg.de/services/el_dom1_wcs",
      coverageId: "el_elevationgridcoverage",
      axes: ["x", "y"],
    },
    terrain: {
      url: "https://inspire.brandenburg.de/services/el_dgm1_wcs",
      coverageId: "el_elevationgridcoverage",
      axes: ["x", "y"],
    },
    attribution: "Höhen © GeoBasis-DE/LGB ({year}), dl-de/by-2-0",
  },
];

/** Object heights on a 1 m grid in a UTM zone. */
export interface HeightGrid {
  zone: 32 | 33;
  /** Easting of the left edge and northing of the top edge, metres. */
  west: number;
  north: number;
  width: number;
  height: number;
  /** Metres above ground, row-major from the north-west; NaN: no data. */
  heights: Float32Array;
}

export interface ObjectHeightLookup {
  grid: HeightGrid | null;
  source: HeightSource | null;
  /**
   * `missing`: the state's service did not answer. A place without such a
   * service is `answered` without a grid: nothing is missing there.
   */
  status: "answered" | "missing";
}

/** Side of one fetched and cached block, metres (= cells). */
const BLOCK_M = 400;
/** Half side of the area around a site whose heights are read. */
export const HEIGHT_RADIUS_M = 200;
const REQUEST_TIMEOUT_MS = 20_000;
/** A block of floats with a header; anything larger is not one. */
const MAX_RESPONSE_BYTES = BLOCK_M * BLOCK_M * 4 + 64 * 1024;
/** Heights change with the survey cycle (years). */
const HEIGHT_TTL_MS = 90 * 24 * 60 * 60 * 1000;
/** A block the service does not cover, in case it said so by mistake. */
const OUTSIDE_TTL_MS = 24 * 60 * 60 * 1000;
/** Stored in decimetres; this value marks no data. */
const NO_DATA_DM = -32768;
/**
 * Below this a model value is a fill value, not a height (services answer
 * -9999, or 0 outside their state). No German ground lies below -5 m.
 */
const MIN_ELEVATION_M = -5;

function coverageUrl(c: HeightCoverage, west: number, south: number): string {
  const [x, y] = c.axes;
  const params = [
    "SERVICE=WCS",
    "VERSION=2.0.1",
    "REQUEST=GetCoverage",
    `COVERAGEID=${encodeURIComponent(c.coverageId)}`,
    "FORMAT=image/tiff",
    `SUBSET=${x}(${west},${west + BLOCK_M})`,
    `SUBSET=${y}(${south},${south + BLOCK_M})`,
    ...(c.extra ? [c.extra] : []),
  ];
  return `${c.url}?${params.join("&")}`;
}

async function coverage(
  c: HeightCoverage,
  west: number,
  south: number,
): Promise<Float32Array | "outside" | null> {
  const res = await fetchWithResilience(
    coverageUrl(c, west, south),
    {},
    { timeoutMs: REQUEST_TIMEOUT_MS, retries: 1 },
  );
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    // Hessen answers a box beyond its coverage with 404.
    return res.status === 404 ? "outside" : null;
  }
  const raster = readFloatTiff(await readBodyLimited(res, MAX_RESPONSE_BYTES));
  if (raster.width !== BLOCK_M || raster.height !== BLOCK_M) return null;
  if (raster.noData != null) {
    for (let i = 0; i < raster.values.length; i += 1) {
      if (raster.values[i] === raster.noData) raster.values[i] = NaN;
    }
  }
  return raster.values;
}

/**
 * Object heights in decimetres, no data as `NO_DATA_DM`. A cell is no data
 * where either model has a fill value, or where both are exactly 0 (NRW
 * outside its state).
 */
export function objectHeightsDm(
  surface: Float32Array,
  terrain: Float32Array,
): Int16Array {
  const out = new Int16Array(surface.length);
  for (let i = 0; i < surface.length; i += 1) {
    const s = surface[i];
    const t = terrain[i];
    const valid =
      Number.isFinite(s) &&
      Number.isFinite(t) &&
      s > MIN_ELEVATION_M &&
      t > MIN_ELEVATION_M &&
      !(s === 0 && t === 0);
    out[i] = valid
      ? Math.max(-3000, Math.min(32000, Math.round((s - t) * 10)))
      : NO_DATA_DM;
  }
  return out;
}

const inFlight = new Map<string, Promise<Int16Array | null>>();

/** One block's heights, from the cache or the service; null when it fails. */
function block(
  source: HeightSource,
  bx: number,
  by: number,
): Promise<Int16Array | null> {
  // Under the imagery tile prefix, so the tile cache's expiry and size
  // bound (tiles.service.ts) cover these blocks as well.
  const key = `tile:object-heights:v1:${source.id}:${bx}:${by}`;
  const hit = tileCacheGet(key);
  if (hit) {
    try {
      const raw = inflateSync(hit, { maxOutputLength: BLOCK_M * BLOCK_M * 2 });
      if (raw.length === BLOCK_M * BLOCK_M * 2) {
        return Promise.resolve(
          new Int16Array(
            raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length),
          ),
        );
      }
    } catch {
      // A damaged entry is fetched again.
    }
  }
  const pending = inFlight.get(key);
  if (pending) return pending;
  const request = (async (): Promise<Int16Array | null> => {
    try {
      const west = bx * BLOCK_M;
      const south = by * BLOCK_M;
      const [surface, terrain] = await Promise.all([
        coverage(source.surface, west, south),
        coverage(source.terrain, west, south),
      ]);
      if (surface === "outside" || terrain === "outside") {
        const none = new Int16Array(BLOCK_M * BLOCK_M).fill(NO_DATA_DM);
        tileCacheSet(
          key,
          deflateSync(Buffer.from(none.buffer)),
          OUTSIDE_TTL_MS,
        );
        return none;
      }
      if (!surface || !terrain) return null;
      const heights = objectHeightsDm(surface, terrain);
      tileCacheSet(
        key,
        deflateSync(Buffer.from(heights.buffer)),
        HEIGHT_TTL_MS,
      );
      return heights;
    } catch {
      // Unreachable, or not a coverage: "could not ask", never cached.
      return null;
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, request);
  return request;
}

/**
 * Heights of the blocks covering a box, stitched into one grid; "empty"
 * when the service answered without any height there (outside its state),
 * null when no block could be read.
 */
async function gridFor(
  source: HeightSource,
  lat: number,
  lon: number,
  radiusM: number,
): Promise<HeightGrid | "empty" | null> {
  const [e, n] = toUtm(lat, lon, source.zone);
  const bx0 = Math.floor((e - radiusM) / BLOCK_M);
  const bx1 = Math.floor((e + radiusM) / BLOCK_M);
  const by0 = Math.floor((n - radiusM) / BLOCK_M);
  const by1 = Math.floor((n + radiusM) / BLOCK_M);
  const wanted: Array<{ bx: number; by: number }> = [];
  for (let by = by0; by <= by1; by += 1) {
    for (let bx = bx0; bx <= bx1; bx += 1) wanted.push({ bx, by });
  }
  const blocks = await Promise.all(
    wanted.map(({ bx, by }) => block(source, bx, by)),
  );
  // A block that failed stays without data; the others still count.
  if (blocks.every((b) => b == null)) return null;
  const width = (bx1 - bx0 + 1) * BLOCK_M;
  const height = (by1 - by0 + 1) * BLOCK_M;
  const heights = new Float32Array(width * height).fill(NaN);
  let valid = 0;
  wanted.forEach(({ bx, by }, i) => {
    const data = blocks[i];
    if (!data) return;
    const left = (bx - bx0) * BLOCK_M;
    const top = (by1 - by) * BLOCK_M;
    for (let r = 0; r < BLOCK_M; r += 1) {
      for (let c = 0; c < BLOCK_M; c += 1) {
        const v = data[r * BLOCK_M + c];
        if (v === NO_DATA_DM) continue;
        heights[(top + r) * width + left + c] = v / 10;
        valid += 1;
      }
    }
  });
  if (valid === 0) return "empty";
  return {
    zone: source.zone,
    west: bx0 * BLOCK_M,
    north: (by1 + 1) * BLOCK_M,
    width,
    height,
    heights,
  };
}

/** The height services that may cover a point, most specific state first. */
export function heightSourcesAt(lat: number, lon: number): HeightSource[] {
  const states = statesForPoint(lat, lon);
  const sources: HeightSource[] = [];
  for (const state of states) {
    const source = HEIGHT_SOURCES.find((s) => s.states.includes(state));
    if (source && !sources.includes(source)) sources.push(source);
  }
  return sources;
}

/**
 * Object heights within `radiusM` (at most `HEIGHT_RADIUS_M`) of a point.
 * The state boxes overlap, so a source whose grid has no data here (another
 * state) hands over to the next. Never throws.
 */
export async function fetchObjectHeights(
  lat: number,
  lon: number,
  radiusM: number = HEIGHT_RADIUS_M,
): Promise<ObjectHeightLookup> {
  const sources = heightSourcesAt(lat, lon);
  if (sources.length === 0) {
    return { grid: null, source: null, status: "answered" };
  }
  let answered = false;
  for (const source of sources) {
    const grid = await gridFor(
      source,
      lat,
      lon,
      Math.min(radiusM, HEIGHT_RADIUS_M),
    ).catch(() => null);
    if (grid && grid !== "empty" && hasDataAt(grid, lat, lon)) {
      return { grid, source, status: "answered" };
    }
    answered ||= grid != null;
  }
  return {
    grid: null,
    source: null,
    status: answered ? "answered" : "missing",
  };
}

/** Whether the grid holds heights within 50 m of the point. */
function hasDataAt(grid: HeightGrid, lat: number, lon: number): boolean {
  const [e, n] = toUtm(lat, lon, grid.zone);
  const c0 = Math.floor(e - grid.west);
  const r0 = Math.floor(grid.north - n);
  for (
    let r = Math.max(0, r0 - 50);
    r <= Math.min(grid.height - 1, r0 + 50);
    r += 5
  ) {
    for (
      let c = Math.max(0, c0 - 50);
      c <= Math.min(grid.width - 1, c0 + 50);
      c += 5
    ) {
      if (!Number.isNaN(grid.heights[r * grid.width + c])) return true;
    }
  }
  return false;
}
