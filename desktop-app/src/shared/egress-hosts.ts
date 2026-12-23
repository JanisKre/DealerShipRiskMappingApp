import { isLoopbackUrl } from "./llm-config";
import { hostMatches } from "./policy";
import {
  BASEMAP_IMAGE_HOSTS,
  BASEMAP_IMAGE_HOST_SUFFIXES,
} from "./renderer-image-hosts";

/**
 * The servers the main process may send a request to.
 *
 * Every request of the main process and its workers goes through
 * `fetchWithResilience` (main/services/core/http.service.ts). Until now each
 * calling service checked its own address; a caller that forgot would have
 * sent whatever URL it was handed. The HTTP service therefore refuses a
 * request unless its host is one of:
 *
 * 1. this computer (loopback: local AI runtimes),
 * 2. a service built into the app, listed here by name, or
 * 3. an address the user or the administrator saved in the settings or the
 *    managed policy (`configuredEgressHosts`).
 *
 * This list is the app's complete outbound surface. A new built-in service
 * needs an entry here; `egress-hosts.test.ts` fails when the code names a
 * host that is neither listed nor marked as not requested.
 *
 * Redirects are not checked again, so only a public service built into the
 * app may send a request on (GitHub release assets, Hugging Face). AI
 * providers, this computer and every configured address may not
 * (`mayFollowRedirect`), and requests that carry a key never follow one
 * (http.service.ts).
 */

/** Message prefix of a refused request; the window translates it. */
export const EGRESS_BLOCKED = "EGRESS_BLOCKED";

/** Message prefix of a refused redirect; the window translates it. */
export const REDIRECT_REFUSED = "REDIRECT_REFUSED";

/** AI providers with a fixed address: they receive portfolio data. */
const AI_PROVIDER_HOSTS: readonly string[] = [
  "api.openai.com",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
  "api.typesafe.ai",
];

/** Built-in services, HTTPS on the default port, matched by exact host. */
export const BUILT_IN_EGRESS_HOSTS: readonly string[] = [
  // Address search and geocoding.
  "nominatim.openstreetmap.org",
  "photon.komoot.io",
  // OpenStreetMap data (public Overpass instances).
  "overpass-api.de",
  "lz4.overpass-api.de",
  "overpass.kumi.systems",
  "overpass.private.coffee",
  // Esri World Imagery, its metadata and the Wayback archive; the BKG index.
  ...BASEMAP_IMAGE_HOSTS,
  "metadata.maptiles.arcgis.com",
  // State geoportals: orthophotos, cadastre, address points, heights.
  "owsproxy.lgl-bw.de",
  "geoservices.bayern.de",
  "wmtsod1.bayernwolke.de",
  "download1.bayernwolke.de",
  "download2.bayernwolke.de",
  "gdi.berlin.de",
  "isk.geobasis-bb.de",
  "inspire.brandenburg.de",
  "geodienste.bremen.de",
  "geodienste.hamburg.de",
  "www.gds-srv.hessen.de",
  "www.gds.hessen.de",
  "inspire-hessen.de",
  "www.geodaten-mv.de",
  "opendata.lgln.niedersachsen.de",
  "www.inspire.niedersachsen.de",
  "www.wms.nrw.de",
  "www.wfs.nrw.de",
  "www.wcs.nrw.de",
  "geo4.service24.rlp.de",
  "geo5.service24.rlp.de",
  "geoportal.saarland.de",
  "geodienste.sachsen.de",
  "www.geodatenportal.sachsen-anhalt.de",
  "geodatenportal.sachsen-anhalt.de",
  "service.gdi-sh.de",
  "www.geoproxy.geoportal-th.de",
  // Hail: DWD open data and Open-Meteo (free and customer API).
  "opendata.dwd.de",
  "historical-forecast-api.open-meteo.com",
  "customer-historical-forecast-api.open-meteo.com",
  // Overture Maps dealer directory.
  "stac.overturemaps.org",
  "overturemaps-us-west-2.s3.us-west-2.amazonaws.com",
  // The app's own releases, detection model and postcode outlines.
  "api.github.com",
  "github.com",
  // AI providers with a fixed address, and the model catalogue.
  ...AI_PROVIDER_HOSTS,
  "huggingface.co",
];

