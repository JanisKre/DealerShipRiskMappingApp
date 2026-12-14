import { describe, expect, it } from "vitest";
import {
  degreesAround,
  EARTH_RADIUS_KM,
  EARTH_RADIUS_M,
  equirectangularKm,
  haversineKm,
  haversineM,
  KM_PER_DEGREE,
  metresPerDegreeLon,
  METRES_PER_DEGREE,
} from "./geo";

describe("geo constants", () => {
  it("names the metres per degree the app has always used", () => {
    expect(METRES_PER_DEGREE).toBe(111_320);
    // The literal 111.32 used in the hail code is the same double.
    expect(KM_PER_DEGREE).toBe(111.32);
    // 2π × WGS 84 equatorial radius / 360, rounded to ten metres.
    expect((2 * Math.PI * 6_378_137) / 360).toBeCloseTo(111_319.49, 2);
    expect(Math.round((2 * Math.PI * 6_378_137) / 3600) * 10).toBe(
      METRES_PER_DEGREE,
    );
    expect(EARTH_RADIUS_M).toBe(EARTH_RADIUS_KM * 1000);
  });

  it("shrinks a degree of longitude with the cosine of the latitude", () => {
    expect(metresPerDegreeLon(0)).toBe(METRES_PER_DEGREE);
    expect(metresPerDegreeLon(60)).toBeCloseTo(METRES_PER_DEGREE / 2, 6);
  });

  it("gives the same box as the expression it replaced, bit for bit", () => {
    for (const [lat, radiusM] of [
      [51.0133, 250],
      [47.27, 200],
      [54.9, 125.5],
      [-33.9, 1_000],
    ]) {
      expect(degreesAround(lat, radiusM)).toEqual({
        dLat: radiusM / 111_320,
        dLon: radiusM / (111_320 * Math.cos((lat * Math.PI) / 180)),
      });
    }
  });
});

describe("haversine", () => {
  it("is zero for one point and symmetric", () => {
    expect(haversineM(51, 13, 51, 13)).toBe(0);
    expect(haversineM(51, 13, 52, 14)).toBe(haversineM(52, 14, 51, 13));
  });

  it("measures known distances", () => {
    // Berlin Brandenburger Tor to Munich Marienplatz: about 503 km.
    expect(haversineKm(52.5163, 13.3777, 48.1374, 11.5755)).toBeCloseTo(
      503.4,
      0,
    );
    // One degree of latitude on the mean sphere.
    expect(haversineM(50, 10, 51, 10)).toBeCloseTo(
      (EARTH_RADIUS_M * Math.PI) / 180,
      6,
    );
    // Antipodes: half the circumference, no NaN from rounding.
    expect(haversineKm(0, 0, 0, 180)).toBeCloseTo(Math.PI * EARTH_RADIUS_KM, 6);
  });

  it("gives metres and kilometres from one formula", () => {
    const m = haversineM(48.78, 9.18, 48.79, 9.2);
    expect(haversineKm(48.78, 9.18, 48.79, 9.2)).toBeCloseTo(m / 1000, 12);
  });

  it("matches the formula it replaced in dedupe.ts, bit for bit", () => {
    const old = (
      lat1: number,
      lon1: number,
      lat2: number,
      lon2: number,
    ): number => {
      const R = 6_371_000;
      const toRad = (d: number): number => (d * Math.PI) / 180;
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
      return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
    };
    for (const [a, b, c, d] of [
      [51.0133, 13.792, 51.0141, 13.7935],
      [48.1374, 11.5755, 52.5163, 13.3777],
      [0, 0, 0, 180],
      [-33.9, 151.2, 40.7, -74],
    ]) {
      expect(haversineM(a, b, c, d)).toBe(old(a, b, c, d));
    }
  });
});

describe("equirectangularKm", () => {
  it("stays within 0.2 % of the haversine for short distances in Europe", () => {
    for (const [a, b, c, d] of [
      [51, 13, 51.3, 13.4],
      [48, 9, 48.8, 10.1],
      [54, 8, 53.2, 9.5],
    ]) {
      const ratio = equirectangularKm(a, b, c, d) / haversineKm(a, b, c, d);
      expect(Math.abs(ratio - 1)).toBeLessThan(0.002);
    }
  });

  it("matches the formula it replaced in hail-events.service.ts, bit for bit", () => {
    const old = (
      lat1: number,
      lon1: number,
      lat2: number,
      lon2: number,
    ): number => {
      const kx = 111.32 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
      return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * 111.32);
    };
    expect(equirectangularKm(50.1, 8.6, 50.3, 9.1)).toBe(
      old(50.1, 8.6, 50.3, 9.1),
    );
  });
});
