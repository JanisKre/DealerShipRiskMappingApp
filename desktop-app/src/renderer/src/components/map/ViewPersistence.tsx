import { useEffect, useEffectEvent, useRef } from "react";
import {
  latLng,
  latLngBounds,
  type FitBoundsOptions,
  type Map as LeafletMap,
} from "leaflet";
import { useMap } from "./leaflet-react";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";

/**
 * The portfolio the stored view belongs to (undefined until the map first
 * shows one). The view is stored once for the app, so after a switch it
 * would show the previous portfolio's area.
 */
let viewSessionId: string | null | undefined;

/** The view without any location: Germany as a whole. */
export const DEFAULT_VIEW: { center: [number, number]; zoom: number } = {
  center: [51.16, 10.45],
  zoom: 6,
};

interface Props {
  dealerships: AnalyzedDealership[];
  /**
   * The locations the arrow keys step through: the list as filtered. The
   * view itself (fit, fly-to) works on every location.
   */
  keyboardOrder?: AnalyzedDealership[];
  selectedId: string | null;
  lastAddedIds: string[];
  onSelect: (id: string) => void;
}

/**
 * Persists and restores the map viewport.
 * - On mount: restore the persisted view from mapStore -> `setView`, else fit-all.
 * - On `selectedId` change: fly to the location.
 * - On `lastAddedIds` change: fit newly added locations into view.
 * - On `mapFocusIds` (store): fit those locations once, then clear the request.
 * - On `moveend`: save the viewport to mapStore.
 * - Arrow keys (up/down) on the map container: cycle through the filtered list.
 */
