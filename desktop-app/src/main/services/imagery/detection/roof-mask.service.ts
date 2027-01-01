import { METRES_PER_DEGREE } from "@shared/geo";
import type { DetectionResult } from "@shared/types";
import {
  BUILDING_OVERLAY_SOURCES,
  MAX_BUILDING_OVERLAY_BUILDINGS,
  type BuildingOverlay,
  type BuildingOverlayBuilding,
  type BuildingOverlayRequest,
  type BuildingOverlaySource,
  type BuildingOverlaySourceStatus,
} from "@shared/building-overlay";
import {
  BAVARIA_LOD2_STATE,
  BUILDING_SEARCH_RADIUS_M,
  fetchOfficialBuildings,
  officialBuildingAttribution,
  type OfficialBuilding,
  type OfficialBuildingLookup,
} from "../../geodata/alkis-buildings.service";
import {
  bkgAttribution,
  boxAround,
  fetchBkgBuildings,
  prefetchBkgBuildings,
  type BkgBuildingLookup,
} from "../../geodata/bkg-buildings.service";
import { statesForPoint } from "../../geodata/alkis-endpoints";
import { isInBavariaBox } from "../../geodata/bavaria-lod2.service";
import type { LonLat } from "../../boundary/boundary-geometry";
import {
  fetchObjectHeights,
  heightAttribution,
  HEIGHT_RADIUS_M,
  type ObjectHeightLookup,
} from "../../geodata/object-heights.service";
import {
  osmEvidenceBy,
  type OsmEvidenceLookup,
} from "../../boundary/osm-evidence.service";
import type { OsmEvidence } from "../../boundary/osm-overpass";
import {
  excludeRoofDetections,
  mergeOfficialBuildings,
  officialRoofRings,
  osmWithoutOfficial,
  roofOverlay,
  roofRings,
  ROOF_INSET_M,
  type RoofFootprint,
} from "./roof-mask";
import { roofExtensions } from "./roof-extension";

const NO_BUILDINGS: OfficialBuildingLookup = {
  buildings: [],
  state: null,
  truncated: false,
};

/**
 * How long the analysis waits for official footprints once detection is done.
 * The request starts with the analysis, so it is usually in; a fixed past
 * deadline used to drop it whenever the state service was a little slower
 * than imagery and detection, and the result then depended on timing.
 */
export const OFFICIAL_BUILDINGS_WAIT_MS = 5_000;

/**
 * The building tiles are asked for this much beyond the detection image, so
 * a roof at its very edge is in. A building touching the box comes whole.
 */
const TILE_BOX_MARGIN_M = 10;

