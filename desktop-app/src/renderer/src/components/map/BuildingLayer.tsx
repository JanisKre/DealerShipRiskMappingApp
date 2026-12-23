import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import L from "leaflet";
import type {
  BuildingOverlay,
  BuildingOverlayBuilding,
  BuildingOverlayRole,
} from "@shared/building-overlay";
import { escapeHtml } from "@renderer/lib/escapeHtml";
import { useMap } from "./leaflet-react";

const PANE = "building-pane";
/** Above parcels (tiles) and hail zones (250), below boundaries and vehicles (400). */
const PANE_Z_INDEX = "380";

/** Colour of the roof-mask overlay (also used by the legend). */
export const BUILDING_OVERLAY_COLOR = "#7c3aed";

/**
 * Masked roofs are filled (vehicles there are not counted); car parks and
 * decks are only outlined, dashed, since the vehicles on them count.
 * Canopies are roof too, so lightly filled, but dashed: the mask does not
 * use them, and vehicles there count.
 */
export function buildingStyle(role: BuildingOverlayRole): L.PathOptions {
  if (role === "canopy") {
    return {
      color: BUILDING_OVERLAY_COLOR,
      weight: 1,
      opacity: 0.9,
      dashArray: "4 3",
      fillColor: BUILDING_OVERLAY_COLOR,
      fillOpacity: 0.12,
    };
  }
  return role === "roof"
    ? {
        color: BUILDING_OVERLAY_COLOR,
        weight: 1,
        opacity: 0.9,
        fillColor: BUILDING_OVERLAY_COLOR,
        fillOpacity: 0.22,
      }
    : {
        color: BUILDING_OVERLAY_COLOR,
        weight: 2,
        opacity: 0.9,
        dashArray: "5 4",
        fill: false,
      };
}

function positions(b: BuildingOverlayBuilding): L.LatLng[][] {
  return [b.ring, ...(b.holes ?? [])].map((ring) =>
    ring.map(([lon, lat]) => L.latLng(lat, lon)),
  );
}

/**
 * Draws the building footprints of the roof mask around the selected
 * location (`useBuildingOverlay`): the roofs whose detections the vehicle
 * count removes, and the car parks and parking decks whose vehicles it
 * keeps. A display aid only: it changes no count.
 *
 * Drawn in its own pane, so footprints that arrive after the boundary and
 * the vehicle dots stay beneath them. While a map mode takes clicks
 * (boundary or vehicle editing, drawing a storm), the footprints do not.
 */
export function BuildingLayer({
  overlay,
  interactive,
}: Readonly<{
  overlay: BuildingOverlay | null;
  interactive: boolean;
}>): null {
  const map = useMap();
  const { t } = useTranslation();

  useEffect(() => {
    if (!overlay) return;
    const pane = map.getPane(PANE) ?? map.createPane(PANE);
    pane.style.zIndex = PANE_Z_INDEX;
    const label = (b: BuildingOverlayBuilding): string =>
      [
        b.label,
        t(`map.buildings.role.${b.role}`),
        b.source === "state"
          ? t("map.buildings.source.state", { state: overlay.stateName ?? "" })
          : t(`map.buildings.source.${b.source}`),
      ]
        .filter(Boolean)
        .join(" · ");
    const group = L.layerGroup(
      overlay.buildings.map((b) => {
        const polygon = L.polygon(positions(b), {
          ...buildingStyle(b.role),
          pane: PANE,
          interactive,
        });
        if (interactive)
          polygon.bindTooltip(escapeHtml(label(b)), { sticky: true });
        return polygon;
      }),
    ).addTo(map);
    const attributions = [
      ...(overlay.buildings.some((b) => b.source === "osm")
        ? [t("map.buildings.osmAttribution")]
        : []),
      ...overlay.attributions.map(escapeHtml),
    ];
    for (const a of attributions) map.attributionControl?.addAttribution(a);
    return () => {
      group.remove();
      for (const a of attributions)
        map.attributionControl?.removeAttribution(a);
    };
  }, [map, t, overlay, interactive]);

  return null;
}
