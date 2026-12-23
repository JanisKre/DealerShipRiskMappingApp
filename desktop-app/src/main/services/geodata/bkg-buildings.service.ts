import { degreesAround } from "@shared/geo";
import { gunzipSync } from "node:zlib";
import { cacheGet, cacheSet, TTL } from "../core/cache.service";
import { fetchWithResilience } from "../core/http.service";
import type { LonLat } from "../boundary/boundary-geometry";
import {
  boundsOverlap,
  boundsShape,
  footprintBounds,
  prepareFootprint,
  shapeFootprints,
  shapeSqm,
  sharedShape,
  sharedSqm,
  unitedShape,
  type FootprintBounds,
  type FootprintShape,
  type PreparedFootprint,
} from "../boundary/footprint-geometry";
import {
  decodeMvtLayers,
  tileAt,
  tilePointToLonLat,
  type MvtLayer,
  type MvtPolygonFeature,
} from "./mvt";
import type { AddressPoint } from "./parcel-attributes";

/**
 * Official building footprints for all of Germany from the vector tiles of
 * basemap.de Web Vektor (BKG, built from the states' cadastre; CC BY 4.0,
 * "© GeoBasis-DE / BKG (year) CC BY 4.0").
 *
 * Why this source next to the state building services
 * (alkis-buildings.service.ts): one tile of about 800 m answers in 0.05–0.4 s
 * from a tile server (measured for all 16 states on 23 November 2026), where
 * the state WFS takes 0.3–20 s and Bayern's LoD2 model a 1–160 MB download.
 * The tiles cover every state, also Hamburg and Saarland, and carry the
 * building function (`klasse`) everywhere, so car parks are recognised in the
 * states whose own service publishes INSPIRE footprints without function.
 *
 * Limits: the tile archive is rebuilt monthly and its buildings are updated
 * by the states twice a year, so it can lag the state service by months.
 * Canopies and other structures (ALKIS "Bauwerke") are not in the building
 * layer; the simplified ALKIS services still supply those. Buildings are cut
 * at tile edges and joined again here (`joinTileBuildings`).
 *
 * The same tiles carry the house numbers (`Adresse`, a point per building).
 * They give Bayern's parcels their addresses, the one state whose cadastre
 * publishes none (cascade v19).
 *
 * Methodology: docs/official-buildings.md, "Nationwide building tiles".
 */

const TILE_URL =
  "https://sgx.geodatenzentrum.de/gdz_basemapde_vektor/tiles/v2/bm_web_de_3857";
/** Highest zoom of the archive; buildings are complete there. */
export const BKG_TILE_ZOOM = 15;
const BUILDING_LAYER = "Gebaeudeflaeche";
const ADDRESS_LAYER = "Adresse";
const LAYERS: ReadonlySet<string> = new Set([BUILDING_LAYER, ADDRESS_LAYER]);

/** Coverage of the archive ([west, south, east, north], from its TileJSON). */
const COVERAGE = [5.8, 47.2, 15.1, 55.1] as const;

/** A lookup never asks for more tiles; a 600 m box touches at most four. */
const MAX_TILES = 9;
const TILE_TIMEOUT_MS = 8_000;
const NO_TILE_TTL_MS = 24 * 60 * 60 * 1000;
/** Largest tile accepted (compressed or not); real ones stay under 200 kB. */
const MAX_TILE_BYTES = 8 * 1024 * 1024;

/** Required attribution (licence terms of 1 July 2025). */
export function bkgAttribution(
  year: number = new Date().getFullYear(),
): string {
  return `© GeoBasis-DE / BKG (${year}) CC BY 4.0`;
}

/**
 * Functions whose roof (or the ground above) legitimately carries parked
 * vehicles, as the tiles name them: the ALKIS functions 2460 Gebäude zum
 * Parken, 2461 Parkhaus, 2462 Parkdeck and 2465 Tiefgarage. Garages keep
 * their cars inside and stay masked.
 */
const PARKING_CLASSES = new Set([
  "Gebäude zum Parken",
  "Parkhaus",
  "Parkdeck",
  "Tiefgarage",
]);
const UNDERGROUND = "Unter der Erdoberfläche";
/** The cadastre's own "function not recorded". */
const UNKNOWN_CLASS = "Nach Quellenlage nicht zu spezifizieren";

