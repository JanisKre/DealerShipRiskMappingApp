/**
 * Minimal React bindings for Leaflet.
 *
 * Replaces react-leaflet, whose Hippocratic-2.1 licence adds use restrictions
 * that would bind every user of the app. Only the
 * subset of the react-leaflet API this app uses is implemented, with the same
 * component names and props so call sites read the same:
 *
 * - `MapContainer`: `center`, `zoom` and other map options are read once on
 *   mount, as in react-leaflet.
 * - Layers are created on mount (and when a creation-only option such as
 *   `interactive` changes) and updated in place for geometry and style.
 * - `Tooltip` binds to the enclosing layer and renders its children through a
 *   portal, so React state and context keep working inside it.
 */
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import {
  ancestorTile,
  TILE_FALLBACK_LEVELS,
  type TileCoords,
} from "./tileFallback";
import {
  wmtsGridOfTemplate,
  wmtsTileParts,
  type WmtsGridService,
  type WmtsTilePart,
} from "@shared/imagery-sources";

import { MAX_DEEPER_LEVELS } from "./countedImage";

const MapContext = createContext<L.Map | null>(null);
const LayerContext = createContext<L.Layer | null>(null);

export function useMap(): L.Map {
  const map = useContext(MapContext);
  if (!map) throw new Error("useMap must be used inside <MapContainer>");
  return map;
}

/** Subscribes the handlers to map events and returns the map. */
export function useMapEvents(handlers: L.LeafletEventHandlerFnMap): L.Map {
  const map = useMap();
  useEffect(() => {
    map.on(handlers);
    return () => {
      map.off(handlers);
    };
  }, [map, handlers]);
  return map;
}

type MapContainerProps = L.MapOptions & {
  center: L.LatLngExpression;
  zoom: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
};

/**
 * Removes the map. Leaflet ends a zoom animation from a 250 ms timer that
 * `remove()` does not clear; leaving the page mid-zoom (e.g. right after
 * the view was fitted to the portfolio) then ran it against the removed
 * panes and threw "reading '_leaflet_pos'". Ending the animation first
 * turns that timer into a no-op.
 */
function removeMap(map: L.Map): void {
  map.stop();
  (map as unknown as { _animatingZoom: boolean })._animatingZoom = false;
  map.remove();
}

export function MapContainer({
  className,
  style,
  children,
  ...options
}: Readonly<MapContainerProps>): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  // Like react-leaflet, map options only apply on mount.
  const [initialOptions] = useState(() => options);
  const [map, setMap] = useState<L.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    // "Reduce motion" (OS setting): no zoom, fade or marker animations.
    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const instance = L.map(containerRef.current, {
      ...(reduceMotion
        ? {
            zoomAnimation: false,
            fadeAnimation: false,
            markerZoomAnimation: false,
          }
        : {}),
      ...initialOptions,
    });
    // Leaflet's own link has no target; the app opens only links that ask
    // for a new window (main/index.ts, will-navigate).
    const prefix = L.Control.Attribution.prototype.options.prefix;
    if (typeof prefix === "string") {
      instance.attributionControl?.setPrefix(
        prefix.replace("<a ", '<a target="_blank" rel="noreferrer" '),
      );
    }
    setMap(instance);
    return () => {
      removeMap(instance);
      setMap(null);
    };
  }, [initialOptions]);

  return (
    <div ref={containerRef} className={className} style={style}>
      {map && <MapContext.Provider value={map}>{children}</MapContext.Provider>}
    </div>
  );
}

type TileLayerProps = L.TileLayerOptions & {
  url: string;
  /**
   * Draws the upscaled ancestor of a tile the source does not have, instead
   * of leaving a hole (archived imagery often ends above the map's max zoom).
   */
  ancestorFallback?: boolean;
  /**
   * Tile events (`loading`, `load`, `tileload`, `tileerror`), read when
   * they fire: a new handler identity does not recreate the layer.
   */
  eventHandlers?: L.LeafletEventHandlerFnMap;
};

/** A replaced source is dropped at the latest after this long. */
const TILE_HANDOVER_MS = 8000;

/** TileLayer that retries a failed tile with its ancestors, cropped. */
class FallbackTileLayer extends L.TileLayer {
  private readonly attempts = new WeakMap<
    HTMLElement,
    { coords: TileCoords; level: number }
  >();

