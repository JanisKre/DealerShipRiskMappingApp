import { z } from "zod";
import { ImageryMetadataSchema } from "./imagery-metadata";

/**
 * Automatic choice of the aerial imagery a location is analysed on.
 *
 * Candidates are Esri World Imagery (dated per zoom level via Esri's
 * metadata layers) and the official orthophotos (DOP) of the German states,
 * dated via the BKG flight index. The rule is deterministic: the newest
 * dated source wins, unless a sharper source is less than
 * `IMAGERY_TOLERANCE_DAYS` older — for counting parked vehicles, 20 cm from
 * last spring beats 50 cm from last summer. Methodology and limitations:
 * docs/imagery-sources.md.
 */

export const GERMAN_STATES = [
  "BW",
  "BY",
  "BE",
  "BB",
  "HB",
  "HH",
  "HE",
  "MV",
  "NI",
  "NW",
  "RP",
  "SL",
  "SN",
  "ST",
  "SH",
  "TH",
] as const;
export type GermanState = (typeof GERMAN_STATES)[number];

/**
 * A WMTS whose EPSG:3857 tile matrix set has Web Mercator's resolutions but
 * its own origin, so its tiles do not line up with the map's XYZ tiles. An
 * XYZ tile is drawn from the (up to four) WMTS tiles it overlaps
 * (`wmtsTileParts`).
 */
export interface WmtsGridService {
  /** KVP GetTile endpoint (no query string). */
  url: string;
  layer: string;
  style: string;
  matrixSet: string;
  format: "image/png" | "image/jpeg";
  /** Top-left corner of the tile matrices, EPSG:3857 metres. */
  originX: number;
  originY: number;
  /** Matrix "00" is XYZ zoom `zoomOffset`; identifiers have two digits. */
  zoomOffset: number;
  /** Highest matrix identifier the service has. */
  maxLevel: number;
  /**
   * Deepest level the server keeps pre-rendered. Deeper levels are rendered
   * on request (Sachsen: 2 to 12 s per tile at z19 and z20, December 2026),
   * so the map shows this level upscaled until they arrive.
   */
  seededMaxLevel?: number;
}

/** Placeholders of a WMTS-grid template, filled per part by wmtsTileParts. */
const WMTS_MATRIX = "{wmts-matrix}";
const WMTS_ROW = "{wmts-row}";
const WMTS_COL = "{wmts-col}";

/** One WMTS tile of an XYZ tile: drawn with its top-left corner at (dx, dy). */
export interface WmtsTilePart {
  url: string;
  dx: number;
  dy: number;
}

export interface StateDopService {
  state: GermanState;
  /** Product name shown in the legend and provenance. */
  label: string;
  kind: "xyz" | "wms";
  /** XYZ template ({z}/{x}/{y}) or WMS base URL. */
  url: string;
  /** WMS layer name (kind "wms" only). */
  layer?: string;
  resolutionM: number;
  /** Required source attribution; `{year}` is replaced with the retrieval year. */
  attribution: string;
  license: string;
  /**
   * Year of the imagery the service actually serves, when it is pinned to
   * one flight year. The BKG index may already list a newer flight the open
   * service does not publish yet; such dates must not be attributed to it.
   */
  vintageYear?: number;
  /**
   * Lowest map zoom the service draws at. Below it the WMS answers with blank
   * white tiles (scale limit), so the map must stay on Esri there.
   */
  minZoom?: number;
  /**
   * Highest zoom the service has tiles for. Above it the service answers
   * with errors (Bayern's WMTS: HTTP 400 at z20), so captures stay at this
   * level and the map upscales it.
   */
  maxZoom?: number;
  /**
   * The state's own flight-date layer (WMS GetFeatureInfo, text/plain). Its
   * date is the one of the image the service serves; the BKG index lagged
   * two years behind it at test points in Köln and München (November 2026).
   */
  flightInfo?: { url: string; layer: string };
  /**
   * The same imagery as a pre-rendered WMTS on a grid of its own, used for
   * tiles (map and capture) instead of WMS GetMap. Sachsen's WMS renders
   * each tile on request and took 6 to 30 s per tile in December 2026, its
   * WMTS about 0.1 s. The WMS (`url`, `layer`) stays for the flight dates.
   */
  wmts?: WmtsGridService;
  /**
   * Services published per flight year: the layer whose year matches the
   * BKG flight date at the point is used (and dated); without a match the
   * newest one, undated. Replaces `layer`, `url` and `label` when chosen.
   */
  vintages?: ReadonlyArray<{
    year: number;
    layer: string;
    url?: string;
    label: string;
    resolutionM?: number;
  }>;
  /**
   * A second official endpoint of the same product, asked where the first
   * one has no image. A capture uses one endpoint, never tiles of both: they
   * can hold different flights. `drawZooms` are deeper levels the map may
   * draw scaled down where the endpoint has no tile at the map's own zoom.
   */
  alternate?: {
    kind: "xyz";
    url: string;
    drawZooms?: readonly number[];
  };
}

