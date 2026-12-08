import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { point as turfPoint } from "@turf/helpers";
import type { BoundaryResult } from "@shared/types";
import { isParkingDeck } from "../detection/roof-mask";
import type { StoredVehicles } from "./box-codec";

/**
 * The order of the two filters. The parking-deck rule counts the vehicles
 * on a roof, and which ones it sees depends on the order:
 * - `mask-first`: the roof mask on the whole capture, then the outline
 *   (the analysis, `recountVehicles`, and the threshold preview);
 * - `outline-first`: the outline, then the mask on what is left (the stock
 *   range the risk model reads, as the former `countVehiclesOverTime`).
 */
export type FilterOrder = "mask-first" | "outline-first";

export interface DerivedLot {
  /** Vehicles on the lot at each threshold. */
  counts: number[];
  /**
   * Per stored vehicle, the thresholds it is on the lot at, as a bitset
   * like `VehicleSweepBox.kept`; null where it is at none.
   */
  kept: (number[] | null)[];
}

/** Whether a sweep bitset holds threshold `index`. */
function has(kept: readonly number[], index: number): boolean {
  return (((kept[index >> 5] ?? 0) >>> (index & 31)) & 1) === 1;
}

/**
 * The vehicles of an image on the lot at every threshold: the stored
 * detections at that threshold, inside `outline` (all of them without
 * one), with those on roofs removed unless the roof is packed like a
 * parking deck. The same rules as `excludeRoofDetections` and
 * `filterDetectionToBoundary`, without the detector or the footprints.
 */
export function deriveOnLot(
  stored: StoredVehicles,
  thresholdCount: number,
  outline: BoundaryResult["polygon"] | null,
  order: FilterOrder = "mask-first",
): DerivedLot {
  const { vehicles, roofs } = stored;
  const feature = outline
    ? { type: "Feature" as const, properties: {}, geometry: outline }
    : null;
  const inside = vehicles.map((v) =>
    feature ? booleanPointInPolygon(turfPoint([v.lon, v.lat]), feature) : true,
  );
  const words = Math.ceil(thresholdCount / 32);
  const kept: (number[] | null)[] = vehicles.map(() => null);
  const counts: number[] = [];
  const perRoof = new Array<number>(roofs.length);
  for (let t = 0; t < thresholdCount; t++) {
    perRoof.fill(0);
    vehicles.forEach((v, i) => {
      if (v.roof < 0 || !has(v.kept, t)) return;
      if (order === "outline-first" && !inside[i]) return;
      perRoof[v.roof] += 1;
    });
    let count = 0;
    vehicles.forEach((v, i) => {
      if (!inside[i] || !has(v.kept, t)) return;
      if (v.roof >= 0 && !isParkingDeck(perRoof[v.roof], roofs[v.roof])) {
        return;
      }
      count += 1;
      const mask = (kept[i] ??= new Array<number>(words).fill(0));
      mask[t >> 5] = (mask[t >> 5] | (1 << (t & 31))) >>> 0;
    });
    counts.push(count);
  }
  return { counts, kept };
}
