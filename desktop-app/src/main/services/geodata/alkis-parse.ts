import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { point as turfPoint } from "@turf/helpers";
import { type LonLat } from "../boundary/boundary-geometry";
import { fromUtm } from "../boundary/utm";
import { type LandUseSection } from "../parcels/parcel-sections";
import { type LandUseArea } from "./parcel-attributes";
import { xmlElements } from "./xml-elements";

/** Reading the cadastre services' WFS answers: parcels with their use and attributes, land-use sections, polygon rings in UTM and lon/lat. */

/**
 * Land-use classes the cascade tells apart, reduced from the ALKIS
 * "Tatsächliche Nutzung" catalogue:
 *
 * - `traffic`: road, path, rail, air and ship traffic
 * - `commercial`: industry and trade (where a dealership is registered)
 * - `mixed`: mixed use (a business with flats above, a village core)
 * - `residential`: housing
 * - `open`: farmland, woodland, water, parks, sports grounds, cemeteries
 * - `other`: everything else (squares, public buildings, dumps, unknown)
 */
export type ParcelUse =
  "traffic" | "commercial" | "mixed" | "residential" | "open" | "other";

/** Share of a parcel's area per land-use class; the shares sum to 1. */
export type ParcelLandUse = Partial<Record<ParcelUse, number>>;

export interface ParcelFeature {
  ring: LonLat[];
  /**
   * Plots cut out of this parcel, inside `ring` but not part of it: a ring
   * road around a block, a yard around a transformer plot (cascade v19).
   */
  holes?: LonLat[][];
  /** Without the holes. */
  areaSqm: number;
  state: string;
  /**
   * Address text of the cadastre ("Schmiedstraße 12"; a street name alone
   * for plots without a house number), where the service publishes it.
   */
  address?: string;
  /** Actual land use by share of area, where the service publishes it. */
  landUse?: ParcelLandUse;
}

/** What a service says about a parcel besides its outline. */
export interface ParcelAttributes {
  holes?: LonLat[][];
  address?: string;
  landUse?: ParcelLandUse;
}

const USE_KEYWORDS: Array<[ParcelUse, RegExp]> = [
  // "Begleitfläche Straßenverkehr" (RLP) is the verge of a road. RLP and
  // NRW name the way itself: "Fahrweg", "Rad- und Fußweg" (v19). A
  // "Platz" is not one: dealers park their stock on squares like that.
  [
    "traffic",
    /strassenverkehr|bahnverkehr|flugverkehr|schiffsverkehr|(^|[ -])(fahr|fuss|rad|reit|geh)?weg$|^eisenbahn|fussgaengerzone/,
  ],
  ["mixed", /gemischte|mischnutzung/],
  ["residential", /wohn/],
  // Rheinland-Pfalz names the function itself ("Handel", "Handwerk").
  [
    "commercial",
    /industrie|gewerbe|handel|handwerk|dienstleistung|lager|werkstatt|tankstelle|produktion|logistik|ausstellung|^bank|beherbergung|restauration/,
  ],
  [
    "open",
    /landwirtschaft|acker|gruenland|garten|gaertnerei|reb|obst|wald|laubholz|nadelholz|gehoelz|heide|moor|sumpf|unland|vegetationslos|naturnah|gewaesser|hafenbecken|^bach$|^fluss$|^graben$|^kanal$|^altarm$|^teich$|speicherbecken|friedhof|gruenanlage|gruenflaeche|^park$|(?<!tran)sport|spielplatz|erholung|brachland|forst/,
  ],
];

/** Lower case, umlauts spelled out (Thüringen writes "Strassenverkehr"). */
function normaliseUse(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .trim();
}

/** The cascade's class of one ALKIS land-use name. */
export function classifyLandUse(name: string): ParcelUse {
  // "Industrie- und Gewerbefläche(funktion:Handel und Dienstleistung)" and
  // "Fliessgewaesser/Kanal": the class is in the leading name.
  const base = normaliseUse(name.split("(")[0].split("/")[0]);
  for (const [use, pattern] of USE_KEYWORDS) {
    if (pattern.test(base)) return use;
  }
  return "other";
}

/**
 * Parses `tntxt` of the simplified ALKIS schema: sections separated by "|",
 * each "name;area in m²" ("Straßenverkehr;249|Weg;115"). Returns shares of
 * the summed area, or undefined when nothing is readable.
 */
