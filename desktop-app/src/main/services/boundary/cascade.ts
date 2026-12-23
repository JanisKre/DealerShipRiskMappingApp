import type {
  BoundaryGeometry,
  BoundaryResult,
  BoundaryReviewFlag,
  RiskParameters,
} from "@shared/types";
import { outerRings } from "@shared/boundary-geometry-utils";
import {
  approximatePolygonIoU,
  distanceToRingM,
  ringAreaSqm,
  type LonLat,
} from "./boundary-geometry";
import type { ParcelFeature } from "../geodata/alkis.service";
import {
  CASCADE_VERSION,
  CASCADE_LIMITS,
  CASCADE_CONFIDENCE,
  type CascadeStage,
  type CascadeInput,
  type StageOutcome,
  type CascadeOutcome,
} from "./cascade-config";
import {
  contains,
  discRing,
  geometryContains,
  interiorPoint,
  metres,
  parcelContains,
  parcelInteriorPoint,
} from "./cascade-geometry";
import { addressBaseKeys, addressKeys, sharesAddress } from "./parcel-address";
import {
  vehicleLot,
  anchorBuildingOf,
  anchorParcelOf,
} from "./cascade-anchors";
import {
  isRoadParcel,
  isStreetParcel,
  greenShare,
  lotParcelRing,
} from "./cascade-parcels";
import {
  addressAnchor,
  siteStage,
  type SiteStageOutcome,
} from "./cascade-site";
import { vehicleHullStage, osmDealerStage } from "./cascade-hull";

/**
 * Source cascade: the boundary engine (docs/boundary-model.md, "Source
 * cascade" and "Site model").
 *
 * Each stage has one acceptance rule, and the first stage that accepts wins:
 *
 *   1. site parcels     — the parcel at the point and the neighbouring
 *                         parcels the site model takes for the same site,
 *                         when vehicles stand on them
 *   2. vehicle outline  — the outline of the vehicle lot, where there is no
 *                         usable cadastre
 *   3. OSM dealer area  — only when OSM is already cached; never waited for
 *   4. site parcels     — the same parcels as stage 1 when no vehicle lot
 *                         was seen on them
 *   5. synthetic circle — always succeeds, always reviewed (caller)
 *
 * The cadastre gives the shape: a result of stage 1 or 4 is whole parcels,
 * on cadastral lines. Which parcels belong together is decided by evidence
 * read off the cadastre, the building footprints, the aerial image and the
 * detected vehicles (`site-model.ts`), not by distance from the point.
 *
 * Every stage is pure over already-fetched evidence. Stages that also
 * produced a geometry are returned as alternatives for review.
 *
 * Confidence values are fixed priors per stage, not calibrated
 * probabilities. Only stage 1 without a parcel in doubt clears the default
 * review threshold (0.7).
 *
 * Files: `cascade-config` (version, limits, shapes), `cascade-geometry`
 * (ring helpers), `cascade-parcels` (street, strip and land-use tests),
 * `cascade-anchors` (vehicle lot, anchor building and parcel), `site-graph`
 * and `site-model` (evidence and the model), `cascade-site` (stages 1 and
 * 4), `cascade-hull` (stages 2 and 3 and their grid masks); this file holds
 * the off-site check and the cascade itself, and re-exports the rest.
 */

export * from "./cascade-config";
export * from "./cascade-geometry";
export * from "./cascade-parcels";
export * from "./cascade-anchors";
export * from "./cascade-site";
export * from "./cascade-hull";

// --- Point plausibility (v11) -------------------------------------------

/** Limits of the off-site test. See docs/boundary-model.md, "Cascade v11". */
export const POINT_SITE_LIMITS = {
  /** A building this close to the point may be the showroom. */
  buildingM: 50,
  /** Radius of the disc around the point whose vegetation is measured. */
  discM: 60,
  /** This many vehicles within `discM` are some kind of site. */
  maxVehicles: 3,
  /** Share of the disc that is vegetation on the image for "woodland". */
  greenShare: 0.75,
  /** Share of the parcel the cadastre lists as open land (farm, wood, water). */
  openShare: 0.8,
  /** The nearest vehicle lot is looked for this far from the point. */
  nearestLotM: 250,
  /** Confidence cap for a lot found away from an off-site point. */
  movedConfidence: 0.3,
} as const;

