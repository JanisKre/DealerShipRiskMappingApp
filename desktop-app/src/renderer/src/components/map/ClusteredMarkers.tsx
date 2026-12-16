import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import L from "leaflet";
import { MarkerClusterGroup } from "leaflet.markercluster";
import type { AnalyzedDealership } from "@shared/types";
import { dealershipHailZone } from "@shared/risk-math";
import { escapeHtml } from "@renderer/lib/escapeHtml";
import { hailZoneColor } from "@renderer/lib/riskColor";
import { MarkerPopup, noZoneText, vehicleLabel } from "./MarkerPopup";
import { popupPanPadding, relativeTo, type PanObstacles } from "./popupPan";
import { useMap } from "./leaflet-react";
import { clusterIcon, riskMarkerIcon } from "./markerIcons";
import { businessType } from "@renderer/store/appStore";

/** Warning icon for the hover tooltip (lucide's path, 24 grid). */
const ICON_WARNING =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';

interface Props {
  /**
   * What floats over the map (notices, cards): an opening popup pans clear
   * of it instead of opening underneath.
   */
  panObstacles?: () => PanObstacles;
  dealerships: AnalyzedDealership[];
  selectedId: string | null;
  analyzingIds: string[];
  onSelect: (id: string) => void;
  onOpenDetails: (id: string) => void;
  /** Confirms a boundary flagged for review as covering the lot. */
  onConfirmBoundary: (id: string) => void;
  /** Right-click on a marker — opens a context menu at the cursor position. */
  onContextMenu: (
    dealership: AnalyzedDealership,
    point: { x: number; y: number },
  ) => void;
}

function zoneOf(d: AnalyzedDealership): number | undefined {
  return dealershipHailZone(d)?.zone;
}

/** Six-step hail zone bar; the site's zone is lit, the others are dimmed. */
function zoneScaleHtml(zone: number): string {
  const cells = [1, 2, 3, 4, 5, 6]
    .map(
      (z) =>
        `<i class="${z === zone ? "on" : ""}" style="background:${hailZoneColor(z)}"></i>`,
    )
    .join("");
  return `<div class="hail-scale" aria-hidden="true">${cells}</div>`;
}

/** A location marker with what the cluster badge reads from it. */
type ZonedMarker = L.Marker & { _dealershipId?: string; _hailZone?: number };

interface MarkerEntry {
  marker: L.Marker;
  dealership: AnalyzedDealership;
  pending: boolean;
  selected: boolean;
}

/** Hover tooltip: hail zone and vehicle count. */
function tooltipHtml(
  d: AnalyzedDealership,
  t: TFunction,
  analysing = false,
): string {
  const zone = zoneOf(d);
  return (
    [
      `<strong>${escapeHtml(d.name)}</strong>`,
      zone != null
        ? t("dashboard.hailZoneLabel", { zone })
        : noZoneText(analysing, t),
      zone != null ? zoneScaleHtml(zone) : null,
      d.detection ? `${t("common.vehicles")}: ${vehicleLabel(d, t)}` : null,
      // The warning sign comes from the icon, not from the text.
      d.boundary?.reviewRequired
        ? `<span style="display:inline-flex;align-items:center;gap:4px">${ICON_WARNING}${escapeHtml(t("ui.boundaryReviewNeeded"))}</span>`
        : null,
    ]
      .filter(Boolean)
      // One block per line: the zone bar is a block itself, and a <br>
      // after it left an empty line.
      .map((line) => `<div>${line}</div>`)
      .join("")
  );
}

/**
 * Imperative marker-cluster component. Uses `MarkerClusterGroup` directly
 * because the declarative bindings in ./leaflet-react cover plain layers only.
 * Keeps the cluster in step with `dealerships`/`selectedId` by replacing
 * only the markers that changed.
 */
/** The popup that is open, with the element React renders its body into. */
interface OpenPopup {
  id: string;
  popup: L.Popup;
  container: HTMLDivElement;
}

