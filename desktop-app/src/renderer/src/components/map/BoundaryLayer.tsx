import { memo, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Polygon, useMap } from "./leaflet-react";
import L, { type Layer, type LeafletEventHandlerFnMap } from "leaflet";
import type {
  AnalyzedDealership,
  BoundaryGeometry,
  BoundaryResult,
  BoundarySource,
} from "@shared/types";
import { manualBoundary } from "@shared/parcel-picker";
import { useAppStore } from "@renderer/store/appStore";

/** Color per boundary source. */
const SOURCE_COLOR: Record<BoundarySource, string> = {
  alkis: "#2563eb",
  osm: "#0891b2",
  overture: "#7c3aed",
  aerial: "#ea580c",
  // Distinct from manual green: the two used to be indistinguishable.
  fused: "#db2777",
  synthetic: "#f59e0b",
  manual: "#16a34a",
};

function sourceColor(source: BoundarySource): string {
  return SOURCE_COLOR[source] ?? "#64748b";
}

/**
 * The fallback circle is drawn dashed: it is a guess around the point, not a
 * detected outline, and must not read like one next to the aerial orange.
 */
function sourceDashArray(source: BoundarySource): string | undefined {
  return source === "synthetic" ? "6 4" : undefined;
}

/** [lon,lat][] -> [lat,lon][] for Leaflet. */
function toLatLng(ring: [number, number][]): [number, number][] {
  return ring.map(([lon, lat]) => [lat, lon]);
}

function toLatLngGeometry(geometry: BoundaryGeometry): unknown {
  return geometry.type === "Polygon"
    ? geometry.coordinates.map((ring) => toLatLng(ring))
    : geometry.coordinates.map((part) => part.map((ring) => toLatLng(ring)));
}

/**
 * Renders all boundary polygons (color by source). When `editable`, the
 * polygons are editable via Geoman; an edit writes the new polygon back to
 * the store with source='manual' and a newly computed area. A separate CTA
 * then re-runs vehicle detection against the new boundary.
 */
export function BoundaryLayer({
  dealerships,
  editable,
}: Readonly<{
  dealerships: AnalyzedDealership[];
  editable: boolean;
}>): React.JSX.Element {
  const map = useMap();
  const { t } = useTranslation();
  const updateBoundaryAndRescore = useAppStore(
    (s) => s.updateBoundaryAndRescore,
  );

  // Geoman's corner handles are keyboard-focusable markers (role="button")
  // without a name: a screen reader announced hundreds of bare "button"s.
  // Each gets a label; the in-between handles (which add a corner) too.
  useEffect(() => {
    if (!editable) return undefined;
    const label = (layer: Layer): void => {
      if (!(layer instanceof L.Marker)) return;
      if (!(layer as { _pmTempLayer?: boolean })._pmTempLayer) return;
      const element = layer.getElement();
      if (!element) return;
      const middle = element.classList.contains("marker-icon-middle");
      element.setAttribute(
        "aria-label",
        t(middle ? "map.page.vertexAddLabel" : "map.page.vertexLabel"),
      );
    };
    // After the current task: Geoman swaps the icon of an in-between
    // handle right after adding it, which drops a label set now.
    const onLayerAdd = (event: L.LayerEvent): void =>
      queueMicrotask(() => label(event.layer));
    map.on("layeradd", onLayerAdd);
    // Handles made before this listener (edit mode switched on first).
    map.eachLayer(label);
    return () => {
      map.off("layeradd", onLayerAdd);
    };
  }, [editable, map, t]);

  // Tie the global Geoman edit mode to the `editable` state.
  useEffect(() => {
    const pm = (map as unknown as { pm?: PmMap }).pm;
    if (!pm) return;
    if (editable) {
      pm.enableGlobalEditMode();
    } else if (pm.globalEditModeEnabled?.()) {
      pm.disableGlobalEditMode();
    }
    return () => {
      if (pm.globalEditModeEnabled?.()) pm.disableGlobalEditMode();
    };
  }, [editable, map]);

  return (
    <>
      {dealerships.map((d) =>
        d.boundary ? (
          <BoundaryPolygon
            key={d.id}
            id={d.id}
            boundary={d.boundary}
            onEdit={updateBoundaryAndRescore}
          />
        ) : null,
      )}
    </>
  );
}