export function ViewPersistence({
  dealerships,
  keyboardOrder,
  selectedId,
  lastAddedIds,
  onSelect,
}: Props): null {
  const map = useMap();
  const saveView = useMapStore((s) => s.saveView);
  const storedView = useMapStore((s) => s.view);
  const mapFocusIds = useAppStore((s) => s.mapFocusIds);
  const mapFocusRadiusKm = useAppStore((s) => s.mapFocusRadiusKm);
  const clearMapFocus = useAppStore((s) => s.clearMapFocus);
  const sessionId = useAppStore((s) => s.sessionId);
  const mountedRef = useRef(false);
  const hasLocations = dealerships.length > 0;

  // One-time effect once the first locations are there (the map also shows
  // an empty portfolio, and a portfolio still loading): restore the view or
  // fit-all.
  const restoreView = useEffectEvent(() => {
    if (mountedRef.current || !hasLocations) return;
    mountedRef.current = true;

    if (selectedId) {
      const d = dealerships.find((x) => x.id === selectedId);
      if (d) {
        map.setView([d.lat, d.lon], Math.max(map.getZoom(), 15));
        return;
      }
    }
    // The lastAddedIds / mapFocusIds effects take over.
    if (lastAddedIds.length > 0 || mapFocusIds) return;
    // After a restart the stored view says whose area it shows: the
    // portfolio may have been switched while the map was closed.
    const shownId =
      viewSessionId === undefined ? storedView?.sessionId : viewSessionId;
    const samePortfolio = shownId === undefined || shownId === sessionId;
    viewSessionId = sessionId;
    if (storedView && samePortfolio) {
      map.setView(storedView.center, storedView.zoom, { animate: false });
    } else {
      // At once: a pan still under way is cut off when the panels beside
      // the map settle and resize it, and leaves sites out of view.
      fitAll(map, dealerships, { animate: false });
    }
  });
  useEffect(() => {
    restoreView();
  }, [hasLocations]);

  // Another portfolio opened while the map stays: fit its locations once
  // they are there (a new, unsaved portfolio getting its first id is no
  // switch).
  const fitPendingRef = useRef(false);
  const fitSwitched = useEffectEvent(() => {
    // While the app starts the portfolio is still loading: no id and no
    // locations yet. Taking that for a portfolio made the first real one
    // look like a switch, and the stored view was never restored.
    if (
      viewSessionId === undefined &&
      sessionId == null &&
      dealerships.length === 0
    )
      return;
    const previous = viewSessionId;
    viewSessionId = sessionId;
    if (previous != null && previous !== sessionId)
      fitPendingRef.current = true;
    if (!fitPendingRef.current) return;
    // An empty portfolio shows Germany, not the previous one's area; the
    // fit stays pending for locations that are still loading.
    if (dealerships.length === 0) {
      map.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom);
      return;
    }
    fitPendingRef.current = false;
    if (!selectedId) fitAll(map, dealerships);
  });
  useEffect(() => {
    fitSwitched();
  }, [sessionId, dealerships.length]);

  // Fly to the selected location (not again when the list changes).
  const flyToSelected = useEffectEvent(() => {
    if (!selectedId) return;
    const d = dealerships.find((x) => x.id === selectedId);
    if (!d) return;
    map.setView([d.lat, d.lon], Math.max(map.getZoom(), 15));
  });
  useEffect(() => {
    flyToSelected();
  }, [selectedId]);

  // Fit newly added locations into view. An import places its rows one by
  // one as their addresses are found, so the view widens with each new one
  // until the user moves the map themselves.
  const presentAdded = dealerships.filter((d) => lastAddedIds.includes(d.id));
  const userMovedRef = useRef(false);
  useEffect(() => {
    userMovedRef.current = false;
  }, [lastAddedIds]);
  useEffect(() => {
    const container = map.getContainer();
    const moved = (): void => {
      userMovedRef.current = true;
    };
    map.on("dragstart", moved);
    container.addEventListener("wheel", moved, { passive: true });
    return () => {
      map.off("dragstart", moved);
      container.removeEventListener("wheel", moved);
    };
  }, [map]);
  const fitAdded = useEffectEvent(() => {
    if (selectedId || presentAdded.length === 0 || userMovedRef.current) return;
    const pts = presentAdded.map((d) => [d.lat, d.lon] as [number, number]);
    if (pts.length === 1) map.setView(pts[0], 15);
    else map.fitBounds(pts, { padding: [50, 50], maxZoom: 15 });
  });
  useEffect(() => {
    fitAdded();
  }, [lastAddedIds, presentAdded.length]);

  // Fit a requested set of locations (e.g. an accumulation from the dashboard).
  const fitFocus = useEffectEvent(() => {
    if (!mapFocusIds) return;
    const ids = new Set(mapFocusIds);
    const pts = dealerships
      .filter((d) => ids.has(d.id))
      .map((d) => [d.lat, d.lon] as [number, number]);
    if (pts.length > 0 && mapFocusRadiusKm) {
      // Keep the whole accumulation circle (drawn around the members' mean
      // position, as in AccumulationClusterLayer) in view.
      const center = latLng(
        pts.reduce((sum, p) => sum + p[0], 0) / pts.length,
        pts.reduce((sum, p) => sum + p[1], 0) / pts.length,
      );
      const bounds = latLngBounds(pts).extend(
        center.toBounds(mapFocusRadiusKm * 2000),
      );
      map.fitBounds(bounds, { padding: [30, 30] });
    } else if (pts.length === 1) map.setView(pts[0], 15);
    else if (pts.length > 1) map.fitBounds(pts, { padding: [60, 60] });
    clearMapFocus();
  });
  useEffect(() => {
    fitFocus();
  }, [mapFocusIds]);

  // Save the view on map interaction.
  useEffect(() => {
    const onMoveEnd = (): void => {
      // The map settling into its panel moves it too, before the portfolio
      // is loaded: that would replace the stored view with all of Germany.
      if (!mountedRef.current) return;
      const c = map.getCenter();
      saveView([c.lat, c.lng], map.getZoom(), useAppStore.getState().sessionId);
    };
    map.on("moveend", onMoveEnd);
    return () => {
      map.off("moveend", onMoveEnd);
    };
  }, [map, saveView]);

  // Arrow-key navigation through the (filtered) locations. The handler
  // reads the current list and selection; the listener stays.
  const handleKey = useEffectEvent((e: KeyboardEvent): void => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    // A filtered-out location is not a stop: the keys follow the list.
    const order = keyboardOrder ?? dealerships;
    if (order.length === 0) return;
    const idx = selectedId ? order.findIndex((d) => d.id === selectedId) : -1;
    const next =
      e.key === "ArrowDown"
        ? (idx + 1) % order.length
        : (idx - 1 + order.length) % order.length;
    onSelect(order[next].id);
    e.preventDefault();
  });
  useEffect(() => {
    const container = map.getContainer();
    const onKey = (e: KeyboardEvent): void => handleKey(e);
    container.addEventListener("keydown", onKey);
    return () => container.removeEventListener("keydown", onKey);
  }, [map]);

  return null;
}

function fitAll(
  map: LeafletMap,
  dealerships: AnalyzedDealership[],
  options: FitBoundsOptions = {},
): void {
  const pts = dealerships.map((d) => [d.lat, d.lon] as [number, number]);
  if (pts.length === 1) map.setView(pts[0], 15);
  // Room for the pin above its point and for the cards along the edges:
  // a site at the edge was cut in half after a fit.
  else if (pts.length > 1)
    map.fitBounds(pts, {
      paddingTopLeft: [64, 96],
      paddingBottomRight: [64, 64],
      ...options,
    });
}