/**
 * Whether the point can be on a dealership at all. Off the site means: no
 * building within `buildingM`, hardly any vehicles around, and the ground is
 * woodland or open land — by the aerial image (vegetation share of the disc
 * around the point) or by the cadastre (open-land share of its parcel).
 * Null when neither source says anything about the ground, and when no
 * vehicle detection ran (`vehicles` null) and no building decides it.
 */
export function pointSiteCheck(
  input: CascadeInput,
): { offSite: boolean; reason: string } | null {
  const { anchor } = input;
  const building = (input.buildings ?? []).some(
    (ring) =>
      contains(ring, anchor) ||
      distanceToRingM(anchor, ring) <= POINT_SITE_LIMITS.buildingM,
  );
  if (building) {
    return { offSite: false, reason: "a building is near the point" };
  }
  // Without a vehicle detection nobody knows whether cars stand near the
  // point: "no vehicles" cannot be told from "not looked".
  if (input.vehicles == null) return null;
  const nearVehicles = input.vehicles.filter(
    (v) => metres(anchor, v) <= POINT_SITE_LIMITS.discM,
  ).length;
  if (nearVehicles >= POINT_SITE_LIMITS.maxVehicles) {
    return { offSite: false, reason: "vehicles stand near the point" };
  }
  const green = greenShare(
    discRing(anchor, POINT_SITE_LIMITS.discM),
    input.vegetationAt,
    input.buildings,
  );
  const use = anchorParcelOf(input)?.landUse;
  const open = use ? (use.open ?? 0) : null;
  if (green == null && open == null) return null;
  if (green != null && green >= POINT_SITE_LIMITS.greenShare) {
    return {
      offSite: true,
      reason: `the point lies in vegetation (${Math.round(green * 100)} % within ${POINT_SITE_LIMITS.discM} m) with no building or vehicles near it`,
    };
  }
  if (open != null && open >= POINT_SITE_LIMITS.openShare) {
    return {
      offSite: true,
      reason: `the cadastre lists the parcel at the point as open land (${Math.round(open * 100)} %) and no building or vehicles are near it`,
    };
  }
  return { offSite: false, reason: "the ground at the point is not open land" };
}

/**
 * The nearest vehicle lot within `nearestLotM` of an off-site point, outlined
 * as stage 1 or 2 would from one of its vehicles. Null when there is none.
 */
function nearestLot(input: CascadeInput): {
  result: BoundaryResult;
  stage: CascadeStage;
  distanceM: number;
  lotVehicles?: number;
} | null {
  if (!input.vehicles || input.vehicles.length === 0) return null;
  const tried: LonLat[] = [];
  const nearby = input.vehicles
    .map((v) => ({ v, d: metres(input.anchor, v) }))
    .filter(({ d }) => d <= POINT_SITE_LIMITS.nearestLotM)
    .sort((a, b) => a.d - b.d);
  for (const { v, d } of nearby) {
    if (tried.some((t) => metres(t, v) <= CASCADE_LIMITS.vehicleLinkM)) {
      continue;
    }
    const at = { ...input, anchor: v };
    const lot = vehicleLot(
      input.vehicles,
      v,
      lotParcelRing(at),
      anchorBuildingOf(at),
    );
    tried.push(...(lot.length > 0 ? lot : [v]));
    if (lot.length < CASCADE_LIMITS.hullMinVehicles) continue;
    const site = siteStage(at);
    for (const [stage, outcome] of [
      [1, site.hasLot ? site : null],
      [2, vehicleHullStage(at)],
    ] as const) {
      if (outcome?.result) {
        return {
          result: {
            ...outcome.result,
            confidence: Math.min(
              outcome.result.confidence,
              POINT_SITE_LIMITS.movedConfidence,
            ),
          },
          stage,
          distanceM: d,
          ...(outcome.lotVehicles != null
            ? { lotVehicles: outcome.lotVehicles }
            : {}),
        };
      }
    }
    if (tried.length > 400) break;
  }
  return null;
}