  protected override createTile(
    coords: L.Coords,
    done: L.DoneCallback,
  ): HTMLElement {
    const tile = super.createTile(coords, done);
    this.attempts.set(tile, {
      coords: { x: coords.x, y: coords.y, z: coords.z },
      level: 0,
    });
    return tile;
  }

  /** Leaflet's error handler of a tile image. */
  protected override _tileOnError(
    done: L.DoneCallback,
    tile: HTMLElement,
    e: Error,
  ): void {
    const attempt = this.attempts.get(tile);
    const next =
      attempt && attempt.level < TILE_FALLBACK_LEVELS
        ? ancestorTile(attempt.coords, attempt.level + 1)
        : null;
    if (!attempt || !next) {
      super._tileOnError(done, tile, e);
      return;
    }
    attempt.level += 1;
    const internals = this as unknown as {
      _url: string;
      _getSubdomain: (coords: TileCoords) => string;
    };
    tile.style.setProperty("object-view-box", next.viewBox);
    (tile as HTMLImageElement).src = L.Util.template(internals._url, {
      r: "",
      s: internals._getSubdomain(next.coords),
      ...next.coords,
      ...this.options,
    });
  }
}

/**
 * TileLayer for a WMTS on its own grid (Sachsen's orthophotos): each map
 * tile is a canvas drawn from the WMTS tiles it overlaps, placed exactly as
 * the main process places them for a capture (`wmtsTileParts`). Below the
 * server's pre-rendered levels the tile first shows its ancestor at the
 * deepest pre-rendered level, upscaled, and sharpens when its own parts
 * arrive.
 */
class WmtsGridTileLayer extends L.TileLayer {
  private readonly grid: WmtsGridService;

  constructor(grid: WmtsGridService, options: L.TileLayerOptions) {
    super("", options);
    this.grid = grid;
  }

  protected override createTile(
    coords: L.Coords,
    done: L.DoneCallback,
  ): HTMLElement {
    const size = this.getTileSize();
    const canvas = document.createElement("canvas");
    canvas.width = size.x;
    canvas.height = size.y;
    const context = canvas.getContext("2d");
    const scale = size.x / 256;
    let finished = false;
    const finish = (error?: Error): void => {
      if (finished) return;
      finished = true;
      done(error, canvas);
    };
    let sharp = 0;

    const own = wmtsTileParts(this.grid, coords.z, coords.x, coords.y);
    if (own.length === 0) {
      window.setTimeout(() => finish(new Error("Outside the WMTS grid")));
      return canvas;
    }
    // The tile counts as loaded with its first picture, preview or not.
    loadParts(own, (image, part) => {
      context?.drawImage(
        image,
        part.dx * scale,
        part.dy * scale,
        size.x,
        size.y,
      );
      sharp += 1;
      finish();
    }).then((drawn) => {
      if (drawn === 0) finish(new Error("WMTS tile failed"));
    });

    const seeded = this.grid.seededMaxLevel;
    const level = coords.z - this.grid.zoomOffset;
    if (seeded != null && level > seeded) {
      const factor = 2 ** (level - seeded);
      const ax = Math.floor(coords.x / factor);
      const ay = Math.floor(coords.y / factor);
      // This tile's corner inside the ancestor, in ancestor pixels.
      const ox = ((coords.x - ax * factor) * 256) / factor;
      const oy = ((coords.y - ay * factor) * 256) / factor;
      const preview = wmtsTileParts(
        this.grid,
        seeded + this.grid.zoomOffset,
        ax,
        ay,
      );
      void loadParts(preview, (image, part) => {
        // A sharp part may already be there; the preview never covers it.
        if (sharp > 0) return;
        context?.drawImage(
          image,
          (part.dx - ox) * factor * scale,
          (part.dy - oy) * factor * scale,
          size.x * factor,
          size.y * factor,
        );
        finish();
      });
    }
    return canvas;
  }
}

