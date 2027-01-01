import {
  buildEsriIdentifyUrl,
  emptyImageryMetadata,
  parseEsriIdentify,
  type ImageryMetadata,
} from "@shared/imagery-metadata";
import { cached, TTL } from "../core/cache.service";
import { fetchWithResilience, readJsonLimited } from "../core/http.service";

/**
 * Resolves when/where the Esri World Imagery image at a point and zoom was
 * captured, via Esri's per-zoom metadata layers. Never throws: a metadata
 * outage yields `available: false` so callers can fall back gracefully.
 */
export async function getEsriImageryMetadata(
  lat: number,
  lon: number,
  zoom: number,
): Promise<ImageryMetadata> {
  // ~100 m buckets: source footprints are km-sized, and panning the map by a
  // few metres should not trigger a new request.
  // v2: records gained sensor, accuracy, zoom range and release fields.
  const key = `imagery-meta:v2:esri:${zoom}:${lat.toFixed(3)},${lon.toFixed(3)}`;
  try {
    return await cached(key, TTL.imageryMetadata, async () => {
      const res = await fetchWithResilience(
        buildEsriIdentifyUrl(lat, lon, zoom),
        {},
        // Every site waits for this answer: not again after a time-out.
        { retryTimeouts: false },
      );
      if (!res.ok) throw new Error(`Esri imagery metadata ${res.status}`);
      return parseEsriIdentify(await readJsonLimited(res), zoom);
    });
  } catch {
    return emptyImageryMetadata("esri", zoom);
  }
}