/**
 * Hosts with `{s}` subdomains (a., b., c.). The main process only signs in
 * to a proxy for them, so the window's tiles load (index.ts).
 */
export const BUILT_IN_EGRESS_HOST_SUFFIXES: readonly string[] =
  BASEMAP_IMAGE_HOST_SUFFIXES;

/**
 * A shared host of which the app uses one folder only: the Wayback
 * configuration lies in a bucket on the S3 path-style endpoint, which
 * serves every other bucket of that region too.
 */
export const BUILT_IN_EGRESS_PATHS: readonly {
  host: string;
  pathPrefix: string;
}[] = [
  {
    host: "s3-us-west-2.amazonaws.com",
    pathPrefix: "/config.maptiles.arcgis.com/",
  },
];

const BUILT_IN = new Set(BUILT_IN_EGRESS_HOSTS);

function parse(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

/** Whether `url` points at a service built into the app. */
export function isBuiltInEgressUrl(rawUrl: string): boolean {
  const url = parse(rawUrl);
  if (!url || url.protocol !== "https:" || url.port !== "") return false;
  const host = url.hostname.toLowerCase();
  if (BUILT_IN.has(host)) return true;
  if (
    BUILT_IN_EGRESS_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    )
  )
    return true;
  return BUILT_IN_EGRESS_PATHS.some(
    (entry) => entry.host === host && url.pathname.startsWith(entry.pathPrefix),
  );
}

/**
 * Whether a request to `rawUrl` follows a redirect when its caller does not
 * say. The target of a redirect is not held against the host list and may
 * be plain HTTP, so an AI server, an MCP server or any other configured
 * address could otherwise pass the data it was sent on to a host nobody
 * chose. The public services built into the app keep their redirects.
 */
export function mayFollowRedirect(rawUrl: string): boolean {
  const host = parse(rawUrl)?.hostname.toLowerCase();
  return (
    host !== undefined &&
    isBuiltInEgressUrl(rawUrl) &&
    !AI_PROVIDER_HOSTS.includes(host)
  );
}

/** Depth of the settings and policy objects, with room to spare. */
const MAX_DEPTH = 8;

function collectHosts(value: unknown, out: Set<string>, depth: number): void {
  if (depth > MAX_DEPTH) return;
  if (typeof value === "string") {
    const url = parse(value.trim());
    if (url && (url.protocol === "https:" || url.protocol === "http:"))
      out.add(url.hostname.toLowerCase());
  } else if (Array.isArray(value)) {
    for (const item of value) collectHosts(item, out, depth + 1);
  } else if (value && typeof value === "object") {
    for (const entry of Object.values(value))
      collectHosts(entry, out, depth + 1);
  }
}

/**
 * The hosts of every address saved in the settings or the managed policy:
 * the AI endpoint, hail data connectors, MCP servers, the own tile and
 * Overpass servers, the policy's geocoders. Any setting whose whole value
 * is an http(s) URL counts, so a new address setting needs no entry here.
 * The settings validate these addresses when they are saved; this only
 * says which hosts were chosen.
 *
 * `windowHosts` are the policy's extra image hosts ("tiles.corp.example",
 * "*.corp.example"): the main process signs in to their proxy.
 */
export function configuredEgressHosts(
  settings: unknown,
  policy: unknown,
  windowHosts: readonly string[] = [],
): string[] {
  const hosts = new Set<string>(windowHosts.map((h) => h.toLowerCase()));
  collectHosts(settings, hosts, 0);
  collectHosts(policy, hosts, 0);
  return [...hosts];
}

/**
 * Whether the main process may send a request to `url`: this computer, a
 * built-in service or one of the `configured` hosts (exact names or
 * "*.example.com" patterns). Anything beyond this computer needs HTTPS,
 * the rule every address setting already applies when it is saved.
 */
export function isEgressAllowed(
  rawUrl: string,
  configured: readonly string[] = [],
): boolean {
  if (isLoopbackUrl(rawUrl)) return true;
  const url = parse(rawUrl);
  if (!url || url.protocol !== "https:") return false;
  if (isBuiltInEgressUrl(rawUrl)) return true;
  return hostMatches(url.hostname, configured);
}