/**
 * Open, keyless orthophoto services verified in October and November 2026
 * (EPSG:3857, GetMap returns imagery). Hamburg's open time series also
 * carries Maxar imagery under a closed licence (stated in the service's
 * capabilities) and offers no date per tile, so Hamburg stays on Esri.
 */
export const STATE_DOP_SERVICES: Partial<Record<GermanState, StateDopService>> =
  {
    BW: {
      state: "BW",
      label: "DOP20 Baden-Württemberg",
      kind: "wms",
      url: "https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C",
      layer: "IMAGES_DOP_20_RGB",
      resolutionM: 0.2,
      attribution: "© LGL-BW ({year}), dl-de/by-2-0",
      license: "dl-de/by-2-0",
      // In December 2026 the WMS answered plain white (HTTP 200) at 60 of 65
      // sample sites. The WMTS had the image at z20 for 62 of them, but
      // mostly white tiles at z18 and z19.
      alternate: {
        kind: "xyz",
        url: "https://owsproxy.lgl-bw.de/owsproxy/ows/WMTS_LGL-BW_ATKIS_DOP_20_C?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=DOP_20_C&STYLE=default&TILEMATRIXSET=GoogleMapsCompatible&FORMAT=image/jpeg&TILEMATRIX=GoogleMapsCompatible:{z}&TILEROW={y}&TILECOL={x}",
        drawZooms: [20],
      },
    },
    BY: {
      state: "BY",
      label: "DOP20 Bayern",
      kind: "xyz",
      url: "https://wmtsod1.bayernwolke.de/wmts/by_dop/smerc/{z}/{x}/{y}",
      resolutionM: 0.2,
      attribution:
        "© Bayerische Vermessungsverwaltung – www.geodaten.bayern.de ({year}), CC BY 4.0",
      license: "CC BY 4.0",
      // z20 answers HTTP 400, z19 serves the 20 cm image (November 2026).
      maxZoom: 19,
      flightInfo: {
        url: "https://geoservices.bayern.de/od/wms/dop/v1/dop20",
        layer: "by_dop20_info",
      },
    },
    BE: {
      state: "BE",
      label: "TrueDOP Berlin 2024",
      kind: "wms",
      url: "https://gdi.berlin.de/services/wms/truedop_2024",
      layer: "truedop_2024",
      resolutionM: 0.2,
      attribution: "© Geoportal Berlin ({year}), dl-de/zero-2-0",
      license: "dl-de/zero-2-0",
      vintageYear: 2024,
      vintages: [
        {
          year: 2024,
          url: "https://gdi.berlin.de/services/wms/truedop_2024",
          layer: "truedop_2024",
          label: "TrueDOP Berlin 2024",
        },
        {
          year: 2025,
          url: "https://gdi.berlin.de/services/wms/dop_2025_fruehjahr",
          // Renamed by the service in December 2026: GetMap on the former
          // "dop20_2025" answers with an XML exception instead of an image.
          layer: "dop_2025",
          label: "DOP20 Berlin Frühjahr 2025",
        },
      ],
    },
    BB: {
      state: "BB",
      label: "DOP20 Brandenburg",
      kind: "wms",
      url: "https://isk.geobasis-bb.de/mapproxy/dop20c/service/wms",
      layer: "bebb_dop20c",
      resolutionM: 0.2,
      attribution: "© GeoBasis-DE/LGB ({year}), dl-de/by-2-0",
      license: "dl-de/by-2-0",
    },
    HB: {
      state: "HB",
      label: "DOP10 Bremen 2025",
      kind: "wms",
      url: "https://geodienste.bremen.de/wms_dop_lb",
      // Bremen and Bremerhaven are separate layers of the same flight.
      layer: "dop10_2025_HB,dop10_2025_BHV",
      resolutionM: 0.1,
      attribution:
        "© GeoBasis-DE / Landesamt GeoInformation Bremen ({year}), CC BY 4.0",
      license: "CC BY 4.0",
      vintageYear: 2025,
      vintages: [
        {
          year: 2021,
          layer: "dop10_2021_HB,dop10_2021_BHV",
          label: "DOP10 Bremen 2021",
        },
        {
          year: 2023,
          layer: "dop10_2023_HB,dop10_2023_BHV",
          label: "DOP10 Bremen 2023",
        },
        {
          year: 2025,
          layer: "dop10_2025_HB,dop10_2025_BHV",
          label: "DOP10 Bremen 2025",
        },
      ],
    },
    HE: {
      state: "HE",
      label: "DOP20 Hessen",
      kind: "wms",
      url: "https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows?language=ger",
      layer: "he_dop20_rgb",
      resolutionM: 0.2,
      attribution: "© HVBG Hessen ({year}), dl-de/zero-2-0",
      license: "dl-de/zero-2-0",
      // Blank up to z15 (verified November 2026).
      minZoom: 16,
    },
    MV: {
      state: "MV",
      label: "DOP20 Mecklenburg-Vorpommern",
      kind: "wms",
      url: "https://www.geodaten-mv.de/dienste/adv_dop",
      layer: "mv_dop",
      resolutionM: 0.2,
      attribution: "© GeoBasis-DE/M-V ({year}), CC BY 4.0",
      license: "CC BY 4.0",
    },
    NI: {
      state: "NI",
      label: "DOP20 Niedersachsen",
      kind: "wms",
      url: "https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms",
      layer: "ni_dop20",
      resolutionM: 0.2,
      attribution: "© LGLN ({year}), CC BY 4.0",
      license: "CC BY 4.0",
    },
    NW: {
      state: "NW",
      label: "DOP10 Nordrhein-Westfalen",
      kind: "wms",
      url: "https://www.wms.nrw.de/geobasis/wms_nw_dop",
      layer: "nw_dop_rgb",
      resolutionM: 0.1,
      attribution: "© GeoBasis-DE / NRW ({year}), dl-de/zero-2-0",
      license: "dl-de/zero-2-0",
      flightInfo: {
        url: "https://www.wms.nrw.de/geobasis/wms_nw_dop",
        layer: "nw_dop_utm_info",
      },
    },
    RP: {
      state: "RP",
      label: "DOP20 Rheinland-Pfalz",
      kind: "wms",
      url: "https://geo4.service24.rlp.de/wms/rp_dop20.fcgi",
      layer: "rp_dop20",
      resolutionM: 0.2,
      attribution: "© GeoBasis-DE / LVermGeoRP ({year}), dl-de/by-2-0",
      license: "dl-de/by-2-0",
    },
    SL: {
      state: "SL",
      label: "DOP Saarland",
      kind: "wms",
      url: "https://geoportal.saarland.de/freewms/dop",
      layer: "sl_dop",
      resolutionM: 0.2,
      attribution: "© GeoBasis-DE/LVGL-SL ({year}), dl-de/by-2-0",
      license: "dl-de/by-2-0",
    },
    SN: {
      state: "SN",
      label: "DOP20 Sachsen",
      kind: "wms",
      url: "https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest",
      layer: "sn_dop_020",
      // Grid from the service's capabilities (grid_3857), checked against
      // the WMS image tile by tile in December 2026.
      wmts: {
        url: "https://geodienste.sachsen.de/wmts_geosn_dop-rgb/guest",
        layer: "sn_dop_020",
        style: "default",
        matrixSet: "grid_3857",
        format: "image/png",
        originX: 1302438.0422813005,
        originY: 6746062.317560978,
        zoomOffset: 5,
        maxLevel: 15,
        seededMaxLevel: 13,
      },
      resolutionM: 0.2,
      attribution: "© GeoSN ({year}), dl-de/by-2-0",
      license: "dl-de/by-2-0",
      flightInfo: {
        url: "https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest",
        layer: "sn_dop_020_info",
      },
    },
    ST: {
      state: "ST",
      label: "DOP20 Sachsen-Anhalt",
      kind: "wms",
      url: "https://www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_DOP_WMS_OpenData/guest",
      layer: "lsa_lvermgeo_dop20_2",
      resolutionM: 0.2,
      attribution: "© GeoBasis-DE / LVermGeo ST ({year}), dl-de/by-2-0",
      license: "dl-de/by-2-0",
    },
    SH: {
      state: "SH",
      label: "DOP20 Schleswig-Holstein",
      kind: "wms",
      url: "https://service.gdi-sh.de/WMS_SH_DOP20col_OpenGBD",
      layer: "sh_dop20_rgb",
      resolutionM: 0.2,
      attribution: "© GeoBasis-DE/LVermGeo SH ({year}), CC BY 4.0",
      license: "CC BY 4.0",
    },
    TH: {
      state: "TH",
      label: "DOP20 Thüringen",
      kind: "wms",
      url: "https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP",
      layer: "th_dop",
      resolutionM: 0.2,
      // The service states CC BY 4.0 (checked November 2026).
      attribution: "© GDI-Th ({year}), CC BY 4.0",
      license: "CC BY 4.0",
    },
  };

