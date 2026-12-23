import { describe, expect, it } from "vitest";
import { decodeMvtLayers, tileAt, tilePointToLonLat } from "./mvt";
import { encodeMvt } from "./mvt.fixture";

const SQUARE: [number, number][] = [
  [100, 100],
  [300, 100],
  [300, 250],
  [100, 250],
];
// Counter-clockwise on screen: a hole.
const HOLE: [number, number][] = [
  [150, 150],
  [150, 200],
  [250, 200],
  [250, 150],
];

describe("decodeMvtLayers", () => {
  it("reads the polygons and attributes of the wanted layer only", () => {
    const tile = encodeMvt([
      {
        name: "Verkehrsflaeche",
        features: [{ properties: { klasse: "Platz" }, rings: [SQUARE] }],
      },
      {
        name: "Gebaeudeflaeche",
        features: [
          {
            properties: { klasse: "Parkhaus", hoehe: 12, lage: "Auf" },
            rings: [SQUARE],
          },
        ],
      },
    ]);
    const layers = decodeMvtLayers(tile, new Set(["Gebaeudeflaeche"]));
    expect(layers).toHaveLength(1);
    expect(layers[0].extent).toBe(4096);
    expect(layers[0].features).toEqual([
      {
        properties: { klasse: "Parkhaus", hoehe: 12, lage: "Auf" },
        polygons: [{ ring: [...SQUARE, SQUARE[0]], holes: [] }],
      },
    ]);
  });

  it("reads point features next to the polygons", () => {
    const tile = encodeMvt([
      {
        name: "Adresse",
        features: [
          { properties: { hausnummer: "12" }, rings: [[[40, 50]]], type: 1 },
        ],
      },
    ]);
    const [layer] = decodeMvtLayers(tile, new Set(["Adresse"]));
    expect(layer.features).toEqual([]);
    expect(layer.points).toEqual([
      { properties: { hausnummer: "12" }, point: [40, 50] },
    ]);
  });

  it("assigns holes to their polygon and splits multipolygons", () => {
    const other: [number, number][] = SQUARE.map(([x, y]) => [x + 1000, y]);
    const tile = encodeMvt([
      {
        name: "Gebaeudeflaeche",
        features: [{ properties: {}, rings: [SQUARE, HOLE, other] }],
      },
    ]);
    const [feature] = decodeMvtLayers(tile, new Set(["Gebaeudeflaeche"]))[0]
      .features;
    expect(feature.polygons).toHaveLength(2);
    expect(feature.polygons[0].holes).toEqual([[...HOLE, HOLE[0]]]);
    expect(feature.polygons[1].holes).toEqual([]);
  });

  it("keeps coordinates in the tile's buffer (negative and beyond the extent)", () => {
    const ring: [number, number][] = [
      [-30, 4000],
      [50, 4000],
      [50, 4126],
      [-30, 4126],
    ];
    const tile = encodeMvt([
      {
        name: "Gebaeudeflaeche",
        features: [{ properties: {}, rings: [ring] }],
      },
    ]);
    const [feature] = decodeMvtLayers(tile, new Set(["Gebaeudeflaeche"]))[0]
      .features;
    expect(feature.polygons[0].ring[0]).toEqual([-30, 4000]);
    expect(feature.polygons[0].ring[2]).toEqual([50, 4126]);
  });

  it("skips features that are not polygons", () => {
    const tile = encodeMvt([
      {
        name: "Gebaeudeflaeche",
        features: [{ properties: {}, rings: [SQUARE], type: 2 }],
      },
    ]);
    expect(
      decodeMvtLayers(tile, new Set(["Gebaeudeflaeche"]))[0].features,
    ).toEqual([]);
  });

  it("ends in an error on damaged or foreign data instead of hanging", () => {
    const tile = encodeMvt([
      {
        name: "Gebaeudeflaeche",
        features: [{ properties: {}, rings: [SQUARE] }],
      },
    ]);
    const wanted = new Set(["Gebaeudeflaeche"]);
    // Cut in the middle of the layer.
    expect(() => decodeMvtLayers(tile.subarray(0, 20), wanted)).toThrow(/MVT/);
    // A length field pointing far beyond the buffer.
    expect(() =>
      decodeMvtLayers(new Uint8Array([0x1a, 0xff, 0xff, 0xff, 0x7f]), wanted),
    ).toThrow(/MVT/);
    // Still gzip-compressed.
    expect(() =>
      decodeMvtLayers(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]), wanted),
    ).toThrow(/MVT/);
    // An XML error page.
    expect(() =>
      decodeMvtLayers(
        new TextEncoder().encode("<?xml version='1.0'?>"),
        wanted,
      ),
    ).toThrow(/MVT/);
  });
});

describe("tile coordinates", () => {
  it("finds the tile of a point and converts its grid back to WGS84", () => {
    // Mannheim-Rheinau, the tile the service was probed with.
    const tile = tileAt(49.44685, 8.50731, 15);
    expect(tile).toEqual({ x: 17158, y: 11190 });
    const [west, north] = tilePointToLonLat([0, 0], { z: 15, ...tile }, 4096);
    const [east, south] = tilePointToLonLat(
      [4096, 4096],
      { z: 15, ...tile },
      4096,
    );
    expect(west).toBeLessThan(8.50731);
    expect(east).toBeGreaterThan(8.50731);
    expect(south).toBeLessThan(49.44685);
    expect(north).toBeGreaterThan(49.44685);
    // A z15 tile is 360° / 2^15 wide.
    expect(east - west).toBeCloseTo(360 / 2 ** 15, 9);
  });
});
