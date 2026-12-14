import { parcelAtPoint } from "@shared/parcel-picker";
import type { LonLat } from "../boundary/boundary-geometry";
import {
  fetchParcelsNear,
  PARCEL_SEARCH_RADIUS_M,
} from "../geodata/alkis.service";
import { statesForPoint } from "../geodata/alkis-endpoints";
import {
  BAVARIA_PARCEL_RADIUS_M,
  BAVARIA_PARCEL_STATE,
  bavariaParcelsNear,
} from "../geodata/bavaria-parcels.service";
import {
  bavariaStreetMask,
  onStreet,
} from "../geodata/bavaria-landuse.service";
import type { CountryProfile, GeoBox, ParcelProvider } from "./types";

/**
 * Germany: the ALKIS services of the federal states, and in Bayern, which
 * sells its vectors, the parcels read back from the open parcel map
 * (docs/boundary-model.md, "Cadastre coverage").
 */

/** Rough bounding box of Germany (incl. a margin for border sites). */
export const GERMANY_BBOX: GeoBox = {
  south: 47.2,
  north: 55.1,
  west: 5.8,
  east: 15.1,
};

/**
 * Country names and codes that mark an address as not German. A five-digit
 * number in a French, Italian, Spanish or US address is a postcode of that
 * country and must not be looked up in the German hail zone table.
 */
const FOREIGN_COUNTRY =
  /\b(?:france|frankreich|italia|italien|italy|espa[ñn]a|spanien|spain|usa|united states|vereinigte staaten|finland|finnland|suomi|estonia|estland|croatia|kroatien|hrvatska|serbia|serbien|mexico|mexiko|turkey|türkei|türkiye|ukraine|ukraina|polska|polen|poland|czech|tschechien|česko|slovakia|slowakei|greece|griechenland|morocco|marokko|algeria|algerien|malaysia|indonesia|indonesien|thailand)\b/i;

/**
 * The German postcode in an address: of several five-digit numbers, the
 * last one followed by a place name ("80331 München") wins over one inside
 * the street, since the postcode follows the street; else any five-digit
 * number. Null for an address that names another country.
 */
function germanPostalCode(address: string): string | null {
  if (FOREIGN_COUNTRY.test(address)) return null;
  const beforePlace = [
    ...address.matchAll(/(?:^|[\s,]|D-)(\d{5})\s+\p{L}/gu),
  ].at(-1);
  if (beforePlace) return beforePlace[1];
  const any = address.match(/\b(\d{5})\b/);
  return any ? any[1] : null;
}

/** The ALKIS service of the state at the point (alkis.service.ts). */
export const ALKIS_PARCEL_PROVIDER: ParcelProvider = {
  id: "de-alkis",
  searchRadiusM: PARCEL_SEARCH_RADIUS_M,
  parcelsNear: (lat, lon) => fetchParcelsNear(lat, lon, PARCEL_SEARCH_RADIUS_M),
};

/**
 * Bayern's parcels, read back from the open parcel map
 * (bavaria-parcels.service.ts). Null outside Bayern's rough outline.
 */
export const BAVARIA_PARCEL_MAP_PROVIDER: ParcelProvider = {
  id: "de-by-parcel-map",
  searchRadiusM: BAVARIA_PARCEL_RADIUS_M,
  parcelsNear: async (lat, lon) => {
    const parcels = await bavariaParcelsNear(lat, lon);
    if (!parcels) return null;
    return {
      parcels,
      state: BAVARIA_PARCEL_STATE,
      truncated: false,
      reachable: true,
      containsAnchor: parcelAtPoint(parcels, [lon, lat]) !== null,
      status: parcels.length > 0 ? "success" : "successEmpty",
    };
  },
  prefetch: (lat, lon) => {
    void bavariaParcelsNear(lat, lon);
  },
};

export const GERMANY: CountryProfile = {
  code: "DE",
  bbox: GERMANY_BBOX,
  regionsAt: statesForPoint,
  parcelProviders: [ALKIS_PARCEL_PROVIDER, BAVARIA_PARCEL_MAP_PROVIDER],
  // Bayern only: its free land-use map supplies the traffic areas that the
  // missing street parcels would. Null elsewhere.
  streetAt: async (lat, lon) => {
    const mask = await bavariaStreetMask(lat, lon);
    return mask ? (point: LonLat): boolean => onStreet(mask, point) : null;
  },
  namesOtherCountry: (address) => FOREIGN_COUNTRY.test(address),
  postalCode: germanPostalCode,
};