/** Loads the parts' images, calling `draw` for each that loads. */
function loadParts(
  parts: readonly WmtsTilePart[],
  draw: (image: HTMLImageElement, part: WmtsTilePart) => void,
): Promise<number> {
  return Promise.all(
    parts.map(
      (part) =>
        new Promise<number>((resolve) => {
          const image = new Image();
          image.decoding = "async";
          image.onload = () => {
            draw(image, part);
            resolve(1);
          };
          image.onerror = () => resolve(0);
          image.src = part.url;
        }),
    ),
  ).then((loaded) => loaded.reduce((a, b) => a + b, 0));
}

/**
 * With `minNativeZoom` Leaflet loads that level at every lower zoom: a layer
 * at level 20 would ask for a thousand times the tiles when the user zooms
 * out to 15. The new source is only known after that zoom step, and a
 * replaced layer stays on the map for a while, so the layer itself stops
 * loading: what it has drawn stays, scaled down.
 */
export function limitDeepTiles(layer: L.TileLayer): void {
  const internals = layer as unknown as {
    _map?: L.Map | null;
    _tileZoom?: number;
    _update: (center?: L.LatLng) => void;
  };
  const update = internals._update;
  internals._update = (center) => {
    const zoom = internals._map?.getZoom();
    if (
      zoom != null &&
      internals._tileZoom != null &&
      internals._tileZoom - zoom > MAX_DEEPER_LEVELS
    )
      return;
    update.call(layer, center);
  };
}

export function TileLayer({
  url,
  opacity,
  attribution,
  minNativeZoom,
  maxNativeZoom,
  ancestorFallback = false,
  eventHandlers,
  ...options
}: Readonly<TileLayerProps>): null {
  const map = useMap();
  const handlersRef = useRef(eventHandlers);
  handlersRef.current = eventHandlers;
  const layerRef = useRef<L.TileLayer | null>(null);
  // Layers of earlier URLs, kept under the current one until it has drawn.
  const retiredRef = useRef(new Set<L.TileLayer>());
  // Options other than url, native zooms, opacity and attribution are creation-time
  // options; callers key the component when they change (see MapPage).
  const [initialOptions] = useState(() => options);
  const attributionRef = useRef(attribution);
  attributionRef.current = attribution;

  useEffect(() => {
    const retired = retiredRef.current;
    const layerOptions = {
      ...initialOptions,
      attribution: attributionRef.current,
      minNativeZoom,
      maxNativeZoom,
    };
    const grid = wmtsGridOfTemplate(url);
    const layer = grid
      ? new WmtsGridTileLayer(grid, layerOptions)
      : ancestorFallback
        ? new FallbackTileLayer(url, layerOptions)
        : L.tileLayer(url, layerOptions);
    if (minNativeZoom != null) limitDeepTiles(layer);
    // Forwarded to the current handlers before the layer starts loading.
    const forwarded = Object.fromEntries(
      Object.keys(handlersRef.current ?? {}).map((type) => [
        type,
        (event: L.LeafletEvent) =>
          (
            handlersRef.current?.[type as keyof L.LeafletEventHandlerFnMap] as
              ((e: L.LeafletEvent) => void) | undefined
          )?.(event),
      ]),
    );
    layer.on(forwarded);
    layer.addTo(map);
    layerRef.current = layer;
    // Swapping the source must not blank the map while the new tiles load
    // (state WMS services take seconds): the old layer goes once the new one
    // is complete.
    const dropRetired = (): void => {
      for (const old of retired) old.remove();
      retired.clear();
    };
    const timer =
      retired.size > 0 ? window.setTimeout(dropRetired, TILE_HANDOVER_MS) : 0;
    if (retired.size > 0) layer.once("load", dropRetired);
    return () => {
      window.clearTimeout(timer);
      layer.off(forwarded);
      layer.off("load", dropRetired);
      layerRef.current = null;
      retired.add(layer);
    };
  }, [
    map,
    url,
    minNativeZoom,
    maxNativeZoom,
    initialOptions,
    ancestorFallback,
  ]);

  // Unmount (declared after the effect above, so it runs after its cleanup).
  useEffect(() => {
    const retired = retiredRef.current;
    return () => {
      for (const old of retired) old.remove();
      retired.clear();
    };
  }, []);

  // The attribution changes with the place and zoom (Esri names the scene's
  // vendor); recreating the layer for it would reload every tile.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || layer.options.attribution === attribution) return;
    const control = map.attributionControl as L.Control.Attribution | undefined;
    if (layer.options.attribution) {
      control?.removeAttribution(layer.options.attribution);
    }
    layer.options.attribution = attribution;
    if (attribution) control?.addAttribution(attribution);
  }, [map, attribution, url]);

  useEffect(() => {
    layerRef.current?.setOpacity(opacity ?? 1);
  }, [opacity, url]);

  return null;
}

