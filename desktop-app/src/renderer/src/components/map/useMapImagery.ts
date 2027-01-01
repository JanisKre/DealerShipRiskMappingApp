import { isoDate } from "@renderer/lib/format";
import { useEffect, useState } from "react";
import type { TFunction } from "i18next";
import type { AnalyzedDealership } from "@shared/types";
import { haversineKm, isDoubtfulImageCount } from "@shared/risk-math";
import {
  useImagerySelection,
  type MapViewPoint,
} from "@renderer/lib/useImagerySelection";
import { useImageryTimeline } from "@renderer/lib/useImageryTimeline";
import { useWaybackVersionImage } from "@renderer/lib/useWaybackVersionImage";
import { validateTileTemplate } from "@shared/tile-template";
import { escapeHtml } from "@renderer/lib/escapeHtml";
import { esriCreditHtml } from "./attributionHtml";
import {
  CUSTOM_IMAGERY_LABEL,
  IMAGERY_MIN_SELECTION_ZOOM,
  IMAGERY_TOLERANCE_DAYS,
  type ImageryCandidate,
  type ImagerySelection,
} from "@shared/imagery-sources";
import {
  type ImageryTimeline,
  isSameImage,
  WAYBACK_ATTRIBUTION,
  type WaybackImage,
  waybackCandidateForVersion,
  waybackTileTemplate,
} from "@shared/imagery-wayback";
import {
  countedImageAtView,
  imageTiles,
  isDrawableAt,
  isFallbackDifference,
  type ImageTiles,
} from "./countedImage";
import { useMapStore, type Basemap } from "@renderer/store/mapStore";
import {
  SITE_IN_VIEW_PX,
  TILE_URLS,
  metersPerPixel,
  tileAttributions,
} from "./basemapTiles";

export interface MapImagery {
  /** Tile template and attribution of the basemap to draw. */
  tileUrl: string;
  tileAttribution: string;
  tileMaxNativeZoom: number | undefined;
  /**
   * Credit of Esri's live mosaic while it belongs below the basemap: a state
   * orthophoto has holes where its service has no image, and none may show
   * the empty map. Null where the basemap stands alone.
   */
  underlayAttribution: string | null;
  /** The image the legend describes (counted, pinned or automatic). */
  shownImagery: ImagerySelection | null;
  /**
   * The selected site's vehicles were counted at a deeper zoom level of the
   * shown image, and its levels can hold different flights.
   */
  otherLevelShown: boolean;
  /** Wayback versions at the map centre; null where no choice makes sense. */
  timeline: ImageryTimeline | null;
  timelineLoading: boolean;
  /** The listed versions still belong to another place (being replaced). */
  timelineStale: boolean;
  /** What the pinned version shows at the map centre, once known. */
  pinnedImage: ImageryCandidate | null;
  /** False for other basemaps and where the own source is drawn. */
  timelineAvailable: boolean;
  /** The image the selected site's vehicles were counted on, if drawable. */
  countedCandidate: ImageryCandidate | null;
  /** The automatic choice for the current view, once resolved. */
  autoImagery: ImageryCandidate | null;
  /**
   * The image the map shows, when the selected site's vehicles were counted
   * on another one and could be counted on this one instead.
   */
  recountImage: RecountImage | null;
  /**
   * Whose vehicle dots lie on another image than the one drawn: all sites
   * while a version is pinned (but `except`, counted on that very image), or
   * `only` the selected site when the automatic image is not its counted one.
   * Null when the dots match the map.
   */
  offImageDetections: {
    all: boolean;
    except: string | null;
    only: string | null;
  } | null;
  /** The selected site's counted image, while its dots are off the map image. */
  selectedOffImage: ImageryCandidate | null;
  /**
   * The image the map shows, as a target for the threshold preview of the
   * selected site; null where it cannot be captured again (the own source,
   * or a counted state orthophoto other than the automatic choice). With
   * `uncertain` it only names the image.
   */
  previewImage: RecountImage | null;
}

