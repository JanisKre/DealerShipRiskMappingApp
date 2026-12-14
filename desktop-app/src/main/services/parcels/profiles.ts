import type { ParcelLookup } from "../geodata/alkis.service";
import { GERMANY } from "./germany";
import type { CountryProfile } from "./types";

export type { CountryProfile, GeoBox, ParcelProvider } from "./types";
export { GERMANY } from "./germany";

/**
 * The countries the app can outline lots in, in the order their boxes are
 * tried. Rough boxes overlap at borders; a later profile only answers for
 * a point no earlier box holds. Add a country here (docs/boundary-model.md,
 * "Adding a country").
 */
export const COUNTRY_PROFILES: readonly CountryProfile[] = [GERMANY];

/** The profile whose box holds the point; null where no country is covered. */
export function countryProfileAt(
  lat: number,
  lon: number,
): CountryProfile | null {
  return (
    COUNTRY_PROFILES.find((profile) => profileCovers(profile, lat, lon)) ?? null
  );
}

/** True when the point lies in the profile's rough box. */
export function profileCovers(
  profile: CountryProfile,
  lat: number,
  lon: number,
): boolean {
  const { bbox } = profile;
  return (
    lat >= bbox.south &&
    lat <= bbox.north &&
    lon >= bbox.west &&
    lon <= bbox.east
  );
}

/**
 * The parcel answer for a point no profile covers: nothing asked, no
 * service. The same answer the ALKIS lookup gives outside every state.
 */
export function noParcelSource(): ParcelLookup {
  return {
    parcels: [],
    state: null,
    truncated: false,
    reachable: false,
    containsAnchor: false,
    status: "unsupportedHere",
  };
}

/**
 * Starts the requests for the parcel sources a profile prefetches (and its
 * traffic areas), so they are cached by the time the boundary runs. A
 * no-op where no profile covers the point or nothing is prefetched.
 */
export function prefetchParcelSources(lat: number, lon: number): void {
  const profile = countryProfileAt(lat, lon);
  if (!profile) return;
  void profile.streetAt?.(lat, lon);
  for (const provider of profile.parcelProviders) {
    provider.prefetch?.(lat, lon);
  }
}
