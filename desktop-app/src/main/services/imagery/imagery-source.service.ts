import { buildTileUrl, DETECTION_ZOOM } from "@shared/constants";
import {
  alternateEndpoint,
  buildStateTileUrl,
  customImageryCandidate,
  DETECTION_MAX_RESOLUTION_M,
  FLIGHT_INDEX_SILENT_NOTE,
  IMAGERY_MIN_SELECTION_ZOOM,
  IMAGERY_TOLERANCE_DAYS,
  isGermanState,
  lat2tileExact,
  lon2tileExact,
  ownSourceGapNote,
  parseStateFlightDate,
  rankImagery,
  resolveStateService,
  selectImagery,
  stateAttribution,
  stateImageryDrawableAt,
  STATE_DOP_SERVICES,
  type GermanState,
  type ImageryCandidate,
  type ImageryGap,
  type ImagerySelection,
  type OwnSourceGap,
  wmtsTileParts,
  type WmtsTilePart,
} from "@shared/imagery-sources";
import {
  STATE_CADASTRE_SERVICES,
  type StateCadastreService,
} from "@shared/cadastre-sources";
import { buildWaybackTileUrl } from "@shared/imagery-wayback";
import {
  archiveCandidate,
  archiveInfoUrl,
  archivesAt,
  candidateStateService,
  parseArchiveFlights,
} from "@shared/state-dop-archive";
import { deeperLevels, MAX_COMPOSE_DEPTH } from "@shared/state-tile-route";
import { isUsableTileTemplate } from "@shared/tile-template";
import { cached, cacheKeyFragment, TTL } from "../core/cache.service";
import { customImageryCoverage } from "./custom-imagery.service";
import {
  fetchWithResilience,
  type HttpRequestOptions,
  readJsonLimited,
  readTextLimited,
} from "../core/http.service";
import { getEsriImageryMetadata } from "./imagery-metadata.service";
import { currentAbortSignal } from "../analysis/job-signal";
import { statesForPoint } from "../geodata/alkis-endpoints";
import { getSettings } from "../core/settings.service";
import { isSourceDown } from "./source-health";
import { loadTile } from "./tile-load";

/**
 * Per-location choice of aerial imagery (Esri vs. state orthophoto) for the
 * map and for vehicle detection. The decision rule itself lives in
 * shared/imagery-sources.ts; this service gathers the dated candidates.
 */

const BKG_INFO_URL = "https://sgx.geodatenzentrum.de/wms_info";
const ESRI_ATTRIBUTION = "© Esri World Imagery";
/** A lookup that ran out of time is not repeated: every site waits for it. */
const LOOKUP_REQUEST = { retryTimeouts: false } as const;
/**
 * The flight index names the state, so it gets one quick repeat (13 s in
 * all). For a minute after a failure it is asked once and briefly: a batch
 * or a panned map does not wait for a dead index at every place.
 */
const INDEX_REQUEST = {
  timeoutMs: 6_000,
  bodyIdleTimeoutMs: 6_000,
  retries: 1,
} as const;
const INDEX_REQUEST_AFTER_FAILURE = {
  ...INDEX_REQUEST,
  timeoutMs: 3_000,
  retries: 0,
} as const;
const INDEX_FAILURE_MEMORY_MS = 60_000;
let indexFailedAt: number | null = null;
/** Flight dates asked of several possible states at once. */
const DERIVED_DATE_REQUEST = { timeoutMs: 5_000, retries: 0 } as const;

export interface BkgFlightInfo {
  state: GermanState;
  /** ISO date of the orthophoto flight covering the point. */
  flightDate: string;
}

/**
 * Flight date and state of the official orthophoto at a point, from the
 * BKG's freely accessible DOP index (one ~1 km² record per image block).
 * Null where it has no record (outside Germany), "unreachable" when it gave
 * no answer: that says nothing about the place.
 */