// --- A second start at the address (v17) ----------------------------------

/**
 * Limits of the second start at the address. Set on the five frozen sites
 * where the rule could apply (docs/boundary-model.md, "Cascade v17"); a
 * small sample, so the rule is narrow and its result always goes to review.
 */
export const ADDRESS_SITE_LIMITS = {
  /** The address parcel lies at most this far from the point (across a road). */
  reachM: 40,
  /** Its lot holds at least this many times the vehicles of the point's site. */
  lotRatio: 2,
  /** Fewest vehicles of a lot farther off that is pointed out (v19). */
  minOfferedVehicles: 10,
} as const;

/** Shortest distance between the outlines of two geometries, in metres. */
function geometryGapM(a: BoundaryGeometry, b: BoundaryGeometry): number {
  const ringsA = outerRings(a) as LonLat[][];
  const ringsB = outerRings(b) as LonLat[][];
  if (ringsA.some((ring) => ring.some((p) => geometryContains(b, p)))) return 0;
  let best = Infinity;
  for (const ring of ringsA) {
    for (const p of ring) {
      for (const other of ringsB)
        best = Math.min(best, distanceToRingM(p, other));
    }
  }
  for (const ring of ringsB) {
    for (const p of ring) {
      for (const other of ringsA)
        best = Math.min(best, distanceToRingM(p, other));
    }
  }
  return best;
}

/**
 * The site grown from the parcel with the dealership's address, when the
 * parcel at the point carries another house number and the site at the
 * point does not reach the address: the point is then often on the
 * neighbour's plot across the road. Only a site with a vehicle lot of its
 * own counts; without one the point's site stays, since a yard is often
 * registered under the neighbouring number (v9). Null otherwise.
 */
function addressSiteElsewhere(
  input: CascadeInput,
  atPointSite: SiteStageOutcome,
): { site: SiteStageOutcome; anchor: LonLat; distanceM: number } | null {
  const keys = new Set(addressKeys(input.address));
  if (keys.size === 0) return null;
  const atPoint = anchorParcelOf(input);
  if (!atPoint || sharesAddress(keys, atPoint.address)) return null;
  if (addressKeys(atPoint.address).length === 0) return null;
  const nearest = input.parcels
    .filter(
      (parcel) =>
        parcel !== atPoint &&
        parcel.areaSqm <= CASCADE_LIMITS.maxParcelSqm &&
        !isRoadParcel(parcel, input.parcels) &&
        sharesAddress(keys, parcel.address),
    )
    .map((parcel) => ({
      parcel,
      distanceM: distanceToRingM(input.anchor, parcel.ring),
    }))
    .filter((c) => c.distanceM <= ADDRESS_SITE_LIMITS.reachM)
    .sort((a, b) => a.distanceM - b.distanceM)[0];
  if (!nearest) return null;
  const anchor = parcelInteriorPoint(nearest.parcel);
  if (
    atPointSite.result &&
    geometryContains(atPointSite.result.polygon, anchor)
  ) {
    return null;
  }
  const site = siteStage({ ...input, anchor });
  if (!site.result || !site.hasLot) return null;
  // Only a plot across the road whose lot is clearly the larger: a yard
  // next door under the neighbouring number touches the point's site, and
  // an address farther off is as often a second business of the owner.
  if (atPointSite.result) {
    const gapM = geometryGapM(site.result.polygon, atPointSite.result.polygon);
    if (gapM < CASCADE_LIMITS.adjacentParcelM) return null;
    if (
      (site.lotVehicles ?? 0) <
      ADDRESS_SITE_LIMITS.lotRatio * (atPointSite.lotVehicles ?? 0)
    ) {
      return null;
    }
  }
  return { site, anchor, distanceM: nearest.distanceM };
}

