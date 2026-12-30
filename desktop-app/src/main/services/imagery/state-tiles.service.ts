import sharp from "sharp";
import { TILE_SIZE } from "@shared/constants";
import { candidateStateService } from "@shared/state-dop-archive";
import {
  deeperLevels,
  MAX_COMPOSE_DEPTH,
  parseStateTileUrl,
  type StateTileRequest,
} from "@shared/state-tile-route";
import {
  tileSourceForCandidate,
  type TileSource,
} from "./imagery-source.service";
import { decodeNetworkImage, networkImageType } from "./network-image";
import {
  fetchAndStoreTile,
  storedTile,
  storeTile,
  type TileAnswer,
} from "./tile-load";

/**
 * State orthophoto tiles for the map (`app://bundle/state-tile/…`). They go
 * through the loader and the persistent cache of the captures, so the map and
 * a count share their tiles, and a tile without an image is a 404: the
 * services answer it with a white picture, which would cover the layer below.
 */

/** Requests to the services at once, for the map alone. */
const MAX_UPSTREAM = 6;
const UPSTREAM_REQUEST = { timeoutMs: 8_000, retries: 0 } as const;
/**
 * Electron does not say when the page drops an image (checked with 45.8:
 * `request.signal` never fires). So the newest view goes first, and tiles
 * beyond what several large views hold are given up, oldest first.
 */
const MAX_OPEN_TILES = 250;
/** A pause this long between two requests starts a new view. */
const VIEW_PAUSE_MS = 200;
/**
 * After this many failures in a row a service is left alone for a moment: a
 * view asks for dozens of tiles, and each would wait for its time-out. Short,
 * because the reason is often the own network.
 */
const FAILURES_FOR_PAUSE = 4;
const PAUSE_MS = 15_000;

interface OpenTile {
  view: number;
  dropped: boolean;
}

interface Waiting {
  tile: OpenTile;
  start: (run: boolean) => void;
}

const waiting: Waiting[] = [];
const open = new Set<OpenTile>();
let active = 0;
let view = 0;
let lastRequestAt = 0;
const health = new Map<string, { failures: number; pausedUntil: number }>();

/** Starts what waits: the newest view first, in the order it was asked. */
function startWaiting(): void {
  while (active < MAX_UPSTREAM && waiting.length > 0) {
    let next = 0;
    for (let i = 1; i < waiting.length; i++)
      if (waiting[i].tile.view > waiting[next].tile.view) next = i;
    const [{ tile, start }] = waiting.splice(next, 1);
    if (!tile.dropped) active += 1;
    start(!tile.dropped);
  }
}

function openTile(): OpenTile {
  const now = Date.now();
  if (now - lastRequestAt > VIEW_PAUSE_MS) view += 1;
  lastRequestAt = now;
  const tile: OpenTile = { view, dropped: false };
  open.add(tile);
  if (open.size > MAX_OPEN_TILES) {
    const [oldest] = open;
    oldest.dropped = true;
    open.delete(oldest);
  }
  return tile;
}

function isPaused(source: TileSource): boolean {
  return (health.get(source.cacheId)?.pausedUntil ?? 0) > Date.now();
}

function recordAnswer(source: TileSource, answer: TileAnswer): void {
  if (answer.ok || !answer.down) {
    health.delete(source.cacheId);
    return;
  }
  const failures = (health.get(source.cacheId)?.failures ?? 0) + 1;
  health.set(source.cacheId, {
    failures,
    pausedUntil: failures >= FAILURES_FOR_PAUSE ? Date.now() + PAUSE_MS : 0,
  });
}

/** One tile of the service, once a slot is free; null when given up. */
async function fetchWhenFree(
  source: TileSource,
  z: number,
  y: number,
  x: number,
  tile: OpenTile,
): Promise<TileAnswer | null> {
  const run = await new Promise<boolean>((start) => {
    waiting.push({ tile, start });
    startWaiting();
  });
  if (!run) return null;
  try {
    if (isPaused(source)) return null;
    const answer = await fetchAndStoreTile(source, z, y, x, UPSTREAM_REQUEST);
    recordAnswer(source, answer);
    return answer;
  } finally {
    active -= 1;
    startWaiting();
  }
}