/** Adds a layer created by `create` to the map for the component's lifetime. */
function useLayer<T extends L.Layer>(
  create: () => T,
  recreateKey: unknown,
): T | null {
  const map = useMap();
  const createRef = useRef(create);
  createRef.current = create;
  const [layer, setLayer] = useState<T | null>(null);

  useEffect(() => {
    const instance = createRef.current().addTo(map);
    setLayer(instance);
    return () => {
      instance.remove();
      setLayer(null);
    };
  }, [map, recreateKey]);

  return layer;
}

/**
 * Call sites pass a fresh handler object on every render. The listeners are
 * therefore bound once per set of event names and read the current handlers
 * through a ref, instead of being removed and re-added on every render.
 */
function useEventHandlers(
  layer: L.Layer | null,
  handlers: L.LeafletEventHandlerFnMap | undefined,
): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const eventNames = handlers ? Object.keys(handlers).sort().join(" ") : "";

  useEffect(() => {
    if (!layer || !eventNames) return;
    const bound: Record<string, L.LeafletEventHandlerFn> = {};
    for (const name of eventNames.split(" ")) {
      bound[name] = (event) => {
        const current = handlersRef.current as
          Record<string, L.LeafletEventHandlerFn | undefined> | undefined;
        current?.[name]?.(event);
      };
    }
    layer.on(bound);
    return () => {
      layer.off(bound);
    };
  }, [layer, eventNames]);
}

function shallowEqual(a: object, b: object): boolean {
  if (a === b) return true;
  const keysA = Object.keys(a);
  if (keysA.length !== Object.keys(b).length) return false;
  const recordA = a as Record<string, unknown>;
  const recordB = b as Record<string, unknown>;
  return keysA.every(
    (key) => key in recordB && Object.is(recordA[key], recordB[key]),
  );
}

/**
 * Applies style changes only. `pathOptions` is usually an object literal, so
 * without the comparison every render of the parent restyled (and redrew)
 * every path on the map.
 */
function usePathStyle(
  layer: L.Path | null,
  pathOptions: L.PathOptions | undefined,
): void {
  const applied = useRef<{ layer: L.Path; options: L.PathOptions } | null>(
    null,
  );
  useEffect(() => {
    if (!layer || !pathOptions) return;
    const last = applied.current;
    if (last?.layer === layer && shallowEqual(last.options, pathOptions)) {
      return;
    }
    layer.setStyle(pathOptions);
    applied.current = { layer, options: pathOptions };
  }, [layer, pathOptions]);
}

/** Moves a point layer only when its position really changed. */
function usePosition(
  layer: {
    getLatLng(): L.LatLng;
    setLatLng(latlng: L.LatLngExpression): unknown;
  } | null,
  position: L.LatLngExpression,
): void {
  useEffect(() => {
    if (!layer) return;
    if (layer.getLatLng().equals(L.latLng(position), 0)) return;
    layer.setLatLng(position);
  }, [layer, position]);
}

function LayerChildren({
  layer,
  children,
}: Readonly<{
  layer: L.Layer | null;
  children?: ReactNode;
}>): React.JSX.Element | null {
  if (!layer || children == null) return null;
  return (
    <LayerContext.Provider value={layer}>{children}</LayerContext.Provider>
  );
}

interface PathProps {
  pathOptions?: L.PathOptions;
  eventHandlers?: L.LeafletEventHandlerFnMap;
  interactive?: boolean;
  children?: ReactNode;
}