export async function getBkgFlightInfo(
  lat: number,
  lon: number,
): Promise<BkgFlightInfo | null | "unreachable"> {
  const key = `bkg-dop-info:${lat.toFixed(3)},${lon.toFixed(3)}`;
  try {
    return await cached(key, TTL.imageryMetadata, async () => {
      const d = 0.001;
      const params = new URLSearchParams({
        SERVICE: "WMS",
        VERSION: "1.3.0",
        REQUEST: "GetFeatureInfo",
        LAYERS: "dop",
        QUERY_LAYERS: "dop",
        STYLES: "",
        // WMS 1.3.0 + EPSG:4326 uses lat,lon axis order.
        CRS: "EPSG:4326",
        BBOX: `${lat - d},${lon - d},${lat + d},${lon + d}`,
        WIDTH: "101",
        HEIGHT: "101",
        I: "50",
        J: "50",
        INFO_FORMAT: "application/json",
        FEATURE_COUNT: "1",
      });
      const res = await fetchWithResilience(
        `${BKG_INFO_URL}?${params}`,
        {},
        indexFailedAt != null &&
          Date.now() - indexFailedAt < INDEX_FAILURE_MEMORY_MS
          ? INDEX_REQUEST_AFTER_FAILURE
          : INDEX_REQUEST,
      );
      if (!res.ok) throw new Error(`BKG DOP info ${res.status}`);
      const json = await readJsonLimited(res);
      // An error report is no "no record", and must not be kept as one.
      if (!Array.isArray((json as { features?: unknown } | null)?.features))
        throw new Error("BKG DOP info without a feature list");
      indexFailedAt = null;
      return parseBkgFlightInfo(json);
    });
  } catch (error) {
    // A cancelled job says nothing about the index.
    if (!currentAbortSignal()?.aborted) {
      indexFailedAt = Date.now();
      console.warn(
        "[imagery] The BKG flight index did not answer; the state is derived from the location:",
        error instanceof Error ? error.message : error,
      );
    }
    return "unreachable";
  }
}

/**
 * The states a point can lie in, from the rough boxes of the cadastre
 * services: several near a border, the smallest box first (a city-state lies
 * inside its neighbour's box). Saarland has no parcel map, so its box comes
 * from the parcel services.
 */
export function possibleStates(lat: number, lon: number): GermanState[] {
  const boxes = Object.values(STATE_CADASTRE_SERVICES).filter(
    ({ bounds: [[south, west], [north, east]] }) =>
      lat >= south && lat <= north && lon >= west && lon <= east,
  );
  const area = ({
    bounds: [[south, west], [north, east]],
  }: StateCadastreService): number => (north - south) * (east - west);
  const states = boxes
    .sort((a, b) => area(a) - area(b))
    .map(({ state }) => state);
  return statesForPoint(lat, lon).includes("Saarland")
    ? ["SL", ...states]
    : states;
}

/**
 * The state orthophotos to consider at a point: the one the BKG index names
 * or, when the index does not answer, those of every state the point can lie
 * in. The latter are undated unless the state's own flight-date layer
 * answers. A wrong neighbour's service answers blank there, and the capture
 * and the map go on to the next.
 */
async function stateCandidates(
  lat: number,
  lon: number,
  zoom: number,
): Promise<ImageryCandidate[]> {
  const info = await getBkgFlightInfo(lat, lon);
  if (info === "unreachable") {
    const found = await Promise.all(
      possibleStates(lat, lon).map(async (state) =>
        derivedStateCandidate(
          state,
          zoom,
          await getStateFlightDate(state, lat, lon, DERIVED_DATE_REQUEST),
        ),
      ),
    );
    return found.filter((c): c is ImageryCandidate => c != null);
  }
  if (!info) return [];
  const date = await getStateFlightDate(info.state, lat, lon);
  const candidate = stateCandidate(info, zoom, date);
  return candidate ? [candidate] : [];
}

export function parseBkgFlightInfo(json: unknown): BkgFlightInfo | null {
  const features = (json as { features?: unknown } | null)?.features;
  if (!Array.isArray(features) || features.length === 0) return null;
  const props = (features[0] as { properties?: Record<string, unknown> })
    ?.properties;
  const state = props?.land;
  const flightDate = props?.bildflug;
  if (!isGermanState(state)) return null;
  if (typeof flightDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(flightDate))
    return null;
  return { state, flightDate };
}

async function esriCandidate(
  lat: number,
  lon: number,
  zoom: number,
): Promise<ImageryCandidate> {
  const meta = await getEsriImageryMetadata(lat, lon, zoom);
  return {
    id: `esri:z${zoom}`,
    kind: "esri",
    label: meta.collection
      ? `Esri World Imagery (${meta.collection})`
      : "Esri World Imagery",
    capturedAt: meta.capturedAt,
    dateSource: meta.capturedAt ? "esri-metadata" : "none",
    resolutionM: meta.resolutionM,
    zoom,
    attribution: meta.source
      ? `${ESRI_ATTRIBUTION}, ${meta.source}`
      : ESRI_ATTRIBUTION,
    esri: meta,
  };
}

