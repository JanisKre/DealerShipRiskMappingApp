/**
 * ETRS89 Lambert azimuthal equal-area projection (EPSG:3035), forward only,
 * on the GRS80 ellipsoid (Snyder 1987, oblique aspect). The hail model's
 * 2 km grid is defined in this projection. Agrees with PROJ to well below a
 * millimetre over Germany (see laea.test.ts).
 */
const A = 6378137;
const F = 1 / 298.257222101;
const E2 = 2 * F - F * F;
const E = Math.sqrt(E2);
const LAT0 = (52 * Math.PI) / 180;
const LON0 = (10 * Math.PI) / 180;
const FALSE_EASTING = 4321000;
const FALSE_NORTHING = 3210000;

function q(sinPhi: number): number {
  const es = E * sinPhi;
  return (
    (1 - E2) *
    (sinPhi / (1 - es * es) - (1 / (2 * E)) * Math.log((1 - es) / (1 + es)))
  );
}

const QP = q(1);
const RQ = A * Math.sqrt(QP / 2);
const BETA1 = Math.asin(q(Math.sin(LAT0)) / QP);
const D =
  (A * Math.cos(LAT0)) /
  (Math.sqrt(1 - E2 * Math.sin(LAT0) ** 2) * RQ * Math.cos(BETA1));

/** Longitude/latitude in degrees to EPSG:3035 metres. */
export function toLaea(lat: number, lon: number): { x: number; y: number } {
  const phi = (lat * Math.PI) / 180;
  const dLon = (lon * Math.PI) / 180 - LON0;
  const beta = Math.asin(q(Math.sin(phi)) / QP);
  const b =
    RQ *
    Math.sqrt(
      2 /
        (1 +
          Math.sin(BETA1) * Math.sin(beta) +
          Math.cos(BETA1) * Math.cos(beta) * Math.cos(dLon)),
    );
  return {
    x: FALSE_EASTING + b * D * Math.cos(beta) * Math.sin(dLon),
    y:
      FALSE_NORTHING +
      (b / D) *
        (Math.cos(BETA1) * Math.sin(beta) -
          Math.sin(BETA1) * Math.cos(beta) * Math.cos(dLon)),
  };
}