/**
 * The service of a state as it serves one flight year: the matching entry of
 * `vintages` (layer, URL, label), else the service as registered. With
 * `endpoint: "alternate"` the same product from its second endpoint, or
 * undefined where the state has none.
 */
export function resolveStateService(
  state: GermanState,
  vintage?: number,
  endpoint?: "alternate",
): StateDopService | undefined {
  const service = STATE_DOP_SERVICES[state];
  if (endpoint === "alternate") {
    if (!service?.alternate) return undefined;
    const { kind, url } = service.alternate;
    return { ...service, kind, url, layer: undefined, wmts: undefined };
  }
  if (!service || vintage == null || !service.vintages) return service;
  const match = service.vintages.find((v) => v.year === vintage);
  if (!match) return service;
  return {
    ...service,
    url: match.url ?? service.url,
    layer: match.layer,
    label: match.label,
    resolutionM: match.resolutionM ?? service.resolutionM,
    vintageYear: match.year,
  };
}

/**
 * Flight date in a state's text/plain GetFeatureInfo answer: NRW
 * "Bildflugdatum = '11.05.2025'", Bayern "ua = '24.08.2024'", Sachsen
 * "Datum: 19.03. + 07.04.2024" (several days: the latest). ISO date or null.
 */
export function parseStateFlightDate(text: string): string | null {
  const line = text
    .split(/\r?\n/)
    .find((l) => /^\s*(?:Bildflugdatum|ua|Datum)\s*[=:]/i.test(l));
  if (!line) return null;
  const days = [...line.matchAll(/(\d{1,2})\.(\d{1,2})\.(\d{4})?/g)];
  const year = days
    .map((m) => m[3])
    .filter(Boolean)
    .at(-1);
  if (!year) return null;
  const iso = days
    .map(
      ([, d, m, y]) =>
        `${y ?? year}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`,
    )
    .filter((date) => !Number.isNaN(Date.parse(date)))
    .sort();
  return iso.at(-1) ?? null;
}