export interface BkgBuilding {
  ring: LonLat[];
  /** Inner courtyards: open ground inside the footprint, not roof. */
  holes?: LonLat[][];
  /** Building function as the cadastre names it, e.g. "Betriebsgebäude". */
  label?: string;
  /** A car park or an underground structure: never masked. */
  parkingRoof: boolean;
  /** The function is recorded (false for "nicht zu spezifizieren"). */
  functionKnown: boolean;
  /** Cut at the tile edge; joined with its other half when both are loaded. */
  partial?: true;
}

/** What the app reads from one tile. */
export interface BkgTile {
  buildings: BkgBuilding[];
  addresses: AddressPoint[];
}

export interface BkgBuildingLookup {
  buildings: BkgBuilding[];
  /** At least one tile answered (false: service unreachable). */
  answered: boolean;
  /** Every tile of the area answered. */
  complete: boolean;
}

/** View box in WGS84 degrees. */
export interface LonLatBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** The box `radiusM` to each side of a point. */
export function boxAround(
  lat: number,
  lon: number,
  radiusM: number,
): LonLatBox {
  const { dLat, dLon } = degreesAround(lat, radiusM);
  return {
    west: lon - dLon,
    south: lat - dLat,
    east: lon + dLon,
    north: lat + dLat,
  };
}

function classify(feature: MvtPolygonFeature): {
  label?: string;
  parkingRoof: boolean;
  functionKnown: boolean;
} {
  const klasse = feature.properties.klasse;
  const label =
    typeof klasse === "string" && klasse !== UNKNOWN_CLASS
      ? klasse.slice(0, 80)
      : undefined;
  return {
    ...(label ? { label } : {}),
    parkingRoof:
      (label != null && PARKING_CLASSES.has(label)) ||
      feature.properties.lage === UNDERGROUND,
    functionKnown: label != null,
  };
}

/**
 * The buildings of one tile, in WGS84. A polygon reaching into the tile's
 * buffer continues in the neighbouring tile and is marked `partial`.
 *
 * A polygon that lies in the buffer only is left out: it is the rim of a
 * building of the neighbouring tile, which has that building whole. Kept, it
 * was drawn as a second roof on top of the first.
 */
export function parseBkgTile(
  data: Uint8Array,
  tile: { z: number; x: number; y: number },
): BkgTile {
  const layers = decodeMvtLayers(data, LAYERS);
  return {
    buildings: buildingsOf(
      layers.find((l) => l.name === BUILDING_LAYER),
      tile,
    ),
    addresses: addressesOf(
      layers.find((l) => l.name === ADDRESS_LAYER),
      tile,
    ),
  };
}

/** The house numbers of one tile; a point in the buffer is the neighbour's. */
function addressesOf(
  layer: MvtLayer | undefined,
  tile: { z: number; x: number; y: number },
): AddressPoint[] {
  const addresses: AddressPoint[] = [];
  for (const { properties, point } of layer?.points ?? []) {
    const { strasse, hausnummer } = properties;
    if (typeof strasse !== "string" || hausnummer == null) continue;
    const number = String(hausnummer).trim();
    if (!strasse.trim() || !/^\d/.test(number)) continue;
    const [x, y] = point;
    const { extent } = layer!;
    if (x < 0 || y < 0 || x >= extent || y >= extent) continue;
    addresses.push({
      point: tilePointToLonLat(point, tile, extent),
      street: strasse.trim().slice(0, 100),
      number: number.slice(0, 20),
    });
  }
  return addresses;
}

function buildingsOf(
  layer: MvtLayer | undefined,
  tile: { z: number; x: number; y: number },
): BkgBuilding[] {
  if (!layer) return [];
  const { extent } = layer;
  const toLonLat = (ring: [number, number][]): LonLat[] =>
    ring.map((p) => tilePointToLonLat(p, tile, extent));
  const buildings: BkgBuilding[] = [];
  for (const feature of layer.features) {
    const attributes = classify(feature);
    for (const polygon of feature.polygons) {
      if (polygon.ring.length < 4) continue;
      if (outsideTile(polygon.ring, extent)) continue;
      const partial = polygon.ring.some(
        ([x, y]) => x < 0 || y < 0 || x > extent || y > extent,
      );
      buildings.push({
        ring: toLonLat(polygon.ring),
        ...(polygon.holes.length > 0
          ? { holes: polygon.holes.map(toLonLat) }
          : {}),
        ...attributes,
        ...(partial ? { partial: true as const } : {}),
      });
    }
  }
  return buildings;
}

