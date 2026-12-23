import { cached, TTL } from "../core/cache.service";
import { fetchWithResilience, readJsonLimited } from "../core/http.service";
import { geocodingCacheDays, nominatimSearchUrl } from "../core/policy.service";
import { getCacheDb } from "../../db/cache-database";
import { matchesSite } from "../boundary/site-membership";
import { haversineMeters } from "@shared/dedupe";
import {
  houseNumbersOf,
  isPoBox,
  postcodeOf,
  streetAndNumbers,
} from "@shared/address-parts";

/**
 * Geocoding via Nominatim, called directly from the main process (no CORS).
 * Results are cached persistently. Nominatim requires a User-Agent.
 *
 * The public instance has no contract with the app's users; an
 * organisation can point the app at its own instance with the machine-wide
 * policy (`geocoding.nominatimUrl`, validated like any service URL: HTTPS,
 * or HTTP on this computer).
 */
export const PUBLIC_NOMINATIM_URL =
  "https://nominatim.openstreetmap.org/search";

/** The Nominatim search endpoint in use. */
export function nominatimUrl(): string {
  return nominatimSearchUrl(PUBLIC_NOMINATIM_URL);
}
// The app-wide User-Agent (name, version, project URL) is set by http.service.

export interface GeocodeResult {
  label: string;
  lat: number;
  lon: number;
}

/** A Nominatim hit with the details needed to tell candidates apart. */
export interface GeocodeCandidate extends GeocodeResult {
  name?: string;
  /** Nominatim `category`/`type`, e.g. "shop"/"car". */
  category?: string;
  type?: string;
  postcode?: string;
  houseNumber?: string;
  /**
   * Nominatim `place_rank`: 30 is a building or POI, 26–27 a street, lower
   * a district or town. Tells a rooftop hit from a street centroid.
   */
  placeRank?: number;
  /** Nominatim `addresstype`, e.g. "building", "road", "suburb". */
  addressType?: string;
}

/** A hit on a building, house number or POI, not a street or area centroid. */
export function isHouseLevel(hit: GeocodeCandidate): boolean {
  return (hit.placeRank ?? 0) >= 30 || hit.houseNumber != null;
}

/** An empty answer is cached for a day only: the address may be fixed in OSM. */
const EMPTY_GEOCODE_TTL_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Lifetime of a geocoding answer: the policy's `cacheDays`, else 30 days. */
export function geocodeTtlMs(): number {
  const days = geocodingCacheDays();
  return days != null ? days * DAY_MS : TTL.geocode;
}

/**
 * Cache keys that hold addresses (and, for Nominatim, dealership names):
 * geocoder answers and the official house coordinates of the states.
 */
export const GEOCODING_CACHE_PREFIXES = [
  "geocode:",
  "house-coordinate:",
] as const;

function prefixRange(prefix: string): [string, string] {
  return [prefix, `${prefix}\uffff`];
}

/** Deletes every cached geocoding answer; returns how many were removed. */
export function clearGeocodingCache(): number {
  const db = getCacheDb();
  let removed = 0;
  for (const prefix of GEOCODING_CACHE_PREFIXES) {
    removed += db
      .prepare("DELETE FROM api_cache WHERE key >= ? AND key < ?")
      .run(...prefixRange(prefix)).changes;
  }
  return removed;
}

/**
 * Enforces the retention: removes geocoding answers that expired (the
 * cache otherwise keeps stale answers as an offline fallback) and answers
 * stored for longer than the current retention allows (after the policy
 * shortened it). Run at start-up; returns how many were removed.
 */
export function pruneGeocodingCache(now = Date.now()): number {
  const db = getCacheDb();
  const latest = now + geocodeTtlMs();
  let removed = 0;
  for (const prefix of GEOCODING_CACHE_PREFIXES) {
    removed += db
      .prepare(
        "DELETE FROM api_cache WHERE key >= ? AND key < ? AND (expires_at < ? OR expires_at > ?)",
      )
      .run(...prefixRange(prefix), now, latest).changes;
  }
  return removed;
}

/**
 * Geocoder hits for a query. With the dealership's name the hit an analysis
 * would pick comes first (`pickGeocodeHit`), so a preview and the analysis
 * agree; the name only ranks the hits and is not sent anywhere.
 */
export async function geocode(
  query: string,
  name?: string,
): Promise<GeocodeResult[]> {
  if (isPoBox(query)) return [];
  const hits = await geocodeCandidates(query);
  const pick =
    name != null ? pickGeocodeHit(hits, { name, address: query }) : null;
  const ordered = pick
    ? [pick.hit, ...hits.filter((hit) => hit !== pick.hit)]
    : hits;
  return ordered.map(({ label, lat, lon }) => ({ label, lat, lon }));
}

