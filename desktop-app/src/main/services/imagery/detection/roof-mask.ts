import type { DetectionBox, DetectionResult } from "@shared/types";
import {
  distanceToRingM,
  ringAreaSqm,
  unprojectPoint,
  type LonLat,
} from "../../boundary/boundary-geometry";
import type { OsmEvidence } from "../../boundary/osm-overpass";
import type { OfficialBuilding } from "../../geodata/alkis-buildings.service";
import {
  addsRoof,
  coveredShare,
  dissolveOutlines,
  footprintCover,
  OSM_PART_WIDTH_M,
} from "./roof-outlines";

/**
 * Roof masking for vehicle detections.
 *
 * Cars do not stand on roofs. On aerial imagery, though, the detector reads
 * solar panel rows, roof vents and parked-car-sized roof fixtures as vehicles,
 * and those false positives inflate exposure directly. Detections whose
 * centre lies on a mapped building footprint are therefore dropped.
 * Footprints come from the official cadastre, and from OSM only where no
 * official footprint is at hand (`osmWithoutOfficial`).
 *
 * Kept deliberately conservative:
 * - A detection is only removed when it sits at least `ROOF_INSET_M` inside
 *   the footprint. Footprints and imagery are never perfectly registered, and
 *   cars parked along a wall must survive a metre or two of offset.
 * - Multi-storey and rooftop car parks are not masked; there, vehicles on the
 *   roof are real.
 *   The cadastre names them by function (Parkhaus, Parkdeck, Tiefgarage);
 *   INSPIRE-only states do not, so there an official footprint that overlaps
 *   an OSM car park is not masked either.
 * - Without footprints (Overpass unreachable, building not mapped) nothing is
 *   removed; the mask only ever narrows a count, it never invents one.
 */

/** Minimum distance inside a footprint before a detection counts as on the roof. */
export const ROOF_INSET_M = 2;

/**
 * A roof carrying at least this many detections, at no more than
 * `DECK_MAX_SQM_PER_VEHICLE` of roof per detection, is a parking deck the
 * cadastre does not record as one (a dealer's rotunda deck is often filed as
 * a commercial building). Roof fixtures and solar rows read as a handful of
 * scattered detections; a deck is packed. The November audit found decks
 * with one detection per 19–53 m² that the mask had removed whole.
 */
export const DECK_MIN_VEHICLES = 15;
export const DECK_MAX_SQM_PER_VEHICLE = 60;

/** Building values whose roofs legitimately carry parked vehicles. */
const PARKING_ROOF_BUILDINGS = new Set(["parking"]);
const PARKING_ROOF_TYPES = new Set(["multi-storey", "rooftop"]);

/** Building footprints that cannot carry parked vehicles. */
export function roofRings(evidence: OsmEvidence | null): LonLat[][] {
  if (!evidence) return [];
  return evidence.areas
    .filter((area) => {
      const building = area.tags.building;
      if (!building || building === "no") return false;
      if (PARKING_ROOF_BUILDINGS.has(building)) return false;
      if (area.tags.parking && PARKING_ROOF_TYPES.has(area.tags.parking))
        return false;
      return area.ring.length >= 4;
    })
    .map((area) => area.ring);
}

/**
 * OSM's buildings where no official footprint is at hand, otherwise none.
 *
 * The analysis never waits for OSM: the first run of a site has to do
 * without, and a later one finds the answer in the cache. As long as OSM was
 * added to the official footprints, the same site got another outline and
 * another count the second time (docs/boundary-model.md, "Cascade v20").
 * Every use of OSM buildings (roof mask, boundary, map overlay) goes through
 * here.
 */
export function osmWithoutOfficial(
  evidence: OsmEvidence | null,
  officialCount: number,
): OsmEvidence | null {
  return officialCount > 0 ? null : evidence;
}

function isOsmParkingArea(tags: Record<string, string>): boolean {
  if (tags.building && PARKING_ROOF_BUILDINGS.has(tags.building)) return true;
  return tags.parking != null && PARKING_ROOF_TYPES.has(tags.parking);
}

function centroid(ring: LonLat[]): LonLat {
  let lon = 0;
  let lat = 0;
  const n = ring.length - 1 || 1;
  for (let i = 0; i < n; i++) {
    lon += ring[i][0];
    lat += ring[i][1];
  }
  return [lon / n, lat / n];
}

/**
 * Official (ALKIS) footprints that cannot carry parked vehicles: car parks
 * by cadastral function are left out, and so are footprints of unknown
 * function that overlap an OSM car park (centre of either inside the other).
 */