export function isGermanState(value: unknown): value is GermanState {
  return (
    typeof value === "string" &&
    (GERMAN_STATES as readonly string[]).includes(value)
  );
}

export function stateAttribution(
  service: StateDopService,
  year: number = new Date().getFullYear(),
): string {
  return service.attribution.replaceAll("{year}", String(year));
}

// --- Tile geometry ----------------------------------------------------------

const EARTH_HALF_CIRCUMFERENCE = Math.PI * 6378137;

/** Position of a longitude in XYZ (Web Mercator) tile columns. */
export function lon2tileExact(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * 2 ** zoom;
}

/** XYZ (Web Mercator) tile column containing a longitude. */
export function lon2tile(lon: number, zoom: number): number {
  return Math.floor(lon2tileExact(lon, zoom));
}

/** XYZ (Web Mercator) tile row containing a latitude (row 0 is north). */
export function lat2tile(lat: number, zoom: number): number {
  return Math.floor(lat2tileExact(lat, zoom));
}

/** Position of a latitude in XYZ (Web Mercator) tile rows. */
export function lat2tileExact(lat: number, zoom: number): number {
  return (
    ((1 -
      Math.log(
        Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180),
      ) /
        Math.PI) /
      2) *
    2 ** zoom
  );
}

/** Web Mercator (EPSG:3857) bounds of an XYZ tile: [minX, minY, maxX, maxY]. */
export function tileBboxEpsg3857(
  z: number,
  x: number,
  y: number,
): [number, number, number, number] {
  const size = (2 * EARTH_HALF_CIRCUMFERENCE) / 2 ** z;
  const minX = -EARTH_HALF_CIRCUMFERENCE + x * size;
  const maxY = EARTH_HALF_CIRCUMFERENCE - y * size;
  return [minX, maxY - size, minX + size, maxY];
}

/**
 * Tile URL template for a state service: the XYZ template as-is, or a WMS
 * 1.3.0 GetMap request for one 256 px tile with a `{bbox-epsg-3857}`
 * placeholder. The same template is filled in the main process (capture)
 * and by Leaflet in the renderer (map), so both always show the same image.
 */
export function stateTileTemplate(service: StateDopService): string {
  if (service.wmts) return wmtsGridTemplate(service.wmts);
  if (service.kind === "xyz") return service.url;
  const params = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.3.0",
    REQUEST: "GetMap",
    LAYERS: service.layer ?? "",
    STYLES: "",
    CRS: "EPSG:3857",
    WIDTH: "256",
    HEIGHT: "256",
    FORMAT: "image/jpeg",
  });
  const sep = service.url.includes("?") ? "&" : "?";
  return `${service.url}${sep}${params.toString()}&BBOX={bbox-epsg-3857}`;
}

/** GetTile template of a WMTS-grid service, with its own placeholders. */
function wmtsGridTemplate(wmts: WmtsGridService): string {
  const params = new URLSearchParams({
    SERVICE: "WMTS",
    REQUEST: "GetTile",
    VERSION: "1.0.0",
    LAYER: wmts.layer,
    STYLE: wmts.style,
    TILEMATRIXSET: wmts.matrixSet,
    FORMAT: wmts.format,
  });
  return `${wmts.url}?${params.toString()}&TILEMATRIX=${WMTS_MATRIX}&TILEROW=${WMTS_ROW}&TILECOL=${WMTS_COL}`;
}

/**
 * The WMTS-grid service a tile template belongs to, or null for an XYZ or
 * WMS template. The map and the capture use it to draw such a template
 * from its parts instead of filling it as one URL.
 */
export function wmtsGridOfTemplate(template: string): WmtsGridService | null {
  if (!template.includes(WMTS_MATRIX)) return null;
  for (const service of Object.values(STATE_DOP_SERVICES)) {
    if (service?.wmts && wmtsGridTemplate(service.wmts) === template) {
      return service.wmts;
    }
  }
  return null;
}

/**
 * The WMTS tiles that cover XYZ tile z/x/y and where each goes in it.
 * Resolutions are equal at each level, so only the origin differs; the
 * offset is rounded to whole pixels (under 8 cm at z20), so the map and
 * the capture place every part identically. Empty below the grid's first
 * level or above its last.
 */