/** The ring's bounding box does not reach into the tile itself. */
function outsideTile(ring: [number, number][], extent: number): boolean {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return maxX <= 0 || maxY <= 0 || minX >= extent || minY >= extent;
}

/**
 * Two pieces of one building share at least this much area, and at least
 * this share of what either shows where both tiles look. Neighbours with a
 * common wall share none; the tiles' rounding leaves them a little.
 *
 * Measured on the tiles of twelve sites (15,956 footprints, 243 pairs of
 * pieces of the same function from different tiles whose boxes overlap):
 * 65 pairs shared under 1 m² (0.95 at most), 175 were halves of one building
 * (7.4 m² at least, 71 % or more of what both tiles show), and 3 neighbours
 * shared 1.1–3.3 m², which was 3–6 % of it.
 */
const MIN_SHARED_SQM = 1;
const MIN_SHARED_SHARE = 0.5;

/**
 * Two pieces from different tiles show one building: where both tiles look
 * (the overlap of the pieces' bounding boxes lies inside both buffers) they
 * have the same shape. A corner of one inside the other was the test before
 * and also joined neighbours that only share a wall, so a row of garages on
 * a tile edge became one roof.
 */
function sameBuilding(a: PreparedFootprint, b: PreparedFootprint): boolean {
  const shared = sharedSqm(a, b);
  if (shared < MIN_SHARED_SQM) return false;
  const window = boundsShape([
    Math.max(a.bounds[0], b.bounds[0]),
    Math.max(a.bounds[1], b.bounds[1]),
    Math.min(a.bounds[2], b.bounds[2]),
    Math.min(a.bounds[3], b.bounds[3]),
  ]);
  // Boxes that only touch leave no window; the shared area decided then.
  if (!window) return true;
  const seen = Math.max(
    shapeSqm(sharedShape(a.shape, window)),
    shapeSqm(sharedShape(b.shape, window)),
  );
  return shared >= MIN_SHARED_SHARE * seen;
}

/**
 * Joins buildings that were cut at a tile edge. The halves of one building
 * overlap in the tiles' buffers; halves of the same function from different
 * tiles that show the same shape there are united, courtyards included. A
 * building that only comes close to the edge is whole in its own tile and
 * joins nothing.
 */
export function joinTileBuildings(tiles: BkgBuilding[][]): BkgBuilding[] {
  const whole: BkgBuilding[] = [];
  const pieces: {
    building: BkgBuilding;
    shape: PreparedFootprint;
    tile: number;
    group: number;
  }[] = [];
  tiles.forEach((buildings, tile) => {
    for (const building of buildings) {
      const shape =
        building.partial && tiles.length > 1
          ? prepareFootprint(building)
          : null;
      if (shape) {
        pieces.push({ building, shape, tile, group: pieces.length });
      } else whole.push(building);
    }
  });
  const root = (i: number): number => {
    while (pieces[i].group !== i) i = pieces[i].group;
    return i;
  };
  for (let i = 0; i < pieces.length; i += 1) {
    for (let j = i + 1; j < pieces.length; j += 1) {
      const a = pieces[i];
      const b = pieces[j];
      if (a.tile === b.tile || a.building.label !== b.building.label) continue;
      if (root(i) === root(j)) continue;
      if (sameBuilding(a.shape, b.shape)) pieces[root(j)].group = root(i);
    }
  }
  const groups = new Map<number, typeof pieces>();
  pieces.forEach((piece, i) => {
    const key = root(i);
    groups.set(key, [...(groups.get(key) ?? []), piece]);
  });
  for (const members of groups.values()) {
    const {
      partial: _cut,
      ring: _ring,
      holes: _holes,
      ...attributes
    } = members[0].building;
    if (members.length === 1) {
      whole.push(members[0].building);
      continue;
    }
    let merged: FootprintShape | null = members[0].shape.shape;
    for (const member of members.slice(1)) {
      merged = merged && unitedShape(merged, member.shape.shape);
    }
    if (!merged) {
      whole.push(...members.map((m) => m.building));
      continue;
    }
    for (const footprint of shapeFootprints(merged)) {
      whole.push({ ...footprint, ...attributes });
    }
  }
  return whole;
}

const inFlight = new Map<string, Promise<BkgTile | null>>();