/**
 * A tile put together from the tiles of a deeper level, scaled down. All of
 * them are needed: with a hole it would cover the image below. The first one
 * missing ends the search.
 */
async function composeFrom(
  level: number,
  source: TileSource,
  { z, x, y }: StateTileRequest,
  tile: OpenTile,
): Promise<Buffer | null> {
  const composed: TileSource = {
    ...source,
    cacheId: `${source.cacheId}:from${level}`,
  };
  const known = await storedTile(composed, z, y, x);
  if (known?.ok) return known.bytes;

  const factor = 2 ** (level - z);
  const children = await Promise.all(
    Array.from({ length: factor * factor }, async (_v, i) => {
      const [dx, dy] = [i % factor, Math.floor(i / factor)];
      const [cx, cy] = [x * factor + dx, y * factor + dy];
      return {
        dx,
        dy,
        cx,
        cy,
        stored: await storedTile(source, level, cy, cx),
      };
    }),
  );
  if (children.some((c) => c.stored && !c.stored.ok)) return null;

  let missing = false;
  // Children still waiting are given up with the first one missing, the
  // others of the view are not.
  const search: OpenTile = {
    view: tile.view,
    get dropped() {
      return missing || tile.dropped;
    },
  };
  const size = factor * TILE_SIZE;
  const mosaic = Buffer.alloc(size * size * 3);
  await Promise.all(
    children.map(async ({ dx, dy, cx, cy, stored }) => {
      const answer =
        stored ?? (await fetchWhenFree(source, level, cy, cx, search));
      if (!answer?.ok) {
        missing = true;
        return;
      }
      for (let row = 0; row < TILE_SIZE; row++) {
        answer.data.copy(
          mosaic,
          ((dy * TILE_SIZE + row) * size + dx * TILE_SIZE) * 3,
          row * TILE_SIZE * 3,
          (row + 1) * TILE_SIZE * 3,
        );
      }
    }),
  );
  if (missing) return null;
  const bytes = await sharp(mosaic, {
    raw: { width: size, height: size, channels: 3 },
  })
    .resize(TILE_SIZE, TILE_SIZE)
    .jpeg({ quality: 90 })
    .toBuffer();
  storeTile(composed, z, y, x, bytes);
  return bytes;
}

/**
 * The picture of a tile, or null where the endpoint has none: at the level
 * asked for, else from the endpoint's deeper level. With `drawZoom` the
 * deeper level goes first, because it is the flight the vehicles were counted
 * on and the levels of one endpoint can hold different ones.
 */
export async function stateTile(
  request: StateTileRequest,
): Promise<Buffer | null> {
  const { candidate, z, x, y } = request;
  const service = candidateStateService(candidate);
  if (!service) return null;
  const source = tileSourceForCandidate(candidate);
  const tile = openTile();
  const compose = async (levels: readonly number[]): Promise<Buffer | null> => {
    for (const level of levels) {
      if (level <= z || level - z > MAX_COMPOSE_DEPTH) continue;
      const bytes = await composeFrom(level, source, request, tile);
      if (bytes) return bytes;
    }
    return null;
  };
  try {
    const { drawZoom } = candidate;
    const first = drawZoom != null ? await compose([drawZoom]) : null;
    if (first) return first;
    if (z >= (service.minZoom ?? 0) && z <= (service.maxZoom ?? Infinity)) {
      const answer =
        (await storedTile(source, z, y, x)) ??
        (await fetchWhenFree(source, z, y, x, tile));
      if (answer?.ok) return answer.bytes;
      // Given up, or a service that does not answer at the next level either.
      if (!answer || answer.down) return null;
    }
    return await compose(deeperLevels(candidate).filter((l) => l !== drawZoom));
  } finally {
    open.delete(tile);
  }
}

