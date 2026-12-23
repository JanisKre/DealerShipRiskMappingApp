import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  decodeVehicles,
  encodeVehicles,
  VEHICLE_STORE_MAX_BYTES,
} from "./box-codec";

describe("stored vehicles", () => {
  it("come back as they were stored, also a very large lot", () => {
    const vehicles = Array.from({ length: 20_000 }, (_, i) => ({
      lon: 13 + i / 1e6,
      lat: 51,
      score: 0.5,
      kept: [1, 2, 3, 4, 5, 6, 7, 8],
      roof: -1,
      corners: [
        [13, 51],
        [13, 51],
        [13, 51],
        [13, 51],
      ] as [number, number][],
    }));
    const read = decodeVehicles(encodeVehicles({ vehicles, roofs: [] }));
    expect(read.vehicles).toHaveLength(20_000);
    expect(read.vehicles[7].lon).toBe(vehicles[7].lon);
  });

  it("are refused when they unpack beyond any lot", () => {
    const blob = deflateRawSync(Buffer.alloc(VEHICLE_STORE_MAX_BYTES + 1));
    expect(() => decodeVehicles(blob)).toThrow(/larger than/);
  });
});
