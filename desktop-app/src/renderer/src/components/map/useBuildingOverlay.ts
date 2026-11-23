import { useEffect, useMemo, useState } from "react";
import type { TFunction } from "i18next";
import type { AnalyzedDealership } from "@shared/types";
import {
  BUILDING_OVERLAY_MAX_WAIT_MS,
  BUILDING_OVERLAY_SOURCES,
  MAX_BUILDING_OVERLAY_VEHICLES,
  buildingOverlayRadiusM,
  type BuildingOverlay,
  type BuildingOverlaySource,
} from "@shared/building-overlay";
import { notify } from "@renderer/lib/notify";

const TOAST_ID = "building-overlay";
/** The loading toast only appears when the lookup takes noticeable time. */
const TOAST_DELAY_MS = 500;

export interface BuildingOverlayState {
  /** The footprints at hand; null before the first answer or without a site. */
  overlay: BuildingOverlay | null;
  /** A lookup is running (also while slow sources are still awaited). */
  loading: boolean;
}

const IDLE: BuildingOverlayState = { overlay: null, loading: false };

/** The stored machine detections of a site as [lon, lat], for the deck rule. */
function vehiclePoints(site: AnalyzedDealership | null): [number, number][] {
  return (site?.detection?.boxes ?? [])
    .flatMap((b): [number, number][] =>
      b.lon != null && b.lat != null ? [[b.lon, b.lat]] : [],
    )
    .slice(0, MAX_BUILDING_OVERLAY_VEHICLES);
}

/** The corners of a site's lot boundary as [lon, lat]. */
function boundaryPoints(site: AnalyzedDealership | null): [number, number][] {
  const polygon = site?.boundary?.polygon;
  if (!polygon) return [];
  const polygons =
    polygon.type === "Polygon" ? [polygon.coordinates] : polygon.coordinates;
  return polygons.flatMap((rings) =>
    (rings[0] ?? []).map(([lon, lat]): [number, number] => [lon, lat]),
  );
}

/**
 * The roof-mask footprints of the selected site, while the layer is on.
 * Each lookup answers as soon as a source it does not have yet is in, so
 * the footprints of the fastest source are drawn at once and the others
 * join as they arrive (a busy Overpass can take a minute). Only the wait
 * before anything can be drawn shows a loading notice.
 */
export function useBuildingOverlay(
  subject: AnalyzedDealership | null,
  enabled: boolean,
  t: TFunction,
): BuildingOverlayState {
  const id = subject?.id;
  const lat = subject?.lat;
  const lon = subject?.lon;
  const boxes = subject?.detection?.boxes;
  const boundary = subject?.boundary?.polygon;
  const vehicles = useMemo(
    () => vehiclePoints(subject),
    // The boxes are replaced as a whole when a count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boxes],
  );
  const radiusM = useMemo(
    () =>
      lat == null || lon == null
        ? null
        : buildingOverlayRadiusM(lat, lon, [
            ...boundaryPoints(subject),
            ...vehicles,
          ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lat, lon, boundary, vehicles],
  );
  const [state, setState] = useState<BuildingOverlayState>(IDLE);

  useEffect(() => {
    if (!enabled || id == null || lat == null || lon == null || !radiusM) {
      setState(IDLE);
      return;
    }
    let cancelled = false;
    setState({ overlay: null, loading: true });
    const toastTimer = setTimeout(
      () => notify.progress(t("map.buildings.loading"), { id: TOAST_ID }),
      TOAST_DELAY_MS,
    );
    const endNotice = (): void => {
      clearTimeout(toastTimer);
      notify.dismiss(TOAST_ID);
    };
    void (async () => {
      try {
        let have: BuildingOverlaySource[] = [];
        // One lookup per source at most: each answers when a new one is in.
        for (let round = 0; round <= BUILDING_OVERLAY_SOURCES.length; round++) {
          const overlay = await window.api.buildingOverlay({
            lat,
            lon,
            vehicles,
            have,
            waitMs: BUILDING_OVERLAY_MAX_WAIT_MS,
            radiusM,
          });
          if (cancelled) return;
          endNotice();
          const answered = BUILDING_OVERLAY_SOURCES.filter(
            (k) => overlay.sources[k] !== "pending",
          );
          const done =
            answered.length === BUILDING_OVERLAY_SOURCES.length ||
            answered.length === have.length;
          setState({ overlay, loading: !done });
          if (done) return;
          have = answered;
        }
      } catch (error) {
        if (cancelled) return;
        endNotice();
        setState(IDLE);
        notify.error(t("map.buildings.loadFailed"), { cause: error });
      }
    })();
    return () => {
      cancelled = true;
      endNotice();
    };
  }, [enabled, t, id, lat, lon, vehicles, radiusM]);

  return state;
}