/** Side of the squares a tile is searched for blank areas with, in pixels. */
const BLANK_SQUARE = 8;
/** Every channel at least this bright: white as a service draws it. */
const BLANK_WHITE = 253;
/** White next to a blank area, softened by the JPEG compression. */
const BLANK_EDGE_WHITE = 240;
/** Smaller blank areas stay: they can be a white roof. */
const BLANK_MIN_SHARE = 0.1;

/**
 * Along a state's border a service fills the rest of a tile with white, which
 * would cover the layer below. Pure white that reaches in from the edge of
 * the tile becomes transparent; every other tile is passed on as it is.
 */
export async function cutOutBlankEdge(bytes: Buffer): Promise<Buffer> {
  const { data, info } = await decodeNetworkImage(bytes)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  if (channels !== 3) return bytes;
  const columns = Math.ceil(width / BLANK_SQUARE);
  const rows = Math.ceil(height / BLANK_SQUARE);
  /** Calls `each` with the offset of every pixel of a square until it fails. */
  const everyPixel = (
    column: number,
    row: number,
    each: (offset: number) => boolean,
  ): boolean => {
    const right = Math.min(width, (column + 1) * BLANK_SQUARE);
    const bottom = Math.min(height, (row + 1) * BLANK_SQUARE);
    for (let y = row * BLANK_SQUARE; y < bottom; y++)
      for (let x = column * BLANK_SQUARE; x < right; x++)
        if (!each((y * width + x) * 3)) return false;
    return true;
  };
  const brighterThan =
    (limit: number) =>
    (offset: number): boolean =>
      data[offset] >= limit &&
      data[offset + 1] >= limit &&
      data[offset + 2] >= limit;

  const blank = new Set<number>();
  const border = new Set<number>();
  const queue: [number, number][] = [];
  for (let c = 0; c < columns; c++) queue.push([c, 0], [c, rows - 1]);
  for (let r = 0; r < rows; r++) queue.push([0, r], [columns - 1, r]);
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [column, row] = next;
    if (column < 0 || row < 0 || column >= columns || row >= rows) continue;
    const square = row * columns + column;
    if (blank.has(square) || border.has(square)) continue;
    if (!everyPixel(column, row, brighterThan(BLANK_WHITE))) {
      border.add(square);
      continue;
    }
    blank.add(square);
    queue.push(
      [column - 1, row],
      [column + 1, row],
      [column, row - 1],
      [column, row + 1],
    );
  }
  if (blank.size < columns * rows * BLANK_MIN_SHARE) return bytes;

  const alpha = Buffer.alloc(width * height, 255);
  const clear = (offset: number): boolean => {
    alpha[offset / 3] = 0;
    return true;
  };
  for (const square of blank)
    everyPixel(square % columns, Math.floor(square / columns), clear);
  const nearlyWhite = brighterThan(BLANK_EDGE_WHITE);
  for (const square of border)
    everyPixel(
      square % columns,
      Math.floor(square / columns),
      (offset) => !nearlyWhite(offset) || clear(offset),
    );
  return sharp(data, { raw: { width, height, channels: 3 } })
    .joinChannel(alpha, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer();
}

/** Answers a request below `/state-tile/`: an image or 404, never white. */
export async function serveStateTile(rawUrl: string): Promise<Response> {
  const none = (): Response =>
    new Response(null, {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  const request = parseStateTileUrl(rawUrl);
  if (!request) return none();
  try {
    const tile = await stateTile(request);
    const bytes = tile && (await cutOutBlankEdge(tile));
    const type = bytes && networkImageType(bytes);
    if (!type) return none();
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": type,
        "Cache-Control": "private, max-age=600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.warn(
      "[imagery] A state tile could not be served:",
      error instanceof Error ? error.message : error,
    );
    return none();
  }
}

/** Forgets paused services and the views (tests). */
export function resetStateTiles(): void {
  health.clear();
  view = 0;
  lastRequestAt = 0;
}
