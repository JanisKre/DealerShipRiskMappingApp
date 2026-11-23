import { useEffect, useState } from "react";
import type { ImageryTimeline } from "@shared/imagery-wayback";
import type { MapViewPoint } from "./useImagerySelection";

/** Waits for the map to settle so a pan gesture is one lookup, not dozens. */
const LOOKUP_DELAY_MS = 400;

/**
 * Dated Esri Wayback versions at a point (newest first). `timeline` is
 * `null` while disabled or before the first lookup; after a move the
 * previous timeline stays until the new one arrives.
 *
 * With `versionsFirst`, the versions are shown as soon as they are known
 * and their capture dates follow (`timeline.pendingIds` names the ones
 * still waiting, `loading` stays true): Esri's metadata service can take
 * half a minute per version.
 *
 * With `site`, every image of a site (the detection zoom and one below,
 * `waybackSiteHistory`), newest capture first.
 *
 * `stale` is true while the timeline shown still belongs to another place
 * (about a kilometre away or more) or zoom: its versions describe images
 * that are not in view. A short pan keeps the list usable while it reloads.
 */
export function useImageryTimeline(
  point: MapViewPoint | null,
  enabled: boolean,
  versionsFirst = false,
  site = false,
): { timeline: ImageryTimeline | null; loading: boolean; stale: boolean } {
  const [state, setState] = useState<{
    timeline: ImageryTimeline;
    place: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  // Rounded so sub-100 m pans (same main-process cache bucket) do not refetch.
  const lat = point ? Math.round(point.lat * 1000) / 1000 : null;
  const lon = point ? Math.round(point.lon * 1000) / 1000 : null;
  const zoom = point?.zoom ?? null;
  const place = point
    ? `${Math.round(point.lat * 100)},${Math.round(point.lon * 100)},${zoom},${site}`
    : "";

  useEffect(() => {
    const setTimeline = (timeline: ImageryTimeline | null): void =>
      setState(timeline ? { timeline, place } : null);
    if (!enabled || lat == null || lon == null || zoom == null) {
      setTimeline(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      window.api
        .imageryTimeline(lat, lon, zoom, versionsFirst, site)
        .then((result) => {
          if (cancelled) return undefined;
          setTimeline(result);
          if (!result.pendingIds?.length) return undefined;
          // The full lookup waits for the requests the quick one started.
          return window.api.imageryTimeline(lat, lon, zoom, false, site).then(
            (full) => {
              if (!cancelled) setTimeline(full);
            },
            // The versions stay listed; only their dates are missing.
            () => {
              if (!cancelled) setTimeline({ ...result, pendingIds: undefined });
            },
          );
        })
        .catch(() => {
          if (!cancelled) setTimeline(null);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, LOOKUP_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, lat, lon, zoom, versionsFirst, site, place]);

  return {
    timeline: state?.timeline ?? null,
    loading,
    stale: state != null && state.place !== place,
  };
}
