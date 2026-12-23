import { deflateRawSync, inflateRawSync } from "node:zlib";

/**
 * A vehicle the detector found on an archived image, before the outline
 * and the roof mask: what the image series keeps per image, so counts can
 * be derived for any threshold, outline or mask without the detector.
 */
export interface StoredVehicle {
  lon: number;
  lat: number;
  score: number;
  /**
   * Thresholds of the sweep the detector kept it at, as a bitset over the
   * scene's thresholds (32 per word), like `VehicleSweepBox.kept`.
   */
  kept: number[];
  /** Index into `StoredVehicles.roofs` of the roof it stands on; -1: none. */
  roof: number;
  /** Box corners as [lon, lat], for drawing. */
  corners?: [number, number][];
}

/** The vehicles of one image with the roofs they stand on. */
export interface StoredVehicles {
  vehicles: StoredVehicle[];
  /** Area of each roof a vehicle stands on, m² (the parking-deck rule). */
  roofs: number[];
}

const VERSION = 1;
/** Words in a kept bitset: up to 256 thresholds (`VehicleSweepSchema`). */
const MAX_WORDS = 8;
/**
 * Unpacked size of one image's vehicles. A vehicle takes at most 87 bytes,
 * so this is room for 700 000 of them; a lot has a few thousand. The blob
 * may come from a restored backup.
 */
export const VEHICLE_STORE_MAX_BYTES = 64 * 1024 * 1024;

/**
 * Packs the vehicles into a compact binary form (about 60 bytes each before
 * compression): coordinates as float64, corners as float32 offsets from
 * the centre, the bitset as uint32 words.
 */
export function encodeVehicles({ vehicles, roofs }: StoredVehicles): Buffer {
  const words = Math.max(1, ...vehicles.map((v) => v.kept.length));
  if (words > MAX_WORDS) throw new Error("Too many thresholds to store");
  if (roofs.length > 0x7fff) throw new Error("Too many roofs to store");
  const perVehicle = 8 + 8 + 4 + 2 + 1 + 4 * words;
  const withCorners = vehicles.filter((v) => v.corners?.length === 4).length;
  const size =
    1 +
    1 +
    4 +
    2 +
    4 * roofs.length +
    perVehicle * vehicles.length +
    32 * withCorners;
  const buffer = Buffer.alloc(size);
  let at = 0;
  at = buffer.writeUInt8(VERSION, at);
  at = buffer.writeUInt8(words, at);
  at = buffer.writeUInt32LE(vehicles.length, at);
  at = buffer.writeUInt16LE(roofs.length, at);
  for (const area of roofs) at = buffer.writeFloatLE(area, at);
  for (const v of vehicles) {
    if (v.roof >= roofs.length) throw new Error("Vehicle on an unknown roof");
    at = buffer.writeDoubleLE(v.lon, at);
    at = buffer.writeDoubleLE(v.lat, at);
    at = buffer.writeFloatLE(v.score, at);
    at = buffer.writeInt16LE(v.roof, at);
    const corners = v.corners?.length === 4 ? v.corners : null;
    at = buffer.writeUInt8(corners ? 1 : 0, at);
    for (let w = 0; w < words; w++) {
      at = buffer.writeUInt32LE((v.kept[w] ?? 0) >>> 0, at);
    }
    if (corners) {
      for (const [lon, lat] of corners) {
        at = buffer.writeFloatLE(lon - v.lon, at);
        at = buffer.writeFloatLE(lat - v.lat, at);
      }
    }
  }
  return deflateRawSync(buffer);
}

/** Reads what `encodeVehicles` wrote. Throws on a damaged or unknown blob. */
export function decodeVehicles(blob: Uint8Array): StoredVehicles {
  const buffer = inflateRawSync(blob, {
    maxOutputLength: VEHICLE_STORE_MAX_BYTES,
  });
  let at = 0;
  const version = buffer.readUInt8(at++);
  if (version !== VERSION) throw new Error(`Unknown vehicle store ${version}`);
  const words = buffer.readUInt8(at++);
  if (words < 1 || words > MAX_WORDS) throw new Error("Damaged vehicle store");
  const count = buffer.readUInt32LE(at);
  at += 4;
  const roofCount = buffer.readUInt16LE(at);
  at += 2;
  const roofs: number[] = [];
  for (let i = 0; i < roofCount; i++, at += 4)
    roofs.push(buffer.readFloatLE(at));
  const vehicles: StoredVehicle[] = [];
  for (let i = 0; i < count; i++) {
    const lon = buffer.readDoubleLE(at);
    const lat = buffer.readDoubleLE(at + 8);
    const score = buffer.readFloatLE(at + 16);
    const roof = buffer.readInt16LE(at + 20);
    const hasCorners = buffer.readUInt8(at + 22) === 1;
    at += 23;
    const kept: number[] = [];
    for (let w = 0; w < words; w++, at += 4) kept.push(buffer.readUInt32LE(at));
    const vehicle: StoredVehicle = { lon, lat, score, kept, roof };
    if (hasCorners) {
      const corners: [number, number][] = [];
      for (let c = 0; c < 4; c++, at += 8) {
        corners.push([
          lon + buffer.readFloatLE(at),
          lat + buffer.readFloatLE(at + 4),
        ]);
      }
      vehicle.corners = corners;
    }
    if (roof >= roofCount) throw new Error("Damaged vehicle store");
    vehicles.push(vehicle);
  }
  if (at !== buffer.length) throw new Error("Damaged vehicle store");
  return { vehicles, roofs };
}
