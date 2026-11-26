import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import type { BuildingOverlay } from "@shared/building-overlay";
import { buildingSourceLines } from "./buildingSources";

// Echoes the key with its options, so the test reads what would be said.
const t = ((key: string, options?: Record<string, unknown>) =>
  options ? `${key} ${JSON.stringify(options)}` : key) as unknown as TFunction;

const ring: [number, number][] = [
  [13, 52],
  [13.001, 52],
  [13.001, 52.001],
  [13, 52],
];
const building = (
  source: "osm" | "bkg" | "state",
): BuildingOverlay["buildings"][number] => ({ ring, source, role: "roof" });
const canopy: BuildingOverlay["buildings"][number] = {
  ring,
  source: "heights",
  role: "canopy",
};

function overlay(changes: Partial<BuildingOverlay>): BuildingOverlay {
  return {
    buildings: [building("bkg")],
    sources: {
      tiles: "answered",
      state: "answered",
      osm: "answered",
      heights: "answered",
    },
    stateName: "Sachsen",
    attributions: [],
    vehiclesOnRoofs: 0,
    truncated: false,
    radiusM: 250,
    ...changes,
  };
}

describe("buildingSourceLines", () => {
  it("asks for a site, or says it is loading, before there are footprints", () => {
    expect(buildingSourceLines({ overlay: null, loading: false }, t)).toEqual([
      "map.buildings.needsSelection",
    ]);
    expect(buildingSourceLines({ overlay: null, loading: true }, t)).toEqual([
      "map.buildings.loading",
    ]);
  });

  it("counts the footprints and names only the sources that are drawn", () => {
    const lines = buildingSourceLines(
      {
        overlay: overlay({ buildings: [building("bkg"), building("state")] }),
        loading: false,
      },
      t,
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('"count":2');
    expect(lines[0]).toContain("map.buildings.source.bkg");
    expect(lines[0]).toContain("map.buildings.source.state");
    expect(lines[0]).not.toContain("map.buildings.source.osm");
  });

  it("says that the outlines are footprints, once there are some", () => {
    const lines = buildingSourceLines(
      { overlay: overlay({}), loading: false },
      t,
    );
    expect(lines[1]).toBe("map.buildings.footprintNote");
  });

  it("names the sources still loading", () => {
    const lines = buildingSourceLines(
      {
        overlay: overlay({
          sources: {
            tiles: "answered",
            state: "pending",
            osm: "pending",
            heights: "answered",
          },
        }),
        loading: true,
      },
      t,
    );
    expect(lines[2]).toContain("map.buildings.pendingSources");
    expect(lines[2]).toContain("map.buildings.stateService");
    expect(lines[2]).toContain("map.buildings.source.osm");
  });

  it("does not report a missing state service while the tiles answered", () => {
    const lines = buildingSourceLines(
      {
        overlay: overlay({
          sources: {
            tiles: "answered",
            state: "missing",
            osm: "answered",
            heights: "answered",
          },
        }),
        loading: false,
      },
      t,
    );
    expect(lines).toHaveLength(2);
  });

  it("reports missing official services, a missing OpenStreetMap and a capped answer", () => {
    const lines = buildingSourceLines(
      {
        overlay: overlay({
          buildings: [],
          sources: {
            tiles: "missing",
            state: "missing",
            osm: "missing",
            heights: "answered",
          },
          truncated: true,
        }),
        loading: false,
      },
      t,
    );
    expect(lines).toEqual([
      "map.buildings.none",
      "map.buildings.officialMissing",
      "map.buildings.osmMissing",
      "map.buildings.truncated",
    ]);
  });

  it("says when counted vehicles lie on the roofs drawn", () => {
    const lines = buildingSourceLines(
      { overlay: overlay({ vehiclesOnRoofs: 3 }), loading: false },
      t,
    );
    expect(lines[2]).toBe('map.buildings.vehiclesOnRoofs {"count":3}');
  });

  it("counts canopies apart from the footprints and says they are drawn", () => {
    const lines = buildingSourceLines(
      {
        overlay: overlay({ buildings: [building("bkg"), canopy, canopy] }),
        loading: false,
      },
      t,
    );
    expect(lines[0]).toContain('"count":1');
    expect(lines[0]).not.toContain("map.buildings.source.heights");
    expect(lines[1]).toBe('map.buildings.canopyNote {"count":2}');
  });

  it("names the height data while it loads and when it did not answer", () => {
    const pending = buildingSourceLines(
      {
        overlay: overlay({
          sources: {
            tiles: "answered",
            state: "answered",
            osm: "answered",
            heights: "pending",
          },
        }),
        loading: true,
      },
      t,
    );
    expect(pending[2]).toContain("map.buildings.source.heights");
    const missing = buildingSourceLines(
      {
        overlay: overlay({
          sources: {
            tiles: "answered",
            state: "answered",
            osm: "answered",
            heights: "missing",
          },
        }),
        loading: false,
      },
      t,
    );
    expect(missing).toContain("map.buildings.heightsMissing");
  });
});
