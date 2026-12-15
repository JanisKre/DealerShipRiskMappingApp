import { haversineMeters } from "@shared/dedupe";
import { postcodeAndTown, postcodeOf } from "@shared/address-parts";
import {
  parcelAtPoint,
  type AddressParcels,
  type ParcelsAround,
  type PickerParcel,
  type PickerParcelOrigin,
} from "@shared/parcel-picker";
import type { ParcelFeature } from "../geodata/alkis-parse";
import {
  fetchParcelsNear,
  PARCEL_FALLBACK_RADIUS_M,
  PARCEL_SEARCH_RADIUS_M,
  type ParcelLookup,
} from "../geodata/alkis.service";
import { bavariaParcelsNear } from "../geodata/bavaria-parcels.service";
import { isRoadParcel } from "../boundary/cascade-parcels";
import { addressKeys, sharesAddress } from "../boundary/parcel-address";
import { geocode } from "../search/geocoding.service";
import {
  officialHouseCoordinate,
  parseStreetAddress,
} from "../search/house-coordinates.service";

/**
 * Parcels for the boundary editor (docs/boundary-editing.md): the parcels
 * around a site, and the parcels of a further address of the same site.
 * Both read the cadastre the way the boundary cascade does, from the same
 * cache, so the editor offers exactly the parcels the automatic outline was
 * built from.
 */

/**
 * Farthest a further address may lie from the site. A dealership that
 * spans "Kirchstraße 3" and "Kirchstraße 4" has both on one block; a hit
 * kilometres away is a namesake street in another town.
 */
export const ADDRESS_MAX_DISTANCE_M = 1_500;

interface Lookup {
  parcels: ParcelFeature[];
  status: ParcelLookup["status"];
  origin?: PickerParcelOrigin;
}

type FetchParcels = typeof fetchParcelsNear;
type FetchBavaria = typeof bavariaParcelsNear;

/**
 * ALKIS vectors, or in Bayern the parcels read back from the parcel map.
 * As in the boundary cascade, the parcel map is asked too when the ALKIS
 * answer has no parcel at the point: near the Bavarian border a
 * neighbouring state's service answers with its own parcels across the
 * line. The answer that holds the point wins.
 */
async function lookupParcels(
  lat: number,
  lon: number,
  radiusM: number,
  deps: { fetchParcels: FetchParcels; fetchBavaria: FetchBavaria },
): Promise<Lookup> {
  const lookup = await deps.fetchParcels(lat, lon, radiusM).catch(() => null);
  const cadastre: Lookup | null =
    lookup && lookup.parcels.length > 0
      ? { parcels: lookup.parcels, status: lookup.status, origin: "cadastre" }
      : null;
  if (cadastre && lookup?.containsAnchor) return cadastre;
  const bavaria = await deps.fetchBavaria(lat, lon).catch(() => null);
  if (
    bavaria &&
    bavaria.length > 0 &&
    (!cadastre || parcelAtPoint(bavaria, [lon, lat]))
  ) {
    return { parcels: bavaria, status: "success", origin: "parcelMap" };
  }
  if (cadastre) return cadastre;
  return {
    parcels: [],
    status:
      bavaria === null && (!lookup || lookup.status !== "successEmpty")
        ? "transientFailure"
        : "successEmpty",
  };
}

function toPickerParcels(parcels: ParcelFeature[]): PickerParcel[] {
  return parcels.map((parcel) => ({
    ring: parcel.ring,
    areaSqm: Math.round(parcel.areaSqm),
    ...(parcel.address ? { address: parcel.address.slice(0, 300) } : {}),
    street: isRoadParcel(parcel, parcels),
  }));
}

/** The parcels around a site, for tapping them in and out of its outline. */
export async function parcelsAround(
  lat: number,
  lon: number,
  deps: { fetchParcels: FetchParcels; fetchBavaria: FetchBavaria } = {
    fetchParcels: fetchParcelsNear,
    fetchBavaria: bavariaParcelsNear,
  },
): Promise<ParcelsAround> {
  const lookup = await lookupParcels(lat, lon, PARCEL_SEARCH_RADIUS_M, deps);
  if (lookup.parcels.length === 0) {
    return {
      status: lookup.status === "successEmpty" ? "empty" : "unavailable",
      parcels: [],
    };
  }
  return {
    status: lookup.status === "partial" ? "partial" : "success",
    ...(lookup.origin ? { origin: lookup.origin } : {}),
    parcels: toPickerParcels(lookup.parcels).slice(0, 1_500),
  };
}

/**
 * The typed address with the site's postcode and town where it has none:
 * "Kirchstraße 4" next to "Kirchstraße 3, 12345 Musterstadt" is looked up
 * as "Kirchstraße 4, 12345 Musterstadt".
 */
export function completeAddress(typed: string, siteAddress?: string): string {
  const text = typed.trim().replace(/\s+/g, " ");
  if (postcodeOf(text)) return text;
  const town = postcodeAndTown(siteAddress);
  return town ? `${text}, ${town}` : text;
}

export interface AddressDeps {
  fetchParcels: FetchParcels;
  fetchBavaria: FetchBavaria;
  houseCoordinate: typeof officialHouseCoordinate;
  geocode: typeof geocode;
}

const DEFAULT_ADDRESS_DEPS: AddressDeps = {
  fetchParcels: fetchParcelsNear,
  fetchBavaria: bavariaParcelsNear,
  houseCoordinate: officialHouseCoordinate,
  geocode,
};

