import {
  CADASTRE_MAP_COLOR,
  CADASTRE_MIN_ZOOM,
  cadastreAttribution,
  cadastreServicesInView,
  cadastreTileTemplate,
  type CadastreViewBounds,
} from "@shared/cadastre-sources";
import { tileBboxEpsg3857 } from "@shared/imagery-sources";
import { useCallback, useEffect, useRef } from "react";
import { TileLayer } from "./leaflet-react";

/**
 * What the parcel overlay is doing, for the line under its toggle: the
 * overlay draws nothing below its zoom or outside every state service, and
 * a slow or failing service otherwise looks like a broken layer.
 */
export type ParcelsStatus =
  "zoomIn" | "noService" | "loading" | "shown" | "failed";

/** Fills the `{bbox-epsg-3857}` placeholder of the WMS templates per tile. */
const BBOX_TEMPLATE_OPTION = {
  "bbox-epsg-3857": (d: { x: number; y: number; z: number }) =>
    tileBboxEpsg3857(d.z, d.x, d.y).join(","),
};

/** Same ceiling as the basemap; the services render vector data at any zoom. */
const CADASTRE_MAX_ZOOM = 19;

/** Referenced by the `.cadastre-recolor` rule in globals.css. */
const RECOLOR_FILTER_ID = "cadastre-recolor";

/**
 * Parcel (Flurstück) outlines from the open state cadastre WMS, drawn above
 * the basemap and below the vector layers. Only services whose state box
 * meets the view are mounted, so the attribution lists just those; Leaflet
 * additionally skips tiles outside each box and below the minimum zoom.
 *
 * Over aerial imagery the services' own outline style is shown (mostly
 * yellow). Over streets and terrain every drawn pixel is flooded with one
 * colour by an SVG filter that keeps only the tile's alpha, so lines and
 * parcel numbers of all states look alike and stay readable.
 */
export function CadastreLayer({
  bounds,
  zoom,
  overImagery,
  onStatus,
}: Readonly<{
  bounds: CadastreViewBounds | null;
  /** Current map zoom; below the services' minimum nothing is drawn. */
  zoom: number;
  overImagery: boolean;
  onStatus?: (status: ParcelsStatus) => void;
}>): React.JSX.Element | null {
  const services = bounds ? cadastreServicesInView(bounds) : [];
  // Per service: still loading, and whether any tile came or all failed.
  const loading = useRef(new Set<string>());
  const tiles = useRef({ ok: 0, failed: 0 });
  // Read by the tile events, which fire long after this render.
  const latest = useRef({ onStatus, hasBounds: false, count: 0, zoom });
  latest.current = {
    onStatus,
    hasBounds: bounds != null,
    count: services.length,
    zoom,
  };
  const report = useCallback((): void => {
    const { onStatus: emit, hasBounds, count, zoom: at } = latest.current;
    if (!emit || !hasBounds) return;
    if (count === 0) emit("noService");
    else if (at < CADASTRE_MIN_ZOOM) emit("zoomIn");
    else if (loading.current.size > 0) emit("loading");
    else if (tiles.current.ok === 0 && tiles.current.failed > 0) emit("failed");
    else emit("shown");
  }, []);
  const serviceKey = services.map((s) => s.state).join(",");
  const hasBounds = bounds != null;
  useEffect(() => {
    // A service that left the view stops loading with it.
    const mounted = new Set(serviceKey.split(","));
    for (const state of loading.current)
      if (!mounted.has(state)) loading.current.delete(state);
    report();
  }, [serviceKey, zoom, hasBounds, report]);
  useEffect(() => () => onStatus?.("shown"), [onStatus]);
  if (!bounds) return null;
  return (
    <>
      <svg
        aria-hidden
        width="0"
        height="0"
        style={{ position: "absolute", width: 0, height: 0 }}
      >
        <filter id={RECOLOR_FILTER_ID} colorInterpolationFilters="sRGB">
          <feFlood floodColor={CADASTRE_MAP_COLOR} />
          <feComposite in2="SourceAlpha" operator="in" />
        </filter>
      </svg>
      {services.map((service) => {
        const url = cadastreTileTemplate(service);
        return (
          <TileLayer
            // className is a creation-time option: remount on basemap switch.
            key={`${url}|${overImagery ? "imagery" : "map"}`}
            url={url}
            attribution={cadastreAttribution(service)}
            bounds={service.bounds}
            minZoom={CADASTRE_MIN_ZOOM}
            maxZoom={CADASTRE_MAX_ZOOM}
            zIndex={2}
            className={overImagery ? undefined : "cadastre-recolor"}
            eventHandlers={{
              loading: () => {
                loading.current.add(service.state);
                tiles.current = { ok: 0, failed: 0 };
                report();
              },
              tileload: () => {
                tiles.current.ok += 1;
              },
              tileerror: () => {
                tiles.current.failed += 1;
              },
              load: () => {
                loading.current.delete(service.state);
                report();
              },
            }}
            {...BBOX_TEMPLATE_OPTION}
          />
        );
      })}
    </>
  );
}