export function wmtsTileParts(
  wmts: WmtsGridService,
  z: number,
  x: number,
  y: number,
): WmtsTilePart[] {
  const level = z - wmts.zoomOffset;
  if (level < 0 || level > wmts.maxLevel) return [];
  const resolution = (2 * EARTH_HALF_CIRCUMFERENCE) / 256 / 2 ** z;
  // The XYZ tile's top-left corner in the WMTS grid's pixel space.
  const u = x * 256 - (wmts.originX + EARTH_HALF_CIRCUMFERENCE) / resolution;
  const v = y * 256 - (EARTH_HALF_CIRCUMFERENCE - wmts.originY) / resolution;
  const col0 = Math.floor(u / 256);
  const row0 = Math.floor(v / 256);
  const template = wmtsGridTemplate(wmts);
  const matrix = String(level).padStart(2, "0");
  const parts: WmtsTilePart[] = [];
  for (let row = row0; row <= row0 + 1; row++) {
    const dy = Math.round(row * 256 - v);
    if (row < 0 || dy >= 256 || dy <= -256) continue;
    for (let col = col0; col <= col0 + 1; col++) {
      const dx = Math.round(col * 256 - u);
      if (col < 0 || dx >= 256 || dx <= -256) continue;
      parts.push({
        url: template
          .replace(WMTS_MATRIX, matrix)
          .replace(WMTS_ROW, String(row))
          .replace(WMTS_COL, String(col)),
        dx,
        dy,
      });
    }
  }
  return parts;
}

/** Fills {z}/{x}/{y} and {bbox-epsg-3857} in a tile template. */
export function fillTileTemplate(
  template: string,
  z: number,
  x: number,
  y: number,
): string {
  return template
    .replaceAll("{z}", String(z))
    .replaceAll("{x}", String(x))
    .replaceAll("{y}", String(y))
    .replaceAll("{bbox-epsg-3857}", tileBboxEpsg3857(z, x, y).join(","));
}

export function buildStateTileUrl(
  service: StateDopService,
  z: number,
  x: number,
  y: number,
): string {
  return fillTileTemplate(stateTileTemplate(service), z, x, y);
}

// --- Selection --------------------------------------------------------------

/**
 * A sharper source may be up to this much older than the newest one and
 * still win. Half a year keeps the seasonal stock picture comparable while
 * preferring 10–20 cm orthophotos over 30–50 cm satellite scenes.
 */
export const IMAGERY_TOLERANCE_DAYS = 183;
/** Coarser sources cannot resolve individual parked cars. */
export const IMAGERY_MAX_RESOLUTION_M = 0.5;
/**
 * Finest-to-coarsest range the vehicle detector is trained on: the dealership
 * model sees 0.10–0.20 m state orthophotos. Coarser imagery is upsampled at
 * most 2.5× (resampleFactor), so cars stay smaller and blurrier than in
 * training and are under-counted. Detection only competes sources up to this
 * resolution; the map still uses IMAGERY_MAX_RESOLUTION_M.
 */
export const DETECTION_MAX_RESOLUTION_M = 0.25;
/** Below this map zoom the view spans several states; Esri's mosaic is used. */
export const IMAGERY_MIN_SELECTION_ZOOM = 15;

/**
 * Whether the map may draw a state's orthophoto at a zoom: never below the
 * selection zoom (the view spans several states) or the service's own limit.
 */
export function stateImageryDrawableAt(
  state: GermanState | undefined,
  zoom: number,
): boolean {
  const service = state ? STATE_DOP_SERVICES[state] : undefined;
  return (
    service != null &&
    zoom >= Math.max(IMAGERY_MIN_SELECTION_ZOOM, service.minZoom ?? 0)
  );
}

export const ImageryCandidateSchema = z.object({
  /** Stable id, e.g. "esri:z19" or "dop:NW". */
  id: z.string(),
  kind: z.enum(["esri", "state-dop", "custom", "esri-wayback"]),
  label: z.string(),
  capturedAt: z.string().nullable(),
  /** Where `capturedAt` comes from. */
  dateSource: z.enum([
    "esri-metadata",
    "esri-wayback-metadata",
    "bkg-flight-index",
    "state-flight-index",
    "none",
  ]),
  resolutionM: z.number().nullable(),
  /** Zoom level the imagery is captured/displayed at. */
  zoom: z.number().int(),
  attribution: z.string(),
  state: z.enum(GERMAN_STATES).optional(),
  /** Flight year of a state service published per year (`vintages`). */
  vintage: z.number().int().optional(),
  /**
   * A flight of the state's historical archive (`STATE_DOP_ARCHIVES`,
   * year in `vintage`): only for the image series, never chosen for a
   * site's own count.
   */
  archive: z.literal(true).optional(),
  /** Served by the state service's second endpoint (`alternate`). */
  endpoint: z.literal("alternate").optional(),
  /**
   * Map view only: the level whose tiles have the image here, when it is not
   * the map's own zoom (drawn scaled down).
   */
  drawZoom: z.number().int().optional(),
  /** Full Esri record for Esri candidates. */
  esri: ImageryMetadataSchema.optional(),
  /** Archived World Imagery version, for `esri-wayback` candidates. */
  wayback: z
    .object({
      release: z.number().int().positive(),
      /** ISO date Esri published this version of the basemap. */
      publishedAt: z.string(),
    })
    .optional(),
  /** Why a candidate's date was withheld or qualified. */
  note: z.string().optional(),
});
export type ImageryCandidate = z.infer<typeof ImageryCandidateSchema>;

