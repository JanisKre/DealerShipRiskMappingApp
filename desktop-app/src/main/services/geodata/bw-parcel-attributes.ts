import { classifyLandUse } from "./alkis-parse";
import {
  landUseAreasOf,
  layerUrl,
  readWfs,
  type AddressPoint,
  type AttributeLayers,
  type LandUseArea,
} from "./parcel-attributes";

/**
 * Address and land use for Baden-Württemberg parcels. The INSPIRE parcels
 * of BW carry neither; the state's ALKIS WFS (`nora:`) publishes them as
 * separate layers: address points (`v_al_lagebezeichnung`, one per house
 * number, placed on the plot) and actual land use polygons
 * (`v_al_tatsaechliche_nutzung`). A parcel gets the addresses of the points
 * inside it and the land use shares sampled on a grid over it, the same
 * fields the simplified ALKIS product of other states carries
 * (docs/boundary-model.md, "Cascade v10").
 */

export const BW_NORA_WFS =
  "https://owsproxy.lgl-bw.de/owsproxy/wfs/WFS_LGL-BW_ALKIS";

const MEMBER = /<wfs:member>([\s\S]*?)<\/wfs:member>/g;

function field(body: string, name: string): string | undefined {
  const m = new RegExp(`<nora:${name}>([^<]*)</nora:${name}>`).exec(body);
  const text = m?.[1].trim();
  return text ? text : undefined;
}

/** Address points with a house number (lat lon order in EPSG:4258). */
export function parseBwAddressPoints(xml: string): AddressPoint[] {
  const points: AddressPoint[] = [];
  for (const m of xml.matchAll(MEMBER)) {
    const body = m[1];
    const street = field(body, "lagebezeichnung");
    const number = field(body, "hausnummer");
    const pos = /<gml:pos[^>]*>\s*([-\d.]+)\s+([-\d.]+)\s*<\/gml:pos>/.exec(
      body,
    );
    if (!street || !number || !pos) continue;
    const lat = Number(pos[1]);
    const lon = Number(pos[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    points.push({ point: [lon, lat], street, number });
  }
  return points;
}

/** Land use polygons with their class (from `objektname`). */
export function parseBwLandUse(xml: string): LandUseArea[] {
  const uses: LandUseArea[] = [];
  for (const m of xml.matchAll(MEMBER)) {
    const name = field(m[1], "objektname");
    if (!name) continue;
    uses.push(...landUseAreasOf(m[1], classifyLandUse(name)));
  }
  return uses;
}

/** The two layers, for `withAttributeLayers`. */
export const BW_ATTRIBUTE_LAYERS: AttributeLayers = {
  addresses: async (lat, lon, radiusM) => {
    const xml = await readWfs(
      layerUrl(
        BW_NORA_WFS,
        "nora:v_al_lagebezeichnung",
        4258,
        lat,
        lon,
        radiusM,
      ),
    );
    return xml == null ? null : parseBwAddressPoints(xml);
  },
  landUse: async (lat, lon, radiusM) => {
    const xml = await readWfs(
      layerUrl(
        BW_NORA_WFS,
        "nora:v_al_tatsaechliche_nutzung",
        4258,
        lat,
        lon,
        radiusM,
      ),
    );
    return xml == null ? null : parseBwLandUse(xml);
  },
};