/**
 * Flight date from the state's own flight-date layer at a point (text/plain
 * GetFeatureInfo). Null when the state has none, it is unreachable or the
 * answer carries no date.
 */
export async function getStateFlightDate(
  state: GermanState,
  lat: number,
  lon: number,
  request: HttpRequestOptions = LOOKUP_REQUEST,
): Promise<string | null> {
  const info = STATE_DOP_SERVICES[state]?.flightInfo;
  if (!info) return null;
  const key = `state-dop-info:${state}:${lat.toFixed(3)},${lon.toFixed(3)}`;
  try {
    return await cached(key, TTL.imageryMetadata, async () => {
      const d = 0.001;
      const params = new URLSearchParams({
        SERVICE: "WMS",
        VERSION: "1.3.0",
        REQUEST: "GetFeatureInfo",
        LAYERS: info.layer,
        QUERY_LAYERS: info.layer,
        STYLES: "",
        CRS: "EPSG:4326",
        BBOX: `${lat - d},${lon - d},${lat + d},${lon + d}`,
        WIDTH: "101",
        HEIGHT: "101",
        I: "50",
        J: "50",
        INFO_FORMAT: "text/plain",
        FEATURE_COUNT: "1",
      });
      const sep = info.url.includes("?") ? "&" : "?";
      const res = await fetchWithResilience(
        `${info.url}${sep}${params}`,
        {},
        request,
      );
      if (!res.ok) throw new Error(`${state} DOP info ${res.status}`);
      return parseStateFlightDate(await readTextLimited(res));
    });
  } catch {
    return null;
  }
}

/**
 * The flights of the states' historical orthophoto archives over a point,
 * newest first, as candidates for the image series (never for the
 * automatic choice). An archive that is unreachable adds none; the
 * answer is cached like the other imagery metadata.
 */
export async function stateArchiveCandidates(
  lat: number,
  lon: number,
  zoom: number = DETECTION_ZOOM,
): Promise<ImageryCandidate[]> {
  const found = await Promise.all(
    archivesAt(lat, lon).map(async (archive) => {
      const key = `state-dop-archive:${archive.state}:${lat.toFixed(4)},${lon.toFixed(4)}`;
      try {
        const flights = await cached(key, TTL.imageryMetadata, async () => {
          const res = await fetchWithResilience(
            archiveInfoUrl(archive, lat, lon),
          );
          if (!res.ok)
            throw new Error(`${archive.state} archive ${res.status}`);
          return parseArchiveFlights(archive, await readTextLimited(res));
        });
        return flights.map((f) => archiveCandidate(archive, f, zoom));
      } catch {
        return [];
      }
    }),
  );
  return found.flat();
}

/**
 * The state orthophoto as a candidate. Its date comes from the state's own
 * flight-date layer where there is one, else from the BKG index. A service
 * published per flight year serves the year the BKG lists; a service pinned
 * to another year is not given the BKG date.
 */
export function stateCandidate(
  info: BkgFlightInfo,
  zoom: number,
  stateFlightDate: string | null = null,
): ImageryCandidate | null {
  const registered = STATE_DOP_SERVICES[info.state];
  if (!registered) return null;
  const flightYear = Number(info.flightDate.slice(0, 4));
  const vintage = registered.vintages?.some((v) => v.year === flightYear)
    ? flightYear
    : undefined;
  const service = resolveStateService(info.state, vintage) ?? registered;
  // A service pinned to one flight year must not borrow a newer BKG date.
  const vintageMismatch =
    stateFlightDate == null &&
    service.vintageYear != null &&
    service.vintageYear !== flightYear;
  const capturedAt =
    stateFlightDate ?? (vintageMismatch ? null : info.flightDate);
  return {
    id: `dop:${service.state}`,
    kind: "state-dop",
    label: service.label,
    capturedAt,
    dateSource: stateFlightDate
      ? "state-flight-index"
      : vintageMismatch
        ? "none"
        : "bkg-flight-index",
    resolutionM: service.resolutionM,
    zoom: Math.min(zoom, service.maxZoom ?? zoom),
    attribution: stateAttribution(service),
    state: service.state,
    ...(vintage != null ? { vintage } : {}),
    ...(vintageMismatch
      ? {
          note: `BKG lists a ${flightYear} flight, the open service serves ${service.vintageYear}`,
        }
      : {}),
  };
}