export function officialRoofRings(
  buildings: OfficialBuilding[],
  evidence: OsmEvidence | null,
): RoofFootprint[] {
  const isRoof = officialRoofTest(evidence);
  return buildings
    .filter(isRoof)
    .map((b) => (b.holes?.length ? { ring: b.ring, holes: b.holes } : b.ring));
}

/** Whether the roof mask covers an official footprint (see above). */
function officialRoofTest(
  evidence: OsmEvidence | null,
): (b: OfficialBuilding) => boolean {
  const osmParking = (evidence?.areas ?? [])
    .filter((area) => area.ring.length >= 4 && isOsmParkingArea(area.tags))
    .map((area) => area.ring);
  return (b) => {
    if (b.parkingRoof) return false;
    if (b.functionKnown) return true;
    const c = centroid(b.ring);
    return !osmParking.some(
      (p) => ringContains(p, c) || ringContains(b.ring, centroid(p)),
    );
  };
}

/** A roof outline, optionally with courtyards that are open ground. */
export type RoofFootprint = LonLat[] | { ring: LonLat[]; holes: LonLat[][] };

interface IndexedRing {
  ring: LonLat[];
  holes: LonLat[][];
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

function index(footprints: RoofFootprint[]): IndexedRing[] {
  return footprints.map((footprint) => {
    const ring = Array.isArray(footprint) ? footprint : footprint.ring;
    const holes = Array.isArray(footprint) ? [] : footprint.holes;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of ring) {
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
    return { ring, holes, minLon, maxLon, minLat, maxLat };
  });
}

function ringContains(ring: LonLat[], point: LonLat): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const crosses = yi > point[1] !== yj > point[1];
    if (crosses && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function covers(r: IndexedRing, point: LonLat): boolean {
  const [lon, lat] = point;
  return (
    lon >= r.minLon &&
    lon <= r.maxLon &&
    lat >= r.minLat &&
    lat <= r.maxLat &&
    ringContains(r.ring, point) &&
    // A vehicle in a courtyard stands on open ground.
    !r.holes.some((hole) => ringContains(hole, point))
  );
}

/** Directions in which the roof around a point near an edge is probed. */
const INSET_PROBES = 16;

/**
 * The footprint `point` lies at least `insetM` inside, if any. The inset is
 * there for vehicles parked along an outer wall. A hall the cadastre splits
 * into adjoining buildings has inner walls too: near one of those the point
 * is on the roof when roof goes on for `insetM` in every direction.
 */
function roofOf(
  point: LonLat,
  rings: IndexedRing[],
  insetM: number,
): IndexedRing | undefined {
  const around = rings.filter((r) => covers(r, point));
  const inside = around.find((r) => distanceToRingM(point, r.ring) >= insetM);
  if (inside || around.length === 0) return inside;
  for (let i = 0; i < INSET_PROBES; i++) {
    const angle = (2 * Math.PI * i) / INSET_PROBES;
    const probe = unprojectPoint(
      [insetM * Math.cos(angle), insetM * Math.sin(angle)],
      point,
    );
    if (!rings.some((r) => covers(r, probe))) return undefined;
  }
  return around[0];
}

/**
 * The roof each point stands on (at least `insetM` inside), and the roofs
 * packed densely enough to be parking decks. One rule for the mask and for
 * the map overlay that explains it.
 */
function roofHits(
  points: readonly (LonLat | null)[],
  rings: IndexedRing[],
  insetM: number,
): { roofByPoint: (IndexedRing | undefined)[]; decks: Set<IndexedRing> } {
  const roofByPoint = points.map((point) =>
    point ? roofOf(point, rings, insetM) : undefined,
  );
  const perRoof = new Map<IndexedRing, number>();
  for (const roof of roofByPoint) {
    if (roof) perRoof.set(roof, (perRoof.get(roof) ?? 0) + 1);
  }
  const decks = new Set(
    [...perRoof]
      .filter(([roof, count]) => isParkingDeck(count, ringAreaSqm(roof.ring)))
      .map(([roof]) => roof),
  );
  return { roofByPoint, decks };
}

/**
 * The roof each point stands on, by the rule of `excludeRoofDetections`
 * (the first footprint it lies `insetM` inside), as an index into `areas`
 * (m² of each roof hit; -1: open ground). Lets the image series apply the
 * mask, parking-deck rule included, to any subset of the points later
 * without the footprints.
 */
export function roofAssignments(
  points: readonly (LonLat | null)[],
  roofs: RoofFootprint[],
  insetM = ROOF_INSET_M,
): { roofByPoint: number[]; areas: number[] } {
  if (roofs.length === 0) {
    return { roofByPoint: points.map(() => -1), areas: [] };
  }
  const indexed = index(roofs);
  const slot = new Map<IndexedRing, number>();
  const areas: number[] = [];
  const roofByPoint = points.map((point) => {
    const roof = point ? roofOf(point, indexed, insetM) : undefined;
    if (!roof) return -1;
    let at = slot.get(roof);
    if (at == null) {
      at = areas.length;
      slot.set(roof, at);
      areas.push(ringAreaSqm(roof.ring));
    }
    return at;
  });
  return { roofByPoint, areas };
}

/** Whether `count` detections on a roof of `areaSqm` make it a parking deck. */
export function isParkingDeck(count: number, areaSqm: number): boolean {
  return (
    count >= DECK_MIN_VEHICLES && areaSqm / count <= DECK_MAX_SQM_PER_VEHICLE
  );
}

/**
 * What a building is to the roof mask, for the map overlay:
 * - `roof`: detections on it are removed,
 * - `parking`: a car park by cadastral function or OSM tag, never masked,
 * - `deck`: a roof the mask would cover, kept because the detections on it
 *   are packed like a parking deck.
 */
export type RoofOverlayRole = "roof" | "parking" | "deck";

export interface RoofOverlayBuilding {
  ring: LonLat[];
  holes?: LonLat[][];
  /** OSM, the nationwide building tiles (BKG), or the state's own service. */
  source: "osm" | "bkg" | "state";
  role: RoofOverlayRole;
  /** Building function as the cadastre names it, where known. */
  label?: string;
}

export interface RoofOverlayResult {
  buildings: RoofOverlayBuilding[];
  /**
   * Stored detections that lie on a masking roof (not a deck). The mask of
   * their count did not have that footprint; a new count would remove them.
   */
  vehiclesOnRoofs: number;
}

/**
 * A state footprint lying this much on a car park of the tiles is that car
 * park, whatever its own outline adds: the tiles name the function in every
 * state, the INSPIRE services in none.
 */
const CAR_PARK_SHARE = 0.5;

/**
 * One list of official footprints from the nationwide building tiles and
 * the state's own service. The tiles come first: they cover every state and
 * carry the building function. A state footprint is added when it shows
 * roof the tiles do not (`addsRoof`), which keeps what only the state
 * service has: canopies and other structures, buildings newer than the tile
 * archive, and the extension of a building the tiles show smaller.
 *
 * Compared by area, not by the buildings' centres: the centre of an L-shaped
 * building lies outside it, so its state footprint was added on top of the
 * tiles' one, and a building in another one's courtyard was dropped.
 */
export function mergeOfficialBuildings(
  tiles: OfficialBuilding[],
  state: OfficialBuilding[],
): OfficialBuilding[] {
  if (tiles.length === 0) return state;
  const cover = footprintCover(tiles);
  const carParks = footprintCover(tiles.filter((t) => t.parkingRoof));
  const extra = state.filter(
    (s) =>
      addsRoof(s, cover) &&
      (carParks.length === 0 || coveredShare(s, carParks) < CAR_PARK_SHARE),
  );
  return [...tiles, ...extra];
}

/** Most courtyards one drawn outline carries (the overlay's IPC limit). */
const MAX_OUTLINE_HOLES = 100;

/**
 * The footprints the roof mask uses at a site, each with its role, for the
 * map. Built from the same rules as `applyRoofMask`: OSM and official roofs
 * in the same order, the same inset and the same deck rule over `vehicles`
 * (the stored, already masked detections, so a removed roof holds none and
 * a kept deck holds all of its own).
 *
 * Every roof is drawn once (`dissolveOutlines`): official outlines first,
 * then what OSM adds. Where two sources show one building with different
 * outlines, the drawing is their union, since the mask uses both; it is a
 * deck when any of its outlines was read as one. A car park lying under a
 * masking outline is not drawn as a car park: the mask removes the
 * detections there all the same.
 */
export function roofOverlay(
  evidence: OsmEvidence | null,
  official: OfficialBuilding[],
  vehicles: readonly LonLat[],
  insetM = ROOF_INSET_M,
): RoofOverlayResult {
  const isRoof = officialRoofTest(evidence);
  const osm = roofRings(evidence);
  const cadastre = official.filter(isRoof);
  // The same list, in the same order, as `applyRoofMask` hands to the mask.
  const indexed = index([...osm, ...officialRoofRings(cadastre, null)]);
  const { roofByPoint, decks } = roofHits(vehicles, indexed, insetM);
  const vehiclesOnRoofs = roofByPoint.filter(
    (roof) => roof != null && !decks.has(roof),
  ).length;

  type Drawn = Pick<RoofOverlayBuilding, "source" | "label"> & {
    deck: boolean;
  };
  const describe = (b: OfficialBuilding): Drawn => ({
    source: b.origin === "bkg" ? "bkg" : "state",
    ...(b.label ? { label: b.label } : {}),
    deck: false,
  });
  const outlines = dissolveOutlines<Drawn>([
    ...cadastre.map((b, i) => ({
      ring: b.ring,
      ...(b.holes?.length ? { holes: b.holes } : {}),
      data: { ...describe(b), deck: decks.has(indexed[osm.length + i]) },
    })),
    ...osm.map((ring, i) => ({
      ring,
      widthM: OSM_PART_WIDTH_M,
      data: { source: "osm" as const, deck: decks.has(indexed[i]) },
    })),
  ]);
  const roofs = outlines.map(
    ({ ring, holes, data, absorbed }): RoofOverlayBuilding => ({
      ring,
      ...(holes?.length ? { holes: holes.slice(0, MAX_OUTLINE_HOLES) } : {}),
      source: data.source,
      role: data.deck || absorbed.some((a) => a.deck) ? "deck" : "roof",
      ...(data.label ? { label: data.label } : {}),
    }),
  );

  const masking = footprintCover(roofs);
  const shown = (ring: LonLat[], cover = masking): boolean =>
    coveredShare({ ring }, cover) >= CAR_PARK_SHARE;
  const officialParking = official.filter(
    (b) => b.ring.length >= 4 && !isRoof(b) && !shown(b.ring),
  );
  const officialCarParks = footprintCover(officialParking);
  const osmParking = (evidence?.areas ?? [])
    .filter(
      (area) =>
        area.ring.length >= 4 &&
        area.tags.building != null &&
        area.tags.building !== "no" &&
        isOsmParkingArea(area.tags),
    )
    .map((area) => area.ring)
    .filter((ring) => !shown(ring) && !shown(ring, officialCarParks));
  return {
    buildings: [
      ...roofs,
      ...officialParking.map((b): RoofOverlayBuilding => ({
        ring: b.ring,
        ...(b.holes?.length ? { holes: b.holes } : {}),
        source: describe(b).source,
        role: "parking",
        ...(b.label ? { label: b.label } : {}),
      })),
      ...osmParking.map((ring): RoofOverlayBuilding => ({
        ring,
        source: "osm",
        role: "parking",
      })),
    ],
    vehiclesOnRoofs,
  };
}

/**
 * Drops detections on building roofs and recounts. Returns the input
 * unchanged when there is nothing to mask, so provenance is never rewritten
 * for no reason.
 */
export function excludeRoofDetections(
  detection: DetectionResult,
  roofs: RoofFootprint[],
  insetM = ROOF_INSET_M,
  /** Where the footprints came from, for the provenance line. */
  source = "OSM buildings",
): DetectionResult {
  if (!detection.boxes || roofs.length === 0) return detection;
  const indexed = index(roofs);
  const { roofByPoint: roofByBox, decks } = roofHits(
    detection.boxes.map((box) =>
      box.lon != null && box.lat != null ? [box.lon, box.lat] : null,
    ),
    indexed,
    insetM,
  );
  const kept: DetectionBox[] = [];
  let removed = 0;
  let onDecks = 0;
  detection.boxes.forEach((box, i) => {
    const roof = roofByBox[i];
    if (roof && !decks.has(roof)) {
      removed += 1;
      return;
    }
    if (roof) onDecks += 1;
    kept.push(box);
  });
  if (removed === 0) return detection;

  // Manual adjustments describe the reviewed scene and are left alone; only
  // the machine count is corrected.
  const confidence =
    kept.length > 0
      ? kept.reduce((sum, box) => sum + box.score, 0) / kept.length
      : 0;
  return {
    ...detection,
    vehicleCount: kept.length,
    confidence,
    classCounts: { car: kept.length, van: 0, truck: 0, bus: 0 },
    boxes: kept,
    evidence: detection.evidence
      ? {
          ...detection.evidence,
          confidence,
          method: `${detection.evidence.method}, roof mask (${source})`,
          limitations: [
            ...detection.evidence.limitations,
            `${removed} detection(s) on mapped building roofs removed`,
            ...(onDecks > 0
              ? [
                  `${onDecks} detection(s) kept on ${decks.size} densely packed roof(s), read as parking decks`,
                ]
              : []),
          ],
        }
      : undefined,
  };
}
