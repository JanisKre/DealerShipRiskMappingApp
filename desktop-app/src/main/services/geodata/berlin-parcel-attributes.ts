import { parseBerlinAddresses } from "../search/house-coordinates.service";
import { classifyLandUse } from "./alkis-parse";
import {
  landUseAreasOf,
  layerUrl,
  readWfs,
  type AttributeLayers,
  type LandUseArea,
} from "./parcel-attributes";

/**
 * Address and land use for Berlin's parcels: the address service
 * (`adressen_berlin`, one point per house number) and the land-use areas of
 * the ALKIS service (`alkis:tatsaechlichenutzungflaechen`, the class as the
 * name of the ALKIS object type). Probed live on 23 December 2026.
 */

const ALKIS_WFS = "https://gdi.berlin.de/services/wfs/alkis";
const ADDRESS_WFS = "https://gdi.berlin.de/services/wfs/adressen_berlin";

/** Land-use areas, the class read from `bezeich` ("AX_Wohnbauflaeche"). */
export function parseBerlinLandUse(xml: string): LandUseArea[] {
  const areas: LandUseArea[] = [];
  for (const [, member] of xml.matchAll(
    /<wfs:member\b[^>]*>([\s\S]*?)<\/wfs:member>/g,
  )) {
    const type = /<alkis:bezeich>AX_([^<]+)</.exec(member)?.[1];
    if (type) areas.push(...landUseAreasOf(member, classifyLandUse(type)));
  }
  return areas;
}

/** The two layers, for `withAttributeLayers`. */
export const BERLIN_ATTRIBUTE_LAYERS: AttributeLayers = {
  addresses: async (lat, lon, radiusM) => {
    const xml = await readWfs(
      layerUrl(
        ADDRESS_WFS,
        "adressen_berlin:adressen_berlin",
        4326,
        lat,
        lon,
        radiusM,
      ),
    );
    if (xml == null) return null;
    return parseBerlinAddresses(xml).flatMap((address) =>
      address.street
        ? [
            {
              point: [address.lon, address.lat] as [number, number],
              street: address.street,
              number: address.houseNumber,
            },
          ]
        : [],
    );
  },
  landUse: async (lat, lon, radiusM) => {
    const xml = await readWfs(
      layerUrl(
        ALKIS_WFS,
        "alkis:tatsaechlichenutzungflaechen",
        4326,
        lat,
        lon,
        radiusM,
      ),
    );
    return xml == null ? null : parseBerlinLandUse(xml);
  },
};