/**
 * The current orthophoto of a state the point may lie in, for when the BKG
 * index did not name the state. Its date is unknown unless the state's own
 * flight-date layer gave one.
 */
function derivedStateCandidate(
  state: GermanState,
  zoom: number,
  stateFlightDate: string | null,
): ImageryCandidate | null {
  const service = STATE_DOP_SERVICES[state];
  if (!service) return null;
  return {
    id: `dop:${state}`,
    kind: "state-dop",
    label: service.label,
    capturedAt: stateFlightDate,
    dateSource: stateFlightDate ? "state-flight-index" : "none",
    resolutionM: service.resolutionM,
    zoom: Math.min(zoom, service.maxZoom ?? zoom),
    attribution: stateAttribution(service),
    state,
    note: FLIGHT_INDEX_SILENT_NOTE,
  };
}

function customCandidate(zoom: number): ImageryCandidate {
  return customImageryCandidate(getSettings().customImagery, zoom);
}

function selection(
  mode: ImagerySelection["mode"],
  chosen: ImageryCandidate,
  reason: ImagerySelection["reason"],
  candidates: ImageryCandidate[],
): ImagerySelection {
  return {
    mode,
    chosen,
    reason,
    candidates,
    toleranceDays: IMAGERY_TOLERANCE_DAYS,
    resolvedAt: new Date().toISOString(),
  };
}

function currentMode(): ImagerySelection["mode"] {
  const provider = getSettings().satelliteProvider ?? "auto";
  const wms = getSettings().wmsTileUrl;
  // A "wms" setting without a usable template behaves like Esri everywhere
  // else in the app (buildTileUrl falls back), so report it as such.
  if (provider === "wms" && !isUsableTileTemplate(wms)) return "esri";
  return provider;
}

/**
 * The automatic choice made instead of the own source, which has no image
 * here. The own source stays in the record as a candidate that was not used.
 */
function insteadOfOwnSource(
  automatic: ImagerySelection,
  custom: ImageryCandidate,
  gap: OwnSourceGap,
): ImagerySelection {
  return {
    ...automatic,
    mode: "wms",
    candidates: [
      ...automatic.candidates,
      { ...custom, note: ownSourceGapNote(gap) },
    ],
    fallbackFrom: { label: custom.label, gap },
  };
}

/**
 * Source for vehicle detection at a point. The own source from the settings
 * is used where it has an image; elsewhere the automatic choice is made, and
 * the selection says so (`fallbackFrom`).
 */
export async function selectImageryForDetection(
  lat: number,
  lon: number,
): Promise<ImagerySelection> {
  const mode = currentMode();
  if (mode !== "wms") return detectionSelection(lat, lon, mode);
  const custom = customCandidate(DETECTION_ZOOM);
  const coverage = await customImageryCoverage(lat, lon);
  if (coverage === "ok") {
    return selection(mode, custom, "fixed-provider", [custom]);
  }
  return automaticInsteadOfOwnSource(lat, lon, coverage);
}

/**
 * The automatic choice for vehicle detection where the own source has no
 * image. Without a `gap` the own source has part of it: a capture found too
 * little, and records that itself (`unavailable`).
 */
export async function automaticInsteadOfOwnSource(
  lat: number,
  lon: number,
  gap?: OwnSourceGap,
): Promise<ImagerySelection> {
  const automatic = await detectionSelection(lat, lon, "auto");
  const custom = customCandidate(DETECTION_ZOOM);
  return gap
    ? insteadOfOwnSource(automatic, custom, gap)
    : {
        ...automatic,
        mode: "wms",
        candidates: [...automatic.candidates, custom],
      };
}

/**
 * Esri or state orthophoto for vehicle detection. Esri is considered at
 * DETECTION_ZOOM and one level below, because Esri often serves a different
 * (older or newer) image at z20 than at z19. Only sources up to
 * DETECTION_MAX_RESOLUTION_M compete; when none qualifies, Esri is still used
 * and the detector flags the coarse imagery in its limitations.
 */