/** `request`'s answer, or undefined if it has not settled by `deadline`. */
async function byDeadline<T>(
  request: Promise<T>,
  deadline: number,
): Promise<T | undefined> {
  // `setTimeout(…, Infinity)` fires at once, so an open deadline needs no timer.
  if (!Number.isFinite(deadline)) return request;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(
      () => resolve(undefined),
      Math.max(0, deadline - Date.now()),
    );
  });
  try {
    // A cached answer settles in a microtask and wins even a past deadline.
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The official footprints, or none if they have not arrived by `deadline`. */
export async function officialBuildingsBy(
  lat: number,
  lon: number,
  deadline: number,
): Promise<OfficialBuildingLookup> {
  return (
    (await byDeadline(
      fetchOfficialBuildings(lat, lon).catch(() => NO_BUILDINGS),
      deadline,
    )) ?? NO_BUILDINGS
  );
}

/**
 * True where only Bayern's LoD2 download could add to the building tiles. Both
 * show the outlines of the same cadastre, and a LoD2 file of up to 160 MB
 * rarely arrives in time (3 of 41 analyses in the check of December 2026).
 * Asked only when the tiles have a gap: the analysis no longer waits for it,
 * and does not count differently the next time, when it is in (v19).
 */
function onlyLod2(lat: number, lon: number): boolean {
  return isInBavariaBox(lat, lon) && statesForPoint(lat, lon).length === 0;
}

/** What `siteBuildingsBy` found, and which source it came from. */
export interface SiteBuildings {
  rings: LonLat[][];
  /** Null when no source answered by the deadline. */
  source: "state" | "tiles" | null;
}

/**
 * Tiles name an underground garage like any building; it stands on nobody's
 * plot, so it says nothing about which parcels belong together.
 */
const UNDERGROUND_LABEL = /tiefgarage/i;

/**
 * The footprints the boundary reads parcels with: the state's own service
 * and, where it publishes none or is late, the nationwide building tiles.
 * Without footprints the outline runs through halls and the model does not
 * see a building across a parcel line (19 of 160 sites in the check of
 * December 2026, nearly all in Hamburg and Bayern).
 *
 * In Bayern the tiles replace the state's LoD2 model even when that is in:
 * its download takes seconds to minutes, so the same site would get another
 * outline on the next analysis, depending on which source was faster
 * (docs/boundary-model.md, "Cascade v18").
 */
export async function siteBuildingsBy(
  lat: number,
  lon: number,
  deadline: number,
): Promise<SiteBuildings> {
  const tilesRequest = byDeadline(
    fetchBkgBuildings(boxAround(lat, lon, BUILDING_SEARCH_RADIUS_M)).catch(
      () => undefined,
    ),
    deadline,
  );
  const [official, tiles] = await Promise.all([
    onlyLod2(lat, lon) && (await tilesRequest)?.complete
      ? NO_BUILDINGS
      : officialBuildingsBy(lat, lon, deadline),
    tilesRequest,
  ]);
  const fromState: SiteBuildings = {
    rings: official.buildings.map((building) => building.ring),
    source: "state",
  };
  const hasState = fromState.rings.length > 0;
  if (hasState && official.state !== BAVARIA_LOD2_STATE) return fromState;
  const rings = (tiles?.buildings ?? [])
    .filter((building) => !UNDERGROUND_LABEL.test(building.label ?? ""))
    .map((building) => building.ring);
  if (rings.length > 0) return { rings, source: "tiles" };
  if (hasState) return fromState;
  // An answer without a building is one: nothing stands there.
  if (tiles?.answered) return { rings: [], source: "tiles" };
  return { rings: [], source: official.state ? "state" : null };
}

/** What each footprint source answered; undefined: not in by its deadline. */
interface RoofSourceAnswers {
  evidence: OsmEvidence | null;
  osmStatus: OsmEvidenceLookup["status"];
  tiles: BkgBuildingLookup | undefined;
  state: OfficialBuildingLookup | undefined;
}

/**
 * Asks the three footprint sources in parallel: OSM (the evidence request
 * the boundary step also uses), the nationwide building tiles, and the
 * state's own building service. Each is skipped if it has not answered by
 * its deadline (epoch ms); its request carries on and fills the cache.
 */
async function roofSourcesBy(
  lat: number,
  lon: number,
  osmDeadline: number,
  buildingsDeadline: number,
  radiusM: number,
): Promise<RoofSourceAnswers> {
  const tilesRequest = byDeadline(
    fetchBkgBuildings(boxAround(lat, lon, radiusM + TILE_BOX_MARGIN_M)),
    buildingsDeadline,
  );
  const stateRequest = async (): Promise<
    OfficialBuildingLookup | undefined
  > => {
    if (onlyLod2(lat, lon) && (await tilesRequest)?.complete) {
      return NO_BUILDINGS;
    }
    return byDeadline(
      fetchOfficialBuildings(lat, lon).catch(() => NO_BUILDINGS),
      buildingsDeadline,
    );
  };
  const [osm, tiles, state] = await Promise.all([
    osmEvidenceBy(lat, lon, osmDeadline),
    tilesRequest,
    stateRequest(),
  ]);
  return { evidence: osm.evidence, osmStatus: osm.status, tiles, state };
}

/**
 * The official footprints of both sources as one lookup: the tiles first,
 * then what only the state service has (`mergeOfficialBuildings`). A capped
 * state answer only matters while the tiles are incomplete.
 */
function officialFootprints({
  tiles,
  state,
}: Pick<RoofSourceAnswers, "tiles" | "state">): OfficialBuildingLookup {
  const fromTiles: OfficialBuilding[] = (tiles?.buildings ?? []).map((b) => ({
    ring: b.ring,
    ...(b.holes ? { holes: b.holes } : {}),
    parkingRoof: b.parkingRoof,
    functionKnown: b.functionKnown,
    origin: "bkg",
    ...(b.label ? { label: b.label } : {}),
  }));
  return {
    buildings: mergeOfficialBuildings(fromTiles, state?.buildings ?? []),
    state: state?.state ?? null,
    truncated: (state?.truncated ?? false) && !tiles?.complete,
  };
}

/** Start the footprint requests of a site; the roof mask joins them later. */
export function prefetchRoofFootprints(
  lat: number,
  lon: number,
  radiusM: number = BUILDING_SEARCH_RADIUS_M,
): void {
  if (!onlyLod2(lat, lon)) void fetchOfficialBuildings(lat, lon);
  prefetchBkgBuildings(boxAround(lat, lon, radiusM + TILE_BOX_MARGIN_M));
}

function sourceStatus(
  answer: unknown,
  answered: boolean,
): BuildingOverlaySourceStatus {
  return answer == null ? "pending" : answered ? "answered" : "missing";
}

/**
 * The sources' answers for the map overlay. Unlike the mask, which takes
 * what is in by a deadline, the overlay is asked repeatedly: this answers
 * as soon as a source the caller does not have yet (`have`) has answered,
 * or after `waitMs`, with everything that is in at that moment. So the
 * first answer comes with the fastest source, and each later one adds a
 * source without waiting for the slowest.
 */
async function overlaySources(
  lat: number,
  lon: number,
  radiusM: number,
  have: readonly BuildingOverlaySource[],
  waitMs: number,
): Promise<RoofSourceAnswers & { heights: ObjectHeightLookup | undefined }> {
  const requests = {
    tiles: fetchBkgBuildings(boxAround(lat, lon, radiusM)),
    state: fetchOfficialBuildings(lat, lon).catch(() => NO_BUILDINGS),
    osm: osmEvidenceBy(lat, lon),
    heights: fetchObjectHeights(lat, lon),
  };
  const awaited = BUILDING_OVERLAY_SOURCES.filter((k) => !have.includes(k));
  if (awaited.length > 0) {
    await byDeadline(
      Promise.race(awaited.map((k) => requests[k].catch(() => undefined))),
      Date.now() + waitMs,
    );
  }
  // Whatever has answered by now; a settled request wins a past deadline.
  const now = Date.now();
  const [tiles, state, osm, heights] = await Promise.all([
    byDeadline(requests.tiles, now),
    byDeadline(requests.state, now),
    byDeadline(requests.osm, now),
    byDeadline(requests.heights, now),
  ]);
  return {
    evidence: osm?.evidence ?? null,
    osmStatus: osm?.status ?? "pending",
    tiles,
    state,
    heights,
  };
}

/**
 * The footprints the roof mask uses at a site, with their role, for the map
 * overlay (`overlaySources` for when it answers). Sources that have not
 * answered yet are reported as pending and left out; asking again joins
 * their running requests. Parking decks are judged on the stored detections
 * `vehicles` exactly as the mask does. Never throws: unreachable services
 * yield fewer buildings, which the answer says per source.
 */
export async function buildingOverlayAt({
  lat,
  lon,
  vehicles,
  have,
  waitMs,
  radiusM,
}: BuildingOverlayRequest): Promise<BuildingOverlay> {
  const answers = await overlaySources(lat, lon, radiusM, have, waitMs);
  const official = officialFootprints(answers);
  const hasOfficial = official.buildings.length > 0;
  const { buildings: all, vehiclesOnRoofs } = roofOverlay(
    osmWithoutOfficial(answers.evidence, official.buildings.length),
    official.buildings,
    vehicles,
  );
  const canopies = canopiesOf(all, answers.heights, lat, lon);
  const buildings = [...all, ...canopies].slice(
    0,
    MAX_BUILDING_OVERLAY_BUILDINGS,
  );
  const heightSource = answers.heights?.source;
  return {
    buildings,
    sources: {
      tiles: sourceStatus(answers.tiles, answers.tiles?.answered ?? false),
      state: sourceStatus(answers.state, answers.state?.state != null),
      // The mask does without OSM beside official footprints: whatever it
      // answers, nothing is missing.
      osm: hasOfficial
        ? "answered"
        : answers.osmStatus === "unreachable"
          ? "missing"
          : answers.osmStatus,
      heights: answers.heights?.status ?? "pending",
    },
    stateName: official.state,
    attributions: [
      ...(buildings.some((b) => b.source === "bkg") ? [bkgAttribution()] : []),
      ...(official.state && buildings.some((b) => b.source === "state")
        ? [officialBuildingAttribution(official.state)]
        : []),
      ...(heightSource && buildings.some((b) => b.source === "heights")
        ? [heightAttribution(heightSource)]
        : []),
    ],
    vehiclesOnRoofs,
    truncated:
      official.truncated || buildings.length < all.length + canopies.length,
    radiusM,
  };
}

/**
 * Canopies and roof overhangs beside the drawn roofs, from the state's
 * height models where it publishes them (roof-extension.ts). Drawn only:
 * the mask keeps to the footprints, so detections there still count.
 */
function canopiesOf(
  drawn: readonly BuildingOverlayBuilding[],
  heights: ObjectHeightLookup | undefined,
  lat: number,
  lon: number,
): BuildingOverlayBuilding[] {
  if (!heights?.grid) return [];
  // The grid reaches further in whole blocks; only the site's surroundings.
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const near = (b: BuildingOverlayBuilding): boolean =>
    b.ring.some(
      ([pLon, pLat]) =>
        Math.hypot(
          (pLon - lon) * METRES_PER_DEGREE * cosLat,
          (pLat - lat) * METRES_PER_DEGREE,
        ) <= HEIGHT_RADIUS_M,
    );
  const roofs = drawn.filter(
    (b) => (b.role === "roof" || b.role === "deck") && near(b),
  );
  const others = drawn.filter((b) => b.role === "parking");
  const extensions = roofExtensions(heights.grid, roofs, others);
  return [...extensions.values()].flat().map((canopy) => ({
    ring: canopy.ring,
    ...(canopy.holes?.length ? { holes: canopy.holes.slice(0, 100) } : {}),
    source: "heights",
    role: "canopy",
  }));
}

/** The building footprints a roof mask uses at one site. */
export interface RoofFootprintSources {
  evidence: OsmEvidence | null;
  official: OfficialBuildingLookup;
}

/**
 * The site's footprints for the roof mask: the nationwide building tiles,
 * the state's own ALKIS footprints where it publishes them, and OSM
 * buildings where neither has any, each skipped if it has not answered by its deadline (epoch
 * ms). `radiusM` is the half side of the detection image. Fetched once,
 * they mask several images alike.
 */
export async function roofFootprintsAt(
  lat: number,
  lon: number,
  osmDeadline: number = Infinity,
  buildingsDeadline: number = osmDeadline,
  radiusM: number = BUILDING_SEARCH_RADIUS_M,
): Promise<RoofFootprintSources> {
  const answers = await roofSourcesBy(
    lat,
    lon,
    osmDeadline,
    buildingsDeadline,
    radiusM,
  );
  return { evidence: answers.evidence, official: officialFootprints(answers) };
}

/**
 * Applies the roof mask with the site's footprints (`roofFootprintsAt`). The
 * sources are asked in parallel and each is skipped if it has not answered
 * by its deadline (epoch ms): `osmDeadline` for OSM, `buildingsDeadline` for
 * the official footprints. Without any footprints the detection passes
 * through unchanged.
 */
export async function maskRoofDetections(
  detection: DetectionResult,
  lat: number,
  lon: number,
  osmDeadline: number = Infinity,
  buildingsDeadline: number = osmDeadline,
): Promise<DetectionResult> {
  return applyRoofMask(
    detection,
    await roofFootprintsAt(lat, lon, osmDeadline, buildingsDeadline),
  );
}

/**
 * The roofs the mask removes detections from, in the order it tests them,
 * and the line naming their sources (null: no footprints at hand).
 */
export function roofMaskFootprints({
  evidence,
  official,
}: RoofFootprintSources): {
  roofs: RoofFootprint[];
  sources: string | null;
} {
  const osm = roofRings(
    osmWithoutOfficial(evidence, official.buildings.length),
  );
  const cadastre = officialRoofRings(official.buildings, null);
  const fromTiles = official.buildings.some((b) => b.origin === "bkg");
  const fromState = official.buildings.some((b) => b.origin !== "bkg");
  const sources = [
    ...(osm.length > 0 ? ["OSM buildings"] : []),
    ...(cadastre.length > 0 && fromTiles ? ["BKG buildings"] : []),
    ...(cadastre.length > 0 && fromState
      ? [`ALKIS buildings ${official.state}`]
      : []),
  ];
  return {
    roofs: [...osm, ...cadastre],
    sources: sources.length > 0 ? sources.join(" + ") : null,
  };
}

/**
 * The roof mask with footprints already at hand. A detection carries
 * `roofMask` whenever there were footprints, so a count without a mask
 * (footprint services down) can be told from one where nothing was removed.
 */
export function applyRoofMask(
  detection: DetectionResult,
  footprints: RoofFootprintSources,
): DetectionResult {
  const { official } = footprints;
  const { roofs, sources } = roofMaskFootprints(footprints);
  const sourceLabel = sources ?? "OSM buildings";
  const excluded = excludeRoofDetections(
    detection,
    roofs,
    ROOF_INSET_M,
    sourceLabel,
  );
  const masked: DetectionResult =
    sources != null
      ? {
          ...excluded,
          roofMask: {
            sources: sourceLabel,
            removed: Math.max(
              0,
              (detection.boxes?.length ?? 0) - (excluded.boxes?.length ?? 0),
            ),
          },
        }
      : excluded;
  // A capped footprint answer leaves roofs unmasked at the edge of the lot.
  if (official.truncated && masked.evidence) {
    return {
      ...masked,
      evidence: {
        ...masked.evidence,
        limitations: [
          ...masked.evidence.limitations,
          "Official building footprints incomplete (service capped the answer); some roofs may be unmasked",
        ],
      },
    };
  }
  return masked;
}
