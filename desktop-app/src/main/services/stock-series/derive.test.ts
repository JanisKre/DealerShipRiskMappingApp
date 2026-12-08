import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { point as turfPoint } from "@turf/helpers";
import { describe, expect, it } from "vitest";
import type { BoundaryResult, DetectionResult } from "@shared/types";
import {
  excludeRoofDetections,
  roofAssignments,
  type RoofFootprint,
} from "../detection/roof-mask";
import {
  decodeVehicles,
  encodeVehicles,
  type StoredVehicles,
} from "./box-codec";
import { deriveEdgeBand, deriveOnLot, distanceToOutlineM } from "./derive";

const LAT = 51.0;
const LON = 7.0;
const M_LAT = 1 / 111_320;
const M_LON = 1 / (111_320 * Math.cos((LAT * Math.PI) / 180));

/** A square of `side` metres with its south-west corner `east`/`north` m off. */
function square(east: number, north: number, side: number): [number, number][] {
  const [x, y] = [LON + east * M_LON, LAT + north * M_LAT];
  const [dx, dy] = [side * M_LON, side * M_LAT];
  return [
    [x, y],
    [x + dx, y],
    [x + dx, y + dy],
    [x, y + dy],
    [x, y],
  ];
}

const at = (east: number, north: number): [number, number] => [
  LON + east * M_LON,
  LAT + north * M_LAT,
];

/** A small roof with three fixtures, a packed deck and open ground. */
function scene(): {
  roofs: RoofFootprint[];
  points: { lonLat: [number, number]; score: number }[];
} {
  const points: { lonLat: [number, number]; score: number }[] = [];
  // Roof 0, 20 × 20 m: three detections well inside (fixtures).
  for (const [e, n] of [
    [5, 5],
    [10, 10],
    [15, 15],
  ])
    points.push({ lonLat: at(e, n), score: 0.3 + e / 100 });
  // Roof 1, 30 × 30 m = 900 m²: 20 detections, 45 m² each (a deck).
  for (let i = 0; i < 20; i++) {
    points.push({
      lonLat: at(53 + (i % 5) * 5, 53 + Math.floor(i / 5) * 5),
      score: 0.2 + (i % 7) / 10,
    });
  }
  // Open ground.
  for (let i = 0; i < 10; i++) {
    points.push({ lonLat: at(-30 + i * 3, -20), score: 0.15 + i / 15 });
  }
  return { roofs: [square(0, 0, 20), square(50, 50, 30)], points };
}

const THRESHOLDS = [0.1, 0.3, 0.5, 0.7];

function stored(): StoredVehicles {
  const { roofs, points } = scene();
  const { roofByPoint, areas } = roofAssignments(
    points.map((p) => p.lonLat),
    roofs,
  );
  return {
    roofs: areas,
    vehicles: points.map((p, i) => ({
      lon: p.lonLat[0],
      lat: p.lonLat[1],
      score: p.score,
      roof: roofByPoint[i],
      kept: [
        THRESHOLDS.reduce(
          (mask, threshold, t) =>
            p.score >= threshold ? mask | (1 << t) : mask,
          0,
        ),
      ],
    })),
  };
}

/** The detection the analysis would hold at one threshold. */
function detectionAt(threshold: number): DetectionResult {
  const boxes = scene()
    .points.filter((p) => p.score >= threshold)
    .map((p) => ({
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      score: p.score,
      lon: p.lonLat[0],
      lat: p.lonLat[1],
    }));
  return {
    vehicleCount: boxes.length,
    confidence: 0.5,
    model: "test",
    boxes,
  };
}

const outline: BoundaryResult["polygon"] = {
  type: "Polygon",
  // Takes the small roof, half the deck and part of the open ground.
  coordinates: [
    [at(-10, -30), at(65, -30), at(65, 90), at(-10, 90), at(-10, -30)],
  ],
};

function insideOutline(d: DetectionResult): number {
  return (d.boxes ?? []).filter((b) =>
    booleanPointInPolygon(turfPoint([b.lon!, b.lat!]), {
      type: "Feature",
      properties: {},
      geometry: outline,
    }),
  ).length;
}

