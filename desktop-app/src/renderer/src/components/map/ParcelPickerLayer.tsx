import { useEffect, useMemo, useRef, useState } from "react";
import type { LeafletMouseEvent } from "leaflet";
import { useTranslation } from "react-i18next";
import type { AnalyzedDealership } from "@shared/types";
import {
  coveredShare,
  manualBoundary,
  PARCEL_INSIDE_SHARE,
  parcelAtPoint,
  parcelKey,
  tapUndoesLastTap,
  toggleParcel,
  type PickerParcel,
} from "@shared/parcel-picker";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { Polygon, useMap, useMapEvents } from "./leaflet-react";
import { useParcelPickerStore } from "./parcelPickerStore";

/** Parcel lines of the editor: thin, so the outline being edited stays on top. */
const PARCEL_STYLE = {
  color: "#facc15",
  weight: 1,
  opacity: 0.9,
  fillOpacity: 0,
  dashArray: "3 3",
};
/** Over streets and terrain the yellow vanishes on light colours. */
const PARCEL_STYLE_MAP = { ...PARCEL_STYLE, color: "#e11d48" };
/** The parcel under the pointer: green when a tap adds it, red when it takes it out. */
const HOVER_ADD_STYLE = {
  color: "#16a34a",
  weight: 2.5,
  opacity: 1,
  fillColor: "#22c55e",
  fillOpacity: 0.3,
};
const HOVER_REMOVE_STYLE = {
  ...HOVER_ADD_STYLE,
  color: "#dc2626",
  fillColor: "#ef4444",
};
/** Parcels of a looked-up address, before they are added. */
const PREVIEW_STYLE = {
  color: "#16a34a",
  weight: 2,
  opacity: 1,
  fillOpacity: 0.25,
  dashArray: "6 4",
};

function toLatLngs(parcels: readonly PickerParcel[]): [number, number][][][] {
  return parcels.map((parcel) => [
    parcel.ring.map(([lon, lat]) => [lat, lon] as [number, number]),
  ]);
}

/**
 * The parcels around the selected site while its boundary is edited with
 * the parcel or address tool. With the parcel tool (`tappable`) a tap on
 * the map adds the parcel under it to the site's outline or takes it out
 * (`toggleParcel`), and the parcel under the pointer is highlighted in the
 * colour of what a tap would do; a tap beyond the loaded parcels loads the
 * ones around that point first. The lines are not interactive themselves:
 * the tap is read off the map, so it also works through the outline drawn
 * above. With the address tool the map only shows the parcels and the
 * preview; a click there changes nothing.
 */
