import type { AnalyzedDealership, BoundaryGeometry } from "@shared/types";
import type { ViewBounds } from "@renderer/lib/legendPresence";

/**
 * What the map draws: the locations the portfolio filters let through, plus
 * the selected one even when a filter hides it — a site picked in the list,
 * the chat or the review must never be invisible on the map.
 */
export function withSelected(
  visible: AnalyzedDealership[],
  all: AnalyzedDealership[],
  selectedId: string | null,
): AnalyzedDealership[] {
  if (!selectedId || visible.some((d) => d.id === selectedId)) return visible;
  const selected = all.find((d) => d.id === selectedId);
  return selected ? [...visible, selected] : visible;
}

/**
 * Locations whose boundary needs a check, in list order. Only those the map
 * shows: the review must not ask about a site a filter hides.
 */
export function boundaryReviewQueue(visible: AnalyzedDealership[]): string[] {
  return visible.filter((d) => d.boundary?.reviewRequired).map((d) => d.id);
}

/** Bounding box of a boundary as Leaflet `[[south, west], [north, east]]`. */
export function geometryBounds(
  geometry: BoundaryGeometry,
): [[number, number], [number, number]] | null {
  const rings =
    geometry.type === "Polygon"
      ? geometry.coordinates
      : geometry.coordinates.flat();
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;
  for (const ring of rings)
    for (const [lon, lat] of ring) {
      south = Math.min(south, lat);
      north = Math.max(north, lat);
      west = Math.min(west, lon);
      east = Math.max(east, lon);
    }
  return Number.isFinite(south)
    ? [
        [south, west],
        [north, east],
      ]
    : null;
}

/**
 * The location a tool for one site (the boundary editor's Parcels and
 * Address) works on while none is selected: of the locations whose outline
 * reaches into the map view, the one nearest to the view's centre. Null when
 * no outline is in view; the user then has to pick one.
 */
export function siteInView(
  sites: readonly AnalyzedDealership[],
  view: ViewBounds | null,
): string | null {
  if (!view) return null;
  const centreLat = (view.south + view.north) / 2;
  const centreLon = (view.west + view.east) / 2;
  // Degrees of longitude are shorter than degrees of latitude.
  const lonScale = Math.cos((centreLat * Math.PI) / 180);
  let nearest: { id: string; distance: number } | null = null;
  for (const site of sites) {
    if (!site.boundary || site.lat == null || site.lon == null) continue;
    const bounds = geometryBounds(site.boundary.polygon);
    if (!bounds) continue;
    const [[south, west], [north, east]] = bounds;
    const inView =
      south <= view.north &&
      north >= view.south &&
      west <= view.east &&
      east >= view.west;
    if (!inView) continue;
    const distance = Math.hypot(
      site.lat - centreLat,
      (site.lon - centreLon) * lonScale,
    );
    if (!nearest || distance < nearest.distance) {
      nearest = { id: site.id, distance };
    }
  }
  return nearest?.id ?? null;
}

/**
 * Whether every row the list shows is ticked. "Select all" and "Deselect all"
 * follow the visible rows (search and filters applied), not the whole book.
 */
export function allRowsSelected(
  selectedIds: ReadonlySet<string>,
  rowIds: readonly string[],
): boolean {
  return rowIds.length > 0 && rowIds.every((id) => selectedIds.has(id));
}

/**
 * Keeps the list order while a batch analysis runs (UW-04): rows already
 * shown stay where they are, rows that newly appear go to the end in their
 * sorted order. Without a previous order the sorted order is used.
 */
export function frozenOrder(
  previous: readonly string[] | null,
  sorted: readonly string[],
): string[] {
  if (!previous) return [...sorted];
  const present = new Set(sorted);
  const kept = previous.filter((id) => present.has(id));
  const known = new Set(kept);
  return [...kept, ...sorted.filter((id) => !known.has(id))];
}