describe("vehicle store codec", () => {
  it("round-trips vehicles, roofs and corners", () => {
    const original = stored();
    original.vehicles[0].corners = [at(4, 4), at(6, 4), at(6, 6), at(4, 6)];
    const decoded = decodeVehicles(encodeVehicles(original));
    expect(decoded.roofs).toHaveLength(original.roofs.length);
    decoded.roofs.forEach((area, i) =>
      expect(area).toBeCloseTo(original.roofs[i], 1),
    );
    expect(decoded.vehicles).toHaveLength(original.vehicles.length);
    decoded.vehicles.forEach((v, i) => {
      const o = original.vehicles[i];
      expect(v.lon).toBe(o.lon);
      expect(v.lat).toBe(o.lat);
      expect(v.score).toBeCloseTo(o.score, 5);
      expect(v.roof).toBe(o.roof);
      expect(v.kept).toEqual(o.kept);
    });
    decoded.vehicles[0].corners!.forEach(([lon, lat], c) => {
      expect(lon).toBeCloseTo(original.vehicles[0].corners![c][0], 9);
      expect(lat).toBeCloseTo(original.vehicles[0].corners![c][1], 9);
    });
    expect(decoded.vehicles[1].corners).toBeUndefined();
  });

  it("rejects a damaged store", () => {
    const blob = encodeVehicles(stored());
    expect(() => decodeVehicles(blob.subarray(0, blob.length - 4))).toThrow();
    expect(() => decodeVehicles(Buffer.from([1, 2, 3]))).toThrow();
  });
});

describe("deriveOnLot", () => {
  it("equals the roof mask and the outline filter of the analysis", () => {
    const { roofs } = scene();
    const derived = deriveOnLot(stored(), THRESHOLDS.length, outline);
    THRESHOLDS.forEach((threshold, t) => {
      const masked = excludeRoofDetections(detectionAt(threshold), roofs);
      expect(derived.counts[t]).toBe(insideOutline(masked));
    });
  });

  it("applies the parking-deck rule to the vehicles inside first", () => {
    const { roofs } = scene();
    const derived = deriveOnLot(
      stored(),
      THRESHOLDS.length,
      outline,
      "outline-first",
    );
    THRESHOLDS.forEach((threshold, t) => {
      const raw = detectionAt(threshold);
      const clipped: DetectionResult = {
        ...raw,
        boxes: raw.boxes!.filter((b) =>
          booleanPointInPolygon(turfPoint([b.lon!, b.lat!]), {
            type: "Feature",
            properties: {},
            geometry: outline,
          }),
        ),
      };
      const masked = excludeRoofDetections(clipped, roofs);
      expect(derived.counts[t]).toBe(masked.boxes!.length);
    });
  });

  it("keeps the deck at a low threshold and drops it where it thins out", () => {
    const derived = deriveOnLot(stored(), THRESHOLDS.length, null);
    // 0.1: 20 deck + 10 ground; the three fixtures removed.
    expect(derived.counts[0]).toBe(30);
    // Fewer than 15 on the deck at 0.5: the roof rule removes them all.
    expect(derived.counts[2]).toBeLessThan(10);
  });

  it("marks each vehicle with the thresholds it is on the lot at", () => {
    const derived = deriveOnLot(stored(), THRESHOLDS.length, null);
    const total = THRESHOLDS.map(
      (_, t) =>
        derived.kept.filter((k) => k != null && ((k[0] >>> t) & 1) === 1)
          .length,
    );
    expect(total).toEqual(derived.counts);
    // The roof fixtures are never on the lot.
    expect(derived.kept.slice(0, 3)).toEqual([null, null, null]);
  });
});

describe("edge band", () => {
  // A 40 × 40 m lot; vehicles 1 m inside, 1 m outside, and deep inside.
  const lot: BoundaryResult["polygon"] = {
    type: "Polygon",
    coordinates: [square(100, 100, 40)],
  };
  const vehicles: StoredVehicles = {
    roofs: [],
    vehicles: [
      [101, 120],
      [99, 120],
      [120, 120],
      [120, 141],
    ].map(([e, n]) => ({
      lon: at(e, n)[0],
      lat: at(e, n)[1],
      score: 0.5,
      kept: [0b1],
      roof: -1,
    })),
  };

  it("measures the distance to the outline in metres", () => {
    expect(distanceToOutlineM(...at(101, 120), lot)).toBeCloseTo(1, 1);
    expect(distanceToOutlineM(...at(120, 120), lot)).toBeCloseTo(20, 1);
  });

  it("counts edge vehicles out when shrunk and in when grown", () => {
    expect(deriveOnLot(vehicles, 1, lot).counts).toEqual([2]);
    expect(deriveEdgeBand(vehicles, 1, lot, 2)).toEqual({
      low: [1],
      high: [4],
    });
    // A tighter margin than the offsets leaves the count as it is.
    expect(deriveEdgeBand(vehicles, 1, lot, 0.5)).toEqual({
      low: [2],
      high: [2],
    });
  });
});
