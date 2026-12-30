/**
 * Short memory of imagery services that do not answer, so a batch does not
 * wait for the time-outs of a dead service at every site. In memory only.
 *
 * One place where a service failed says nothing about the next one: it is
 * skipped elsewhere only after it failed at two different places with no
 * tile from it in between. "Failed" means no answer, a server error or a
 * rate limit; a blank tile is an answer. A failure is only recorded when
 * another source answered meanwhile: with the network down every source
 * fails, and none of them must be passed over once it is back.
 */

const DOWN_MEMORY_MS = 2 * 60 * 1000;
const PLACES_FOR_DOWN = 2;

/** Source (its tile cache id) → place → when it failed there. */
const failures = new Map<string, Map<string, number>>();

/** About a square kilometre: the captures of one site share a place. */
function placeKey(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

export function recordSourceDown(
  sourceId: string,
  lat: number,
  lon: number,
): void {
  const places = failures.get(sourceId) ?? new Map<string, number>();
  places.set(placeKey(lat, lon), Date.now());
  failures.set(sourceId, places);
}

/** The service answered: whatever failed before is over. */
export function recordSourceUp(sourceId: string): void {
  failures.delete(sourceId);
}

/** Whether asking the source at a point would probably only cost time. */
export function isSourceDown(
  sourceId: string,
  lat: number,
  lon: number,
): boolean {
  const places = failures.get(sourceId);
  if (!places) return false;
  const since = Date.now() - DOWN_MEMORY_MS;
  for (const [place, at] of places) if (at <= since) places.delete(place);
  if (places.size === 0) failures.delete(sourceId);
  return places.size >= PLACES_FOR_DOWN || places.has(placeKey(lat, lon));
}

/** Forgets every failure (tests). */
export function forgetSourceFailures(): void {
  failures.clear();
}