/**
 * One outline. Memoised on the boundary object, so the map redraws only the
 * polygon that changed: without it, every selection or progress update
 * re-projected and restyled each outline of the portfolio.
 */
const BoundaryPolygon = memo(function BoundaryPolygon({
  id,
  boundary,
  onEdit,
}: Readonly<{
  id: string;
  boundary: BoundaryResult;
  onEdit: (id: string, boundary: BoundaryResult) => Promise<void>;
}>): React.JSX.Element {
  const positions = useMemo(
    () => toLatLngGeometry(boundary.polygon) as never,
    [boundary.polygon],
  );
  const pathOptions = useMemo(
    () => ({
      color: sourceColor(boundary.source),
      dashArray: sourceDashArray(boundary.source),
      weight: 2,
      fillOpacity: 0.15,
      // Geoman runs in opt-in mode (MapPage): only boundaries edit.
      pmIgnore: false,
    }),
    [boundary.source],
  );
  const eventHandlers = useMemo(
    () =>
      ({
        "pm:edit": (e: BoundaryEditEvent) => {
          const layer = e.layer ?? e.target;
          if (!layer) return;
          const updated = readGeometry(layer as EditableLayer);
          if (updated) void onEdit(id, manualBoundary(boundary, updated));
        },
      }) as LeafletEventHandlerFnMap,
    [id, boundary, onEdit],
  );
  return (
    <Polygon
      positions={positions}
      pathOptions={pathOptions}
      eventHandlers={eventHandlers}
    />
  );
});

interface PmMap {
  enableGlobalEditMode: () => void;
  disableGlobalEditMode: () => void;
  globalEditModeEnabled?: () => boolean;
}

interface EditableLayer extends Layer {
  getLatLngs: () => unknown;
}

/**
 * Geoman 2.20 exposes `layer` on its edit event, while older versions and
 * Leaflet's generic event object expose the edited layer as `target`.
 */
interface BoundaryEditEvent {
  layer?: Layer;
  target?: Layer;
}

type LeafletPoint = { lat: number; lng: number };

function isLeafletPoint(value: unknown): value is LeafletPoint {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as LeafletPoint).lat === "number" &&
    typeof (value as LeafletPoint).lng === "number"
  );
}

function readRing(value: unknown): [number, number][] | null {
  if (
    !Array.isArray(value) ||
    value.length < 3 ||
    !value.every(isLeafletPoint)
  ) {
    return null;
  }
  const coords = value.map(
    (point) => [point.lng, point.lat] as [number, number],
  );
  const first = coords[0];
  const last = coords.at(-1)!;
  if (first[0] !== last[0] || first[1] !== last[1]) coords.push(first);
  return coords;
}

/** Reads a Polygon, including holes, or a MultiPolygon from a Leaflet layer. */
function readGeometry(layer: EditableLayer): BoundaryGeometry | null {
  const latlngs = layer.getLatLngs();
  if (!Array.isArray(latlngs) || latlngs.length === 0) return null;
  if (readRing(latlngs[0])) {
    const rings = latlngs.map(readRing);
    return rings.every((ring): ring is [number, number][] => ring !== null)
      ? { type: "Polygon", coordinates: rings }
      : null;
  }
  const parts = latlngs.map((part) => {
    if (!Array.isArray(part)) return null;
    const rings = part.map(readRing);
    return rings.every((ring): ring is [number, number][] => ring !== null)
      ? rings
      : null;
  });
  return parts.every((part): part is [number, number][][] => part !== null)
    ? { type: "MultiPolygon", coordinates: parts }
    : null;
}

export { sourceColor, sourceDashArray };