async function detectionSelection(
  lat: number,
  lon: number,
  mode: "auto" | "esri",
): Promise<ImagerySelection> {
  const [esriHigh, esriLow, states] = await Promise.all([
    esriCandidate(lat, lon, DETECTION_ZOOM),
    esriCandidate(lat, lon, DETECTION_ZOOM - 1),
    mode === "auto" ? stateCandidates(lat, lon, DETECTION_ZOOM) : [],
  ]);
  // Esri answers z20 with placeholders where it has no z20 imagery; only a
  // published metadata record means real imagery exists at that level.
  const esri = [esriHigh.esri?.available ? esriHigh : null, esriLow].filter(
    (c): c is ImageryCandidate => c != null,
  );
  const candidates = [...esri, ...states];
  const fallback = esri[0];

  // Stricter than the map: coarse scenes are what the detector under-counts on.
  const limits = { maxResolutionM: DETECTION_MAX_RESOLUTION_M };
  if (mode === "esri") {
    const { chosen } = selectImagery(esri, fallback, limits);
    return selection(mode, chosen, "fixed-provider", candidates);
  }
  const { chosen, reason } = selectImagery(candidates, fallback, limits);
  return selection(mode, chosen, reason, candidates);
}

/**
 * Source for the map view centred at a point at the current map zoom. The
 * own source is drawn where it has an image for the tile at the map centre
 * (at the map zoom, so an overview asks for the area in view); elsewhere the
 * automatic choice is drawn. A state orthophoto is checked the same way, and
 * gives way to its second endpoint and then to the next source
 * (`unavailable`).
 */
export async function selectImageryForView(
  lat: number,
  lon: number,
  zoom: number,
): Promise<ImagerySelection> {
  const mode = currentMode();
  if (mode !== "wms") return viewSelection(lat, lon, zoom, mode);
  const custom = customCandidate(zoom);
  const coverage = await customImageryCoverage(lat, lon, zoom);
  if (coverage === "ok") {
    return selection(mode, custom, "fixed-provider", [custom]);
  }
  return insteadOfOwnSource(
    await viewSelection(lat, lon, zoom, "auto"),
    custom,
    coverage,
  );
}

/** Esri or state orthophoto for the map view. */
async function viewSelection(
  lat: number,
  lon: number,
  zoom: number,
  mode: "auto" | "esri",
): Promise<ImagerySelection> {
  const esri = await esriCandidate(lat, lon, zoom);
  if (mode === "esri") return selection(mode, esri, "fixed-provider", [esri]);
  if (zoom < IMAGERY_MIN_SELECTION_ZOOM)
    return selection(mode, esri, "overview-zoom", [esri]);

  // The map follows the choice vehicle detection makes here (same candidates,
  // same sharpness limit), so "Automatic" shows the image a fresh analysis
  // counts on instead of a newer scene too coarse to count cars on.
  const detection = await detectionSelection(lat, lon, "auto");
  const atZoom = (c: ImageryCandidate): ImageryCandidate => ({ ...c, zoom });
  const candidates = [
    esri,
    ...detection.candidates.filter((c) => c.kind === "state-dop").map(atZoom),
  ];
  // The sources detection tries, up to the first Esri scene. Several states
  // are only in question when the flight index did not name the one.
  const ranked = rankImagery(detection);
  const esriRank = ranked.findIndex((r) => r.candidate.kind === "esri");
  const states = ranked
    .slice(0, esriRank === -1 ? undefined : esriRank)
    .filter((r) => r.candidate.kind === "state-dop" && !r.candidate.endpoint);
  // A state service that does not draw at this zoom leaves Esri's mosaic.
  const drawable = states.filter((r) =>
    stateImageryDrawableAt(r.candidate.state, zoom),
  );
  if (states.length > 0 && drawable.length === 0)
    return selection(mode, esri, "overview-zoom", candidates);
  // Asked at once, so the map does not wait for one wrong state after another.
  const views = await Promise.all(
    drawable.map((r) => bestDrawOption(atZoom(r.candidate), lat, lon)),
  );
  const unavailable: NonNullable<ImagerySelection["unavailable"]> = [];
  for (const [i, { reason }] of drawable.entries()) {
    const { chosen, passedOver } = views[i];
    unavailable.push(...passedOver);
    if (!chosen) continue;
    return {
      ...selection(mode, chosen, reason, candidates),
      ...(unavailable.length > 0 ? { unavailable } : {}),
    };
  }
  return {
    ...selection(
      mode,
      esri,
      ranked[esriRank]?.reason ?? "only-option",
      candidates,
    ),
    ...(unavailable.length > 0 ? { unavailable } : {}),
  };
}

