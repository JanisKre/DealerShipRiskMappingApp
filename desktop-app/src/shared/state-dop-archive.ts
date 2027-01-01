import {
  resolveStateService,
  type GermanState,
  type ImageryCandidate,
  type StateDopService,
} from "./imagery-sources";

/**
 * The historical orthophoto archives of the German states, as a second
 * source of dated images for a site's image series (docs/stock-over-time.md).
 * They are never part of the automatic imagery choice: a site's own count
 * and its risk figures stay on the images `selectImagery` picks.
 *
 * Both services were checked in December 2026: keyless WMS, GetMap in
 * EPSG:3857 returns imagery, and a text/plain GetFeatureInfo on the info
 * layers lists the flights over a point with their dates.
 */

export interface StateDopArchive {
  state: GermanState;
  /** Product name; the flight year follows it ("Historische DOP NRW 2019"). */
  label: string;
  /** WMS base URL (GetMap and GetFeatureInfo). */
  url: string;
  /** Image layer of a flight year; `{year}` is replaced. */
  layer: string;
  /**
   * Layers that list the flights over a point: one layer for all years
   * (NRW) or one per year (`{year}` is replaced, Bayern).
   */
  infoLayer: string;
  /** WMS version the info request is answered in (Bayern: 1.1.1). */
  infoVersion: "1.3.0" | "1.1.1";
  /** Flight years the service publishes, oldest first. */
  firstYear: number;
  lastYear: number;
  /** Where the state lies (west, south, east, north; WGS84), a prefilter. */
  bbox: readonly [number, number, number, number];
  /**
   * Ground resolution of a year without one in the info answer: Bayern
   * flew 40 cm until 2005 and 20 cm since 2006.
   */
  resolutionFor: (year: number) => number | null;
  attribution: string;
  license: string;
}

/** Older flights are scanned film, too coarse and too unlike today's lots. */
export const ARCHIVE_MIN_YEAR = 2000;

export const STATE_DOP_ARCHIVES: Partial<Record<GermanState, StateDopArchive>> =
  {
    NW: {
      state: "NW",
      label: "Historische DOP NRW",
      url: "https://www.wms.nrw.de/geobasis/wms_nw_hist_dop",
      layer: "nw_hist_dop_{year}",
      infoLayer: "nw_hist_dop_info",
      infoVersion: "1.3.0",
      firstYear: 1951,
      lastYear: 2024,
      bbox: [5.72, 50.15, 9.54, 52.61],
      // The info answer states each flight's resolution.
      resolutionFor: () => null,
      // Flights from 1970 are dl-de/zero-2-0; 1951–1969 (never scanned
      // here, ARCHIVE_MIN_YEAR) are dl-de/by-2-0.
      attribution: "© GeoBasis-DE / NRW ({year}), dl-de/zero-2-0",
      license: "dl-de/zero-2-0",
    },
    BY: {
      state: "BY",
      label: "Historische DOP Bayern",
      url: "https://geoservices.bayern.de/od/wms/histdop/v1/histdop",
      layer: "by_dop_{year}_h",
      infoLayer: "by_dop_{year}_h_info",
      infoVersion: "1.1.1",
      firstYear: 2003,
      lastYear: 2025,
      bbox: [8.97, 47.27, 13.84, 50.57],
      resolutionFor: (year) => (year >= 2006 ? 0.2 : 0.4),
      attribution:
        "© Bayerische Vermessungsverwaltung – www.geodaten.bayern.de ({year}), CC BY 4.0",
      license: "CC BY 4.0",
    },
  };

/** The archives whose state may contain the point. */
export function archivesAt(lat: number, lon: number): StateDopArchive[] {
  return Object.values(STATE_DOP_ARCHIVES).filter(
    (a): a is StateDopArchive =>
      a != null &&
      lon >= a.bbox[0] &&
      lat >= a.bbox[1] &&
      lon <= a.bbox[2] &&
      lat <= a.bbox[3],
  );
}

/** The years an archive is asked about (`ARCHIVE_MIN_YEAR` on). */
export function archiveYears(archive: StateDopArchive): number[] {
  const years: number[] = [];
  for (
    let y = Math.max(archive.firstYear, ARCHIVE_MIN_YEAR);
    y <= archive.lastYear;
    y++
  ) {
    years.push(y);
  }
  return years;
}

/** The info layers to query, comma-separated. */
export function archiveInfoLayers(archive: StateDopArchive): string {
  if (!archive.infoLayer.includes("{year}")) return archive.infoLayer;
  return archiveYears(archive)
    .map((y) => archive.infoLayer.replaceAll("{year}", String(y)))
    .join(",");
}

/**
 * GetFeatureInfo request for the flights over a point: a 101 px window of
 * about 1 m per pixel around it in EPSG:3857, the point in the middle.
 */
export function archiveInfoUrl(
  archive: StateDopArchive,
  lat: number,
  lon: number,
): string {
  const x = (lon * Math.PI * 6378137) / 180;
  const y = Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * 6378137;
  const half = 50;
  const layers = archiveInfoLayers(archive);
  const v13 = archive.infoVersion === "1.3.0";
  const params = new URLSearchParams({
    SERVICE: "WMS",
    VERSION: archive.infoVersion,
    REQUEST: "GetFeatureInfo",
    LAYERS: layers,
    QUERY_LAYERS: layers,
    STYLES: "",
    [v13 ? "CRS" : "SRS"]: "EPSG:3857",
    BBOX: [x - half, y - half, x + half, y + half]
      .map((n) => n.toFixed(2))
      .join(","),
    WIDTH: "101",
    HEIGHT: "101",
    [v13 ? "I" : "X"]: "50",
    [v13 ? "J" : "Y"]: "50",
    INFO_FORMAT: "text/plain",
    FEATURE_COUNT: "100",
  });
  return `${archive.url}?${params}`;
}

