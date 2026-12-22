import type { HailHistoryStation } from "./types";

/**
 * Which DWD station a hail history is shown for. Shared by the detail dialog
 * and the site report so both print the same station and the same figures.
 */

/**
 * Another nearby station whose record reaches later than this one's, the
 * latest first — offered when the shown station stopped observing early.
 */
export function newerStation(
  stations: readonly HailHistoryStation[],
  current: HailHistoryStation,
): HailHistoryStation | null {
  return (
    stations
      .filter(
        (s) =>
          s.stationId !== current.stationId && s.lastYear > current.lastYear,
      )
      .sort(
        (a, b) => b.lastYear - a.lastYear || a.distanceKm - b.distanceKm,
      )[0] ?? null
  );
}

/**
 * The station a hail history starts on: the nearest one (stations come
 * sorted by distance), unless another station in the search radius observed
 * later — then the one whose record ends latest, so a series that stopped
 * decades ago is not the headline figure.
 */
export function defaultHailStation(
  stations: readonly HailHistoryStation[],
): HailHistoryStation | null {
  const nearest = stations[0];
  if (!nearest) return null;
  return newerStation(stations, nearest) ?? nearest;
}