/** Label of the custom tile source when the user gave it no name. */
export const CUSTOM_IMAGERY_LABEL = "Custom WMS/XYZ";

/**
 * The custom tile source as a candidate. Name, attribution and resolution
 * are the user's statements from the settings; a tile service publishes none
 * of them, and no capture date either.
 */
export function customImageryCandidate(
  stated:
    { name?: string; attribution?: string; resolutionM?: number } | undefined,
  zoom: number,
): ImageryCandidate {
  return {
    id: "custom",
    kind: "custom",
    label: stated?.name ?? CUSTOM_IMAGERY_LABEL,
    capturedAt: null,
    dateSource: "none",
    resolutionM: stated?.resolutionM ?? null,
    zoom,
    attribution: stated?.attribution ?? "",
  };
}

/**
 * Limitation for a custom source without a stated resolution: the detector
 * cannot tell whether the imagery is sharp enough, so the count says so.
 */
export function unstatedResolutionLimitations(
  chosen: ImageryCandidate | undefined,
): string[] {
  if (chosen?.kind !== "custom" || chosen.resolutionM != null) return [];
  return [
    "Resolution of the custom imagery source is not stated; on imagery " +
      `coarser than ${DETECTION_MAX_RESOLUTION_M} m/px the vehicle count is likely too low`,
  ];
}

export const ImagerySelectionReasonSchema = z.enum([
  "newest",
  "sharper-within-tolerance",
  "only-option",
  "no-dated-source",
  "no-sharp-source",
  /** A state orthophoto without a date: no dated source is sharp enough. */
  "undated-state",
  "fixed-provider",
  "overview-zoom",
  /** A Wayback version chosen by the user for display. */
  "pinned-version",
  /** A state archive flight of the image series chosen for display. */
  "pinned-archive",
]);
export type ImagerySelectionReason = z.infer<
  typeof ImagerySelectionReasonSchema
>;

/** Why the own tile source has no image at a place. */
export const OwnSourceGapSchema = z.enum([
  /** One flat colour: outside the coverage (or below a scale limit). */
  "blank",
  "unreachable",
  "http-error",
  "not-an-image",
]);
export type OwnSourceGap = z.infer<typeof OwnSourceGapSchema>;

const OWN_SOURCE_GAP_TEXT: Record<OwnSourceGap, string> = {
  blank: "blank tile, outside its coverage",
  unreachable: "not reachable",
  "http-error": "HTTP error",
  "not-an-image": "answer is not an image",
};

/**
 * Why a source that was ranked first was not used: as for the own source,
 * or its image left out too much of the place ("partial").
 */
export const ImageryGapSchema = z.enum([
  ...OwnSourceGapSchema.options,
  "partial",
]);
export type ImageryGap = z.infer<typeof ImageryGapSchema>;

/** Note on the own source as a candidate that was not used. */
export function ownSourceGapNote(gap: OwnSourceGap): string {
  return `no image at this location (${OWN_SOURCE_GAP_TEXT[gap]})`;
}

export const ImagerySelectionSchema = z.object({
  mode: z.enum(["auto", "esri", "wms"]),
  chosen: ImageryCandidateSchema,
  reason: ImagerySelectionReasonSchema,
  /** Every source that was considered, including the chosen one. */
  candidates: z.array(ImageryCandidateSchema),
  /**
   * Set when the settings name the own tile source but it has no image
   * here: `chosen` and `reason` are then the automatic choice made instead.
   */
  fallbackFrom: z
    .object({ label: z.string(), gap: OwnSourceGapSchema })
    .optional(),
  /**
   * Sources that ranked before `chosen` but had no (or too little) image
   * here, in the order they were tried.
   */
  unavailable: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        endpoint: z.literal("alternate").optional(),
        gap: ImageryGapSchema,
      }),
    )
    .optional(),
  /**
   * Share (0 to 1) of the captured image with real imagery. Its presence says
   * that blank tiles were told apart; counts stored by versions up to 0.8.2
   * lack it, and a zero among them can be a count on a white image.
   */
  coverage: z.number().min(0).max(1).optional(),
  /**
   * Set when fewer than half the tiles loaded at the chosen zoom and the
   * capture stepped down: the zoom first asked for. `chosen.zoom` is then
   * the zoom the image was captured at.
   */
  requestedZoom: z.number().int().optional(),
  toleranceDays: z.number(),
  resolvedAt: z.string(),
});
export type ImagerySelection = z.infer<typeof ImagerySelectionSchema>;