/** One flight over a point, as the info layers list it. */
export interface ArchiveFlight {
  /** The year layer that serves the image. */
  year: number;
  /** ISO date of the flight. */
  capturedAt: string;
  resolutionM: number | null;
}

/** "2019-06-17" or "17.06.2019" as an ISO date; null otherwise. */
function isoFlightDate(value: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (iso) return value;
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  if (!de) return null;
  return `${de[3]}-${de[2].padStart(2, "0")}-${de[1].padStart(2, "0")}`;
}

/**
 * The flights in a text/plain GetFeatureInfo answer, newest first, one per
 * year layer. NRW lists every year under one layer ("Bildflugdatum",
 * "Bodenauflösung Originalbild [m/Pixel]", "Photometrie", the year in the
 * download path); Bayern answers per year layer ("ua"). Black-and-white
 * flights (Photometrie PAN) are left out: the detector was trained on
 * colour images.
 */
export function parseArchiveFlights(
  archive: StateDopArchive,
  text: string,
): ArchiveFlight[] {
  const features: Array<{ layer: string; fields: Map<string, string> }> = [];
  let layer = "";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const layerMatch = /^Layer\s+'([^']+)'/.exec(line);
    if (layerMatch) {
      layer = layerMatch[1];
      continue;
    }
    if (/^Feature\b/.test(line)) {
      features.push({ layer, fields: new Map() });
      continue;
    }
    const field = /^(.+?)\s*=\s*'(.*)'$/.exec(line);
    if (field && features.length > 0) {
      features[features.length - 1].fields.set(field[1].trim(), field[2]);
    }
  }
  const byYear = new Map<number, ArchiveFlight>();
  for (const { layer: name, fields } of features) {
    const date = isoFlightDate(
      fields.get("Bildflugdatum") ?? fields.get("ua") ?? "",
    );
    if (!date) continue;
    if ((fields.get("Photometrie") ?? "").toUpperCase() === "PAN") continue;
    const pathYear = /hist_dop_(\d{4})/.exec(
      fields.get("Download der Originalkachel") ?? "",
    )?.[1];
    const layerYear = /_(\d{4})_/.exec(name)?.[1];
    const year = Number(pathYear ?? layerYear ?? date.slice(0, 4));
    if (year < Math.max(archive.firstYear, ARCHIVE_MIN_YEAR)) continue;
    if (year > archive.lastYear) continue;
    const resolutionEntry = [...fields.entries()].find(([k]) =>
      k.startsWith("Bodenauflösung"),
    )?.[1];
    const stated = resolutionEntry ? Number(resolutionEntry) : NaN;
    const resolutionM =
      Number.isFinite(stated) && stated > 0
        ? Math.round(stated * 10000) / 10000
        : archive.resolutionFor(year);
    const known = byYear.get(year);
    // Two tiles of one year meet at the point: the later flight day.
    if (!known || date > known.capturedAt)
      byYear.set(year, { year, capturedAt: date, resolutionM });
  }
  return [...byYear.values()].sort((a, b) => b.year - a.year);
}

/** An archive's image of one flight year, as a WMS service. */
export function archiveService(
  state: GermanState,
  year: number,
): StateDopService | undefined {
  const archive = STATE_DOP_ARCHIVES[state];
  if (!archive) return undefined;
  return {
    state,
    label: `${archive.label} ${year}`,
    kind: "wms",
    url: archive.url,
    layer: archive.layer.replaceAll("{year}", String(year)),
    resolutionM: archive.resolutionFor(year) ?? 0.2,
    attribution: archive.attribution,
    license: archive.license,
    vintageYear: year,
  };
}

/** A flight as an image candidate of the series. */
export function archiveCandidate(
  archive: StateDopArchive,
  flight: ArchiveFlight,
  zoom: number,
  retrievedYear: number = new Date().getFullYear(),
): ImageryCandidate {
  return {
    id: `dop-archive:${archive.state}:${flight.year}`,
    kind: "state-dop",
    label: `${archive.label} ${flight.year}`,
    capturedAt: flight.capturedAt,
    dateSource: "state-flight-index",
    resolutionM: flight.resolutionM,
    zoom,
    attribution: archive.attribution.replaceAll(
      "{year}",
      String(retrievedYear),
    ),
    state: archive.state,
    vintage: flight.year,
    archive: true,
  };
}

/**
 * The service that draws a state candidate: an archive year, a year of a
 * service published per year, or the state's current orthophoto (from its
 * second endpoint where the candidate names it).
 */
export function candidateStateService(
  candidate: Pick<
    ImageryCandidate,
    "kind" | "state" | "vintage" | "archive" | "endpoint"
  >,
): StateDopService | undefined {
  if (candidate.kind !== "state-dop" || !candidate.state) return undefined;
  if (candidate.archive) {
    return candidate.vintage != null
      ? archiveService(candidate.state, candidate.vintage)
      : undefined;
  }
  return resolveStateService(
    candidate.state,
    candidate.vintage,
    candidate.endpoint,
  );
}