/** Which image a threshold preview belongs to. */
export function thresholdPreviewKey(target: RecountImage): string {
  return `${target.siteId}|${target.wayback?.release ?? "auto"}|${target.candidate.id}`;
}

/** The shown image as a target for a new vehicle count. */
export interface RecountImage {
  siteId: string;
  /** The pinned archived version as seen; null for the automatic choice. */
  wayback: WaybackImage | null;
  /** What it shows at the map centre. */
  candidate: ImageryCandidate;
  /** The image the stored count was made on, for the comparison. */
  counted: ImageryCandidate | null;
  /** The area estimate used without a model cannot tell images apart. */
  modelMissing: boolean;
  /**
   * A new count could end on another image than this one, because a source
   * is skipped where it has none: no preview "on this image" then.
   */
  uncertain?: boolean;
}

/**
 * Which aerial image the map draws and describes: the automatic choice per
 * view (state orthophoto or Esri), a pinned Wayback version, the image the
 * selected site's vehicles were counted on, or the own source from the
 * settings where it has an image; see the comments below for precedence.
 */
export function useMapImagery({
  t,
  basemap,
  mapView,
  detectionsShown,
  selected,
}: {
  t: TFunction;
  basemap: Basemap;
  mapView: MapViewPoint | null;
  /** Whether the vehicle layer is on. */
  detectionsShown: boolean;
  selected: AnalyzedDealership | null;
}): MapImagery {
  const { selection: resolvedImagery, loading: imageryLoading } =
    useImagerySelection(mapView, basemap === "satellite");
  // A state orthophoto only covers its own state. Zoomed out past a single
  // state the national source (Esri) is used right away, without waiting for
  // the selection of the new view or keeping a stale state choice.
  // The same holds below the zoom a state service starts to draw at (it
  // answers with blank tiles there).
  const viewZoom = mapView?.zoom ?? 0;
  const imagery =
    resolvedImagery && !isDrawableAt(resolvedImagery.chosen, viewZoom)
      ? null
      : resolvedImagery;
  const pinnedWayback = useMapStore((s) => s.pinnedWayback);
  const pinnedArchiveImage = useMapStore((s) => s.pinnedArchive);
  const useCountedImage = useMapStore((s) => s.useCountedImage);

  // Custom tile source from the settings (only for the satellite basemap).
  const [custom, setCustom] = useState<{
    url: string;
    attribution: string;
  } | null>(null);
  useEffect(() => {
    window.api.getSettings().then((s) => {
      if (s.satelliteProvider === "wms" && s.wmsTileUrl) {
        const check = validateTileTemplate(s.wmsTileUrl);
        if (check.ok)
          setCustom({
            url: check.template,
            // The source's own line, never Esri's: its tiles are not Esri's.
            attribution: escapeHtml(
              s.customImagery?.attribution ??
                s.customImagery?.name ??
                CUSTOM_IMAGERY_LABEL,
            ),
          });
      }
    });
  }, []);
  // The own source is drawn where the selection for this view chose it; where
  // it has no image the main process chose automatically and that is drawn.
  // Before the first answer it is drawn right away, so the map does not open
  // on Esri and then swap.
  const customActive =
    custom != null &&
    (resolvedImagery == null || resolvedImagery.chosen.kind === "custom");
  // A state archive flight picked in the image series' stepper: drawn like
  // a pinned version, from the state's archive service.
  const pinnedArchive =
    basemap === "satellite" && !customActive ? pinnedArchiveImage : null;

  // Wayback history at the map centre — only where a location-level choice
  // makes sense (same zoom floor as the automatic selection) and the own
  // source is not what the map draws.
  const timelineEnabled =
    basemap === "satellite" &&
    !customActive &&
    mapView != null &&
    mapView.zoom >= IMAGERY_MIN_SELECTION_ZOOM;
  const {
    timeline: imageryTimeline,
    loading: imageryTimelineLoading,
    stale: imageryTimelineStale,
  } = useImageryTimeline(mapView, timelineEnabled);
  // The pinned version's own image at the centre, whether or not the list
  // (cut after a few versions) reaches back to it.
  const { image: pinnedOwnImage, loading: pinnedOwnLoading } =
    useWaybackVersionImage(
      pinnedWayback,
      mapView,
      basemap === "satellite" && !customActive && pinnedWayback != null,
    );

  // While a version is pinned, the legend describes that version's image at
  // the map centre instead of the automatic choice.
  // A timeline that still belongs to the previous view is not used: it would
  // show the capture date of another place.
  const listedCandidate =
    pinnedWayback &&
    imageryTimeline &&
    !imageryTimelineLoading &&
    !imageryTimelineStale
      ? waybackCandidateForVersion(imageryTimeline.candidates, pinnedWayback)
      : null;
  const pinnedCandidate: ImageryCandidate | null = !pinnedWayback
    ? null
    : (pinnedOwnImage ??
      listedCandidate ??
      (imageryTimelineLoading || pinnedOwnLoading
        ? null
        : // Nothing known about the image here (overview zoom, no imagery
          // in that version): the version is known, its image date is not.
          {
            id: `wayback:${pinnedWayback.release}`,
            kind: "esri-wayback",
            label: `Esri Wayback ${isoDate(pinnedWayback.publishedAt)}`,
            capturedAt: null,
            dateSource: "none",
            resolutionM: null,
            zoom: mapView?.zoom ?? 0,
            attribution: WAYBACK_ATTRIBUTION,
            wayback: pinnedWayback,
          }));
  const legendImagery: ImagerySelection | null = pinnedArchive
    ? {
        mode: imagery?.mode ?? "auto",
        chosen: pinnedArchive,
        reason: "pinned-archive",
        candidates: [pinnedArchive, ...(imagery?.candidates ?? [])],
        toleranceDays: imagery?.toleranceDays ?? IMAGERY_TOLERANCE_DAYS,
        resolvedAt: imagery?.resolvedAt ?? new Date().toISOString(),
      }
    : basemap === "satellite" && pinnedWayback && !customActive
      ? pinnedCandidate
        ? {
            mode: imagery?.mode ?? "auto",
            chosen: pinnedCandidate,
            reason: "pinned-version",
            candidates: [pinnedCandidate, ...(imagery?.candidates ?? [])],
            toleranceDays: imagery?.toleranceDays ?? IMAGERY_TOLERANCE_DAYS,
            resolvedAt: imagery?.resolvedAt ?? new Date().toISOString(),
          }
        : null
      : // The kept selection of the previous view still draws the basemap, but
        // it does not describe the map centre any more.
        imageryLoading
        ? null
        : imagery;

  // Only while the selected site is in view: its counted image says nothing
  // about a place the user has panned away to (the legend and the version
  // list describe the map centre).
  const siteInView =
    selected != null &&
    mapView != null &&
    haversineKm(mapView.lat, mapView.lon, selected.lat, selected.lon) * 1000 <=
      metersPerPixel(mapView.lat, mapView.zoom) * SITE_IN_VIEW_PX;

  // The image the selected site's vehicles were counted on, when it is a
  // source the map can draw (a state orthophoto only where one is allowed).
  const countedAvailable =
    basemap === "satellite" && !customActive && detectionsShown && siteInView
      ? (selected?.detection?.imagery ?? null)
      : null;
  // A zero that may come from a blank image has no dots to match and no image
  // to compare with; the map then shows the automatic choice.
  // Above zero the dots are drawn, also where the count may be too low.
  const noDots =
    selected?.detection?.vehicleCount === 0 &&
    isDoubtfulImageCount(selected.detection);
  const countedAtView = countedAvailable
    ? countedImageAtView({
        counted: countedAvailable,
        noDots,
        view: resolvedImagery,
        viewZoom,
      })
    : null;
  const countedCandidate = countedAtView?.image ?? null;
  // Shown instead of the automatic choice (unless the user pinned a version,
  // the own source is drawn or it is switched off in the version list), so the dots sit on the
  // cars they were counted from.
  const countedActive =
    countedCandidate != null &&
    useCountedImage &&
    !pinnedWayback &&
    !pinnedArchive;
  const countedSelection = countedActive
    ? (countedAtView?.selection ?? null)
    : null;
  const countedOn = countedActive ? countedCandidate : null;
  // An own source without an image here concerns the map now, whatever image
  // the vehicles were counted on.
  const ownSourceGap = imageryLoading ? undefined : imagery?.fallbackFrom;
  const shownImagery =
    countedOn && countedSelection && ownSourceGap
      ? { ...countedSelection, fallbackFrom: ownSourceGap }
      : countedOn
        ? countedSelection
        : legendImagery;

  // Offered while the map shows another image of the selected site than the
  // one its vehicles were counted on (an archived version, or a newer
  // automatic choice); with the counted image shown there is nothing to do.
  const countedImage = noDots
    ? undefined
    : selected?.detection?.imagery?.chosen;
  const shownCandidate = pinnedWayback
    ? pinnedCandidate
    : pinnedArchive
      ? pinnedArchive
      : imageryLoading
        ? null
        : (imagery?.chosen ?? null);
  // The zoom an archived version is seen at: a version can show another,
  // older image at a finer zoom.
  const pinnedSeen = pinnedWayback && {
    ...pinnedWayback,
    zoom: Math.min(23, Math.round(pinnedCandidate?.zoom ?? mapView?.zoom ?? 0)),
  };
  const otherThanCounted: RecountImage | null =
    basemap === "satellite" &&
    !customActive &&
    siteInView &&
    selected?.detection != null &&
    countedOn == null &&
    // An archive flight is a view of the series: the site's count basis
    // stays on the images the automatic choice can pick.
    pinnedArchive == null &&
    // Offered once the shown image is known (the pinned version's own image
    // can take a moment), so the button never counts on a guess.
    shownCandidate != null &&
    !(
      shownCandidate &&
      countedImage &&
      isSameImage(shownCandidate, countedImage)
    )
      ? {
          siteId: selected.id,
          wayback: pinnedSeen,
          candidate: shownCandidate,
          counted: countedImage ?? null,
          modelMissing: selected.detection.model === "stub-area-heuristic",
        }
      : null;

  // The automatic choice is made again for a new count, so the difference to
  // the counted image must be more than a source that had no image once.
  const uncertain =
    pinnedWayback == null &&
    pinnedArchive == null &&
    imagery != null &&
    !imageryLoading &&
    selected?.detection?.imagery != null &&
    isFallbackDifference(imagery, selected.detection.imagery);
  const recountImage = uncertain ? null : otherThanCounted;

  // The threshold preview counts the image the map draws: a pinned version,
  // the counted image or the automatic choice. An archived version is asked
  // for by version; the automatic choice is resolved again for the site. A
  // counted state orthophoto that is not the automatic choice cannot be
  // asked for, so it gets no preview.
  const autoCandidate = imageryLoading ? null : (imagery?.chosen ?? null);
  const drawnCandidate = pinnedWayback
    ? pinnedCandidate
    : (pinnedArchive ?? countedOn ?? autoCandidate);
  let previewImage: RecountImage | null = null;
  if (
    basemap === "satellite" &&
    !customActive &&
    siteInView &&
    selected?.detection != null &&
    drawnCandidate != null
  ) {
    const wayback: WaybackImage | null =
      pinnedSeen ??
      (drawnCandidate.kind === "esri-wayback" && drawnCandidate.wayback
        ? { ...drawnCandidate.wayback, zoom: drawnCandidate.zoom }
        : null);
    const capturable =
      wayback != null ||
      pinnedArchive != null ||
      countedOn == null ||
      countedOn.kind === "esri" ||
      (autoCandidate != null && isSameImage(countedOn, autoCandidate));
    if (capturable) {
      previewImage = {
        siteId: selected.id,
        wayback,
        candidate: drawnCandidate,
        counted: countedImage ?? null,
        modelMissing: selected.detection.model === "stub-area-heuristic",
        // The counted image itself is what a new count ends on again.
        ...(uncertain && countedOn == null ? { uncertain } : {}),
      };
    }
  }

  // Vehicle dots belong to the image they were counted on; over another
  // image they sit on empty stalls and roofs, so the map draws them faintly.
  let offImageDetections: MapImagery["offImageDetections"] = null;
  let selectedOffImage: ImageryCandidate | null = null;
  if (basemap === "satellite" && !customActive) {
    const pinnedShown = pinnedWayback ? pinnedCandidate : pinnedArchive;
    if (pinnedWayback || pinnedArchive) {
      const selectedMatches =
        selected != null &&
        siteInView &&
        pinnedShown != null &&
        countedImage != null &&
        isSameImage(pinnedShown, countedImage);
      offImageDetections = {
        all: true,
        except: selectedMatches ? selected.id : null,
        only: null,
      };
      if (selected && siteInView && !selectedMatches)
        selectedOffImage = countedImage ?? null;
    } else if (otherThanCounted) {
      offImageDetections = { all: false, except: null, only: selected!.id };
      selectedOffImage = countedImage ?? null;
    }
  }

  // Tile URL for the active basemap. Satellite follows the per-location
  // imagery choice (own source, state orthophoto or Esri).
  // With vehicles shown for a selected site, the map shows the image the
  // vehicles were counted on: dots drawn over a different capture (another
  // year, another provider's registration) land on roofs and empty stalls.
  let tileUrl = TILE_URLS[basemap];
  let tileAttribution = tileAttributions(t)[basemap];
  let tiles: ImageTiles | null = null;
  if (basemap === "satellite") {
    const drawn = pinnedArchive ?? countedOn ?? imagery?.chosen;
    if (custom && customActive) {
      tileUrl = custom.url;
      tileAttribution = custom.attribution;
    } else if (pinnedWayback && !pinnedArchive) {
      tileUrl = waybackTileTemplate(pinnedWayback.release);
      tileAttribution = esriCreditHtml(
        pinnedCandidate?.attribution ?? WAYBACK_ATTRIBUTION,
      );
    } else if (drawn) {
      tiles = imageTiles(drawn, viewZoom);
      if (tiles) {
        tileUrl = tiles.url;
        tileAttribution = tiles.state
          ? escapeHtml(drawn.attribution)
          : esriCreditHtml(drawn.attribution);
      } else if (drawn.kind === "esri") {
        tileAttribution = esriCreditHtml(drawn.attribution);
      }
    }
  }

  return {
    tileUrl,
    tileAttribution,
    // OpenTopoMap publishes native tiles only through z17. Leaflet may still
    // zoom farther, but must upscale z17 instead of requesting the provider's
    // conspicuous "max zoom / layer = 17" error tiles.
    tileMaxNativeZoom: basemap === "terrain" ? 17 : tiles?.maxNativeZoom,
    underlayAttribution: tiles?.state ? tileAttributions(t).satellite : null,
    shownImagery,
    otherLevelShown: countedActive && countedAtView?.otherLevel === true,
    timeline: timelineEnabled ? imageryTimeline : null,
    timelineLoading: timelineEnabled && imageryTimelineLoading,
    timelineStale: timelineEnabled && imageryTimelineStale,
    pinnedImage: pinnedCandidate,
    timelineAvailable: basemap === "satellite" && !customActive,
    countedCandidate,
    autoImagery: imageryLoading ? null : (imagery?.chosen ?? null),
    recountImage,
    offImageDetections,
    selectedOffImage,
    previewImage,
  };
}