/**
 * The site at the dealership's own house number when the outline holds no
 * parcel with it and that site has clearly more vehicles (v19): the point
 * was set on a neighbouring plot. Too far away to move the outline there
 * unasked (`addressSiteElsewhere` does so across a road), so it is offered.
 */
function biggerAddressSite(
  input: CascadeInput,
  polygon: BoundaryGeometry,
  lotVehicles: number,
): { result: BoundaryResult; lotVehicles: number; distanceM: number } | null {
  const keys = new Set(addressKeys(input.address));
  if (keys.size === 0) return null;
  const numbered = input.parcels.filter(
    (parcel) =>
      sharesAddress(keys, parcel.address) &&
      !isRoadParcel(parcel, input.parcels),
  );
  if (
    numbered.some((parcel) =>
      geometryContains(polygon, parcelInteriorPoint(parcel)),
    )
  ) {
    return null;
  }
  const nearest = numbered
    .filter((parcel) => parcel.areaSqm <= CASCADE_LIMITS.maxParcelSqm)
    .map((parcel) => ({
      parcel,
      distanceM: distanceToRingM(input.anchor, parcel.ring),
    }))
    .sort((a, b) => a.distanceM - b.distanceM)[0];
  if (!nearest) return null;
  const anchor = parcelInteriorPoint(nearest.parcel);
  const site = siteStage({ ...input, anchor });
  const vehicles = site.lotVehicles ?? 0;
  if (
    !site.result ||
    !site.hasLot ||
    vehicles < ADDRESS_SITE_LIMITS.minOfferedVehicles ||
    vehicles < ADDRESS_SITE_LIMITS.lotRatio * lotVehicles
  ) {
    return null;
  }
  return {
    result: {
      ...site.result,
      provider: "alkis-site-address",
      label: "ALKIS parcels at the address",
    },
    lotVehicles: vehicles,
    distanceM: nearest.distanceM,
  };
}

// --- What a reviewer must know about the outline (v18) --------------------

/** Limits of the outline checks. See docs/boundary-model.md, "Cascade v18". */
export const OUTLINE_CHECK_LIMITS = {
  /** A smaller footprint (kiosk, transformer) is not the dealer's building. */
  minBuildingSqm: 30,
  /** Share of the outline's parcels that carries other house numbers. */
  otherAddressShare: 0.5,
  /** Confidence cap for an outline at a position nobody confirmed. */
  impreciseConfidence: 0.4,
} as const;

/**
 * Signs that the outline may be another business or lack its main part.
 * They change no geometry; each sends the result to review with its reason.
 */
function outlineChecks(
  input: CascadeInput,
  polygon: BoundaryGeometry,
): { flags: BoundaryReviewFlag[]; trace: string[] } {
  const flags: BoundaryReviewFlag[] = [];
  const trace: string[] = [];
  const add = (flag: BoundaryReviewFlag, line: string): void => {
    flags.push(flag);
    trace.push(line);
  };
  const keys = new Set(
    [input.address, ...(input.siteAddresses ?? [])].flatMap(addressBaseKeys),
  );
  const carriesAddress = (parcel: ParcelFeature): boolean =>
    addressBaseKeys(parcel.address).some((key) => keys.has(key));
  const inside = input.parcels.filter((parcel) =>
    geometryContains(polygon, parcelInteriorPoint(parcel)),
  );
  const holdsAddress = inside.some(carriesAddress);

  if (input.anchorImprecise && !holdsAddress) {
    add(
      "addressImprecise",
      "the geocoder knew only the street or the town, not the house number; check that the outline is the dealership",
    );
  } else if (keys.size > 0 && inside.length > 0) {
    const area = (parcels: ParcelFeature[]): number =>
      parcels.reduce((sum, parcel) => sum + parcel.areaSqm, 0);
    const others = inside.filter(
      (parcel) =>
        addressKeys(parcel.address).length > 0 && !carriesAddress(parcel),
    );
    if (area(others) >= OUTLINE_CHECK_LIMITS.otherAddressShare * area(inside)) {
      const line =
        "most of the outline carries other house numbers than the dealership";
      // Without any parcel of its own number the site is often just
      // registered under a neighbouring one: noted, not a reason to review
      // (4 of 9 such outlines were right, the wrong ones had other reasons).
      if (holdsAddress) add("otherAddress", line);
      else trace.push(line);
    } else if (
      !holdsAddress &&
      input.parcels.some(
        (parcel) =>
          !isRoadParcel(parcel, input.parcels) && carriesAddress(parcel),
      )
    ) {
      trace.push("the dealership's address is on a parcel outside the outline");
    }
  }
  const buildings = input.buildings ?? [];
  if (
    buildings.length > 0 &&
    !buildings.some(
      (ring) =>
        ringAreaSqm(ring) >= OUTLINE_CHECK_LIMITS.minBuildingSqm &&
        (geometryContains(polygon, interiorPoint(ring)) ||
          ring.some((corner) => geometryContains(polygon, corner))),
    )
  ) {
    add("noBuilding", "no building stands inside the outline");
  }
  return { flags, trace };
}

