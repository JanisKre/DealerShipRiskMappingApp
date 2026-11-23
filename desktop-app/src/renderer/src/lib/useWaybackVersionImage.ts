import { useEffect, useState } from "react";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { PinnedWayback } from "@shared/imagery-wayback";
import type { MapViewPoint } from "./useImagerySelection";

/** Waits for the map to settle, like the version list. */
const LOOKUP_DELAY_MS = 400;

/**
 * The image a pinned Wayback version shows at the map centre and zoom,
 * looked up on its own: the version list there is cut after a few versions,
 * and a version picked in a site's image history may lie beyond it.
 * `image` is null while it is looked up, when nothing is pinned, or when the
 * version has no imagery there; an answer for another view is never kept.
 */
export function useWaybackVersionImage(
  version: PinnedWayback | null,
  point: MapViewPoint | null,
  enabled: boolean,
): { image: ImageryCandidate | null; loading: boolean } {
  const [state, setState] = useState<{
    image: ImageryCandidate | null;
    key: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  // Rounded like the version list: one lookup per ~100 m and zoom.
  const lat = point ? Math.round(point.lat * 1000) / 1000 : null;
  const lon = point ? Math.round(point.lon * 1000) / 1000 : null;
  const zoom = point ? Math.min(23, Math.max(0, Math.round(point.zoom))) : null;
  const release = version?.release ?? null;
  const publishedAt = version?.publishedAt ?? null;
  const key = `${release},${lat},${lon},${zoom}`;

  useEffect(() => {
    if (
      !enabled ||
      release == null ||
      publishedAt == null ||
      lat == null ||
      lon == null ||
      zoom == null
    ) {
      setState(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      window.api
        .waybackImage(lat, lon, zoom, { release, publishedAt })
        .then((image) => {
          if (!cancelled) setState({ image, key });
        })
        .catch(() => {
          if (!cancelled) setState({ image: null, key });
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, LOOKUP_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, release, publishedAt, lat, lon, zoom, key]);

  return {
    image: state?.key === key ? state.image : null,
    loading,
  };
}
