import { cached, TTL } from "../core/cache.service";
import { fetchWithResilience, readJsonLimited } from "../core/http.service";
import type { HazardProvider } from "../analysis/hazard-provider";
import type { WeatherMetrics } from "../analysis/risk/hazard-models";
import type { RiskEvidence } from "@shared/types";
import { openMeteoPolicy } from "../core/policy.service";
import { getSettings, getWeatherApiKey } from "../core/settings.service";

/**
 * Weather data via Open-Meteo, fetched directly in the main process and
 * cached persistently. The free API needs no key but is for non-commercial
 * use only; with a key stored in the settings the commercial customer API
 * is used instead. Both can be switched off (setting or machine-wide
 * policy); then no coordinates are sent and the hail score falls back to a
 * neutral placeholder with provenance "no zone, no weather service".
 *
 * Provides the screening hail proxy used when neither a postcode hail zone
 * nor a licensed provider is available: the frequency of convectively
 * unstable days (CAPE, J/kg) at the location over fixed summer half-years.
 *
 * Until screening-0.5.2 the proxy used a rolling 92-day window, so the same
 * site landed in zone 1 when analysed in winter and up to zone 6 in August.
 * Fixed, complete April–September seasons make the result independent of the
 * analysis date; it only moves once a year, when a new season completes.
 */
export type { WeatherMetrics };

/** CAPE thresholds (J/kg): from ~1000 thunderstorm-prone, from ~1500 hail-prone. */
const CAPE_THUNDER = 1000;
const CAPE_HAIL = 1500;

/** Number of complete summer half-years the proxy averages over. */
export const CAPE_SEASONS = 3;
/** First year Open-Meteo's historical forecast archive carries CAPE. */
const FIRST_CAPE_YEAR = 2022;
/** Hail season used for the proxy: April to September (months 4–9). */
const SEASON_FIRST_MONTH = 4;
const SEASON_LAST_MONTH = 9;

/** The method text, also the key of its translation in the detail dialog. */
export const CAPE_PROXY_METHOD =
  "summer half-year CAPE frequency with screening proxies";

/**
 * The last `CAPE_SEASONS` complete April–September seasons before `now`.
 * A season counts as complete from 1 October of its year.
 */
export function capeSeasons(now: Date = new Date()): number[] {
  const year = now.getUTCFullYear();
  const lastComplete =
    now.getUTCMonth() + 1 > SEASON_LAST_MONTH ? year : year - 1;
  const first = Math.max(FIRST_CAPE_YEAR, lastComplete - CAPE_SEASONS + 1);
  const years: number[] = [];
  for (let y = first; y <= lastComplete; y++) years.push(y);
  return years;
}

/** The screening hail proxy from daily maximum CAPE values (pure). */
export function hailProxyFromDailyCape(dailyMaxCape: number[]): number {
  const thunderDayFrac = fracAtLeast(dailyMaxCape, CAPE_THUNDER);
  const hailDayFrac = fracAtLeast(dailyMaxCape, CAPE_HAIL);
  // Share of hail-prone days (CAPE ≥ 1500) in the seasons, scaled.
  return clamp(hailDayFrac * 3 + thunderDayFrac * 0.3, 0.05, 0.9);
}

/** Free API (non-commercial use only). */
export const OPEN_METEO_FREE_BASE =
  "https://historical-forecast-api.open-meteo.com/v1/forecast";
/**
 * Commercial customer API: the same API on a `customer-` host, with the key
 * in `apikey`. Host scheme taken from Open-Meteo's own documentation page
 * builder ("https://customer-<api>.open-meteo.com/v1/…") and pricing page
 * ("requests include &apikey=…"), checked December 2026.
 */
export const OPEN_METEO_CUSTOMER_BASE =
  "https://customer-historical-forecast-api.open-meteo.com/v1/forecast";

/** Which Open-Meteo endpoint is used, or why none is. */
export type WeatherService =
  | { use: "free" }
  | { use: "commercial"; apiKey: string }
  | { use: "none"; reason: "policy" | "setting" | "no-key" };

/**
 * The policy first (off / commercial only / allowed), then the user's
 * switch; a stored key selects the customer API. Pure, for the tests.
 */
export function resolveWeatherService(input: {
  policy: "off" | "commercial-only" | "allowed";
  enabled: boolean;
  apiKey: () => string | null;
}): WeatherService {
  if (input.policy === "off") return { use: "none", reason: "policy" };
  if (input.policy === "allowed" && !input.enabled) {
    return { use: "none", reason: "setting" };
  }
  const apiKey = input.apiKey();
  if (apiKey) return { use: "commercial", apiKey };
  if (input.policy === "commercial-only") {
    return { use: "none", reason: "no-key" };
  }
  return { use: "free" };
}

/** The weather service for the current policy and settings. */
export function currentWeatherService(): WeatherService {
  let enabled = true;
  try {
    enabled = getSettings().weather?.openMeteo !== false;
  } catch {
    // Unreadable settings: the default (on), unless the policy says off.
  }
  return resolveWeatherService({
    policy: openMeteoPolicy(),
    enabled,
    apiKey: () => {
      try {
        return getWeatherApiKey();
      } catch {
        return null;
      }
    },
  });
}

