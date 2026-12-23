import { haversineMeters } from "@shared/dedupe";
import { interiorPoint } from "../boundary/cascade-geometry";
import { isRoadParcel } from "../boundary/cascade-parcels";
import { addressKeys, sharesAddress } from "../boundary/parcel-address";
import { fetchParcelsNear } from "../geodata/alkis.service";
import { GERMANY, profileCovers } from "../parcels/profiles";

/**
 * The position of an address read off the cadastre: every state but Bayern
 * publishes the house numbers of its parcels, also those without an address
 * service of their own (house-coordinates.service.ts). Used when the
 * geocoder knew only the street: its middle can be hundreds of metres from
 * the house (docs/boundary-model.md, "Cascade v18").
 */

/** Search radius around the geocoder's point. */
export const CADASTRE_ADDRESS_RADIUS_M = 400;

/** Parcels with one address spread further than this are not one place. */
const ONE_PLACE_M = 200;

export interface CadastreAddressPoint {
  lat: number;
  lon: number;
  state: string;
}

/**
 * A point inside the largest parcel that carries the address, or null when
 * none near the point does, when they lie far apart, or when the cadastre
 * does not answer.
 */
export async function cadastreAddressPoint(
  address: string,
  near: { lat: number; lon: number },
): Promise<CadastreAddressPoint | null> {
  const keys = new Set(addressKeys(address));
  if (keys.size === 0 || !profileCovers(GERMANY, near.lat, near.lon)) {
    return null;
  }
  const lookup = await fetchParcelsNear(
    near.lat,
    near.lon,
    CADASTRE_ADDRESS_RADIUS_M,
  ).catch(() => null);
  const places = (lookup?.parcels ?? [])
    .filter(
      (parcel) =>
        sharesAddress(keys, parcel.address) &&
        !isRoadParcel(parcel, lookup!.parcels),
    )
    .sort((a, b) => b.areaSqm - a.areaSqm)
    .map((parcel) => {
      const [lon, lat] = interiorPoint(parcel.ring);
      return { lat, lon, state: parcel.state };
    });
  const [best] = places;
  if (!best) return null;
  const spread = places.some(
    (place) =>
      haversineMeters(best.lat, best.lon, place.lat, place.lon) > ONE_PLACE_M,
  );
  return spread ? null : best;
}