/**
 * True when a geocoder label names the house number. For a number it does
 * not know, the geocoder answers with the street ("Zeithstraße, Siegburg,
 * …"), and its point lies on the carriageway: that is "not found", not an
 * address without a parcel.
 */
export function labelHasNumber(label: string, number: string): boolean {
  return new RegExp(
    `(?:^|[\\s,])${number}(?:\\s?[a-z])?(?=[\\s,]|$)`,
    "i",
  ).test(label);
}

/** Where the address is: the official house coordinate, else the geocoder. */
async function locate(
  query: string,
  site: { lat: number; lon: number },
  deps: AddressDeps,
): Promise<{
  lat: number;
  lon: number;
  locatedBy: "houseCoordinate" | "geocoder";
} | null> {
  const official = await deps.houseCoordinate(query, site).catch(() => null);
  if (
    official &&
    haversineMeters(site.lat, site.lon, official.lat, official.lon) <=
      ADDRESS_MAX_DISTANCE_M
  ) {
    return {
      lat: official.lat,
      lon: official.lon,
      locatedBy: "houseCoordinate",
    };
  }
  const hits = await deps.geocode(query).catch(() => []);
  const parsed = parseStreetAddress(query);
  const nearest = hits
    .map((hit) => ({
      ...hit,
      distance: haversineMeters(site.lat, site.lon, hit.lat, hit.lon),
    }))
    .filter(
      (hit) =>
        hit.distance <= ADDRESS_MAX_DISTANCE_M &&
        (!parsed || labelHasNumber(hit.label, parsed.number)),
    )
    .sort((a, b) => a.distance - b.distance)[0];
  return nearest
    ? { lat: nearest.lat, lon: nearest.lon, locatedBy: "geocoder" }
    : null;
}

/**
 * Address points up to this far from the site are read from the parcels
 * around the site (`PARCEL_SEARCH_RADIUS_M`), which the editor loaded
 * already and the cache holds; the margin keeps the address's own parcels
 * inside that box.
 */
export const SITE_PARCELS_REACH_M =
  PARCEL_SEARCH_RADIUS_M - PARCEL_FALLBACK_RADIUS_M;

/**
 * The parcels around an address point: the site's parcels when the point
 * lies on one of them, else a lookup around the point itself. A further
 * address of a dealership often lies on the same block, so the first answer
 * needs no request and is there while the service is down. An address
 * further along the street ("Dingbreite 6", 400 m from "Dingbreite 5") is
 * looked up at its own point; `fetchParcelsNear` asks the candidate states
 * at once there, so a neighbouring state's dead service does not hold it up.
 */
async function parcelsAtAddress(
  point: { lat: number; lon: number },
  site: { lat: number; lon: number },
  deps: AddressDeps,
): Promise<Lookup> {
  if (
    haversineMeters(site.lat, site.lon, point.lat, point.lon) <=
    SITE_PARCELS_REACH_M
  ) {
    const around = await lookupParcels(
      site.lat,
      site.lon,
      PARCEL_SEARCH_RADIUS_M,
      deps,
    );
    if (parcelAtPoint(around.parcels, [point.lon, point.lat])) return around;
  }
  return lookupParcels(point.lat, point.lon, PARCEL_FALLBACK_RADIUS_M, deps);
}

/**
 * The parcels of a further address of a site: every parcel whose cadastre
 * address carries the same street and house number, else (no addresses in
 * the cadastre, as in Bayern, Berlin and Bremen) the parcel at the address
 * point. Road parcels are never taken: a geocoded point often lies on the
 * carriageway.
 */
export async function parcelsForAddress(
  typed: string,
  site: { lat: number; lon: number; address?: string },
  deps: AddressDeps = DEFAULT_ADDRESS_DEPS,
): Promise<AddressParcels> {
  const query = completeAddress(typed, site.address);
  const keys = new Set(addressKeys(query));
  if (!parseStreetAddress(query) || keys.size === 0) {
    return { status: "invalid", query, parcels: [] };
  }
  const located = await locate(query, site, deps);
  if (!located) return { status: "notFound", query, parcels: [] };
  const point = { lat: located.lat, lon: located.lon };
  const lookup = await parcelsAtAddress(point, site, deps);
  const base = {
    query,
    point,
    locatedBy: located.locatedBy,
    ...(lookup.origin ? { origin: lookup.origin } : {}),
  };
  if (lookup.parcels.length === 0) {
    return {
      ...base,
      status:
        lookup.status === "transientFailure" ? "unavailable" : "noParcels",
      parcels: [],
    };
  }
  const parcels = toPickerParcels(lookup.parcels);
  const lots = parcels.filter((parcel) => !parcel.street);
  const byAddress = lots.filter((parcel) =>
    sharesAddress(keys, parcel.address),
  );
  if (byAddress.length > 0) {
    return {
      ...base,
      status: "found",
      matchedBy: "address",
      parcels: byAddress.slice(0, 50),
    };
  }
  const atPoint = parcelAtPoint(lots, [point.lon, point.lat]);
  // A parcel at the point with another house number is the neighbour's:
  // better nothing than the wrong plot.
  if (!atPoint || addressKeys(atPoint.address).length > 0) {
    return { ...base, status: "noParcels", parcels: [] };
  }
  return { ...base, status: "found", matchedBy: "point", parcels: [atPoint] };
}