export function parseLandUse(tntxt: string): ParcelLandUse | undefined {
  const areas = new Map<ParcelUse, number>();
  let total = 0;
  for (const section of tntxt.split("|")) {
    const cut = section.lastIndexOf(";");
    if (cut < 0) continue;
    const area = Number.parseFloat(section.slice(cut + 1).replace(",", "."));
    if (!Number.isFinite(area) || area <= 0) continue;
    const use = classifyLandUse(section.slice(0, cut));
    areas.set(use, (areas.get(use) ?? 0) + area);
    total += area;
  }
  if (total <= 0) return undefined;
  const shares: ParcelLandUse = {};
  for (const [use, area] of areas) shares[use] = area / total;
  return shares;
}

function decodeXmlText(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

/** The content of every `member` or `featureMember` element. */
function memberBodies(xml: string): string[] {
  return xmlElements(
    xml,
    /<(?:[\w.-]+:)?(?:member|featureMember)>/g,
    /<\/(?:[\w.-]+:)?(?:member|featureMember)>/g,
  ).map((member) => member.inner);
}

function xmlField(body: string, name: string): string | undefined {
  const hit = body.match(
    new RegExp(`<(?:[\\w.-]+:)?${name}>([^<]*)</(?:[\\w.-]+:)?${name}>`),
  );
  const text = hit ? decodeXmlText(hit[1]) : "";
  return text.length > 0 ? text : undefined;
}

function ringWithHoles({
  exterior,
  interiors,
}: {
  exterior: [number, number][];
  interiors: [number, number][][];
}): { ring: [number, number][]; holes?: [number, number][][] } {
  const holes = interiors.filter((hole) => hole.length >= 4);
  return { ring: exterior, ...(holes.length > 0 ? { holes } : {}) };
}

/**
 * Exterior rings with the attributes of the feature they belong to, and the
 * plots cut out of them. A
 * feature with several polygons yields several rings with the same
 * attributes. Responses without `member` elements fall back to the rings
 * alone.
 */
export function parseParcelFeatures(
  xml: string,
): Array<{ ring: [number, number][] } & ParcelAttributes> {
  const members = memberBodies(xml);
  if (members.length === 0) {
    return parsePolygons(xml).map(ringWithHoles);
  }
  const features: Array<{ ring: [number, number][] } & ParcelAttributes> = [];
  for (const body of members) {
    const lage = xmlField(body, "lagebeztxt");
    // Sachsen writes "ohne Lage" for plots without an address.
    const address = lage && !/^ohne lage$/i.test(lage) ? lage : undefined;
    const tntxt = xmlField(body, "tntxt");
    const landUse = tntxt ? parseLandUse(tntxt) : undefined;
    for (const polygon of parsePolygons(body)) {
      features.push({
        ...ringWithHoles(polygon),
        ...(address ? { address } : {}),
        ...(landUse ? { landUse } : {}),
      });
    }
  }
  return features;
}

/**
 * Land-use sections of `ave:NutzungFlurstueck` (`nutzart`, one feature per
 * section, possibly several polygons each).
 */
export function parseLandUseSections(xml: string): LandUseSection[] {
  const sections: LandUseSection[] = [];
  for (const body of memberBodies(xml)) {
    const name = xmlField(body, "nutzart");
    if (!name) continue;
    const use = classifyLandUse(name);
    for (const ring of parseExteriorRings(body)) sections.push({ ring, use });
  }
  return sections;
}

/**
 * Reads the WFS response envelope's feature counts.
 *
 * `numberMatched` may legitimately be "unknown" — several state services do
 * not count before streaming — in which case a full page is the only signal
 * that there may be more.
 */
export function parseWfsCounts(xml: string): {
  matched: number | null;
  returned: number | null;
} {
  const matchedRaw = xml.match(/numberMatched="([^"]+)"/)?.[1];
  const returnedRaw = xml.match(/numberReturned="([^"]+)"/)?.[1];
  const toNumber = (value?: string): number | null => {
    if (value == null) return null;
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : null;
  };
  return { matched: toNumber(matchedRaw), returned: toNumber(returnedRaw) };
}

/**
 * Geographic (ETRS89) to UTM zone 32N (EPSG:25832), easting and northing in
 * metres. Krüger series to third order: millimetre accuracy within the zone,
 * far below what a search box needs.
 */