/** "Image" answers of the map check hold for a day, "blank" for an hour. */
const VIEW_OK_TTL_MS = 24 * 60 * 60 * 1000;
const VIEW_BLANK_TTL_MS = 60 * 60 * 1000;
const VIEW_ERROR_TTL_MS = 5 * 60 * 1000;
/** No answer at all is often the own network, which may be back at once. */
const VIEW_UNREACHABLE_TTL_MS = 30 * 1000;
/** The map waits for this answer. */
const VIEW_REQUEST = { timeoutMs: 5_000, retries: 0 } as const;
/** Where a view is looked at, in map pixels from its centre. */
const VIEW_POINTS_PX = [
  [0, 0],
  [-330, -230],
  [330, -230],
  [-330, 230],
  [330, 230],
] as const;
/** An endpoint with an image at fewer of these points leaves Esri's. */
const VIEW_MIN_SHARE = 0.4;

type TileCheck = "ok" | OwnSourceGap;

/** What a source has at the points of a view, at the level it is drawn from. */
async function imageInView(
  candidate: ImageryCandidate,
  lat: number,
  lon: number,
): Promise<TileCheck[]> {
  const source = tileSourceForCandidate(candidate);
  if (isSourceDown(source.cacheId, lat, lon))
    return VIEW_POINTS_PX.map(() => "unreachable");
  const service = candidateStateService(candidate);
  const { wmts } = service ?? {};
  const z = Math.min(
    candidate.drawZoom ?? candidate.zoom,
    service?.maxZoom ?? Infinity,
    // Deeper levels are rendered on request, which takes seconds.
    wmts?.seededMaxLevel != null
      ? wmts.seededMaxLevel + wmts.zoomOffset
      : Infinity,
  );
  // Several points can share a tile of a level above the map's.
  const checks = new Map<string, Promise<TileCheck>>();
  const check = (x: number, y: number): Promise<TileCheck> => {
    const tile = `${z}/${y}/${x}`;
    const found =
      checks.get(tile) ??
      cached<TileCheck>(
        `tile-coverage:${source.cacheId}:${tile}`,
        VIEW_OK_TTL_MS,
        async () => {
          // Kept for the map, which asks for the same tile next.
          const answer = await loadTile(
            source,
            z,
            y,
            x,
            undefined,
            VIEW_REQUEST,
          );
          return answer.ok ? "ok" : answer.gap;
        },
        (code) =>
          code === "ok"
            ? VIEW_OK_TTL_MS
            : code === "blank"
              ? VIEW_BLANK_TTL_MS
              : code === "unreachable"
                ? VIEW_UNREACHABLE_TTL_MS
                : VIEW_ERROR_TTL_MS,
      );
    checks.set(tile, found);
    return found;
  };
  // Tiles of level z per pixel of the map.
  const perPixel = 2 ** (z - candidate.zoom) / 256;
  return Promise.all(
    VIEW_POINTS_PX.map(([dx, dy]) =>
      check(
        Math.floor(lon2tileExact(lon, z) + dx * perPixel),
        Math.floor(lat2tileExact(lat, z) + dy * perPixel),
      ),
    ),
  );
}

/**
 * How the map draws a state source in a view: from the endpoint with an
 * image at the most points, the first one on a tie, and from the level of
 * that endpoint that has the most. A tile of the drawn endpoint without an
 * image leaves Esri's visible (state-tiles.service.ts), so a view need not be
 * complete; `chosen` is null when no endpoint has enough of it.
 */