// --- Orchestration ------------------------------------------------------

/**
 * Runs stages 1–4 in order and stops at the first that accepts. Later stages
 * still run so their geometry can be offered as an alternative, but they never
 * change the chosen result. The vehicle outline is not offered next to
 * parcels without a parcel in doubt.
 */
export function runCascade(given: CascadeInput): CascadeOutcome {
  const trace: string[] = [];
  const moved = addressAnchor(given);
  let input = moved ? { ...given, anchor: moved.anchor } : given;
  if (moved) {
    trace.push(
      `the dealership's address is on a parcel ${Math.round(moved.distanceM)} m from the point; the boundary starts there`,
    );
  }
  const alternatives: BoundaryResult[] = [];
  // The site parcels are formed once: with a vehicle lot on them they are
  // stage 1, without one the last answer before the circle.
  let site = siteStage(input);
  // A second start at the address when the point is on another numbered
  // plot and its site does not reach the address (v17).
  const elsewhere = moved ? null : addressSiteElsewhere(given, site);
  if (elsewhere) {
    if (site.result) {
      alternatives.push({ ...site.result, label: "Parcels at the point" });
    }
    trace.push(
      `the parcel at the point carries another house number; the dealership's address is on a parcel ${Math.round(elsewhere.distanceM)} m away with a vehicle lot of its own, and the boundary starts there`,
    );
    input = { ...given, anchor: elsewhere.anchor };
    site = elsewhere.site;
  }
  const noLot: StageOutcome = {
    result: null,
    reason: site.result
      ? "no vehicle lot on the parcels at the point"
      : site.reason,
    alternatives: [],
  };
  const noSite: StageOutcome = {
    result: null,
    reason: site.reason,
    alternatives: [],
  };
  const stages: Array<[CascadeStage, StageOutcome]> = [
    [1, site.hasLot ? site : noLot],
    [2, vehicleHullStage(input)],
    [3, osmDealerStage(input)],
    [4, site.result && !site.hasLot ? site : noSite],
  ];
  let chosen: { result: BoundaryResult; stage: CascadeStage } | null = null;
  let lotVehicles: number | undefined;
  let stageFlags: BoundaryReviewFlag[] = [];
  for (const [stage, outcome] of stages) {
    if (chosen) {
      // Parcels without a parcel in doubt leave the vehicle outline nothing
      // to add: it only follows parked cars into the street.
      const outlineAfterGoodParcels =
        stage === 2 &&
        chosen.stage === 1 &&
        chosen.result.confidence >= CASCADE_CONFIDENCE.vehicleParcels;
      // The parcels of stage 4 are those of stage 1.
      const sameParcels = stage === 4 && chosen.stage === 1;
      if (outcome.result && !outlineAfterGoodParcels && !sameParcels) {
        alternatives.push(outcome.result, ...outcome.alternatives);
      }
      continue;
    }
    // Stage 4 after a declined stage 1 would repeat its reason.
    if (!(stage === 4 && !outcome.result && !site.result)) {
      trace.push(`stage ${stage}: ${outcome.reason}`);
    }
    if (outcome.result) {
      chosen = { result: outcome.result, stage };
      stageFlags = outcome.flags ?? [];
      lotVehicles = outcome.lotVehicles;
      alternatives.push(...outcome.alternatives);
    } else {
      lotVehicles ??= outcome.lotVehicles;
    }
  }
  const imageTooSmall =
    site.imageTooSmall && chosen != null && chosen.result === site.result;
  const flags: BoundaryReviewFlag[] = [...stageFlags];
  if (elsewhere && chosen?.result === site.result) {
    // Which of the two plots is the dealer's is the reviewer's call.
    flags.push("anchorOffLot");
  }
  const anchorParcel = anchorParcelOf(input);
  if (!anchorParcel && input.parcels.length > 0) {
    // Parcels cover the country without gaps: one missing at the point means
    // an incomplete answer, whatever the service says about its count (v18;
    // before, only an answer known to be capped was reported). The result
    // fell back to a weaker stage for want of data.
    flags.push("cadastreIncomplete");
    trace.push(
      input.parcelsTruncated
        ? "cadastre answer capped; the parcel at the point is missing"
        : "the cadastre answered without the parcel at the point",
    );
  }
  if (
    input.vehicles != null &&
    (chosen == null || chosen.stage >= 4) &&
    (lotVehicles ?? 0) < CASCADE_LIMITS.hullMinVehicles
  ) {
    // Vehicles were detected, but none form a lot at the point: often the
    // geocoded point is not where the dealership is.
    flags.push("noLotAtPoint");
  }
  let pointOffSite = false;
  if (chosen == null || chosen.stage >= 4) {
    const check = pointSiteCheck(input);
    if (check?.offSite) {
      // A wood or a field is no dealership, whatever its parcel: drop it and
      // look for the nearest lot instead.
      pointOffSite = true;
      flags.push("pointOffSite");
      trace.push(`point check: ${check.reason}`);
      if (chosen?.stage === 4) {
        alternatives.push(chosen.result);
        chosen = null;
      }
      const near = nearestLot(input);
      if (near) {
        chosen = { result: near.result, stage: near.stage };
        // The size of the lot now outlined, not of the dropped parcel's.
        lotVehicles = near.lotVehicles;
        trace.push(
          `point check: nearest vehicle lot ${Math.round(near.distanceM)} m away used instead; check that it is the dealership`,
        );
      } else {
        trace.push(
          `point check: no vehicle lot within ${POINT_SITE_LIMITS.nearestLotM} m; correct the position`,
        );
      }
    }
  }
  if (input.sourcesMissing) {
    flags.push("sourcesMissing");
    trace.push(
      "building footprints or cadastral addresses and land use did not answer; the outline was decided without them",
    );
  }
  if (chosen && !pointOffSite) {
    const checks = outlineChecks(input, chosen.result.polygon);
    flags.push(...checks.flags.filter((flag) => !flags.includes(flag)));
    trace.push(...checks.trace);
    if (checks.flags.includes("addressImprecise")) {
      const confidence = Math.min(
        chosen.result.confidence,
        OUTLINE_CHECK_LIMITS.impreciseConfidence,
      );
      chosen = { ...chosen, result: { ...chosen.result, confidence } };
    }
    // The run started at the address already when `moved` or `elsewhere`.
    const atAddress =
      moved || elsewhere
        ? null
        : biggerAddressSite(input, chosen.result.polygon, lotVehicles ?? 0);
    if (atAddress) {
      flags.push("addressElsewhere");
      trace.push(
        `a parcel with the dealership's house number ${Math.round(atAddress.distanceM)} m away holds a larger vehicle lot (${atAddress.lotVehicles}); check which one is the dealership`,
      );
      alternatives.unshift(atAddress.result);
    }
  } else if (input.anchorImprecise) {
    flags.push("addressImprecise");
  }
  return {
    result: chosen?.result ?? null,
    stage: chosen?.stage ?? null,
    trace,
    alternatives,
    ...(lotVehicles != null ? { lotVehicles } : {}),
    flags,
    ...(pointOffSite ? { pointOffSite } : {}),
    ...(imageTooSmall && !pointOffSite ? { imageTooSmall } : {}),
    ...(moved || elsewhere ? { anchor: (moved ?? elsewhere)!.anchor } : {}),
  };
}