export function toUtm32(lat: number, lon: number): [number, number] {
  const a = 6_378_137;
  const f = 1 / 298.257222101;
  const k0 = 0.9996;
  const n = f / (2 - f);
  const bigA = (a / (1 + n)) * (1 + (n * n) / 4 + n ** 4 / 64);
  const phi = (lat * Math.PI) / 180;
  const dLam = ((lon - 9) * Math.PI) / 180;
  const c = (2 * Math.sqrt(n)) / (1 + n);
  const t = Math.sinh(
    Math.atanh(Math.sin(phi)) - c * Math.atanh(c * Math.sin(phi)),
  );
  const xi = Math.atan(t / Math.cos(dLam));
  const eta = Math.atanh(Math.sin(dLam) / Math.sqrt(1 + t * t));
  const alpha = [
    n / 2 - (2 * n * n) / 3 + (5 * n ** 3) / 16,
    (13 * n * n) / 48 - (3 * n ** 3) / 5,
    (61 * n ** 3) / 240,
  ];
  let e = eta;
  let nn = xi;
  alpha.forEach((al, j) => {
    const k = 2 * (j + 1);
    e += al * Math.cos(k * xi) * Math.sinh(k * eta);
    nn += al * Math.sin(k * xi) * Math.cosh(k * eta);
  });
  return [500_000 + k0 * bigA * e, k0 * bigA * nn];
}

/** Stable identity of a ring, for deduplicating pages and merged queries. */
export function ringKey(ring: [number, number][]): string {
  return ring
    .slice(0, 3)
    .map(([lo, la]) => `${lo.toFixed(7)},${la.toFixed(7)}`)
    .concat(String(ring.length))
    .join(";");
}

/** `base` plus the rings of `extra` it does not already hold. */
export function mergeRings(
  base: [number, number][][],
  extra: [number, number][][],
): [number, number][][] {
  const seen = new Set(base.map(ringKey));
  return [...base, ...extra.filter((ring) => !seen.has(ringKey(ring)))];
}

/**
 * True when a WFS page does not prove that the answer is complete: more
 * features exist than have arrived, or the page is (nearly) full while the
 * service names no larger total.
 *
 * Rheinland-Pfalz and Thüringen cap the answer first, drop the features
 * outside the box and then report what is left as the total: "244 of 244"
 * for a box with 619 parcels (found 23 December 2026). Their total is
 * therefore only believed when the page is clearly not full.
 */
export function pageMayContinue(
  xml: string,
  startIndex: number,
  limit: number,
): boolean {
  const { matched, returned } = parseWfsCounts(xml);
  // Some services (Hessen, Hamburg) always write numberReturned="0"; the
  // members of the page are then the only count there is.
  const count = returned != null && returned > 0 ? returned : memberCount(xml);
  if (count === 0) return false;
  if (matched != null && matched > startIndex + count) return true;
  return count >= FULL_PAGE_SHARE * limit;
}

/** A page holding this share of the requested features counts as full. */
const FULL_PAGE_SHARE = 0.9;

/** Features in a WFS page, counted by their `member` elements. */
export function memberCount(xml: string): number {
  return (xml.match(/<(?:[\w.-]+:)?(?:member|featureMember)>/g) ?? []).length;
}

/**
 * Keeps only the `element` features of an answer that holds several layers
 * (nested feature collections), each wrapped as one `wfs:member`, with the
 * answer's own counts. Other layers (buildings, land use, administrative
 * units) would otherwise be read as parcels. The features of `areas`
 * (land-use areas) are kept behind them, each as one `landUseArea`, which
 * the parcel readers do not see (`parseLandUseAreas`).
 */
export function onlyFeatureMembers(
  xml: string,
  element: string,
  areas?: string,
): string {
  const featuresOf = (name: string): string[] =>
    xmlElements(
      xml,
      new RegExp(`<(?:[\\w.-]+:)?${name}\\s+gml:id=`, "g"),
      new RegExp(`</(?:[\\w.-]+:)?${name}>`, "g"),
    ).map((feature) => feature.outer);
  const head = /<wfs:FeatureCollection\b[^<>]*>/.exec(xml)?.[0] ?? "";
  const features = featuresOf(element).map(
    (feature) => `<wfs:member>${feature}</wfs:member>`,
  );
  // The outer collection counts every layer; the parcels are what is left.
  const count = String(features.length);
  const opening = head
    ? head
        .replace(/numberReturned="[^"]*"/, `numberReturned="${count}"`)
        .replace(/numberMatched="[^"]*"/, `numberMatched="${count}"`)
    : "<wfs:FeatureCollection>";
  const uses = areas
    ? featuresOf(areas).map((area) => `<landUseArea>${area}</landUseArea>`)
    : [];
  return `${opening}${features.join("")}${uses.join("")}</wfs:FeatureCollection>`;
}

