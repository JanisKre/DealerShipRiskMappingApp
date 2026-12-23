import { STATE_CADASTRE_SERVICES } from "@shared/cadastre-sources";
import type { GermanState } from "@shared/imagery-sources";
import type { BoundaryGeometry, BoundaryResult } from "@shared/types";
import { geometryAreaSqm, outerRings } from "@shared/boundary-geometry-utils";
import { distanceToRingM, type LonLat } from "./boundary-geometry";
import type { ParcelFeature } from "../geodata/alkis.service";
import { addressBaseKeys, addressKeys, sharesAddress } from "./parcel-address";
import {
  CASCADE_LIMITS,
  CASCADE_CONFIDENCE,
  type CascadeInput,
  type StageOutcome,
} from "./cascade-config";
import {
  now,
  parcelContains,
  parcelInteriorPoint,
  unionRings,
  withoutHoles,
} from "./cascade-geometry";
import { anchorParcelOf, completeBuildings } from "./cascade-anchors";
import {
  isFieldStrip,
  isForeignUse,
  isRoadParcel,
  streetByUse,
} from "./cascade-parcels";
import {
  buildSiteGraph,
  parcelEvidence,
  frontier,
  siteIdentity,
  unbuiltSqm,
  vehiclesOnParcels,
  type SiteGraph,
  type SiteIdentity,
} from "./site-graph";
import {
  growSite,
  mainReasons,
  merelyTouches,
  SITE_FEATURE_LIMITS,
  SITE_MODEL,
  type SiteDecision,
  type SiteGrowth,
} from "./site-model";

/**
 * Stage 1 of the cascade since v16: the site as a set of whole cadastral
 * parcels, chosen by the site model (`site-model.ts`).
 *
 * The parcel the dealership stands on is the seed. Every parcel bordering
 * the site is judged on its evidence — shared border and what lies on it,
 * a building across the line, the vehicles on it and how they continue the
 * site's rows, house numbers, land use — and joins when the model gives it
 * `SITE_MODEL.joinAt` or more. There is no reach limit: the site ends where
 * the evidence ends, not at a distance from the geocoded point.
 */

// --- Archive images (v17) -------------------------------------------------

/**
 * Rules for the site's archived images (docs/boundary-model.md, "Archive
 * images"). Set on 49 frozen sites and checked unchanged on 38 blind ones.
 */
export const ARCHIVE_LIMITS = {
  /** Fewest dated images for the rules to apply. */
  minScenes: 2,
  /** A parcel is in use on an image with this many vehicles … */
  usedMinVehicles: 3,
  /** … and at least this many per 1,000 m² of it. */
  usedPerThousandSqm: 4,
  /** A joined parcel in use on fewer than this share of images leaves. */
  dropBelowShare: 0.1,
  /** A parcel left out joins when in use on this share of images … */
  joinFromShare: 0.67,
  /** … on at least this share of the images that show the seed in use … */
  joinCoUsedShare: 0.5,
  /** … and the model gave it at least this probability. */
  joinMinProbability: 0.1,
} as const;

/** Per image, whether parcel `index` was in use on it. */
function archiveUse(
  input: CascadeInput,
  index: number,
  scenes: readonly LonLat[][],
): boolean[] {
  const parcel = input.parcels[index];
  const needed = Math.max(
    ARCHIVE_LIMITS.usedMinVehicles,
    (ARCHIVE_LIMITS.usedPerThousandSqm * parcel.areaSqm) / 1000,
  );
  return scenes.map(
    (vehicles) =>
      vehicles.filter((vehicle) => parcelContains(parcel, vehicle)).length >=
      needed,
  );
}

/**
 * The site after reading its archived images: joined parcels no image
 * shows in use leave (a hall or a neighbour's yard the current image made
 * look like the dealer's), and parcels left out join when most images show
 * them in use together with the parcel at the point (stock that happened
 * to be elsewhere on the current image). Parcels cut off from the seed by
 * a departure leave too. Returns the parcels that left and joined.
 */
