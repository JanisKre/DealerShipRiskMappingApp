import type { LonLat } from "../boundary/boundary-geometry";
import type { ParcelLookup } from "../geodata/alkis.service";

/**
 * The contracts that keep the boundary orchestration free of any one
 * country's cadastre (docs/boundary-model.md, "Adding a country").
 *
 * `boundary.service.ts` asks the country profile at a point for its parcel
 * providers and traffic areas; the cascade only ever sees parcels
 * (`ParcelFeature`), whichever service they came from. Adding a country
 * means adding a profile with its providers to `profiles.ts`, not editing
 * the orchestration or the cascade.
 */

/** A rough geographic rectangle in degrees. */
export interface GeoBox {
  south: number;
  north: number;
  west: number;
  east: number;
}

/** One source of cadastral parcels for the points of a country. */
export interface ParcelProvider {
  /** Stable id for logs and docs, e.g. "de-alkis". */
  readonly id: string;
  /**
   * Radius around the point this provider searches, in metres. For the
   * first provider of a profile it is the radius the boundary trace
   * compares `completeRadiusM` against ("cadastre complete within …").
   */
  readonly searchRadiusM: number;
  /**
   * Parcels around the point. Null (or an empty list) when the provider
   * does not cover the point or failed; the provider decides coverage
   * itself (a state service, a region box).
   */
  parcelsNear(lat: number, lon: number): Promise<ParcelLookup | null>;
  /**
   * Starts the request early so the answer is cached by the time the
   * boundary runs. Optional: a provider without it is asked only then.
   */
  prefetch?(lat: number, lon: number): void;
}

/**
 * Everything the app needs to know about one country to find a lot
 * boundary there and to read its addresses.
 */
export interface CountryProfile {
  /** ISO 3166-1 alpha-2 code, e.g. "DE". */
  readonly code: string;
  /**
   * Rough extent of the country, with a margin for sites on the border.
   * Picks the profile for a point; it may overlap a neighbour's box, and
   * every provider must still check its own coverage.
   */
  readonly bbox: GeoBox;
  /**
   * Region names (federal states, provinces) whose rough extent holds the
   * point, smallest first; extents overlap near borders.
   */
  regionsAt(lat: number, lon: number): string[];
  /**
   * Parcel providers in the order they are asked. The first one is the
   * cadastre of record: it is asked in parallel with OSM and the building
   * footprints, waited for (its own timeouts bound it), and its status is
   * what the boundary trace reports. Every later one only fills a gap: it
   * is asked when no earlier provider returned a parcel at the point (a
   * neighbouring state's cadastre may answer across the border), and only
   * until the analysis' building deadline.
   */
  readonly parcelProviders: readonly ParcelProvider[];
  /**
   * Traffic areas around a point that has no parcels at all, as a test
   * for "this point lies on a street". Without parcels there are no street
   * parcels to cut an outline back at; a land-use map can stand in. Null
   * where the country has no such source or the point is not covered.
   */
  streetAt?(
    lat: number,
    lon: number,
  ): Promise<((point: LonLat) => boolean) | null>;
  /** True when an address names another country (it is then not read here). */
  namesOtherCountry(address: string): boolean;
  /** The postal code in an address, by this country's conventions; null without one. */
  postalCode(address: string): string | null;
}
