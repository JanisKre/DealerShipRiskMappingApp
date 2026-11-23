import { gunzipSync } from "node:zlib";
import { cacheGet, cacheSet, TTL } from "./cache.service";
import { fetchWithResilience } from "./http.service";
import type { LonLat } from "./boundary-geometry";
import { contains, ringBounds, unionRings } from "./boundary/cascade-geometry";
import {
  decodeMvtPolygons,
  tileAt,
  tilePointToLonLat,
  type MvtPolygonFeature,
} from "./mvt";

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
 * at tile edges and joined again here.
 *
 * Methodology: docs/official-buildings.md, "Nationwide building tiles".
 */

const TILE_URL =
  "https://sgx.geodatenzentrum.de/gdz_basemapde_vektor/tiles/v2/bm_web_de_3857";
/** Highest zoom of the archive; buildings are complete there. */
export const BKG_TILE_ZOOM = 15;
const BUILDING_LAYER = "Gebaeudeflaeche";
const LAYERS: ReadonlySet<string> = new Set([BUILDING_LAYER]);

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
  const dLat = radiusM / 111_320;
  const dLon = radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));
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
 */
export function parseBkgTile(
  data: Uint8Array,
  tile: { z: number; x: number; y: number },
): BkgBuilding[] {
  const layer = decodeMvtPolygons(data, LAYERS).find(
    (l) => l.name === BUILDING_LAYER,
  );
  if (!layer) return [];
  const { extent } = layer;
  const toLonLat = (ring: [number, number][]): LonLat[] =>
    ring.map((p) => tilePointToLonLat(p, tile, extent));
  const buildings: BkgBuilding[] = [];
  for (const feature of layer.features) {
    const attributes = classify(feature);
    for (const polygon of feature.polygons) {
      if (polygon.ring.length < 4) continue;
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

function boundsOverlap(
  a: [number, number, number, number],
  b: [number, number, number, number],
): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** Two pieces overlap: a corner of either lies inside the other. */
function piecesOverlap(a: LonLat[], b: LonLat[]): boolean {
  if (!boundsOverlap(ringBounds(a), ringBounds(b))) return false;
  return a.some((p) => contains(b, p)) || b.some((p) => contains(a, p));
}

/**
 * Joins buildings that were cut at a tile edge. The halves of one building
 * overlap in the tiles' buffers; overlapping halves of the same function
 * from different tiles are united. Halves with a courtyard are left as they
 * are (two overlapping footprints mask the same roof).
 */
export function joinTileBuildings(tiles: BkgBuilding[][]): BkgBuilding[] {
  const whole: BkgBuilding[] = [];
  const pieces: { building: BkgBuilding; tile: number; group: number }[] = [];
  tiles.forEach((buildings, tile) => {
    for (const building of buildings) {
      if (building.partial && !building.holes && tiles.length > 1) {
        pieces.push({ building, tile, group: pieces.length });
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
      if (piecesOverlap(a.building.ring, b.building.ring))
        pieces[root(j)].group = root(i);
    }
  }
  const groups = new Map<number, BkgBuilding[]>();
  pieces.forEach((piece, i) => {
    const key = root(i);
    groups.set(key, [...(groups.get(key) ?? []), piece.building]);
  });
  for (const members of groups.values()) {
    if (members.length === 1) {
      whole.push(members[0]);
      continue;
    }
    const merged = unionRings(members.map((m) => m.ring));
    const polygons =
      merged == null
        ? []
        : merged.type === "Polygon"
          ? [merged.coordinates]
          : merged.coordinates;
    if (polygons.length === 0) {
      whole.push(...members);
      continue;
    }
    const { label, parkingRoof, functionKnown } = members[0];
    for (const [ring, ...holes] of polygons) {
      whole.push({
        ring: ring as LonLat[],
        ...(holes.length > 0 ? { holes: holes as LonLat[][] } : {}),
        ...(label ? { label } : {}),
        parkingRoof,
        functionKnown,
      });
    }
  }
  return whole;
}

const inFlight = new Map<string, Promise<BkgBuilding[] | null>>();

/** One tile's buildings, from the cache or the service; null when it fails. */
function tileBuildings(
  z: number,
  x: number,
  y: number,
): Promise<BkgBuilding[] | null> {
  const key = `bkg-buildings:v1:${z}/${x}/${y}`;
  const hit = cacheGet<BkgBuilding[]>(key);
  if (hit) return Promise.resolve(hit);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const request = (async (): Promise<BkgBuilding[] | null> => {
    try {
      const res = await fetchWithResilience(
        `${TILE_URL}/${z}/${x}/${y}.pbf`,
        {},
        { timeoutMs: TILE_TIMEOUT_MS, retries: 1 },
      );
      // No tile here (sea, abroad): an answer, and an empty one. Kept for
      // a day only, in case the service answered 404 by mistake.
      if (res.status === 204 || res.status === 404) {
        cacheSet(key, [], NO_TILE_TTL_MS);
        return [];
      }
      if (!res.ok) return null;
      let data = new Uint8Array(await res.arrayBuffer());
      if (data.length > MAX_TILE_BYTES) return null;
      if (data[0] === 0x1f && data[1] === 0x8b) {
        data = new Uint8Array(
          gunzipSync(data, { maxOutputLength: MAX_TILE_BYTES }),
        );
      }
      const buildings = parseBkgTile(data, { z, x, y });
      cacheSet(key, buildings, TTL.cadastre);
      return buildings;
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

/**
 * The official footprints that touch `box`. Never throws: a failing service
 * yields `answered: false`, and the roof mask goes on with its other
 * sources. Tiles are cached for 30 days, so neighbouring sites share them.
 */
export async function fetchBkgBuildings(
  box: LonLatBox,
): Promise<BkgBuildingLookup> {
  if (
    box.east < COVERAGE[0] ||
    box.west > COVERAGE[2] ||
    box.north < COVERAGE[1] ||
    box.south > COVERAGE[3]
  ) {
    // Outside Germany: nothing to ask, and nothing missing.
    return { buildings: [], answered: true, complete: true };
  }
  const from = tileAt(box.north, box.west, BKG_TILE_ZOOM);
  const to = tileAt(box.south, box.east, BKG_TILE_ZOOM);
  const wanted: { x: number; y: number }[] = [];
  for (let x = from.x; x <= to.x; x += 1) {
    for (let y = from.y; y <= to.y; y += 1) wanted.push({ x, y });
  }
  if (wanted.length === 0 || wanted.length > MAX_TILES) return EMPTY;

  const tiles = await Promise.all(
    wanted.map(({ x, y }) => tileBuildings(BKG_TILE_ZOOM, x, y)),
  );
  const loaded = tiles.filter((t): t is BkgBuilding[] => t != null);
  if (loaded.length === 0) return EMPTY;
  const area: [number, number, number, number] = [
    box.west,
    box.south,
    box.east,
    box.north,
  ];
  const buildings = joinTileBuildings(loaded).filter((b) =>
    boundsOverlap(ringBounds(b.ring), area),
  );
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