async function bestDrawOption(
  state: ImageryCandidate,
  lat: number,
  lon: number,
): Promise<{
  chosen: ImageryCandidate | null;
  passedOver: NonNullable<ImagerySelection["unavailable"]>;
}> {
  const share = (checks: readonly TileCheck[]): number =>
    checks.filter((c) => c === "ok").length / checks.length;
  const alternate = alternateEndpoint(state);
  const endpoints: Array<{
    option: ImageryCandidate;
    share: number;
    gap: ImageryGap;
  }> = [];
  for (const endpoint of alternate ? [state, alternate] : [state]) {
    const options = [
      endpoint,
      ...deeperLevels(endpoint)
        .filter((z) => z > state.zoom && z - state.zoom <= MAX_COMPOSE_DEPTH)
        .map((drawZoom) => ({ ...endpoint, drawZoom })),
    ];
    const levels: Array<{ option: ImageryCandidate; checks: TileCheck[] }> = [];
    for (const option of options) {
      const checks = await imageInView(option, lat, lon);
      levels.push({ option, checks });
      if (share(checks) === 1) break;
    }
    const best = levels.reduce((a, b) =>
      share(b.checks) > share(a.checks) ? b : a,
    );
    // A tile missing at one level is drawn from the other.
    const together = VIEW_POINTS_PX.map((_point, i) =>
      levels.some((l) => l.checks[i] === "ok") ? "ok" : levels[0].checks[i],
    );
    endpoints.push({
      option: best.option,
      share: share(together),
      gap: together.includes("ok")
        ? "partial"
        : (together.find((c): c is OwnSourceGap => c === "blank") ??
          (together[0] as OwnSourceGap)),
    });
    if (share(together) === 1) break;
  }
  const best = endpoints.reduce((a, b) => (b.share > a.share ? b : a));
  const chosen = best.share >= VIEW_MIN_SHARE ? best : null;
  return {
    chosen: chosen?.option ?? null,
    passedOver: endpoints
      .slice(0, chosen ? endpoints.indexOf(chosen) : undefined)
      .map(({ option: { id, label, endpoint }, gap }) => ({
        id,
        label,
        ...(endpoint ? { endpoint } : {}),
        gap,
      })),
  };
}

/** How the main process fetches tiles for a chosen candidate. */
export interface TileSource {
  /** Part of the tile cache key; must change whenever the imagery would. */
  cacheId: string;
  url: (z: number, y: number, x: number, time?: string) => string;
  /**
   * A tile drawn from several tiles of a service on its own grid (WMTS
   * with another origin, imagery-sources `wmtsTileParts`); `url` is unused
   * then.
   */
  parts?: (z: number, y: number, x: number) => WmtsTilePart[];
  /**
   * The user typed this server into the settings: fetched with the
   * address check, without redirects and capped (custom-tile-fetch.ts).
   */
  userConfigured?: true;
}

export const ESRI_TILE_SOURCE: TileSource = {
  cacheId: "esri",
  url: (z, y, x) => buildTileUrl("esri", z, y, x),
};

export function tileSourceForCandidate(
  candidate: Pick<ImageryCandidate, "kind"> & Partial<ImageryCandidate>,
): TileSource {
  if (candidate.kind === "state-dop" && candidate.state) {
    const service = candidateStateService(candidate);
    if (service) {
      const { wmts } = service;
      if (wmts) {
        return {
          cacheId: `dop:${service.state}:${cacheKeyFragment(`${wmts.url}|${wmts.layer}|${wmts.matrixSet}`)}`,
          url: () => wmts.url,
          parts: (z, y, x) => wmtsTileParts(wmts, z, x, y),
        };
      }
      return {
        cacheId: `dop:${service.state}:${cacheKeyFragment(`${service.url}|${service.layer ?? ""}`)}`,
        url: (z, y, x) => buildStateTileUrl(service, z, x, y),
      };
    }
  }
  if (candidate.kind === "esri-wayback" && candidate.wayback) {
    const { release } = candidate.wayback;
    return {
      cacheId: `wayback:${release}`,
      url: (z, y, x) => buildWaybackTileUrl(release, z, y, x),
    };
  }
  if (candidate.kind === "custom") {
    const template = getSettings().wmsTileUrl;
    // An unusable template is never fetched (buildTileUrl would fall back
    // to Esri anyway); keep the Esri cache id so tiles are not mislabelled.
    if (!isUsableTileTemplate(template)) return ESRI_TILE_SOURCE;
    return {
      cacheId: `wms:${cacheKeyFragment(template)}`,
      url: (z, y, x, time) =>
        buildTileUrl("wms", z, y, x, { wmsTemplate: template, time }),
      userConfigured: true,
    };
  }
  return ESRI_TILE_SOURCE;
}
