import { describe, expect, it } from "vitest";
import { toLaea } from "./laea";

/** Reference coordinates from PROJ (pyproj, EPSG:4326 -> EPSG:3035). */
const REF = [
  { lat: 48.4, lon: 9.99, x: 4320259.218529661, y: 2809613.9638276747 },
  { lat: 53.55, lon: 10.0, x: 4321000.0, y: 3382479.321202629 },
  { lat: 47.27, lon: 11.4, x: 4427014.3727001855, y: 2685047.6130401874 },
  { lat: 54.8, lon: 8.3, x: 4211642.803472444, y: 3522870.64331109 },
  { lat: 50.94, lon: 6.96, x: 4107390.0245108353, y: 3096506.825054217 },
  { lat: 52.0, lon: 10.0, x: 4321000.0, y: 3210000.0 },
  { lat: 49.0, lon: 14.5, x: 4650131.761878449, y: 2886372.435184942 },
];

describe("toLaea (EPSG:3035)", () => {
  it("matches PROJ to below 1 mm", () => {
    for (const r of REF) {
      const p = toLaea(r.lat, r.lon);
      expect(Math.abs(p.x - r.x)).toBeLessThan(0.001);
      expect(Math.abs(p.y - r.y)).toBeLessThan(0.001);
    }
  });
});
