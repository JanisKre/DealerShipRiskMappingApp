/**
 * Distances and degree-to-metre conversions for lon/lat coordinates, in one
 * place. Dependency-free, so the renderer and the main process share it.
 *
 * Two earth models are in use, on purpose:
 *
 * - **Great-circle distances** (`haversineM`, `haversineKm`) use the mean
 *   earth radius of 6,371 km. Good to about 0.5 % anywhere on earth.
 * - **Local planar work** (boxes around a point, projecting a site onto a
 *   metre grid, rasters) uses `METRES_PER_DEGREE` = 111,320 m per degree:
 *   2π × 6,378,137 m (the WGS 84 equatorial radius) / 360 = 111,319.49 m,
 *   rounded to ten metres. A degree of latitude is really 110,574 m at the equator and
 *   111,694 m at the poles (111,229 m at 51° N), so this is good to about
 *   0.5 % too; at lot scale (a few hundred metres) the error is well under
 *   the accuracy of the cadastre and the imagery. A degree of longitude is
 *   `METRES_PER_DEGREE × cos(latitude)` (`metresPerDegreeLon`).
 *
 * Changing either constant moves every tuned boundary threshold a little;
 * measure on the frozen benchmark first (docs/boundary-model.md).
 */

/** Mean earth radius in metres (the sphere of the haversine distances). */
export const EARTH_RADIUS_M = 6_371_000;
/** Mean earth radius in kilometres. */
export const EARTH_RADIUS_KM = 6_371;

/**
 * Metres per degree of latitude, and per degree of longitude at the
 * equator, for local planar approximations. See the module comment.
 */
export const METRES_PER_DEGREE = 111_320;
/** `METRES_PER_DEGREE` in kilometres (exactly the double nearest 111.32). */
export const KM_PER_DEGREE = METRES_PER_DEGREE / 1000;

/** Metres per degree of longitude at a latitude (degrees). */
export function metresPerDegreeLon(lat: number): number {
  return METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
}

/**
 * Half the side of a square of `radiusM` around a point at `lat`, in
 * degrees of latitude and longitude: the search box of a WFS or WMS
 * request.
 */
export function degreesAround(
  lat: number,
  radiusM: number,
): { dLat: number; dLon: number } {
  return {
    dLat: radiusM / METRES_PER_DEGREE,
    dLon: radiusM / metresPerDegreeLon(lat),
  };
}

/** Central angle between two points in radians (haversine formula). */
function centralAngle(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (d: number): number => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  // Rounding can push `a` a hair above 1 for antipodal points.
  return 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Great-circle distance in metres (haversine, mean earth radius). */
export function haversineM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  return EARTH_RADIUS_M * centralAngle(lat1, lon1, lat2, lon2);
}

/** Great-circle distance in kilometres (haversine, mean earth radius). */
export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  return EARTH_RADIUS_KM * centralAngle(lat1, lon1, lat2, lon2);
}

/**
 * Planar ("equirectangular") distance in kilometres at the mean latitude of
 * the two points, with `KM_PER_DEGREE`. Cheaper than the haversine (one
 * cosine, no inverse sine) and within about 0.2 % of it below 100 km in
 * Europe, most of which is the equatorial radius behind `KM_PER_DEGREE`
 * (0.11 % above the mean radius). Used where many short distances are
 * compared, such as linking radar hail cells into tracks.
 */
export function equirectangularKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const kx = KM_PER_DEGREE * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  return Math.hypot((lon2 - lon1) * kx, (lat2 - lat1) * KM_PER_DEGREE);
}