export function Circle({
  center,
  radius,
  pathOptions,
  eventHandlers,
  interactive = true,
  children,
}: Readonly<
  PathProps & { center: L.LatLngExpression; radius: number }
>): React.JSX.Element | null {
  const layer = useLayer(
    () => L.circle(center, { ...pathOptions, radius, interactive }),
    interactive,
  );
  usePosition(layer, center);
  useEffect(() => {
    layer?.setRadius(radius);
  }, [layer, radius]);
  usePathStyle(layer, pathOptions);
  useEventHandlers(layer, eventHandlers);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

export function CircleMarker({
  center,
  radius = 10,
  pathOptions,
  eventHandlers,
  interactive = true,
  children,
}: Readonly<
  PathProps & { center: L.LatLngExpression; radius?: number }
>): React.JSX.Element | null {
  const layer = useLayer(
    () => L.circleMarker(center, { ...pathOptions, radius, interactive }),
    interactive,
  );
  usePosition(layer, center);
  useEffect(() => {
    layer?.setRadius(radius);
  }, [layer, radius]);
  usePathStyle(layer, pathOptions);
  useEventHandlers(layer, eventHandlers);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

type LatLngPositions =
  L.LatLngExpression[] | L.LatLngExpression[][] | L.LatLngExpression[][][];

export function Polygon({
  positions,
  pathOptions,
  eventHandlers,
  interactive = true,
  children,
}: Readonly<
  PathProps & { positions: LatLngPositions }
>): React.JSX.Element | null {
  const layer = useLayer(
    () => L.polygon(positions, { ...pathOptions, interactive }),
    interactive,
  );
  useEffect(() => {
    if (!layer) return;
    const before = JSON.stringify(layer.getLatLngs());
    layer.setLatLngs(positions);
    // In Geoman's edit mode the vertex handles are separate markers. When
    // the outline is changed from outside (undo, reset) they stayed where
    // they had been dragged, and touching one moved the corner back there:
    // rebuild them. An edit made with the handles arrives here with the
    // outline already in place and needs nothing.
    const pm = (layer as unknown as { pm?: EditableLayerPm }).pm;
    if (pm?.enabled?.() && JSON.stringify(layer.getLatLngs()) !== before) {
      const options = pm.options;
      pm.disable();
      pm.enable(options);
    }
  }, [layer, positions]);
  usePathStyle(layer, pathOptions);
  useEventHandlers(layer, eventHandlers);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

/** The part of Geoman's per-layer API the polygon uses. */
interface EditableLayerPm {
  enabled?: () => boolean;
  disable: () => void;
  enable: (options?: unknown) => void;
  options?: unknown;
}

export function Polyline({
  positions,
  pathOptions,
  eventHandlers,
  interactive = true,
  children,
}: Readonly<
  PathProps & { positions: L.LatLngExpression[] | L.LatLngExpression[][] }
>): React.JSX.Element | null {
  const layer = useLayer(
    () => L.polyline(positions, { ...pathOptions, interactive }),
    interactive,
  );
  useEffect(() => {
    layer?.setLatLngs(positions);
  }, [layer, positions]);
  usePathStyle(layer, pathOptions);
  useEventHandlers(layer, eventHandlers);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

export function Marker({
  position,
  icon,
  eventHandlers,
  interactive = true,
  children,
}: Readonly<{
  position: L.LatLngExpression;
  icon?: L.Icon | L.DivIcon;
  eventHandlers?: L.LeafletEventHandlerFnMap;
  interactive?: boolean;
  children?: ReactNode;
}>): React.JSX.Element | null {
  const layer = useLayer(
    () => L.marker(position, { interactive, ...(icon ? { icon } : {}) }),
    interactive,
  );
  usePosition(layer, position);
  useEffect(() => {
    if (layer && icon) layer.setIcon(icon);
  }, [layer, icon]);
  useEventHandlers(layer, eventHandlers);
  return <LayerChildren layer={layer}>{children}</LayerChildren>;
}

/** Tooltip bound to the enclosing layer; children render via a portal. */
export function Tooltip({
  children,
  ...options
}: Readonly<
  L.TooltipOptions & { children?: ReactNode }
>): React.ReactPortal | null {
  const layer = useContext(LayerContext);
  const [container] = useState(() => document.createElement("div"));
  const [initialOptions] = useState(() => options);

  useEffect(() => {
    if (!layer) return;
    const tooltip = L.tooltip(initialOptions).setContent(container);
    layer.bindTooltip(tooltip);
    return () => {
      layer.unbindTooltip();
    };
  }, [layer, container, initialOptions]);

  return layer ? createPortal(children, container) : null;
}
