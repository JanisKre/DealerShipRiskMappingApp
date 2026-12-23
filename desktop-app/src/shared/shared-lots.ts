import { area } from "@turf/area";
import { feature, featureCollection } from "@turf/helpers";
import { intersect } from "@turf/intersect";
import { geometryAreaSqm, geometryBbox } from "./boundary-geometry-utils";
import { isDeclined } from "./review-scope";
import { summedVehicles } from "./risk-math";
import type { AnalyzedDealership } from "./types";

/**
 * Sites whose boundaries cover the same lot. Two dealers at neighbouring
 * addresses can both get the parcel they stand on, and with it the same
 * vehicles: each figure is right for its site, but the sum over both counts
 * the lot twice. Which site the vehicles belong to is not visible from
 * above, so nothing is taken out of the sums; the sites are sent to review
 * and the reports name the double count (docs/risk-model.md).
 */

/** Share of the smaller lot that must lie in the other one. */
export const SHARED_LOT_MIN_SHARE = 0.5;

type Bbox = [number, number, number, number];
const bboxes = new WeakMap<object, Bbox>();

function bboxOf(d: AnalyzedDealership): Bbox {
  const geometry = d.boundary!.polygon;
  let box = bboxes.get(geometry);
  if (!box) bboxes.set(geometry, (box = geometryBbox(geometry)));
  return box;
}

function sharesLot(a: AnalyzedDealership, b: AnalyzedDealership): boolean {
  const [aw, as, ae, an] = bboxOf(a);
  const [bw, bs, be, bn] = bboxOf(b);
  if (aw >= be || bw >= ae || as >= bn || bs >= an) return false;
  const [p, q] = [a.boundary!.polygon, b.boundary!.polygon];
  const smaller = Math.min(geometryAreaSqm(p), geometryAreaSqm(q));
  if (!(smaller > 0)) return false;
  try {
    const common = intersect(featureCollection([feature(p), feature(q)]));
    return common != null && area(common) / smaller >= SHARED_LOT_MIN_SHARE;
  } catch {
    // A self-crossing hand-drawn outline: no statement about the overlap.
    return false;
  }
}

const results = new WeakMap<
  readonly AnalyzedDealership[],
  ReadonlyMap<string, readonly AnalyzedDealership[]>
>();

/**
 * The sites on the same lot, per site id; sites on a lot of their own are
 * missing. Left out are declined sites (in no sum), fallback circles (no
 * real lot, reviewed anyway) and pairs whose vehicles were both entered by
 * hand: there the user has already split them.
 */
export function sharedLots(
  sites: readonly AnalyzedDealership[],
): ReadonlyMap<string, readonly AnalyzedDealership[]> {
  const known = results.get(sites);
  if (known) return known;
  const lots = sites.filter(
    (d) =>
      d.risk != null &&
      d.boundary != null &&
      d.boundary.source !== "synthetic" &&
      !isDeclined(d),
  );
  const manual = (d: AnalyzedDealership): boolean =>
    d.detection?.manualVehicleCount != null;
  const found = new Map<string, AnalyzedDealership[]>();
  const add = (d: AnalyzedDealership, other: AnalyzedDealership): void => {
    const others = found.get(d.id);
    if (others) others.push(other);
    else found.set(d.id, [other]);
  };
  for (let i = 0; i < lots.length; i++)
    for (let j = i + 1; j < lots.length; j++) {
      const [a, b] = [lots[i], lots[j]];
      if ((manual(a) && manual(b)) || !sharesLot(a, b)) continue;
      add(a, b);
      add(b, a);
    }
  results.set(sites, found);
  return found;
}

/**
 * How many sites share a lot and how many of their vehicles are in the sums
 * more than once: per group everything beyond its largest count.
 */
export function sharedLotTotals(sites: readonly AnalyzedDealership[]): {
  sites: number;
  vehicles: number;
} {
  const shared = sharedLots(sites);
  const byId = new Map(sites.map((d) => [d.id, d]));
  const seen = new Set<string>();
  let vehicles = 0;
  for (const start of shared.keys()) {
    if (seen.has(start)) continue;
    seen.add(start);
    const group = [start];
    for (const id of group)
      for (const other of shared.get(id) ?? [])
        if (!seen.has(other.id)) {
          seen.add(other.id);
          group.push(other.id);
        }
    const counts = group.map((id) => summedVehicles(byId.get(id)!));
    vehicles += counts.reduce((a, b) => a + b, 0) - Math.max(...counts);
  }
  return { sites: shared.size, vehicles };
}
