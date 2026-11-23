import { describe, expect, it } from "vitest";
import {
  BUILDING_OVERLAY_MAX_RADIUS_M,
  BUILDING_OVERLAY_MAX_WAIT_MS,
  BUILDING_OVERLAY_MIN_RADIUS_M,
  BuildingOverlayRequestSchema,
  MAX_BUILDING_OVERLAY_VEHICLES,
  buildingOverlayRadiusM,
} from "./building-overlay";
import { ipcRequest, ipcResponse } from "./ipc-schema";
import { IPC } from "./ipc-channels";

const request = {
  lat: 51.2,
  lon: 6.8,
  vehicles: [[6.8001, 51.2001]],
  have: ["tiles"],
  waitMs: 3_000,
  radiusM: 250,
};
const accepts = (changes: Record<string, unknown>): boolean =>
  BuildingOverlayRequestSchema.safeParse({ ...request, ...changes }).success;

describe("building overlay IPC", () => {
  it("is registered with its request and response schema", () => {
    expect(IPC.buildingOverlay).toBe("buildings:overlay");
    expect(ipcRequest["buildings:overlay"]).toBe(BuildingOverlayRequestSchema);
    expect(ipcResponse["buildings:overlay"]).toBeDefined();
  });

  it("accepts a site with its stored vehicle points", () => {
    expect(accepts({})).toBe(true);
  });

  it("rejects a wait or an area beyond what one lookup may ask for", () => {
    expect(accepts({ waitMs: BUILDING_OVERLAY_MAX_WAIT_MS + 1 })).toBe(false);
    expect(accepts({ radiusM: BUILDING_OVERLAY_MAX_RADIUS_M + 1 })).toBe(false);
    expect(accepts({ radiusM: BUILDING_OVERLAY_MIN_RADIUS_M - 1 })).toBe(false);
    expect(accepts({ have: ["cadastre"] })).toBe(false);
  });

  it("rejects coordinates out of range and oversized point lists", () => {
    expect(accepts({ lat: 91 })).toBe(false);
    expect(accepts({ vehicles: [[200, 51]] })).toBe(false);
    expect(
      accepts({
        vehicles: Array.from(
          { length: MAX_BUILDING_OVERLAY_VEHICLES + 1 },
          () => [6, 51],
        ),
      }),
    ).toBe(false);
  });
});

describe("buildingOverlayRadiusM", () => {
  it("covers a small lot with the smallest area", () => {
    expect(buildingOverlayRadiusM(51, 13, [[13.0003, 51.0002]])).toBe(
      BUILDING_OVERLAY_MIN_RADIUS_M,
    );
    expect(buildingOverlayRadiusM(51, 13, [])).toBe(
      BUILDING_OVERLAY_MIN_RADIUS_M,
    );
  });

  it("grows with the lot: its farthest point plus a margin", () => {
    // 300 m north of the point.
    const far: [number, number] = [13, 51 + 300 / 111_320];
    expect(buildingOverlayRadiusM(51, 13, [far])).toBe(360);
  });

  it("never asks for more than one lookup may cover", () => {
    expect(buildingOverlayRadiusM(51, 13, [[13.05, 51.05]])).toBe(
      BUILDING_OVERLAY_MAX_RADIUS_M,
    );
  });
});