export async function geocodeCandidates(
  query: string,
): Promise<GeocodeCandidate[]> {
  const key = `geocode:v3:${query.toLowerCase().trim()}`;
  const ttl = geocodeTtlMs();
  return cached(
    key,
    ttl,
    async () => {
      const url = `${nominatimUrl()}?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(query)}`;
      // A company's own geocoder (managed policy) may redirect as well.
      const res = await fetchWithResilience(url, { redirect: "follow" });
      if (!res.ok) throw new Error(`Nominatim ${res.status}`);
      const data = (await readJsonLimited(res)) as Array<{
        display_name: string;
        lat: string;
        lon: string;
        name?: string;
        category?: string;
        type?: string;
        place_rank?: number;
        addresstype?: string;
        address?: { postcode?: string; house_number?: string };
      }>;
      return data.map((d) => ({
        label: d.display_name,
        lat: Number(d.lat),
        lon: Number(d.lon),
        ...(d.name ? { name: d.name } : {}),
        ...(d.category ? { category: d.category } : {}),
        ...(d.type ? { type: d.type } : {}),
        ...(d.address?.postcode ? { postcode: d.address.postcode } : {}),
        ...(d.address?.house_number
          ? { houseNumber: d.address.house_number }
          : {}),
        ...(typeof d.place_rank === "number"
          ? { placeRank: d.place_rank }
          : {}),
        ...(d.addresstype ? { addressType: d.addresstype } : {}),
      }));
    },
    (hits) => (hits.length === 0 ? Math.min(EMPTY_GEOCODE_TTL_MS, ttl) : ttl),
  );
}

/** Vehicle-trade POI types: a hit of this kind is likely the dealership itself. */
const VEHICLE_TRADE_TYPES = new Set([
  "shop:car",
  "shop:car_repair",
  "shop:motorcycle",
  "shop:truck",
  "amenity:car_rental",
]);

/** A vehicle-trade POI carrying the dealership's name: the site itself. */
export function isSitePoi(hit: GeocodeCandidate, name?: string): boolean {
  return (
    VEHICLE_TRADE_TYPES.has(`${hit.category}:${hit.type}`) &&
    hit.name != null &&
    matchesSite({ name: hit.name }, name)
  );
}

/** The hit is on one of the address's house numbers ("195" of "195-197"). */
function hasHouseNumberOf(
  hit: GeocodeCandidate,
  address: string | undefined,
): boolean {
  if (!hit.houseNumber) return false;
  const wanted = houseNumbersOf(address);
  return (
    streetAndNumbers(hit.houseNumber)?.numbers.some((number) =>
      wanted.includes(number),
    ) ?? false
  );
}

/**
 * Whether the hit marks the site itself: its house number, or a building or
 * POI with the dealership's name. Everything else (the middle of a street,
 * a town, a neighbour's house) is only near it, and the analysis then says
 * that the position must be checked.
 */
export function marksTheSite(
  hit: GeocodeCandidate,
  context: { name?: string; address?: string },
): boolean {
  return (
    hasHouseNumberOf(hit, context.address) ||
    isSitePoi(hit, context.name) ||
    ((hit.placeRank ?? 0) >= 30 &&
      hit.name != null &&
      matchesSite({ name: hit.name }, context.name))
  );
}

/** Below this score gap, two hits further apart than `AMBIGUOUS_DISTANCE_M` are ambiguous. */
const AMBIGUOUS_SCORE_GAP = 1;
const AMBIGUOUS_DISTANCE_M = 100;

export interface GeocodePick {
  hit: GeocodeCandidate;
  /** Set when a different, distant hit scored almost as well. */
  ambiguity?: string;
}

/**
 * Picks the hit most likely to be *this* dealership rather than taking the
 * first one Nominatim returns, which is often the street or a neighbour.
 *
 * Deterministic: points for a matching postcode (+2) and house number (+1),
 * for the dealership's name (+2) and for a vehicle-trade POI type (+1); a
 * contradicting postcode costs 3, so a same-named branch in another town
 * never wins. Ties keep Nominatim's order.
 */
export function pickGeocodeHit(
  hits: GeocodeCandidate[],
  context: { name?: string; address?: string },
): GeocodePick | null {
  if (hits.length === 0) return null;
  const postcode = postcodeOf(context.address);

  const scored = hits.map((hit, index) => {
    let score = 0;
    if (postcode && hit.postcode) score += hit.postcode === postcode ? 2 : -3;
    if (hasHouseNumberOf(hit, context.address)) score += 1;
    if (hit.name && matchesSite({ name: hit.name }, context.name)) score += 2;
    if (VEHICLE_TRADE_TYPES.has(`${hit.category}:${hit.type}`)) score += 1;
    return { hit, index, score };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);

  const [best, second] = scored;
  if (
    second &&
    best.score - second.score < AMBIGUOUS_SCORE_GAP &&
    distanceM(best.hit, second.hit) > AMBIGUOUS_DISTANCE_M
  ) {
    return {
      hit: best.hit,
      ambiguity: `geocoding ambiguous: '${second.hit.label}' matched about as well, ${Math.round(distanceM(best.hit, second.hit))} m away`,
    };
  }
  return { hit: best.hit };
}

function distanceM(a: GeocodeResult, b: GeocodeResult): number {
  return haversineMeters(a.lat, a.lon, b.lat, b.lon);
}
