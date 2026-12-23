import { degreesAround } from "@shared/geo";
import { classifyLandUse } from "./alkis-parse";
import {
  landUseAreasOf,
  layerUrl,
  LAYER_LIMIT,
  readWfs,
  type AddressPoint,
  type AttributeLayers,
  type LandUseArea,
} from "./parcel-attributes";
import { xmlElements } from "./xml-elements";

/**
 * Address and land use for Bremen's parcels. The full-ALKIS service that
 * serves the parcels (`adv:AX_Flurstueck`) publishes both as objects of
 * their own: one address point per building
 * (`adv:AX_GeoreferenzierteGebaeudeadresse`, with street, number and
 * postcode) and one feature type per actual land use. All land-use types
 * come in one POST request; the service rejects a list of types in a GET
 * (probed live on 23 December 2026, 0.2–0.3 s per request).
 */

export const BREMEN_ALKIS_WFS =
  "https://opendata.lgln.niedersachsen.de/doorman/noauth/alkishb_wfs_sf";

/** One address point per building, with street, number and postcode. */
export const BREMEN_ADDRESS_TYPE = "adv:AX_GeoreferenzierteGebaeudeadresse";
const CRS = "urn:ogc:def:crs:EPSG::4258";

/**
 * The land-use types of the ALKIS catalogue a dealership's surroundings can
 * hold. `classifyLandUse` reads the class from the type's name.
 */
const LAND_USE_TYPES = [
  "IndustrieUndGewerbeflaeche",
  "Wohnbauflaeche",
  "FlaecheGemischterNutzung",
  "FlaecheBesondererFunktionalerPraegung",
  "Strassenverkehr",
  "Weg",
  "Platz",
  "Bahnverkehr",
  "Landwirtschaft",
  "Wald",
  "Gehoelz",
  "SportFreizeitUndErholungsflaeche",
  "Friedhof",
  "Fliessgewaesser",
  "StehendesGewaesser",
  "Hafenbecken",
] as const;

function field(xml: string, name: string): string | undefined {
  const text = new RegExp(`<(?:\\w+:)?${name}>([^<]*)<`).exec(xml)?.[1].trim();
  return text ? text : undefined;
}

/** Address points with street, house number and postcode. */
export function parseBremenAddresses(
  xml: string,
): Array<AddressPoint & { postcode?: string }> {
  const points: Array<AddressPoint & { postcode?: string }> = [];
  for (const { outer: member } of xmlElements(
    xml,
    /<(?:\w+:)?AX_GeoreferenzierteGebaeudeadresse\s/g,
    /<\/(?:\w+:)?AX_GeoreferenzierteGebaeudeadresse>/g,
  )) {
    const street = field(member, "strassenname");
    const number = field(member, "hausnummer");
    const suffix = field(member, "adressierungszusatz") ?? "";
    const pos = /<gml:pos\b[^<>]*>\s*([-\d.]+)\s+([-\d.]+)/.exec(member);
    if (!street || !number || !pos) continue;
    const lat = Number(pos[1]);
    const lon = Number(pos[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const postcode = field(member, "postleitzahl");
    points.push({
      point: [lon, lat],
      street,
      number: `${number}${suffix}`.replace(/\s+/g, ""),
      ...(postcode ? { postcode } : {}),
    });
  }
  return points;
}

/** Land-use areas, the class read from the feature type. */
export function parseBremenLandUse(xml: string): LandUseArea[] {
  const areas: LandUseArea[] = [];
  // Where each type's elements end, in order: a feature runs to the next
  // closing tag of its own type (its attributes are AX_ elements as well).
  const ends = new Map<string, number[]>();
  for (const close of xml.matchAll(/<\/(?:\w+:)?AX_(\w+)>/g)) {
    const list = ends.get(close[1]) ?? [];
    list.push(close.index + close[0].length);
    ends.set(close[1], list);
  }
  let after = 0;
  const next = new Map<string, number>();
  for (const open of xml.matchAll(/<(?:\w+:)?AX_(\w+)\s+gml:id=/g)) {
    // Inside the feature read last.
    if (open.index < after) continue;
    const type = open[1];
    const list = ends.get(type) ?? [];
    let i = next.get(type) ?? 0;
    while (i < list.length && list[i] <= open.index) i++;
    next.set(type, i);
    if (i === list.length) continue;
    after = list[i];
    areas.push(
      ...landUseAreasOf(xml.slice(open.index, after), classifyLandUse(type)),
    );
  }
  return areas;
}

/** One GetFeature body asking for every land-use type in the box. */
export function landUseRequestBody(
  lat: number,
  lon: number,
  radiusM: number,
): string {
  const { dLat, dLon } = degreesAround(lat, radiusM);
  const envelope =
    `<gml:Envelope srsName="${CRS}">` +
    `<gml:lowerCorner>${lat - dLat} ${lon - dLon}</gml:lowerCorner>` +
    `<gml:upperCorner>${lat + dLat} ${lon + dLon}</gml:upperCorner></gml:Envelope>`;
  const queries = LAND_USE_TYPES.map(
    (type) =>
      `<wfs:Query typeNames="adv:AX_${type}" srsName="${CRS}"><fes:Filter><fes:BBOX>` +
      `<fes:ValueReference>adv:position</fes:ValueReference>${envelope}` +
      `</fes:BBOX></fes:Filter></wfs:Query>`,
  ).join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<wfs:GetFeature service="WFS" version="2.0.0" count="${LAYER_LIMIT}"` +
    ` xmlns:wfs="http://www.opengis.net/wfs/2.0"` +
    ` xmlns:fes="http://www.opengis.net/fes/2.0"` +
    ` xmlns:gml="http://www.opengis.net/gml/3.2"` +
    ` xmlns:adv="http://www.adv-online.de/namespaces/adv/gid/7.1">` +
    `${queries}</wfs:GetFeature>`
  );
}

/** The two layers, for `withAttributeLayers`. */
export const BREMEN_ATTRIBUTE_LAYERS: AttributeLayers = {
  addresses: async (lat, lon, radiusM) => {
    const xml = await readWfs(
      layerUrl(BREMEN_ALKIS_WFS, BREMEN_ADDRESS_TYPE, 4258, lat, lon, radiusM),
    );
    return xml == null ? null : parseBremenAddresses(xml);
  },
  landUse: async (lat, lon, radiusM) => {
    const xml = await readWfs(BREMEN_ALKIS_WFS, {
      method: "POST",
      headers: { "Content-Type": "text/xml" },
      body: landUseRequestBody(lat, lon, radiusM),
    });
    return xml == null ? null : parseBremenLandUse(xml);
  },
};
