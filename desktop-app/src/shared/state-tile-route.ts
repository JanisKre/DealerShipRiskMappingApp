import {
  STATE_DOP_SERVICES,
  isGermanState,
  type ImageryCandidate,
} from "./imagery-sources";
import {
  STATE_DOP_ARCHIVES,
  archiveYears,
  candidateStateService,
} from "./state-dop-archive";

/**
 * The address of a state orthophoto tile on the app's own scheme. The map
 * loads state tiles through the main process, which answers 404 for a tile
 * without an image instead of the white one the service sends, so the layer
 * below stays visible (docs/imagery-sources.md, "Map"). An address names a
 * registered service by its state and variant and never carries a URL: the
 * page can only ask for tiles of the services the app knows.
 */

const ROUTE_ORIGIN = "app://bundle";
const ROUTE_PATH = "/state-tile/";

/**
 * How many levels below the requested one a tile may be put together from:
 * each is four times the tiles, two are 16.
 */
export const MAX_COMPOSE_DEPTH = 2;

const MAX_TILE_ZOOM = 22;

/** What of a candidate decides which service draws it. */
export type StateTileCandidate = Pick<
  ImageryCandidate,
  "kind" | "state" | "vintage" | "archive" | "endpoint" | "drawZoom"
>;

export interface StateTileRequest {
  candidate: StateTileCandidate;
  z: number;
  x: number;
  y: number;
}

/** The deeper levels known to hold a candidate's image where its own does not. */
export function deeperLevels(candidate: StateTileCandidate): readonly number[] {
  return candidate.endpoint === "alternate" && candidate.state
    ? (STATE_DOP_SERVICES[candidate.state]?.alternate?.drawZooms ?? [])
    : [];
}

/** Whether an address lies on the tile route (valid or not). */
export function isStateTileUrl(rawUrl: string): boolean {
  return rawUrl.startsWith(`${ROUTE_ORIGIN}${ROUTE_PATH}`);
}

/**
 * Leaflet template for the tiles of a state orthophoto. Null for every other
 * source, and for a service on its own WMTS grid (Sachsen): the map draws
 * that one itself, with a preview for the levels its server renders on
 * request, which one finished picture per tile could not show.
 */
export function stateTileRoute(candidate: ImageryCandidate): string | null {
  const { state, archive } = candidate;
  const service = candidateStateService(candidate);
  if (!state || !service || service.wmts) return null;
  // A year the service does not list is drawn from its current image.
  const vintage =
    candidate.vintage != null &&
    (archive ||
      STATE_DOP_SERVICES[state]?.vintages?.some(
        (v) => v.year === candidate.vintage,
      ))
      ? candidate.vintage
      : 0;
  const drawZoom =
    candidate.drawZoom != null &&
    deeperLevels(candidate).includes(candidate.drawZoom)
      ? candidate.drawZoom
      : 0;
  const endpoint = candidate.endpoint ?? "primary";
  return `${ROUTE_ORIGIN}${ROUTE_PATH}${state}/${endpoint}/${vintage}/${archive ? 1 : 0}/${drawZoom}/{z}/{x}/{y}`;
}

/** A plain decimal integer without sign or leading zeros, else null. */
function integer(text: string): number | null {
  return /^(?:0|[1-9]\d{0,7})$/.test(text) ? Number(text) : null;
}

/**
 * The tile an address asks for, or null for anything `stateTileRoute` does
 * not build. The page is not trusted: only registered services, their own
 * years and levels, and tiles that exist in the grid.
 */
export function parseStateTileUrl(rawUrl: string): StateTileRequest | null {
  const prefix = `${ROUTE_ORIGIN}${ROUTE_PATH}`;
  if (!rawUrl.startsWith(prefix)) return null;
  const segments = rawUrl.slice(prefix.length).split("/");
  if (segments.length !== 8) return null;
  const [state, endpoint, ...rest] = segments;
  const numbers = rest.map(integer);
  if (!isGermanState(state) || numbers.includes(null)) return null;
  const [vintage, archive, drawZoom, z, x, y] = numbers as number[];
  if (endpoint !== "primary" && endpoint !== "alternate") return null;
  if (archive > 1 || z > MAX_TILE_ZOOM || x >= 2 ** z || y >= 2 ** z)
    return null;

  const candidate: StateTileCandidate = {
    kind: "state-dop",
    state,
    ...(endpoint === "alternate" ? { endpoint } : {}),
    ...(vintage > 0 ? { vintage } : {}),
    ...(archive === 1 ? { archive: true } : {}),
    ...(drawZoom > 0 ? { drawZoom } : {}),
  };
  const service = STATE_DOP_SERVICES[state];
  if (archive === 1) {
    const years = STATE_DOP_ARCHIVES[state];
    if (endpoint !== "primary" || drawZoom > 0) return null;
    if (!years || !archiveYears(years).includes(vintage)) return null;
  } else {
    if (!service || service.wmts) return null;
    if (endpoint === "alternate" && !service.alternate) return null;
    if (vintage > 0 && !service.vintages?.some((v) => v.year === vintage))
      return null;
    if (drawZoom > 0 && !deeperLevels(candidate).includes(drawZoom))
      return null;
  }
  return { candidate, z, x, y };
}
