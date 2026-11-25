import { useEffect, useMemo, useRef } from "react";
import type { LeafletMouseEvent } from "leaflet";
import { useTranslation } from "react-i18next";
import type { AnalyzedDealership } from "@shared/types";
import {
  manualBoundary,
  parcelAtPoint,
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
 * the parcel or address tool. A tap on the map adds the parcel under it to
 * the site's outline or takes it out (`toggleParcel`); a tap beyond the
 * loaded parcels loads the ones around that point first. The lines are not
 * interactive themselves: the tap is read off the map, so it also works
 * through the outline drawn above.
 */
export function ParcelPickerLayer({
  site,
  active,
  overImagery,
}: Readonly<{
  site: AnalyzedDealership | null;
  active: boolean;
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
  // One tap at a time: a tap beyond the loaded parcels waits for the lookup.
  const busy = useRef(false);
  const handlers = useMemo(
    () => ({
      click: (event: LeafletMouseEvent) => {
        if (!active || siteId == null || busy.current) return;
        // A storm being drawn takes the map clicks.
        if (useHailReplayStore.getState().mapMode) return;
        // Only a tap on the ground: not one on a control or a notice that
        // sits inside the map container and let the click through.
        if (!onGround(event.originalEvent?.target, map.getContainer())) return;
        busy.current = true;
        void tapParcel(siteId, [event.latlng.lng, event.latlng.lat], t).finally(
          () => {
            busy.current = false;
          },
        );
      },
    }),
    [active, siteId, t, map],
  );
  useMapEvents(handlers);
  // The pointer says that a tap does something here.
  useEffect(() => {
    if (!active || siteId == null) return undefined;
    const container = map.getContainer();
    container.style.cursor = "pointer";
    // A double click would toggle the parcel twice before zooming.
    const doubleClickZoom = map.doubleClickZoom.enabled();
    map.doubleClickZoom.disable();
    return () => {
      container.style.cursor = "";
      if (doubleClickZoom) map.doubleClickZoom.enable();
    };
  }, [active, siteId, map]);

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
    notify.info(t("map.boundaryTools.noParcelHere"));
    return;
  }
  // The latest outline: an earlier tap may just have changed it.
  const app = useAppStore.getState();
  const site = app.dealerships.find((d) => d.id === siteId);
  if (!site?.boundary) return;
  const result = toggleParcel(site.boundary.polygon, parcel);
  if (result.action === "lastParcel") {
    notify.info(t("map.boundaryTools.lastParcel"));
    return;
  }
  if (result.action === "added" && parcel.street) {
    notify.warning(t("map.boundaryTools.streetParcelAdded"));
  }
  // Not awaited: the outline is in place at once, only the risk rescoring
  // that follows takes a moment, and the next tap need not wait for it.
  void app.updateBoundaryAndRescore(
    siteId,
    manualBoundary(site.boundary, result.geometry, {
      origin: useParcelPickerStore.getState().origin,
    }),
  );
}