export function ParcelPickerLayer({
  site,
  active,
  tappable,
  overImagery,
}: Readonly<{
  site: AnalyzedDealership | null;
  active: boolean;
  tappable: boolean;
  overImagery: boolean;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const parcels = useParcelPickerStore((s) => s.parcels);
  const preview = useParcelPickerStore((s) => s.preview);
  const loadSite = useParcelPickerStore((s) => s.loadSite);
  const siteId = site?.id ?? null;
  const lat = site?.lat;
  const lon = site?.lon;

  useEffect(() => {
    if (!active || siteId == null || lat == null || lon == null) return;
    void loadSite({ id: siteId, lat, lon });
  }, [active, siteId, lat, lon, loadSite]);

  const map = useMap();
  const taps = active && tappable && siteId != null;
  // One tap at a time: a tap beyond the loaded parcels waits for the lookup.
  const busy = useRef(false);
  // The parcel under the pointer, read once per frame.
  const [hovered, setHovered] = useState<PickerParcel | null>(null);
  const pointer = useRef<{ frame: number; at: [number, number] | null }>({
    frame: 0,
    at: null,
  });
  const handlers = useMemo(
    () => ({
      mousemove: (event: LeafletMouseEvent) => {
        if (!taps) return;
        const target = event.originalEvent?.target;
        pointer.current.at = onGround(target, map.getContainer())
          ? [event.latlng.lng, event.latlng.lat]
          : null;
        if (pointer.current.frame) return;
        pointer.current.frame = requestAnimationFrame(() => {
          pointer.current.frame = 0;
          const at = pointer.current.at;
          const under = at
            ? parcelAtPoint(useParcelPickerStore.getState().parcels, at)
            : null;
          setHovered((current) => (current === under ? current : under));
        });
      },
      mouseout: () => {
        pointer.current.at = null;
        setHovered(null);
      },
      click: (event: LeafletMouseEvent) => {
        if (!active || !tappable || busy.current) return;
        // A storm being drawn takes the map clicks.
        if (useHailReplayStore.getState().mapMode) return;
        // Only a tap on the ground: not one on a control or a notice that
        // sits inside the map container and let the click through.
        if (!onGround(event.originalEvent?.target, map.getContainer())) return;
        // No location selected and none in view to take: say what is missing
        // instead of dropping the tap.
        if (siteId == null) {
          notify.info(t("map.boundaryTools.selectSite"));
          return;
        }
        busy.current = true;
        void tapParcel(siteId, [event.latlng.lng, event.latlng.lat], t).finally(
          () => {
            busy.current = false;
          },
        );
      },
    }),
    [taps, active, tappable, siteId, t, map],
  );
  useMapEvents(handlers);
  // The pointer says that a tap does something here.
  useEffect(() => {
    if (!taps) return undefined;
    const container = map.getContainer();
    container.style.cursor = "pointer";
    // A double click would toggle the parcel twice before zooming.
    const doubleClickZoom = map.doubleClickZoom.enabled();
    map.doubleClickZoom.disable();
    const state = pointer.current;
    return () => {
      container.style.cursor = "";
      if (doubleClickZoom) map.doubleClickZoom.enable();
      cancelAnimationFrame(state.frame);
      state.frame = 0;
      setHovered(null);
    };
  }, [taps, map]);

  // What a tap on the hovered parcel would do, against the outline as it is.
  const outline = site?.boundary?.polygon;
  const hoverRemoves = useMemo(
    () =>
      hovered != null &&
      outline != null &&
      coveredShare(hovered, outline) >= PARCEL_INSIDE_SHARE,
    [hovered, outline],
  );
  const hoveredPositions = useMemo(
    () => (hovered ? toLatLngs([hovered]) : []),
    [hovered],
  );

  const positions = useMemo(() => toLatLngs(parcels), [parcels]);
  const previewPositions = useMemo(
    () =>
      preview && preview.siteId === siteId
        ? toLatLngs(preview.result.parcels)
        : [],
    [preview, siteId],
  );
  if (!active || siteId == null) return null;
  return (
    <>
      {positions.length > 0 && (
        <Polygon
          positions={positions as never}
          pathOptions={overImagery ? PARCEL_STYLE : PARCEL_STYLE_MAP}
          interactive={false}
        />
      )}
      {taps && hoveredPositions.length > 0 && (
        <Polygon
          positions={hoveredPositions as never}
          pathOptions={hoverRemoves ? HOVER_REMOVE_STYLE : HOVER_ADD_STYLE}
          interactive={false}
        />
      )}
      {previewPositions.length > 0 && (
        <Polygon
          positions={previewPositions as never}
          pathOptions={PREVIEW_STYLE}
          interactive={false}
        />
      )}
    </>
  );
}

/**
 * True for a click on the ground: the map container itself (tiles take no
 * pointer events) or a layer in its map pane, not a control or notice that
 * sits inside the container.
 */
function onGround(
  target: EventTarget | null | undefined,
  container: HTMLElement,
): boolean {
  if (!(target instanceof Element)) return false;
  return target === container || target.closest(".leaflet-map-pane") != null;
}

/** Adds the parcel at `at` to the site's outline or takes it out. */
async function tapParcel(
  siteId: string,
  at: [number, number],
  t: (key: string) => string,
): Promise<void> {
  const picker = useParcelPickerStore.getState();
  let parcel = parcelAtPoint(picker.parcels, at);
  if (!parcel && picker.status !== "loading") {
    try {
      parcel = parcelAtPoint(await picker.loadAround(at[1], at[0]), at);
    } catch (error) {
      notify.failed(error, t("map.boundaryTools.parcelsUnavailable"));
      return;
    }
  }
  if (!parcel) {
    // While the site's parcels are still on their way, "no parcel here"
    // would be wrong.
    notify.info(
      t(
        picker.status === "loading"
          ? "map.boundaryTools.parcelsLoading"
          : "map.boundaryTools.noParcelHere",
      ),
    );
    return;
  }
  // The latest outline: an earlier tap may just have changed it.
  const app = useAppStore.getState();
  const site = app.dealerships.find((d) => d.id === siteId);
  if (!site?.boundary) return;
  const store = useParcelPickerStore.getState();
  // A second tap on the parcel just added or taken out steps back exactly.
  if (tapUndoesLastTap(store.lastTap, siteId, parcel, site.boundary.polygon)) {
    store.setLastTap(null);
    void app.undoBoundaryEdit(siteId);
    return;
  }
  const result = toggleParcel(site.boundary.polygon, parcel);
  if (result.action === "lastParcel") {
    notify.info(t("map.boundaryTools.lastParcel"));
    return;
  }
  if (result.action === "added" && parcel.street) {
    notify.warning(t("map.boundaryTools.streetParcelAdded"));
  }
  store.setLastTap({
    siteId,
    parcelKey: parcelKey(parcel),
    geometry: result.geometry,
  });
  // Not awaited: the outline is in place at once, only the risk rescoring
  // that follows takes a moment, and the next tap need not wait for it.
  void app.updateBoundaryAndRescore(
    siteId,
    manualBoundary(site.boundary, result.geometry, {
      origin: store.origin,
    }),
  );
}