/**
 * Adds the quality block every result carries. `vehiclesOutsideNearby` counts
 * vehicles within `outsideNearbyM` outside the result — a row of cars there
 * usually means a clipped lot and sends the result to review.
 * `sourceAgreement` is informational: the best overlap with an alternative
 * from a different dataset.
 */
export function finalizeCascadeResult(
  result: BoundaryResult,
  stage: CascadeStage,
  anchor: LonLat,
  alternatives: BoundaryResult[],
  trace: string[],
  parameters: RiskParameters,
  vehicles: LonLat[] | null = null,
  context: {
    /** Parcels at the site; vehicles on street-like ones are not counted outside. */
    parcels?: ParcelFeature[];
    lotVehicles?: number;
    flags?: BoundaryReviewFlag[];
    /** Traffic areas without street parcels (Bayern), as in `CascadeInput`. */
    isStreetAt?: (point: LonLat) => boolean;
    /** The site reaches beyond the image (`CascadeOutcome.imageTooSmall`). */
    imageTooSmall?: boolean;
  } = {},
): BoundaryResult {
  const rings = outerRings(result.polygon) as LonLat[][];
  // Every street-like parcel, field strips included: the cars at a kerb, or
  // on a strip beside the lot, are not a clipped lot. (Telling strips from
  // streets here made parallel footpath parcels count as strips and their
  // kerbside cars as outside vehicles.)
  const streets = (context.parcels ?? []).filter((parcel) =>
    isStreetParcel(parcel),
  );
  const inside = rings.some((ring) => contains(ring, anchor));
  const pointDistanceM = inside
    ? 0
    : Math.min(...rings.map((ring) => distanceToRingM(anchor, ring)));
  const pointRelation = inside
    ? "inside"
    : pointDistanceM <= parameters.boundaryNearPointDistanceM
      ? "near"
      : "outside";
  const compared = alternatives.filter(
    (other) => other.source !== "synthetic" && other.source !== result.source,
  );
  const sourceAgreement = compared.reduce(
    (best, other) =>
      Math.max(best, approximatePolygonIoU(result.polygon, other.polygon)),
    0,
  );
  const areaPlausibility =
    result.areaSqm >= CASCADE_LIMITS.minHullSqm &&
    result.areaSqm <= parameters.boundaryMaxAreaSqm
      ? 1
      : 0;
  const vehiclesOutsideNearby =
    vehicles == null || result.source === "synthetic"
      ? undefined
      : vehicles.filter(
          (v) =>
            !geometryContains(result.polygon, v) &&
            // Cars parked along the kerb are not a clipped lot.
            !streets.some((street) => parcelContains(street, v)) &&
            !(context.isStreetAt?.(v) ?? false) &&
            Math.min(...rings.map((ring) => distanceToRingM(v, ring))) <=
              CASCADE_LIMITS.outsideNearbyM,
        ).length;
  return {
    ...result,
    quality: {
      geometryValid: true,
      pointRelation,
      pointDistanceM,
      sourceAgreement,
      sourcesCompared: compared.length > 0,
      areaPlausibility,
      boundaryFit: result.role === "operationalLot" ? 1 : 0.5,
      reasons: [...trace],
      ...(vehiclesOutsideNearby != null ? { vehiclesOutsideNearby } : {}),
      ...(context.lotVehicles != null
        ? { lotVehicles: context.lotVehicles }
        : {}),
      ...(context.flags && context.flags.length > 0
        ? { reviewFlags: [...context.flags] }
        : {}),
      ...(context.imageTooSmall ? { possiblyIncomplete: true } : {}),
      requestedEngine: "cascade",
      usedEngine: "cascade",
      resultVersion: CASCADE_VERSION,
      cascadeStage: stage,
    },
  };
}
