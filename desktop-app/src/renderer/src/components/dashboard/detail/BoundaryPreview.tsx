import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { num } from "@renderer/lib/format";
import type { AnalyzedDealership, BoundaryGeometry } from "@shared/types";
import { isDoubtfulImageCount } from "@shared/risk-math";
import {
  CircleMarker,
  MapContainer,
  Polygon,
  TileLayer,
  useMap,
  useMapEvents,
} from "@renderer/components/map/leaflet-react";
import {
  TILE_TEMPLATE_OPTIONS,
  TILE_URLS,
  tileAttributions,
} from "@renderer/components/map/basemapTiles";
import {
  countedImageAtView,
  imageTiles,
} from "@renderer/components/map/countedImage";
import { geometryBounds } from "@renderer/components/map/mapSelection";
import {
  CONFIDENCE_BANDS,
  DETECTION_COLORS,
  detectionColor,
  DOT_RADIUS,
} from "@renderer/lib/detectionDisplay";
import { useImagerySelection } from "@renderer/lib/useImagerySelection";
import { escapeHtml } from "@renderer/lib/escapeHtml";
import { cn } from "@renderer/lib/utils";
import { useMapStore } from "@renderer/store/mapStore";

/** [lon,lat] rings → Leaflet [lat,lon] positions (Polygon or MultiPolygon). */
function positionsOf(geometry: BoundaryGeometry): [number, number][][][] {
  const rings =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return rings.map((polygon) =>
    polygon.map((ring) => ring.map(([lon, lat]) => [lat, lon])),
  );
}

/**
 * The image the vehicles were counted on, so the outline and the dots sit
 * on the same capture as on the map. Looked up at the preview's own zoom as
 * on the map: a state service can answer white where it once had the image,
 * and then the automatic choice is drawn; Esri until that is known.
 */
function CountedImageLayer({
  d,
}: Readonly<{ d: AnalyzedDealership }>): React.JSX.Element {
  const { t } = useTranslation();
  const map = useMap();
  const [zoom, setZoom] = useState(() => Math.round(map.getZoom()));
  useMapEvents({ zoomend: () => setZoom(Math.round(map.getZoom())) });
  const counted = d.detection?.imagery;
  const { selection } = useImagerySelection(
    { lat: d.lat, lon: d.lon, zoom },
    counted?.chosen.kind === "state-dop",
  );
  const image =
    (counted &&
      countedImageAtView({
        counted,
        noDots:
          d.detection?.vehicleCount === 0 && isDoubtfulImageCount(d.detection),
        view: selection,
        viewZoom: zoom,
      })?.image) ??
    selection?.chosen;
  const tiles = image ? imageTiles(image, zoom) : null;
  const esri = tileAttributions(t).satellite;
  return (
    <>
      {tiles?.state && (
        // As on the map: Esri shows where the state service has no image.
        <TileLayer
          key="underlay"
          url={TILE_URLS.satellite}
          maxZoom={20}
          zIndex={0}
          ancestorFallback
          attribution={esri}
        />
      )}
      <TileLayer
        key="image"
        url={tiles?.url ?? TILE_URLS.satellite}
        maxNativeZoom={tiles?.maxNativeZoom}
        maxZoom={20}
        ancestorFallback
        attribution={
          tiles?.state && image ? escapeHtml(image.attribution) : esri
        }
        // The template of a service on its own grid is filled per tile.
        {...TILE_TEMPLATE_OPTIONS}
      />
    </>
  );
}

/** Fits the current boundary and the compared one once both are known. */
function FitTo({
  geometries,
}: Readonly<{ geometries: BoundaryGeometry[] }>): null {
  const map = useMap();
  useEffect(() => {
    const boxes = geometries
      .map((g) => geometryBounds(g))
      .filter((b): b is NonNullable<typeof b> => b != null);
    if (boxes.length === 0) return;
    const south = Math.min(...boxes.map((b) => b[0][0]));
    const west = Math.min(...boxes.map((b) => b[0][1]));
    const north = Math.max(...boxes.map((b) => b[1][0]));
    const east = Math.max(...boxes.map((b) => b[1][1]));
    map.fitBounds(
      [
        [south, west],
        [north, east],
      ],
      { padding: [12, 12], maxZoom: 19 },
    );
  }, [map, geometries]);
  return null;
}

interface VehicleDot {
  center: [number, number];
  color: string;
}

/**
 * The counted vehicles as dots no wider than a car at the preview's zoom:
 * a large lot is shown from further away, and dots of one fixed size hid
 * its image and its boundary under several hundred vehicles.
 */