/** The request URL for one site (exported for the tests). */
export function openMeteoUrl(
  service: Extract<WeatherService, { use: "free" | "commercial" }>,
  lat: number,
  lon: number,
  first: number,
  last: number,
): string {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    start_date: `${first}-04-01`,
    end_date: `${last}-09-30`,
    hourly: "cape",
    timezone: "auto",
  });
  if (service.use === "commercial") params.set("apikey", service.apiKey);
  const base =
    service.use === "commercial"
      ? OPEN_METEO_CUSTOMER_BASE
      : OPEN_METEO_FREE_BASE;
  return `${base}?${params}`;
}

async function fetchOpenMeteoWeather(
  lat: number,
  lon: number,
): Promise<WeatherMetrics> {
  const service = currentWeatherService();
  // Switched off: no request, a neutral placeholder; the evidence says so.
  if (service.use === "none") return NEUTRAL_WEATHER_METRICS;
  const seasons = capeSeasons();
  const first = seasons[0];
  const last = seasons[seasons.length - 1];
  const key = `weather:hail-seasons:${first}-${last}:${lat.toFixed(3)},${lon.toFixed(3)}`;
  return cached(key, TTL.weather, async () => {
    const url = openMeteoUrl(service, lat, lon, first, last);
    const res = await fetchWithResilience(url);
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    const data = (await readJsonLimited(res)) as {
      hourly?: { time?: string[]; cape?: Array<number | null> };
    };
    const cape = dailyMaxCape(data.hourly?.time, data.hourly?.cape);
    if (cape.length === 0) throw new Error("Open-Meteo returned no CAPE data");
    return { hailProbability: hailProxyFromDailyCape(cape) };
  });
}

/** Default hazard adapter. Other providers can implement the same contract. */
export const openMeteoProvider: HazardProvider = {
  id: "open-meteo",
  getWeather: fetchOpenMeteoWeather,
  evidence: (): RiskEvidence => {
    const service = currentWeatherService();
    if (service.use === "none") return noWeatherServiceEvidence(service.reason);
    const seasons = capeSeasons();
    return {
      source: "Open-Meteo",
      retrievedAt: new Date().toISOString(),
      dataVersion: `${service.use === "commercial" ? "customer " : ""}historical-forecast-api ${seasons[0]}–${seasons[seasons.length - 1]} (Apr–Sep)`,
      spatialResolution: "model grid",
      method: CAPE_PROXY_METHOD,
      confidence: 0.55,
      fallbackUsed: false,
      limitations: [
        "Not a catastrophe-model or engineering assessment",
        service.use === "commercial"
          ? "Open-Meteo customer API (commercial licence); data CC BY 4.0"
          : "Open-Meteo free API: non-commercial use only; data CC BY 4.0",
      ],
    };
  },
};

/** Source name and method of the evidence when no weather service is used. */
export const NO_WEATHER_SERVICE_SOURCE = "No weather service";
export const NO_WEATHER_SERVICE_METHOD =
  "no postcode hail zone, no weather service: neutral placeholder";
export const NO_WEATHER_SERVICE_LIMITATION =
  "Hail score is a neutral placeholder, not an estimate: the site has no postcode hail zone and the weather service is switched off";

/**
 * Evidence for a site without a postcode zone while Open-Meteo is switched
 * off: the same neutral values and confidence as a failed lookup, and a
 * provenance that says why ("keine Zone, kein Wetterdienst").
 */
export function noWeatherServiceEvidence(
  reason: "policy" | "setting" | "no-key",
): RiskEvidence {
  return {
    source: NO_WEATHER_SERVICE_SOURCE,
    retrievedAt: new Date().toISOString(),
    dataVersion:
      reason === "policy"
        ? "switched off by policy"
        : reason === "no-key"
          ? "policy requires the customer API; no key stored"
          : "switched off in the settings",
    spatialResolution: "none",
    method: NO_WEATHER_SERVICE_METHOD,
    confidence: 0.15,
    fallbackUsed: true,
    limitations: [NO_WEATHER_SERVICE_LIMITATION],
  };
}

export function fetchWeather(
  lat: number,
  lon: number,
): Promise<WeatherMetrics> {
  return openMeteoProvider.getWeather(lat, lon);
}

/**
 * Conservative stand-in for a failed weather lookup (Open-Meteo outage, rate
 * limit, timeout). Every value sits at or near the low end of its clamped
 * range, so a transient provider failure degrades the weather-driven score
 * rather than silently inventing elevated risk — `scoreRisk` pairs this with
 * `fallbackUsed: true` evidence rather than treating it as a real reading.
 */
export const NEUTRAL_WEATHER_METRICS: WeatherMetrics = {
  hailProbability: 0.05,
};

/**
 * Reduces hourly CAPE values to a daily maximum per calendar day of the hail
 * season. Hours without a value (`null`, before the archive starts) are
 * skipped, and a day without any value is left out instead of counting as a
 * calm day.
 */
export function dailyMaxCape(
  times?: string[],
  cape?: Array<number | null>,
): number[] {
  if (!times || !cape) return [];
  const perDay = new Map<string, number>();
  for (let i = 0; i < times.length; i++) {
    const v = cape[i];
    if (v == null || !Number.isFinite(v)) continue;
    const day = times[i].slice(0, 10);
    const month = Number(day.slice(5, 7));
    if (month < SEASON_FIRST_MONTH || month > SEASON_LAST_MONTH) continue;
    perDay.set(day, Math.max(perDay.get(day) ?? 0, v));
  }
  return [...perDay.values()];
}

function fracAtLeast(arr: number[], threshold: number): number {
  if (arr.length === 0) return 0;
  return arr.filter((v) => v >= threshold).length / arr.length;
}
function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