export function ClusteredMarkers({
  panObstacles,
  dealerships,
  selectedId,
  analyzingIds,
  onSelect,
  onOpenDetails,
  onConfirmBoundary,
  onContextMenu,
}: Props): React.ReactPortal | null {
  const { t } = useTranslation();
  const map = useMap();
  const [openPopup, setOpenPopup] = useState<OpenPopup | null>(null);
  /** The popup that has been panned into a free place already. */
  const pannedRef = useRef<L.Popup | null>(null);
  const panObstaclesRef = useRef(panObstacles);
  panObstaclesRef.current = panObstacles;
  const clusterRef = useRef<MarkerClusterGroup | null>(null);
  /** The selected marker, kept out of the cluster so it is never hidden. */
  const selectedRef = useRef<L.LayerGroup | null>(null);
  /** Markers on the map by location id, with the state they were built from. */
  const entriesRef = useRef(new Map<string, MarkerEntry>());
  /**
   * Location whose pin was just clicked: selecting it replaces the marker,
   * which closed the popup the click had opened. The new marker opens it.
   */
  const popupForRef = useRef<string | null>(null);
  /** Current locations, read at click time (twins at one point). */
  const dealershipsRef = useRef(dealerships);
  dealershipsRef.current = dealerships;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  // Read at event time, so a new callback identity does not rebuild markers.
  const callbacks = useRef({
    onSelect,
    onOpenDetails,
    onConfirmBoundary,
    onContextMenu,
  });
  callbacks.current = {
    onSelect,
    onOpenDetails,
    onConfirmBoundary,
    onContextMenu,
  };

  useEffect(() => {
    // The highest hail zone among a cluster's locations, null while none
    // is known.
    const maxZoneOf = (markers: L.Marker[]): number | null => {
      const zones = markers
        .map((m) => (m as ZonedMarker)._hailZone)
        .filter((z): z is number => z != null);
      return zones.length > 0 ? Math.max(...zones) : null;
    };
    // Create the cluster group once and add it to the map.
    const group = new MarkerClusterGroup({
      chunkedLoading: true,
      maxClusterRadius: 60,
      showCoverageOnHover: false,
      // A round badge with the number only: wide "30 Standorte" pills
      // overlapped each other once a portfolio had hundreds of locations.
      // Its ring shows the worst hail zone inside, so a group of zone-6
      // sites does not look like a group of zone-1 ones.
      iconCreateFunction: (cluster) =>
        clusterIcon(
          cluster.getChildCount(),
          maxZoneOf(cluster.getAllChildMarkers()),
        ),
      // The name screen readers announce for the cluster button (the
      // plugin's default is an English "12 markers").
      clusterLabel(cluster) {
        const count = cluster.getChildCount();
        const maxZone = maxZoneOf(cluster.getAllChildMarkers());
        return maxZone != null
          ? `${count} ${t("dashboard.locations")}, ${t("map.page.clusterMaxZone", { zone: maxZone })}`
          : `${count} ${t("dashboard.locations")}`;
      },
    });
    map.addLayer(group);
    clusterRef.current = group;
    const selectedLayer = L.layerGroup().addTo(map);
    selectedRef.current = selectedLayer;

    return () => {
      map.removeLayer(group);
      selectedLayer.remove();
      clusterRef.current = null;
      selectedRef.current = null;
      entriesRef.current = new Map();
    };
  }, [map, t]);

  // Escape closes an open marker popup, unless a dialog or menu on top
  // owns the key.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("[role=dialog],[role=menu]")) return;
      map.closePopup();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [map]);

  // Sync markers when data or selection changes. Only markers whose location,
  // pending state or selection changed are replaced: rebuilding all of them
  // on every click and every analysis tick re-clustered the whole portfolio.
  useEffect(() => {
    const group = clusterRef.current;
    const selectedLayer = selectedRef.current;
    if (!group || !selectedLayer) return;
    const entries = entriesRef.current;

    const stale: L.Marker[] = [];
    const drop = (id: string, entry: MarkerEntry): void => {
      if (entry.selected) selectedLayer.removeLayer(entry.marker);
      else stale.push(entry.marker);
      entries.delete(id);
    };

    // Collected and added in one `addLayers` call: per-marker `addLayer` on a
    // live cluster group re-clusters each time.
    const added: L.Marker[] = [];
    const pendingIds = new Set(analyzingIds);
    const seen = new Set<string>();
    for (const d of dealerships) {
      seen.add(d.id);
      const pending = !d.risk || pendingIds.has(d.id);
      const isSelected = d.id === selectedId;
      const current = entries.get(d.id);
      if (
        current &&
        current.dealership === d &&
        current.pending === pending &&
        current.selected === isSelected
      ) {
        continue;
      }
      if (current) drop(d.id, current);

      const zone = zoneOf(d);
      const marker = L.marker([d.lat, d.lon], {
        icon: riskMarkerIcon(zone, isSelected, businessType(d), d.name),
        opacity: pending ? 0.6 : 1,
        alt: `${d.name}${zone != null ? ` – ${t("dashboard.hailZoneLabel", { zone })}` : ""}`,
        keyboard: true,
        title: d.name,
        riseOnHover: true,
        zIndexOffset: isSelected ? 1000 : 0,
      }) as ZonedMarker;

      marker._dealershipId = d.id;
      marker._hailZone = zone;

      // Near the top edge the tooltip opens below the pin instead of being
      // clipped by the map. Registered before bindTooltip so it runs before
      // the tooltip opens.
      marker.on("mouseover", () => {
        const tooltip = marker.getTooltip();
        if (!tooltip) return;
        const below = map.latLngToContainerPoint(marker.getLatLng()).y < 140;
        tooltip.options.direction = below ? "bottom" : "top";
        tooltip.options.offset = below ? [0, 6] : [0, -34];
      });
      // Tooltip and popup HTML are built when they open, not for every pin.
      const analysing = pendingIds.has(d.id);
      marker.bindTooltip(() => tooltipHtml(d, t, analysing), {
        direction: "top",
        offset: [0, -34],
        opacity: 0.95,
      });

      // The popup body is React (see MarkerPopup), rendered into this
      // element once the popup opens. Leaflet's own auto-pan is off: it
      // ran before the body was there, and its fixed padding ignored the
      // cards; the layout effect below pans once the body is laid out.
      const content = document.createElement("div");
      marker.bindPopup(content, {
        maxWidth: 280,
        className: "drm-popup-wrapper",
        autoPan: false,
      });
      marker.on("popupopen", (e) => {
        setOpenPopup({ id: d.id, popup: e.popup, container: content });
      });
      marker.on("popupclose", (e) => {
        setOpenPopup((current) =>
          current?.popup === e.popup ? null : current,
        );
      });

      marker.on("click", (e) => {
        // While a start point is picked or a track is drawn, a click on a
        // pin is a click on the map at that place: it used to select the
        // location and zoom away with the mode still active.
        if (useHailReplayStore.getState().mapMode) {
          marker.closePopup();
          map.fire("click", {
            latlng: e.latlng,
            layerPoint: map.latLngToLayerPoint(e.latlng),
            containerPoint: map.latLngToContainerPoint(e.latlng),
            originalEvent: e.originalEvent,
          });
          return;
        }
        // Two locations at one point: the selected pin lies on top of the
        // other, so a click on it moves to the next one at that point.
        if (selectedIdRef.current === d.id) {
          const twins = dealershipsRef.current.filter(
            (x) =>
              Math.abs(x.lat - d.lat) < 1e-5 && Math.abs(x.lon - d.lon) < 1e-5,
          );
          if (twins.length > 1) {
            const at = twins.findIndex((x) => x.id === d.id);
            const next = twins[(at + 1) % twins.length];
            popupForRef.current = next.id;
            callbacks.current.onSelect(next.id);
            return;
          }
        }
        popupForRef.current = d.id;
        callbacks.current.onSelect(d.id);
      });
      marker.on("contextmenu", (e) => {
        const orig = e.originalEvent;
        orig.preventDefault();
        // The hover tooltip and an open popup would cover the menu.
        marker.closeTooltip();
        map.closePopup();
        callbacks.current.onContextMenu(d, {
          x: orig.clientX,
          y: orig.clientY,
        });
      });

      // The selected site sits outside the cluster: hidden inside a cluster
      // badge, a selection from the list or the chat showed nothing.
      if (isSelected) {
        selectedLayer.addLayer(marker);
        if (popupForRef.current === d.id) {
          popupForRef.current = null;
          marker.openPopup();
        }
      } else added.push(marker);
      entries.set(d.id, {
        marker,
        dealership: d,
        pending,
        selected: isSelected,
      });
    }
    for (const [id, entry] of entries) {
      if (!seen.has(id)) drop(id, entry);
    }
    if (stale.length > 0) group.removeLayers(stale);
    if (added.length > 0) group.addLayers(added);
  }, [dealerships, selectedId, analyzingIds, t, map]);

  const shown = openPopup
    ? dealerships.find((d) => d.id === openPopup.id)
    : undefined;
  const analysingShown = shown != null && analyzingIds.includes(shown.id);

  // Once the body is rendered: lay the popup out for its real size, and on
  // first showing pan it into a place no notice or card covers.
  useLayoutEffect(() => {
    if (!openPopup || !shown || !openPopup.popup.isOpen()) return;
    const { popup } = openPopup;
    popup.update();
    if (pannedRef.current === popup) return;
    pannedRef.current = popup;
    const element = popup.getElement();
    if (!element) return;
    const area = map.getContainer().getBoundingClientRect();
    const box = element.getBoundingClientRect();
    // Leaflet keeps a margin between the tip and the pin.
    const margin = Number.parseFloat(getComputedStyle(element).marginBottom);
    const [popupRect] = relativeTo(
      [
        {
          left: box.left,
          top: box.top,
          right: box.right,
          bottom: box.bottom + (Number.isFinite(margin) ? margin : 0),
        },
      ],
      area,
    );
    const obstacles = panObstaclesRef.current?.() ?? { top: [], bottom: [] };
    const padding = popupPanPadding(
      popupRect,
      {
        top: relativeTo(obstacles.top, area),
        bottom: relativeTo(obstacles.bottom, area),
      },
      { width: area.width, height: area.height },
    );
    popup.options.autoPanPaddingTopLeft = L.point(padding.topLeft);
    popup.options.autoPanPaddingBottomRight = L.point(padding.bottomRight);
    popup.options.autoPan = true;
    popup.update();
    popup.options.autoPan = false;
  }, [openPopup, shown, analysingShown, map]);

  if (!openPopup || !shown) return null;
  return createPortal(
    <MarkerPopup
      dealership={shown}
      analysing={analysingShown}
      onOpenDetails={(id) => callbacks.current.onOpenDetails(id)}
      onConfirmBoundary={(id) => {
        map.closePopup();
        callbacks.current.onConfirmBoundary(id);
      }}
    />,
    openPopup.container,
  );
}