/** One tile, from the cache or the service; null when it fails. */
function loadTile(z: number, x: number, y: number): Promise<BkgTile | null> {
  // v3: with the house numbers.
  const key = `bkg-tile:v3:${z}/${x}/${y}`;
  const hit = cacheGet<BkgTile>(key);
  if (hit) return Promise.resolve(hit);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const request = (async (): Promise<BkgTile | null> => {
    try {
      const res = await fetchWithResilience(
        `${TILE_URL}/${z}/${x}/${y}.pbf`,
        {},
        { timeoutMs: TILE_TIMEOUT_MS, retries: 1 },
      );
      // No tile here (sea, abroad): an answer, and an empty one. Kept for
      // a day only, in case the service answered 404 by mistake.
      if (res.status === 204 || res.status === 404) {
        const none: BkgTile = { buildings: [], addresses: [] };
        cacheSet(key, none, NO_TILE_TTL_MS);
        return none;
      }
      if (!res.ok) return null;
      let data = new Uint8Array(await res.arrayBuffer());
      if (data.length > MAX_TILE_BYTES) return null;
      if (data[0] === 0x1f && data[1] === 0x8b) {
        data = new Uint8Array(
          gunzipSync(data, { maxOutputLength: MAX_TILE_BYTES }),
        );
      }
      const parsed = parseBkgTile(data, { z, x, y });
      cacheSet(key, parsed, TTL.cadastre);
      return parsed;
    } catch {
      // Unreachable, or not a tile: "could not ask", never cached.
      return null;
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, request);
  return request;
}

const EMPTY: BkgBuildingLookup = {
  buildings: [],
  answered: false,
  complete: false,
};

function outsideCoverage(box: LonLatBox): boolean {
  return (
    box.east < COVERAGE[0] ||
    box.west > COVERAGE[2] ||
    box.north < COVERAGE[1] ||
    box.south > COVERAGE[3]
  );
}

/** The tiles of a box, null where one failed; none for too large a box. */
async function tilesOf(box: LonLatBox): Promise<Array<BkgTile | null>> {
  const from = tileAt(box.north, box.west, BKG_TILE_ZOOM);
  const to = tileAt(box.south, box.east, BKG_TILE_ZOOM);
  const wanted: { x: number; y: number }[] = [];
  for (let x = from.x; x <= to.x; x += 1) {
    for (let y = from.y; y <= to.y; y += 1) wanted.push({ x, y });
  }
  if (wanted.length > MAX_TILES) return [];
  return Promise.all(wanted.map(({ x, y }) => loadTile(BKG_TILE_ZOOM, x, y)));
}

/**
 * The house numbers inside `box`; null when a tile did not answer, so that a
 * gap is never read as "no house here".
 */
export async function fetchBkgAddresses(
  box: LonLatBox,
): Promise<AddressPoint[] | null> {
  if (outsideCoverage(box)) return [];
  const tiles = await tilesOf(box);
  if (tiles.length === 0 || tiles.includes(null)) return null;
  return tiles
    .flatMap((tile) => tile!.addresses)
    .filter(
      ({ point: [lon, lat] }) =>
        lon >= box.west &&
        lon <= box.east &&
        lat >= box.south &&
        lat <= box.north,
    );
}

/**
 * The official footprints that touch `box`. Never throws: a failing service
 * yields `answered: false`, and the roof mask goes on with its other
 * sources. Tiles are cached for 30 days, so neighbouring sites share them.
 */
export async function fetchBkgBuildings(
  box: LonLatBox,
): Promise<BkgBuildingLookup> {
  if (outsideCoverage(box)) {
    // Outside Germany: nothing to ask, and nothing missing.
    return { buildings: [], answered: true, complete: true };
  }
  const tiles = await tilesOf(box);
  const loaded = tiles.filter((t): t is BkgTile => t != null);
  if (loaded.length === 0) return EMPTY;
  const area: FootprintBounds = [box.west, box.south, box.east, box.north];
  const buildings = joinTileBuildings(
    loaded.map((tile) => tile.buildings),
  ).filter((b) => boundsOverlap(footprintBounds(b.ring), area));
  return {
    buildings,
    answered: true,
    complete: loaded.length === tiles.length,
  };
}

/** Starts loading the tiles of a box; the roof mask joins the requests. */
export function prefetchBkgBuildings(box: LonLatBox): void {
  void fetchBkgBuildings(box);
}