/** The land-use areas `onlyFeatureMembers` kept, in the answer's own CRS. */
export function parseLandUseAreas(xml: string): LandUseArea[] {
  const areas: LandUseArea[] = [];
  for (const { inner } of xmlElements(
    xml,
    /<landUseArea>/g,
    /<\/landUseArea>/g,
  )) {
    const name = xmlField(inner, "nutzart");
    if (!name) continue;
    const use = classifyLandUse(name);
    for (const { exterior, interiors } of parsePolygons(inner)) {
      areas.push({
        ring: exterior,
        ...(interiors.length > 0 ? { holes: interiors } : {}),
        use,
      });
    }
  }
  return areas;
}

/** Rings read from a UTM answer ([north, east] after the axis flip) to [lon, lat]. */
export function ringsFromUtm(
  rings: [number, number][],
  zone: number,
): [number, number][] {
  return rings.map(([north, east]) => fromUtm(east, north, zone));
}

/**
 * Extracts the exterior rings (`gml:exterior`) of all `gml:Polygon` and
 * `gml:PolygonPatch` elements in the GML. The latter appears wrapped in a
 * `gml:Surface`/`gml:patches` (e.g. Hesse's INSPIRE download service) rather
 * than a bare `gml:Polygon` — GML3.2's more general surface encoding of the
 * exact same exterior/interior ring structure, so no separate handling is
 * needed once the element name is matched too.
 *
 * Coordinates arrive as "lat lon lat lon …" (EPSG:4258/4326, both with
 * geographic axis order lat,lon) and are flipped to [lon, lat]
 * (GeoJSON convention). Works independently of the surrounding schema
 * (INSPIRE `cp:CadastralParcel`, NRW `ave:Flurstueck`, Berlin
 * `alkis_flurstuecke:flurstuecke`, …) — all use the same GML geometry.
 */
export function parseExteriorRings(xml: string): [number, number][][] {
  return parsePolygons(xml).map((polygon) => polygon.exterior);
}

/**
 * Polygons with their interior rings: courtyards of a building, parcels
 * enclosed by another. `parseExteriorRings` drops the holes.
 */
export function parsePolygons(
  xml: string,
): Array<{ exterior: [number, number][]; interiors: [number, number][][] }> {
  const polygons: Array<{
    exterior: [number, number][];
    interiors: [number, number][][];
  }> = [];
  for (const polygon of xmlElements(
    xml,
    /<(?:[\w.-]+:)?(?:PolygonPatch|Polygon)\b/g,
    /<\/(?:[\w.-]+:)?(?:PolygonPatch|Polygon)>/g,
  )) {
    const [exterior] = xmlElements(
      polygon.inner,
      /<(?:[\w.-]+:)?exterior>/g,
      /<\/(?:[\w.-]+:)?exterior>/g,
    );
    if (!exterior) continue;
    const ring = ringFromGml(exterior.inner);
    if (!ring) continue;
    const interiors: [number, number][][] = [];
    for (const interior of xmlElements(
      polygon.inner,
      /<(?:[\w.-]+:)?interior>/g,
      /<\/(?:[\w.-]+:)?interior>/g,
    )) {
      const hole = ringFromGml(interior.inner);
      if (hole) interiors.push(hole);
    }
    polygons.push({ exterior: ring, interiors });
  }
  return polygons;
}

/**
 * One closed ring from a GML ring element. A LinearRing has one posList; a
 * Ring (e.g. Hamburg) is a chain of curve segments, each with its own
 * posList, joined end to start. Null for fewer than three points.
 */
function ringFromGml(gml: string): [number, number][] | null {
  const ring: [number, number][] = [];
  for (const list of xmlElements(
    gml,
    /<(?:[\w.-]+:)?posList[^<>]*>/g,
    /<\/(?:[\w.-]+:)?posList>/g,
  )) {
    const nums = list.inner.trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const la = nums[i];
      const lo = nums[i + 1];
      if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
      const prev = ring[ring.length - 1];
      if (prev && prev[0] === lo && prev[1] === la) continue;
      ring.push([lo, la]);
    }
  }
  if (ring.length < 3) return null;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first);
  return ring;
}

/**
 * Whether the geocoded point actually falls inside one of the parcels.
 *
 * This is a real confidence signal and the two cases must not be conflated: a
 * parcel *containing* the point identifies the property, whereas the *nearest*
 * parcel is a guess that happens to be close. The services will not make this
 * distinction for us (their spatial filter is ignored — see the header), so it
 * is made here.
 */
export function parcelContainsPoint(
  parcels: ParcelFeature[],
  lat: number,
  lon: number,
): boolean {
  const pt = turfPoint([lon, lat]);
  return parcels.some((parcel) =>
    booleanPointInPolygon(pt, {
      type: "Polygon",
      coordinates: [parcel.ring, ...(parcel.holes ?? [])],
    }),
  );
}