export const ImageryViewRequestSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
  zoom: z.number().int().min(0).max(23),
});

/**
 * Note on a state orthophoto offered while the BKG flight index did not
 * answer: the state is derived from its rough outline, so a neighbour's
 * service can be meant (it answers blank and the next source is tried).
 */
export const FLIGHT_INDEX_SILENT_NOTE =
  "flight index did not answer; state derived from the location";

/** Whether a candidate's state is derived, not named by the flight index. */
export function isDerivedState(candidate: ImageryCandidate): boolean {
  return candidate.note === FLIGHT_INDEX_SILENT_NOTE;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(newer: string, older: string): number {
  return (Date.parse(newer) - Date.parse(older)) / DAY_MS;
}

/**
 * Picks the source to analyse/display. Pure and deterministic.
 *
 * 1. Only dated sources no coarser than `maxResolutionM` compete.
 * 2. Among those within `toleranceDays` of the newest, the sharpest wins
 *    (ties go to the newer one).
 * 3. Without one, the first state orthophoto that is sharp enough but has no
 *    known date is used, before anything too coarse.
 * 4. Else `fallback` is used.
 */
export function selectImagery(
  candidates: ImageryCandidate[],
  fallback: ImageryCandidate,
  {
    toleranceDays = IMAGERY_TOLERANCE_DAYS,
    maxResolutionM = IMAGERY_MAX_RESOLUTION_M,
  }: { toleranceDays?: number; maxResolutionM?: number } = {},
): { chosen: ImageryCandidate; reason: ImagerySelectionReason } {
  const dated = candidates.filter(
    (c) => c.capturedAt != null && !Number.isNaN(Date.parse(c.capturedAt)),
  );
  const usable = dated
    .filter((c) => c.resolutionM == null || c.resolutionM <= maxResolutionM)
    .sort((a, b) => b.capturedAt!.localeCompare(a.capturedAt!));
  if (usable.length === 0) {
    const undated = candidates.find(
      (c) =>
        c.kind === "state-dop" &&
        !dated.includes(c) &&
        c.resolutionM != null &&
        c.resolutionM <= maxResolutionM,
    );
    if (undated) return { chosen: undated, reason: "undated-state" };
    return {
      chosen: fallback,
      reason: dated.length > 0 ? "no-sharp-source" : "no-dated-source",
    };
  }

  const newest = usable[0];
  const contenders = usable.filter(
    (c) => daysBetween(newest.capturedAt!, c.capturedAt!) < toleranceDays,
  );
  // Stable: `usable` is newest-first, so equal resolutions keep the newer one.
  const sharpest = contenders.reduce((best, c) =>
    (c.resolutionM ?? Infinity) < (best.resolutionM ?? Infinity) ? c : best,
  );
  if (usable.length === 1) return { chosen: newest, reason: "only-option" };
  return sharpest === newest
    ? { chosen: newest, reason: "newest" }
    : { chosen: sharpest, reason: "sharper-within-tolerance" };
}

// --- Falling back from a source without an image ----------------------------

/** From this share of real imagery on, a capture is used without a second look. */
export const IMAGERY_FULL_COVERAGE = 0.95;
/** Below this share an image is only used when no source has a better one. */
export const IMAGERY_MIN_COVERAGE = 0.5;

/**
 * Share of the vehicles found on real Esri scenes, relative to the 0.20 m
 * orthophoto of the same site: 23 sites in Baden-Württemberg, December 2026
 * (docs/imagery-sources.md, "Where the chosen source has no image"). A
 * weight for ranking images, not a correction of counts.
 */
const RESOLUTION_YIELD: ReadonlyArray<readonly [number, number]> = [
  [0.25, 1],
  [0.32, 0.45],
  [0.5, 0.25],
];
/** An image without a stated resolution is taken for Esri's coarsest. */
const UNKNOWN_RESOLUTION_M = 0.5;
/** The table ends at 0.5 m; its last slope goes on, but not to zero. */
const MIN_RESOLUTION_YIELD = 0.1;

/** How much of the stock a resolution lets the detector see (0.1 to 1). */
export function resolutionYield(resolutionM: number | null): number {
  const r = resolutionM ?? UNKNOWN_RESOLUTION_M;
  if (r <= RESOLUTION_YIELD[0][0]) return RESOLUTION_YIELD[0][1];
  const next = RESOLUTION_YIELD.findIndex(([limit]) => r <= limit);
  const i = next === -1 ? RESOLUTION_YIELD.length - 1 : next;
  const [r0, y0] = RESOLUTION_YIELD[i - 1];
  const [r1, y1] = RESOLUTION_YIELD[i];
  const y = y0 + ((r - r0) / (r1 - r0)) * (y1 - y0);
  return Math.max(MIN_RESOLUTION_YIELD, y);
}

/** What a count on an image can be expected to see: coverage × resolution. */
export function expectedYield(
  coverage: number,
  resolutionM: number | null,
): number {
  return coverage * resolutionYield(resolutionM);
}

/**
 * The capture to count on, from attempts in the order of their rank: the
 * first (nearly) complete one, else the one with the best expected yield,
 * the earlier rank on a tie. One that shows less than half of the place is
 * no image to count on, so it only wins among its like. -1 without any
 * attempt.
 */
export function bestCaptureIndex(
  attempts: ReadonlyArray<{ coverage: number; resolutionM: number | null }>,
): number {
  const full = attempts.findIndex((a) => a.coverage >= IMAGERY_FULL_COVERAGE);
  if (full !== -1) return full;
  const anyUsable = attempts.some((a) => a.coverage >= IMAGERY_MIN_COVERAGE);
  let best = -1;
  let bestYield = -1;
  attempts.forEach((a, index) => {
    if (anyUsable && a.coverage < IMAGERY_MIN_COVERAGE) return;
    const value = expectedYield(a.coverage, a.resolutionM);
    if (value > bestYield + 1e-9) {
      best = index;
      bestYield = value;
    }
  });
  return best;
}

/** One source in the order they are tried, with the reason it is next. */
export interface RankedImagery {
  candidate: ImageryCandidate;
  reason: ImagerySelectionReason;
}

/** The second endpoint of a state source as a candidate; null without one. */
export function alternateEndpoint(
  candidate: ImageryCandidate,
): ImageryCandidate | null {
  if (
    candidate.kind !== "state-dop" ||
    !candidate.state ||
    candidate.archive ||
    candidate.endpoint
  )
    return null;
  return STATE_DOP_SERVICES[candidate.state]?.alternate
    ? { ...candidate, endpoint: "alternate" }
    : null;
}

/**
 * The order in which the sources of a selection are tried: the chosen one,
 * a state source's second endpoint directly after it, then what
 * `selectImagery` picks from the rest, and so on. In "Esri only" mode the
 * reason stays the fixed provider. The own source is not among them.
 */
export function rankImagery(selection: ImagerySelection): RankedImagery[] {
  const ranked: RankedImagery[] = [];
  const add = ({ candidate, reason }: RankedImagery): void => {
    ranked.push({ candidate, reason });
    const alternate = alternateEndpoint(candidate);
    if (alternate) ranked.push({ candidate: alternate, reason });
  };
  const { chosen, reason } = selection;
  if (chosen.kind !== "custom") add({ candidate: chosen, reason });
  let left = selection.candidates.filter(
    (c) => c.kind !== "custom" && c.id !== chosen.id,
  );
  while (left.length > 0) {
    const next = selectImagery(
      left,
      left.find((c) => c.kind === "esri") ?? left[0],
      { maxResolutionM: DETECTION_MAX_RESOLUTION_M },
    );
    add({
      candidate: next.chosen,
      reason: selection.mode === "esri" ? "fixed-provider" : next.reason,
    });
    left = left.filter((c) => c.id !== next.chosen.id);
  }
  return ranked;
}

/**
 * Limitation for an image from a state's second endpoint: the flight index
 * dates the product, and the two endpoints can hold different flights.
 */
export function alternateEndpointLimitations(
  chosen: ImageryCandidate | undefined,
): string[] {
  // Without a date there is none to qualify.
  if (chosen?.endpoint !== "alternate" || chosen.capturedAt == null) return [];
  return [
    "Image from the state service's second endpoint; its capture date comes " +
      "from the flight index and can differ from the image shown",
  ];
}

/** Limitation for an image whose date the flight index was not there to give. */
export function flightIndexLimitations(
  chosen: ImageryCandidate | undefined,
): string[] {
  if (!chosen || !isDerivedState(chosen) || chosen.capturedAt != null)
    return [];
  return [
    "Capture date unknown: the index of official survey flights did not " +
      "answer; the state service was chosen by location",
  ];
}

const IMAGERY_GAP_TEXT: Record<ImageryGap, string> = {
  ...OWN_SOURCE_GAP_TEXT,
  // A state service can answer white inside its own area as well.
  blank: "blank tiles",
  partial: "image incomplete here",
};

/** Short English provenance line for evidence/limitations and reports. */
export function describeImagerySelection(selection: ImagerySelection): string {
  const c = selection.chosen;
  const date = c.capturedAt ?? "unknown capture date";
  const res = c.resolutionM != null ? `, ${c.resolutionM} m` : "";
  const asked = selection.requestedZoom;
  const zoom =
    asked != null && asked > c.zoom
      ? `z${c.zoom}, stepped down from z${asked}`
      : `z${c.zoom}`;
  const line = `Vehicles counted on ${c.label} (${date}${res}, ${zoom}; selection: ${selection.reason})`;
  const from = selection.fallbackFrom;
  const own = from
    ? `; own source "${from.label}" has ${ownSourceGapNote(from.gap)}`
    : "";
  const tried = (selection.unavailable ?? []).map(
    ({ label, endpoint, gap }) =>
      `"${label.replaceAll('"', "'")}"${endpoint ? " second endpoint" : ""} (${IMAGERY_GAP_TEXT[gap]})`,
  );
  return `${line}${own}${tried.length > 0 ? `; tried first: ${tried.join(", ")}` : ""}`;
}
