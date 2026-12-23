import {
  parseInspireAddresses,
  resolveStreets,
} from "../search/house-coordinates.service";
import type { ParcelUse } from "./alkis-parse";
import {
  landUseAreasOf,
  layerUrl,
  readWfs,
  type AttributeLayers,
  type LandUseArea,
} from "./parcel-attributes";

/**
 * Address and land use for the Saarland's parcels from its INSPIRE download
 * services: house coordinates (the street by a second request) and the
 * existing land use, whose classes follow the INSPIRE code list HILUCS.
 * Probed live on 23 December 2026.
 */

const ADDRESS_WFS =
  "https://geoportal.saarland.de/gdi-sl/inspirewfs_Adressen_Hauskoordinaten";
const LAND_USE_WFS =
  "https://geoportal.saarland.de/gdi-sl/inspirewfs_Existierende_Bodennutzung_ALKIS";

/** HILUCS codes by prefix, the longer (more specific) ones first. */
const HILUCS_CLASSES: Array<[string, ParcelUse]> = [
  ["3_4", "open"], // cultural, entertainment and recreational services
  ["3_3", "other"], // community services
  ["4_1", "traffic"], // transport networks
  ["5_2", "mixed"], // residential with other compatible uses
  ["5_3", "mixed"],
  ["1_", "open"], // primary production: farming, forestry, mining
  ["2_", "commercial"],
  ["3_", "commercial"],
  ["5_", "residential"],
  ["6_3", "open"], // natural areas not in other economic use
];

/** The cascade's class of an INSPIRE land-use code ("3_TertiaryProduction"). */
export function classifyHilucs(code: string): ParcelUse {
  return (
    HILUCS_CLASSES.find(([prefix]) => code.startsWith(prefix))?.[1] ?? "other"
  );
}

export function parseSaarlandLandUse(xml: string): LandUseArea[] {
  const areas: LandUseArea[] = [];
  for (const [, member] of xml.matchAll(
    /<wfs:member\b[^>]*>([\s\S]*?)<\/wfs:member>/g,
  )) {
    const code = /codelist\/HILUCSValue\/([\w-]+)/.exec(member)?.[1];
    if (code) areas.push(...landUseAreasOf(member, classifyHilucs(code)));
  }
  return areas;
}

/** The two layers, for `withAttributeLayers`. */
export const SAARLAND_ATTRIBUTE_LAYERS: AttributeLayers = {
  addresses: async (lat, lon, radiusM) => {
    const xml = await readWfs(
      layerUrl(ADDRESS_WFS, "ad:Address", 4258, lat, lon, radiusM),
    );
    if (xml == null) return null;
    const named = await resolveStreets(
      ADDRESS_WFS,
      parseInspireAddresses(xml),
    ).catch(() => null);
    return (
      named?.flatMap((address) =>
        address.street
          ? [
              {
                point: [address.lon, address.lat] as [number, number],
                street: address.street,
                number: address.houseNumber,
              },
            ]
          : [],
      ) ?? null
    );
  },
  landUse: async (lat, lon, radiusM) => {
    const xml = await readWfs(
      layerUrl(
        LAND_USE_WFS,
        "elu:ExistingLandUseObject",
        4258,
        lat,
        lon,
        radiusM,
      ),
    );
    return xml == null ? null : parseSaarlandLandUse(xml);
  },
};