function applyArchive(
  input: CascadeInput,
  graph: SiteGraph,
  seed: number,
  growth: SiteGrowth,
  members: Set<number>,
  excluded: (index: number) => boolean,
): { dropped: number[]; joined: number[] } {
  const scenes = input.archiveScenes ?? [];
  if (scenes.length < ARCHIVE_LIMITS.minScenes) {
    return { dropped: [], joined: [] };
  }
  const share = (used: boolean[]): number =>
    used.filter(Boolean).length / used.length;
  const seedUse = archiveUse(input, seed, scenes);
  const seedUsed = seedUse.filter(Boolean).length;

  const dropped = [...members].filter(
    (index) =>
      index !== seed &&
      share(archiveUse(input, index, scenes)) < ARCHIVE_LIMITS.dropBelowShare,
  );
  for (const index of dropped) members.delete(index);

  const lastDecision = new Map<number, SiteDecision>();
  for (const decision of growth.rejected) {
    lastDecision.set(decision.parcel, decision);
  }
  const joined: number[] = [];
  for (const decision of lastDecision.values()) {
    const index = decision.parcel;
    if (members.has(index) || excluded(index) || dropped.includes(index)) {
      continue;
    }
    if (decision.probability < ARCHIVE_LIMITS.joinMinProbability) continue;
    const used = archiveUse(input, index, scenes);
    const together = used.filter((u, k) => u && seedUse[k]).length;
    if (
      share(used) >= ARCHIVE_LIMITS.joinFromShare &&
      together >= ARCHIVE_LIMITS.joinCoUsedShare * Math.max(1, seedUsed)
    ) {
      members.add(index);
      joined.push(index);
    }
  }

  // Only what still hangs together with the seed stays.
  const reached = new Set<number>([seed]);
  const queue = [seed];
  while (queue.length > 0) {
    const at = queue.pop()!;
    for (const next of graph.shared[at].keys()) {
      if (members.has(next) && !reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
    }
  }
  for (const index of [...members]) {
    if (!reached.has(index)) {
      members.delete(index);
      dropped.push(index);
    }
  }
  return { dropped, joined: joined.filter((index) => members.has(index)) };
}

// --- The parcel the dealership stands on ----------------------------------

/**
 * The parcel that carries the dealership's address, when the parcel at the
 * point does not: a geocoded point often lands on the road, on a
 * neighbour's plot or at the wrong end of a long site. The point moves only
 * when it lies on no parcel, on a street, or on a parcel with another house
 * number and fewer than `minLotVehicles` vehicles. Null otherwise, and when
 * the address is unknown, the cadastre publishes none or no parcel within
 * `addressAnchorReachM` carries it.
 */
export function addressAnchor(
  input: CascadeInput,
): { anchor: LonLat; distanceM: number } | null {
  const keys = new Set(addressKeys(input.address));
  if (keys.size === 0) return null;
  const atPoint = anchorParcelOf(input);
  if (atPoint && !isRoadParcel(atPoint, input.parcels)) {
    // A parcel without a house number is left alone: the showroom often
    // stands on one, and the numbered plot is the owner's house behind it.
    // So is a parcel with another number that holds vehicles: a yard is
    // often registered under the neighbouring number. In both cases the
    // parcels with the address join as neighbours.
    const numbered = addressKeys(atPoint.address).length > 0;
    const vehiclesHere = (input.vehicles ?? []).filter((v) =>
      parcelContains(atPoint, v),
    ).length;
    if (
      !numbered ||
      sharesAddress(keys, atPoint.address) ||
      vehiclesHere >= CASCADE_LIMITS.minLotVehicles
    ) {
      return null;
    }
  }
  const nearest = input.parcels
    .filter(
      (parcel) =>
        parcel.areaSqm <= CASCADE_LIMITS.maxParcelSqm &&
        !isRoadParcel(parcel, input.parcels) &&
        sharesAddress(keys, parcel.address),
    )
    .map((parcel) => ({
      parcel,
      distanceM: distanceToRingM(input.anchor, parcel.ring),
    }))
    .filter((c) => c.distanceM <= CASCADE_LIMITS.addressAnchorReachM)
    .sort((a, b) => a.distanceM - b.distanceM)[0];
  if (!nearest) return null;
  return {
    anchor: parcelInteriorPoint(nearest.parcel),
    distanceM: nearest.distanceM,
  };
}

/**
 * For a point on a road parcel: the plot within `roadAnchorReachM` that
 * holds the most vehicles, at least `minLotVehicles` (the geocoder puts a
 * house on the carriageway in front of it); without vehicles the plot with
 * the largest building there. Null when the plots beside the road show
 * neither.
 */
function plotBesideRoad(
  input: CascadeInput,
  road: ParcelFeature,
): { parcel: ParcelFeature; note: string } | null {
  const plots = input.parcels
    .filter(
      (parcel) =>
        parcel !== road &&
        parcel.areaSqm <= CASCADE_LIMITS.maxParcelSqm &&
        !isRoadParcel(parcel, input.parcels) &&
        distanceToRingM(input.anchor, parcel.ring) <=
          CASCADE_LIMITS.roadAnchorReachM,
    )
    .map((parcel) => ({
      parcel,
      vehicles: (input.vehicles ?? []).filter((v) => parcelContains(parcel, v))
        .length,
      distanceM: distanceToRingM(input.anchor, parcel.ring),
    }));
  const byVehicles = plots
    .filter((plot) => plot.vehicles >= CASCADE_LIMITS.minLotVehicles)
    .sort((a, b) => b.vehicles - a.vehicles || a.distanceM - b.distanceM)[0];
  if (byVehicles) {
    return {
      parcel: byVehicles.parcel,
      note: `the point lies on a road parcel; the plot beside it (${byVehicles.vehicles} vehicles)`,
    };
  }
  return null;
}

// --- Result ---------------------------------------------------------------

/**
 * `state` of parcels read from a rendered parcel map instead of a vector
 * service (bavaria-parcels.service.ts).
 */
const MAP_PARCEL_STATE = "Bayern";

/** Saarland has no parcel map service in the registry; the line its download services ask for. */
const SAARLAND_ATTRIBUTION =
  "© GeoBasis DE/LVGL-SL ({year}), dl-de/by-2-0, www.lvgl.saarland.de";

/** State names of the cadastre services → state codes of the source registry. */
const CADASTRE_STATE_CODES: Record<string, GermanState> = {
  NRW: "NW",
  Sachsen: "SN",
  Niedersachsen: "NI",
  "Schleswig-Holstein": "SH",
  "Sachsen-Anhalt": "ST",
  Brandenburg: "BB",
  Berlin: "BE",
  Hessen: "HE",
  "Baden-Württemberg": "BW",
  Saarland: "SL",
  Hamburg: "HH",
  Bremen: "HB",
  "Mecklenburg-Vorpommern": "MV",
  Thüringen: "TH",
  "Rheinland-Pfalz": "RP",
  Bayern: "BY",
};

/**
 * Source line of a parcel result with the attribution the state's licence
 * requires (dl-de/by-2-0 and CC BY 4.0 ask for it); the state name alone
 * when the registry has no entry.
 */
export function cadastreSourceLine(state: string): string {
  if (state === MAP_PARCEL_STATE)
    return `ALKIS-Parzellarkarte Bayern © Bayerische Vermessungsverwaltung (${new Date().getFullYear()}), CC BY 4.0, www.geodaten.bayern.de`;
  const code = CADASTRE_STATE_CODES[state];
  const licence =
    state === "Saarland"
      ? SAARLAND_ATTRIBUTION
      : code && STATE_CADASTRE_SERVICES[code]?.attribution;
  if (!licence) return `ALKIS (${state})`;
  const attribution = licence.replaceAll(
    "{year}",
    String(new Date().getFullYear()),
  );
  return `ALKIS (${state}) ${attribution}`;
}

/** Providers of a parcel result: the chosen site and its two variants. */
export type SiteProvider =
  | "alkis-vehicle-parcels"
  | "alkis-parcel"
  | "alkis-site-core"
  | "alkis-site-extended"
  | "alkis-site-neighbour"
  | "alkis-site-seed";

export function parcelResult(
  geometry: BoundaryGeometry,
  areaSqm: number,
  state: string,
  confidence: number,
  provider: SiteProvider,
  label: string,
): BoundaryResult {
  const withLot = provider !== "alkis-parcel";
  return {
    source: "alkis",
    role: withLot ? "operationalLot" : "parcel",
    provider,
    polygon: geometry,
    areaSqm,
    confidence,
    label,
    evidence: {
      source: cadastreSourceLine(state),
      retrievedAt: now(),
      method: withLot
        ? "cascade stage 1: cadastral parcels of the site (site model)"
        : "cascade stage 4: cadastral parcels at the point, no vehicle lot seen",
      confidence,
      fallbackUsed: false,
      limitations: [
        "Parcels follow legal lines; part of a parcel may belong to another use",
        "Which neighbouring parcels belong to the site is an estimate from the image and the cadastre, not ownership",
        "A building standing across a parcel line is included whole when most of it is on the chosen parcels",
        ...(withLot
          ? ["Vehicles hidden by trees or shadow are not seen"]
          : [
              "No vehicle lot seen at the point; the parcels are a legal unit, not the operational lot",
            ]),
        ...(state === MAP_PARCEL_STATE
          ? [
              "Parcels read from the Bayern parcel map, good to about half a metre; a building can split or shift a plot",
            ]
          : []),
      ],
    },
  };
}

// --- Stage ----------------------------------------------------------------

/** What `siteStage` reports besides the usual stage outcome. */
export interface SiteStageOutcome extends StageOutcome {
  /**
   * The site holds a vehicle lot (`minLotVehicles` on its parcels) and is
   * at least `minLotSqm`: a stage-1 result. Without, the same parcels are
   * the stage-4 answer.
   */
  hasLot: boolean;
  /**
   * A parcel of the site, or one in doubt, lies partly outside the image
   * the vehicles were counted on: a wider image may change the answer.
   */
  imageTooSmall: boolean;
}

function declined(reason: string): SiteStageOutcome {
  return {
    result: null,
    reason,
    alternatives: [],
    hasLot: false,
    imageTooSmall: false,
  };
}

/** The yards next to a site that a reviewer may want to add (v18). */
export const NEIGHBOUR_YARD_LIMITS = {
  /** A yard this far from the outline is offered: beside it or across a street. */
  reachM: 25,
  /** Fewest vehicles on a parcel for it to count as a yard … */
  minVehicles: 3,
  /** … and on the whole yard. */
  minYardVehicles: 5,
  /** Yards offered, the ones with the most vehicles first. */
  maxOffered: 2,
} as const;

/**
 * Yards near the site that hold vehicles but did not join: groups of
 * bordering parcels, the fullest first. A dealer's second yard cannot be
 * told from a neighbour's by the cadastre or the image (docs/
 * boundary-model.md, "Cascade v18"), so it is offered, not joined.
 */
function neighbourYards(
  graph: SiteGraph,
  members: ReadonlySet<number>,
  excluded: (index: number) => boolean,
  outline: BoundaryGeometry,
): { parcels: number[]; vehicles: number }[] {
  const rings = outerRings(outline) as LonLat[][];
  const near = (index: number): boolean =>
    graph.parcels[index].ring.some((corner) =>
      rings.some(
        (ring) => distanceToRingM(corner, ring) <= NEIGHBOUR_YARD_LIMITS.reachM,
      ),
    ) ||
    rings.some((ring) =>
      ring.some(
        (corner) =>
          distanceToRingM(corner, graph.parcels[index].ring) <=
          NEIGHBOUR_YARD_LIMITS.reachM,
      ),
    );
  const open = new Set(
    graph.parcels
      .map((_, index) => index)
      .filter(
        (index) =>
          !members.has(index) &&
          !excluded(index) &&
          graph.vehiclesOn[index].length >= NEIGHBOUR_YARD_LIMITS.minVehicles &&
          near(index),
      ),
  );
  const yards: { parcels: number[]; vehicles: number }[] = [];
  for (const start of [...open]) {
    if (!open.delete(start)) continue;
    const parcels = [start];
    for (let i = 0; i < parcels.length; i += 1) {
      for (const next of graph.shared[parcels[i]].keys()) {
        if (open.delete(next)) parcels.push(next);
      }
    }
    const vehicles = vehiclesOnParcels(graph, new Set(parcels));
    if (vehicles >= NEIGHBOUR_YARD_LIMITS.minYardVehicles)
      yards.push({ parcels, vehicles });
  }
  return yards
    .sort((a, b) => b.vehicles - a.vehicles || a.parcels[0] - b.parcels[0])
    .slice(0, NEIGHBOUR_YARD_LIMITS.maxOffered);
}

/**
 * Parcels the site all but encloses join whatever stands on them, so the
 * result has no notches where the cadastre cuts out a small plot: at least
 * `enclosedMinShare` of the outline on the site, no larger than
 * `enclosedMaxShareOfLot` of it, and not a neighbour's house or garden, nor
 * (above `enclosedForeignMaxSqm`) a plot with another house number: each one
 * that joined enclosed the next, a filling station and three neighbours in
 * the check of December 2026 (v19).
 */
function encloseParcels(
  graph: SiteGraph,
  members: Set<number>,
  site: SiteIdentity,
  excluded: (index: number) => boolean,
  maxAreaSqm: number,
): number[] {
  const added: number[] = [];
  let areaSqm = [...members].reduce(
    (sum, index) => sum + graph.parcels[index].areaSqm,
    0,
  );
  for (let changed = true; changed;) {
    changed = false;
    for (const index of frontier(graph, members)) {
      const parcel = graph.parcels[index];
      if (
        streetByUse(parcel) === true ||
        (excluded(index) &&
          parcel.areaSqm > CASCADE_LIMITS.enclosedForeignMaxSqm)
      ) {
        continue;
      }
      if (
        parcel.areaSqm > CASCADE_LIMITS.enclosedMaxShareOfLot * areaSqm ||
        areaSqm + parcel.areaSqm > maxAreaSqm
      ) {
        continue;
      }
      const evidence = parcelEvidence(graph, members, index, site);
      if (evidence.borderOfParcel < CASCADE_LIMITS.enclosedMinShare) continue;
      if (
        parcel.areaSqm > CASCADE_LIMITS.enclosedForeignMaxSqm &&
        evidence.address !== "same" &&
        (isForeignUse(parcel) || evidence.address === "other")
      ) {
        continue;
      }
      members.add(index);
      added.push(index);
      areaSqm += parcel.areaSqm;
      changed = true;
    }
  }
  return added;
}

/**
 * Parcels that carry a further address of the site a user confirmed in the
 * boundary editor (`CascadeInput.siteAddresses`) join once they border the
 * site, whatever the model gives them: the user has said they are the
 * dealer's. Roads never join, nor beyond `maxAreaSqm`.
 */
function joinConfirmedAddresses(
  graph: SiteGraph,
  members: Set<number>,
  keys: ReadonlySet<string>,
  excluded: (index: number) => boolean,
  maxAreaSqm: number,
): number[] {
  if (keys.size === 0) return [];
  const added: number[] = [];
  let areaSqm = [...members].reduce(
    (sum, index) => sum + graph.parcels[index].areaSqm,
    0,
  );
  for (let changed = true; changed;) {
    changed = false;
    for (const index of frontier(graph, members)) {
      if (excluded(index)) continue;
      if (!graph.addressKeys[index].some((key) => keys.has(key))) continue;
      const parcel = graph.parcels[index];
      if (areaSqm + parcel.areaSqm > maxAreaSqm) continue;
      members.add(index);
      added.push(index);
      areaSqm += parcel.areaSqm;
      changed = true;
    }
  }
  return added;
}

function describe(decision: SiteDecision, joined: boolean): string {
  const reasons = mainReasons(decision.evidence);
  return `${Math.round(decision.evidence.areaSqm)} m² ${joined ? "joined" : "left out"} at ${Math.round(decision.probability * 100)}%${reasons.length > 0 ? ` (${reasons.join(", ")})` : ""}`;
}

/**
 * The site at the point: the seed parcel grown by the site model. Declines
 * when no plot is found at the point, or when the parcel there is too large
 * to be one lot and not dense with vehicles.
 */
export function siteStage(input: CascadeInput): SiteStageOutcome {
  const atPoint = anchorParcelOf(input);
  if (!atPoint) {
    return declined(
      input.parcels.length === 0
        ? "no cadastral parcels here"
        : "no cadastral parcel contains the point",
    );
  }
  // A road is never the lot: the lot is the plot beside it.
  const onRoad = isRoadParcel(atPoint, input.parcels);
  const beside = onRoad ? plotBesideRoad(input, atPoint) : null;
  if (onRoad && !beside) {
    return declined(
      `the point lies on a road parcel and no plot within ${CASCADE_LIMITS.roadAnchorReachM} m holds vehicles`,
    );
  }
  const seedParcel = beside?.parcel ?? atPoint;
  const start = beside?.note ?? "parcel at the point";
  const maxAreaSqm = input.parameters.boundaryMaxAreaSqm;
  if (seedParcel.areaSqm > maxAreaSqm) {
    return declined(
      `${start} is ${Math.round(seedParcel.areaSqm)} m², too large for one lot`,
    );
  }

  if (isFieldStrip(seedParcel, input.parcels)) {
    // A strip in a row of equal strips runs far beyond a site that stands
    // across several of them (v4): the cadastre does not outline it here.
    return declined(
      "parcel at the point is a field strip; the cadastre does not outline the site here",
    );
  }

  const graph = buildSiteGraph({
    anchor: input.anchor,
    parcels: input.parcels,
    vehicles: input.vehicles,
    buildings: input.buildings ?? [],
    imageBounds: input.imageBounds ?? null,
    ...(input.vegetationAt ? { vegetationAt: input.vegetationAt } : {}),
  });
  const seed = input.parcels.indexOf(seedParcel);
  if (seedParcel.areaSqm > CASCADE_LIMITS.maxParcelSqm) {
    // An estate or a retail park is one parcel as well; it is a lot only
    // when it is full of vehicles.
    const density =
      (graph.vehiclesOn[seed].length / unbuiltSqm(graph, seed)) * 1000;
    if (density < CASCADE_LIMITS.largeSeedMinVehiclesPer1000Sqm) {
      return declined(
        `${start} is ${Math.round(seedParcel.areaSqm)} m² with ${graph.vehiclesOn[seed].length} vehicles, too large and too empty for one lot`,
      );
    }
  }
  const site = siteIdentity(
    graph,
    seed,
    input.address,
    input.siteAddresses ?? [],
  );
  const road = input.parcels.map(
    (parcel) =>
      isRoadParcel(parcel, input.parcels) ||
      parcel.areaSqm > CASCADE_LIMITS.maxParcelSqm,
  );
  const excluded = (index: number): boolean => road[index];
  const confirmedKeys = new Set(
    (input.siteAddresses ?? []).flatMap((text) => addressBaseKeys(text)),
  );
  const grow = (
    joinAt: number,
  ): {
    growth: SiteGrowth;
    members: Set<number>;
    enclosed: number[];
    confirmed: number[];
    archive: { dropped: number[]; joined: number[] };
  } => {
    const growth = growSite(graph, seed, site, {
      excluded,
      maxAreaSqm,
      joinAt,
    });
    const members = new Set(growth.members);
    const archive = applyArchive(input, graph, seed, growth, members, excluded);
    const confirmed = joinConfirmedAddresses(
      graph,
      members,
      confirmedKeys,
      excluded,
      maxAreaSqm,
    );
    const enclosed = encloseParcels(graph, members, site, excluded, maxAreaSqm);
    return { growth, members, enclosed, confirmed, archive };
  };
  const geometryOf = (
    members: Set<number>,
  ): {
    geometry: BoundaryGeometry;
    areaSqm: number;
    completed: number;
  } | null => {
    const union = unionRings([...members].map((i) => input.parcels[i].ring));
    if (!union) return null;
    // Gaps between parcels the site surrounds are part of it. The outline
    // is cadastral lines only; a building the lines would cut in two is in
    // whole, along its own outline.
    const whole = completeBuildings(withoutHoles(union), input);
    return {
      geometry: whole.geometry,
      areaSqm: geometryAreaSqm(whole.geometry),
      completed: whole.added,
    };
  };

  const chosen = grow(SITE_MODEL.joinAt);
  const shape = geometryOf(chosen.members);
  if (!shape) return declined("parcel union failed");

  const vehicles = vehiclesOnParcels(graph, chosen.members);
  const hasLot =
    input.vehicles != null &&
    vehicles >= CASCADE_LIMITS.minLotVehicles &&
    shape.areaSqm >= CASCADE_LIMITS.minLotSqm;

  // Doubts: parcels that joined narrowly, and parcels that narrowly did not.
  const worthNoting = (decision: SiteDecision): boolean =>
    decision.evidence.areaSqm >= SITE_MODEL.doubtMinSqm;
  const narrowlyIn = chosen.growth.joined.filter(
    (d) => d.probability < SITE_MODEL.sureFrom && worthNoting(d),
  );
  const narrowlyOut = chosen.growth.rejected.filter(
    (d) =>
      d.probability >= SITE_MODEL.doubtFrom &&
      worthNoting(d) &&
      !merelyTouches(d.evidence) &&
      !chosen.members.has(d.parcel),
  );
  const doubtSqm = [...narrowlyIn, ...narrowlyOut].reduce(
    (sum, d) => sum + d.evidence.areaSqm,
    0,
  );
  const inDoubt = doubtSqm >= SITE_MODEL.doubtMinShare * shape.areaSqm;

  // The image is too small when a parcel of the site lies partly outside
  // it, or when a parcel left out lies mostly outside it and either the
  // dealer's rows run onto it or vehicles on it could still make it join.
  const imageTooSmall =
    input.imageBounds != null &&
    ([...chosen.members].some(
      (index) => graph.seenShare[index] < CASCADE_LIMITS.siteSeenShare,
    ) ||
      chosen.growth.rejected.some(
        (d) =>
          worthNoting(d) &&
          d.evidence.seenShare < SITE_FEATURE_LIMITS.seenMin &&
          !merelyTouches(d.evidence) &&
          (d.evidence.lotVehicles >= CASCADE_LIMITS.minLotVehicles ||
            d.probability >= CASCADE_LIMITS.unseenMinProbability),
      ));

  const confidence = !hasLot
    ? CASCADE_CONFIDENCE.parcel
    : !inDoubt && !chosen.growth.capped
      ? CASCADE_CONFIDENCE.vehicleParcels
      : CASCADE_CONFIDENCE.vehicleParcelsPartial;
  const joinedCount = chosen.members.size - 1;
  const label =
    joinedCount > 0 ? `ALKIS parcel + ${joinedCount} adjacent` : "ALKIS parcel";
  const result = parcelResult(
    shape.geometry,
    shape.areaSqm,
    seedParcel.state,
    confidence,
    hasLot ? "alkis-vehicle-parcels" : "alkis-parcel",
    label,
  );

  // The two variants a reviewer may want instead: without the parcels in
  // doubt, and with those that narrowly stayed out.
  const alternatives: BoundaryResult[] = [];
  const offered = [chosen.members];
  const offer = (
    members: Set<number>,
    provider: SiteProvider,
    name: string,
  ): void => {
    if (
      offered.some(
        (other) =>
          other.size === members.size &&
          [...other].every((index) => members.has(index)),
      )
    ) {
      return;
    }
    const otherShape = geometryOf(members);
    if (!otherShape || otherShape.areaSqm > maxAreaSqm) return;
    offered.push(members);
    alternatives.push(
      parcelResult(
        otherShape.geometry,
        otherShape.areaSqm,
        seedParcel.state,
        CASCADE_CONFIDENCE.vehicleParcelsPartial,
        provider,
        name,
      ),
    );
  };
  if (hasLot) {
    offer(
      grow(SITE_MODEL.sureFrom).members,
      "alkis-site-core",
      "ALKIS parcels, sure only",
    );
    offer(
      grow(SITE_MODEL.doubtFrom).members,
      "alkis-site-extended",
      "ALKIS parcels with doubtful neighbours",
    );
  }
  for (const yard of neighbourYards(
    graph,
    chosen.members,
    excluded,
    shape.geometry,
  )) {
    offer(
      new Set([...chosen.members, ...yard.parcels]),
      "alkis-site-neighbour",
      `ALKIS parcels + yard with ${yard.vehicles} vehicles`,
    );
  }
  if (hasLot) offer(new Set([seed]), "alkis-site-seed", "ALKIS parcel");

  const parts = [
    `${start}${joinedCount > 0 ? ` + ${joinedCount} adjacent parcel(s)${chosen.enclosed.length > 0 ? ` (${chosen.enclosed.length} enclosed)` : ""}` : ""}, ${Math.round(shape.areaSqm)} m²` +
      (input.vehicles != null ? ` with ${vehicles} vehicles` : ""),
    ...(chosen.archive.dropped.length + chosen.archive.joined.length > 0
      ? [
          `${input.archiveScenes!.length} archived images: ${chosen.archive.dropped.length} parcel(s) no image shows in use left out, ${chosen.archive.joined.length} parcel(s) in use with the site joined`,
        ]
      : []),
    ...(chosen.confirmed.length > 0
      ? [
          `${chosen.confirmed.length} parcel(s) of a further address confirmed in the editor joined`,
        ]
      : []),
    ...(shape.completed > 0
      ? [`${shape.completed} building(s) across the parcel line kept whole`]
      : []),
    ...narrowlyIn.slice(0, 3).map((d) => `in doubt: ${describe(d, true)}`),
    ...narrowlyOut.slice(0, 3).map((d) => `in doubt: ${describe(d, false)}`),
    ...(chosen.growth.capped
      ? [`growth stopped at the area limit of ${Math.round(maxAreaSqm)} m²`]
      : []),
    ...(imageTooSmall
      ? ["the site reaches beyond the image the vehicles were counted on"]
      : []),
  ];
  return {
    result,
    reason: parts.join("; "),
    alternatives,
    lotVehicles: vehicles,
    hasLot,
    imageTooSmall,
  };
}