function VehicleDots({
  dots,
}: Readonly<{ dots: VehicleDot[] }>): React.JSX.Element {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const metersPerPixel =
    (156_543 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / 2 ** zoom;
  // About a car's width (2.2 m) across, within 0.8 px and the map's dot.
  const radius = Math.min(
    DOT_RADIUS.small,
    Math.max(0.8, 1.1 / metersPerPixel),
  );
  // The white rim separates neighbours only while the dots have room.
  const rim = radius >= 2;
  return (
    <>
      {dots.map((dot, index) => (
        <CircleMarker
          key={index}
          center={dot.center}
          radius={radius}
          interactive={false}
          pathOptions={{
            stroke: rim,
            color: "#ffffff",
            weight: 1,
            fillColor: dot.color,
            fillOpacity: 1,
          }}
        />
      ))}
    </>
  );
}

/**
 * The lot on its aerial image, inside the detail: the current boundary
 * solid, a suggestion being compared dashed, the counted vehicles as dots.
 * A boundary is confirmed or swapped here, so it has to be seen here, not
 * only after a jump to the map (UX review, November 2026).
 */
export function BoundaryPreview({
  d,
  compare,
  frame,
  compact = false,
}: Readonly<{
  d: AnalyzedDealership;
  /** A suggestion to draw next to the current boundary (hovered or chosen). */
  compare?: BoundaryGeometry | null;
  /**
   * Every suggestion that may be compared: the view frames them all once,
   * so pointing at one does not make the image jump.
   */
  frame?: BoundaryGeometry[];
  /** In a sheet of many: lower, and without the legend each time. */
  compact?: boolean;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const boundary = d.boundary;
  const current = useMemo(
    () => (boundary ? positionsOf(boundary.polygon) : null),
    [boundary],
  );
  const compared = useMemo(
    () => (compare ? positionsOf(compare) : null),
    [compare],
  );
  const fit = useMemo(
    () =>
      [boundary?.polygon, ...(frame ?? [])].filter(
        (g): g is BoundaryGeometry => g != null,
      ),
    // Refit only when the site's boundary or its suggestions change; the
    // panel keeps `frame` the same array until then.
    [boundary, frame],
  );
  // Coloured as on the map (settings: blue, green or by confidence).
  const colorMode = useMapStore((s) => s.detectionDisplay.color);
  const points = useMemo(
    () =>
      (d.detection?.boxes ?? []).flatMap((box): VehicleDot[] =>
        box.lat != null && box.lon != null
          ? [
              {
                center: [box.lat, box.lon],
                color: detectionColor(colorMode, box.score),
              },
            ]
          : [],
      ),
    [d.detection, colorMode],
  );
  const legendColors =
    colorMode === "confidence"
      ? CONFIDENCE_BANDS.map((band) => band.color)
      : [DETECTION_COLORS[colorMode]];
  if (!boundary || !current) return null;
  return (
    <figure className="space-y-1">
      <MapContainer
        // Remount per site: map options only apply on mount.
        key={d.id}
        center={[d.lat, d.lon]}
        zoom={18}
        zoomControl={false}
        attributionControl={false}
        scrollWheelZoom={false}
        // Isolated: Leaflet's panes carry z-indices of 200 and more, which
        // otherwise paint the image over the dialog's sticky tab bar.
        className={cn(
          "isolate w-full overflow-hidden rounded-md border bg-muted",
          compact ? "h-52" : "h-64",
        )}
      >
        <CountedImageLayer d={d} />
        <Polygon
          positions={current}
          interactive={false}
          pathOptions={{
            color: "#2563eb",
            weight: 2,
            fillOpacity: 0.08,
            dashArray: boundary.source === "synthetic" ? "6 4" : undefined,
          }}
        />
        {compared && (
          <Polygon
            positions={compared}
            interactive={false}
            pathOptions={{
              color: "#f59e0b",
              weight: 2.5,
              fillOpacity: 0.06,
              dashArray: "5 4",
            }}
          />
        )}
        <VehicleDots dots={points} />
        <FitTo geometries={fit} />
      </MapContainer>
      {!compact && (
        <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-0.5 w-3 bg-[#2563eb]" />
            {t("dashboard.detailDialog.previewCurrent")}
          </span>
          {compared && (
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-0.5 w-3 border-t-2 border-dashed border-[#f59e0b]" />
              {t("dashboard.detailDialog.previewCompared")}
            </span>
          )}
          {points.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <span className="inline-flex gap-0.5">
                {legendColors.map((color) => (
                  <span
                    key={color}
                    className="inline-block size-1.5 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </span>
              {t("dashboard.detailDialog.previewVehicles", {
                count: points.length,
                formatted: num(points.length),
              })}
            </span>
          )}
        </figcaption>
      )}
    </figure>
  );
}
