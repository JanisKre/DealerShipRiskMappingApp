import { useDismissedHint } from "@renderer/lib/dismissedHints";
import { cn } from "@renderer/lib/utils";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { MapContainer, TileLayer } from "./leaflet-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { notify } from "@renderer/lib/notify";
import { notifyReviewed } from "@renderer/lib/reviewUndo";
import L from "leaflet";
import "@geoman-io/leaflet-geoman-free";
import { ArrowRight } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { computeAccumulationClusters } from "@shared/risk-math";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { useModelAvailable } from "@renderer/lib/useModelAvailable";
import { useAppStore } from "@renderer/store/appStore";
import {
  buildReviewQueue,
  reviewReasons,
} from "@renderer/components/dashboard/reviewQueue";
import { usePausedReview } from "@renderer/components/dashboard/reviewRunStore";
import { useFilteredDealerships } from "@renderer/lib/useFilteredDealerships";
import type { MapViewPoint } from "@renderer/lib/useImagerySelection";
import { useMapStore } from "@renderer/store/mapStore";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { AccumulationClusterLayer } from "./AccumulationClusterLayer";
import { BoundaryLayer } from "./BoundaryLayer";
import { CadastreLayer, type ParcelsStatus } from "./CadastreLayer";
import { ClusteredMarkers } from "./ClusteredMarkers";
import { DetectionOverlay, type DetectionPreview } from "./DetectionOverlay";
import { HailstormScenarioLayer } from "./HailstormScenarioLayer";
import { HailEventReplayLayer } from "./HailEventReplayLayer";
import { HailEventCard } from "./HailEventCard";
import { HailZoneLayer } from "./HailZoneLayer";
import { UsedAreaLayer, useUsedArea } from "./UsedAreaLayer";
import { BuildingLayer } from "./BuildingLayer";
import { useBuildingOverlay } from "./useBuildingOverlay";
import { LayerPanel } from "./LayerPanel";
import { DeleteSelectedDialog } from "./DeleteSelectedDialog";
import { MapLegend } from "./MapLegend";
import { legendPresence, type ViewBounds } from "@renderer/lib/legendPresence";
import { NearbyInsuredLayer } from "./NearbyInsuredLayer";
import { DEFAULT_VIEW, ViewPersistence } from "./ViewPersistence";
import type { PanObstacles } from "./popupPan";
import {
  boundaryReviewQueue,
  geometryBounds,
  siteInView,
  withSelected,
} from "./mapSelection";
import {
  isTextEntry,
  isUndoShortcut,
  undoShortcutTarget,
} from "@renderer/lib/boundaryUndo";
import {
  BASEMAP_MAX_ZOOM,
  TILE_TEMPLATE_OPTIONS,
  TILE_URLS,
} from "./basemapTiles";
import {
  FitBounds,
  GeomanLanguage,
  MapResizer,
  MapViewReporter,
  ZoomControl,
  type FitRequest,
} from "./mapControls";
import { MarkerContextMenu, type ContextMenuState } from "./MarkerContextMenu";
import {
  AnalysisErrorNotice,
  AnalysisProgressNotice,
  BoundaryEditNotices,
  BoundaryReviewHint,
  DetectionModelHint,
  DetectionReviewNotice,
  NoClustersHint,
  PausedReviewNotice,
  ResumeAnalysisNotice,
} from "./MapNotices";
import { useDetectionEditing } from "./useDetectionEditing";
import { BoundaryEditingNotice } from "./BoundaryEditTools";
import { ParcelPickerLayer } from "./ParcelPickerLayer";
import { useParcelPickerStore } from "./parcelPickerStore";
import { useMapExport } from "./useMapExport";
import { thresholdPreviewKey, useMapImagery } from "./useMapImagery";
import { useSeriesImageVehicles } from "./useSeriesImageVehicles";
import { keptAtIndex, sweepIndex } from "@shared/vehicle-timeline";

// Geoman works on opted-in layers only (`pmIgnore: false`): the map and the
// boundary polygons. Otherwise its global edit mode made every vector layer
// editable — thousands of hail-zone polygons froze the app, and location pins
// became draggable — and snapping scanned all of them on every move.
L.PM?.setOptIn(true);

/**
 * Narrower than this, the left card column (22 rem: hail cards, legend) and
 * the layer panel (18 rem, right) do not fit side by side: every card then
 * stacks in one column instead of covering another's buttons.
 */
const NARROW_MAP_PX = 680;

/** Below the zoom control, when no notice is shown. */
const CARDS_MIN_TOP_PX = 88;

/** Below this zoom an opened series image is framed on its lot. */
const SERIES_IMAGE_MIN_ZOOM = 17;

export function MapPage(): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Portfolio state
  const dealerships = useAppStore((s) => s.dealerships);
  const parameters = useAppStore((s) => s.parameters);
  const scenario = useAppStore((s) => s.scenario);
  const selectedId = useAppStore((s) => s.selectedId);
  const select = useAppStore((s) => s.select);
  const lastAddedIds = useAppStore((s) => s.lastAddedIds);
  const analyzingIds = useAppStore((s) => s.analyzingIds);
  const analyzing = useAppStore((s) => s.analyzing);
  const [resumeDismissed, setResumeDismissed] = useState(false);
  // Width of the map area: below NARROW_MAP_PX the hail card and the open
  // layer panel do not fit side by side.
  const [mapArea, setMapArea] = useState<HTMLDivElement | null>(null);
  const [narrowMap, setNarrowMap] = useState(false);
  useEffect(() => {
    if (!mapArea) return undefined;
    const observer = new ResizeObserver(([entry]) =>
      setNarrowMap(entry.contentRect.width < NARROW_MAP_PX),
    );
    observer.observe(mapArea);
    return () => observer.disconnect();
  }, [mapArea]);
  const [layersOpen, setLayersOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  // Where the card bar may start (below the notices) and end (above the
  // map's attribution, which is a licence condition and must stay legible).
  const [cardsTop, setCardsTop] = useState(CARDS_MIN_TOP_PX);
  const [cardsBottom, setCardsBottom] = useState(24);
  const [parcelsStatus, setParcelsStatus] = useState<ParcelsStatus>("shown");
  // What covers the map when a lot is framed: the notice stack at the top
  // and, when open, the layer panel at the right.
  const noticesRef = useRef<HTMLDivElement>(null);
  const layerPanelRef = useRef<HTMLDivElement>(null);
  const cardColumnRef = useRef<HTMLDivElement>(null);
  // What a marker popup must not open under: the notices at the top and the
  // cards at the bottom, each by its own rectangle (screen coordinates).
  const popupObstacles = useCallback((): PanObstacles => {
    const rects = (el: HTMLElement | null): DOMRect[] =>
      Array.from(el?.children ?? [])
        .map((child) => child.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
    return {
      top: rects(noticesRef.current),
      bottom: [
        ...rects(cardColumnRef.current),
        ...rects(layerPanelRef.current),
      ],
    };
  }, []);
  const mapOverlays = useCallback((): { top: number; right: number } => {
    const area = mapArea?.getBoundingClientRect();
    const notices = noticesRef.current?.getBoundingClientRect();
    const panel = layerPanelRef.current?.getBoundingClientRect();
    return {
      top: area && notices ? notices.bottom - area.top : 0,
      right: area && panel && layersOpen ? area.right - panel.left : 0,
    };
  }, [mapArea, layersOpen]);
  useEffect(() => {
    const notices = noticesRef.current;
    const attribution = mapArea?.querySelector<HTMLElement>(
      ".leaflet-control-attribution",
    );
    if (!mapArea || !notices) return undefined;
    const measure = (): void => {
      const area = mapArea.getBoundingClientRect();
      const stack = notices.getBoundingClientRect();
      const used = notices.childElementCount > 0 ? stack.bottom - area.top : 0;
      setCardsTop(Math.max(CARDS_MIN_TOP_PX, Math.round(used + 8)));
      setCardsBottom(
        Math.max(24, Math.round((attribution?.offsetHeight ?? 16) + 8)),
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(notices);
    observer.observe(mapArea);
    if (attribution) observer.observe(attribution);
    return () => observer.disconnect();
  }, [mapArea]);
  const detectionUpdateIds = useAppStore((s) => s.detectionUpdateIds);
  const boundaryEditIds = useAppStore((s) => s.boundaryEditIds);
  const boundaryHistory = useAppStore((s) => s.boundaryHistory);
  const confirmBoundary = useAppStore((s) => s.confirmBoundary);
  const undoBoundaryEdit = useAppStore((s) => s.undoBoundaryEdit);
  const removeDealership = useAppStore((s) => s.removeDealership);
  const reanalyzeDealership = useAppStore((s) => s.reanalyzeDealership);

  // Map UI state (persisted) — only what MapPage itself still renders
  const layers = useMapStore((s) => s.layers);
  const basemap = useMapStore((s) => s.basemap);
  const editing = useMapStore((s) => s.editing);
  const setEditing = useMapStore((s) => s.setEditing);
  // Parcels and address are picked by tapping; only the points tool drags.
  const boundaryTool = useParcelPickerStore((s) => s.tool);
  const setLayers = useMapStore((s) => s.setLayers);
  const detectionEditing = useMapStore((s) => s.detectionEditing);
  // A storm being drawn takes the map clicks; overlays then let them through.
  const hailMapMode = useHailReplayStore((s) => s.mapMode);
  const openDetailDialog = useMapStore((s) => s.openDetailDialog);

  const { capturing, exportMap } = useMapExport(t);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AnalyzedDealership | null>(
    null,
  );
  const sessionId = useAppStore((s) => s.sessionId);
  const [boundaryWarningDismissed, setBoundaryWarningDismissed] =
    useDismissedHint(sessionId, "boundaryReview");
  const [modelWarningDismissed, setModelWarningDismissed] = useDismissedHint(
    sessionId,
    "detectionModel",
  );
  const [hintIndex, setHintIndex] = useState(0);
  const [errorsDismissed, setErrorsDismissed] = useState(false);
  const [clustersInfoDismissed, setClustersInfoDismissed] = useState(false);

  const [fitRequest, setFitRequest] = useState<FitRequest | null>(null);
  const [mapView, setMapView] = useState<MapViewPoint | null>(null);
  const [viewBounds, setViewBounds] = useState<ViewBounds | null>(null);

  const withCoords = useMemo(
    () => dealerships.filter((d) => d.lat != null && d.lon != null),
    [dealerships],
  );

  // Active portfolio filters (sub-portfolio/partner/group/cluster).
  const portfolioFiltered = useFilteredDealerships(withCoords);

  // The selected site stays on the map even when a filter hides it.
  const visibleDealerships = useMemo(
    () => withSelected(portfolioFiltered, withCoords, selectedId),
    [portfolioFiltered, withCoords, selectedId],
  );

  // What the locations in view show, so the legend can grey out the rest.
  const presence = useMemo(
    () =>
      legendPresence(visibleDealerships, {
        bounds: viewBounds,
        zoom: mapView?.zoom ?? 0,
        selectedId,
        layers,
      }),
    [visibleDealerships, viewBounds, mapView?.zoom, selectedId, layers],
  );

  // Surface every low-confidence/estimated boundary, not only synthetic buffers.
  // This makes regional source gaps and weak OSM matches visible to the underwriter.
  // Only the sites the filters show: the review must not ask about hidden ones.
  const boundaryReviewIds = useMemo(
    () => boundaryReviewQueue(portfolioFiltered),
    [portfolioFiltered],
  );
  const boundaryReviewCount = boundaryReviewIds.length;
  // The Dashboard's review queue: the one number both pages show.
  const reviewQueue = useMemo(
    () => buildReviewQueue(dealerships, parameters),
    [dealerships, parameters],
  );
  const reviewQueueBoundaries = useMemo(() => {
    const byId = new Map(dealerships.map((d) => [d.id, d]));
    return reviewQueue.filter((id) => {
      const d = byId.get(id);
      return d
        ? reviewReasons(d, dealerships, parameters).includes("boundary")
        : false;
    }).length;
  }, [reviewQueue, dealerships, parameters]);
  // Fallback circles among them: the least reliable kind, named on their own.
  const fallbackReviewCount = useMemo(
    () =>
      portfolioFiltered.filter(
        (d) => d.boundary?.reviewRequired && d.boundary.source === "synthetic",
      ).length,
    [portfolioFiltered],
  );
  const fallbackFilterActive = useAppStore(
    (s) => s.filters.boundarySource === "fallback",
  );
  const setFilters = useAppStore((s) => s.setFilters);

  // Ctrl+Z / ⌘Z steps a boundary edit back, like the Undo button.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!isUndoShortcut(e) || isTextEntry(e.target)) return;
      const id = undoShortcutTarget(
        selectedId,
        boundaryEditIds,
        boundaryHistory,
      );
      if (!id || detectionUpdateIds.includes(id)) return;
      e.preventDefault();
      void undoBoundaryEdit(id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    selectedId,
    boundaryEditIds,
    boundaryHistory,
    detectionUpdateIds,
    undoBoundaryEdit,
  ]);
  // The location the review banner talks about: the selected one, when it
  // needs a check.
  const reviewTarget =
    selectedId && boundaryReviewIds.includes(selectedId)
      ? (withCoords.find((d) => d.id === selectedId) ?? null)
      : null;
  // Turning the cluster layer on again shows its "no clusters" note again.
  useEffect(() => {
    if (!layers.accumulationClusters) setClustersInfoDismissed(false);
  }, [layers.accumulationClusters]);
  // A new batch brings new errors to read.
  useEffect(() => {
    if (analyzing) setErrorsDismissed(false);
  }, [analyzing]);

  // Locations whose vehicle count is only estimated because no ONNX model
  // is available (StubVehicleDetector) — otherwise placeholder values would be mistaken for real detections.
  const stubDetectionIds = useMemo(
    () =>
      withCoords
        .filter((d) => d.detection?.model === "stub-area-heuristic")
        .map((d) => d.id),
    [withCoords],
  );
  const modelAvailable = useModelAvailable();
  const pendingAnalysis = useAppStore((s) => s.pendingAnalysis);
  const reanalyzeDealerships = useAppStore((s) => s.reanalyzeDealerships);

  // Same calculation as in AccumulationClusterLayer — just to detect
  // whether the layer is active but empty (e.g. only 1 location in the portfolio),
  // so that it doesn't look like a rendering bug.
  const accumulationClusters = useMemo(
    () =>
      computeAccumulationClusters(
        visibleDealerships,
        parameters.accumulationRadiusKm,
        parameters,
      ).filter((c) => c.count > 1),
    [visibleDealerships, parameters],
  );
  const accumulationClusterCount = accumulationClusters.length;
  // Clusters exist but none reaches into the view (zoomed in elsewhere):
  // say so, or the empty layer reads as broken.
  const clustersInView = useMemo(() => {
    if (!viewBounds) return accumulationClusterCount;
    const radiusKm = parameters.accumulationRadiusKm;
    return accumulationClusters.filter((c) => {
      const dLat = radiusKm / 111;
      const dLon =
        radiusKm /
        (111 * Math.max(0.1, Math.cos((c.centerLat * Math.PI) / 180)));
      return (
        c.centerLat + dLat >= viewBounds.south &&
        c.centerLat - dLat <= viewBounds.north &&
        c.centerLon + dLon >= viewBounds.west &&
        c.centerLon - dLon <= viewBounds.east
      );
    }).length;
  }, [
    accumulationClusters,
    accumulationClusterCount,
    viewBounds,
    parameters.accumulationRadiusKm,
  ]);

  // Without locations the map opens on Germany (an empty portfolio still
  // shows the map, not a second empty card).
  const center: [number, number] =
    withCoords.length > 0
      ? [withCoords[0].lat, withCoords[0].lon]
      : DEFAULT_VIEW.center;
  const initialZoom = withCoords.length > 0 ? 10 : DEFAULT_VIEW.zoom;

  // Selected subject for the neighborhood/accumulation view.
  const selectedDealership = useMemo(
    () => withCoords.find((d) => d.id === selectedId) ?? null,
    [withCoords, selectedId],
  );

  const buildings = useBuildingOverlay(selectedDealership, layers.buildings, t);
  const usedAreaThreshold = useMapStore((s) => s.stockViewThreshold);
  const usedArea = useUsedArea(
    selectedDealership ?? null,
    layers.usedArea,
    usedAreaThreshold,
  );

  const imagery = useMapImagery({
    t,
    basemap,
    mapView,
    detectionsShown: layers.detections,
    selected: selectedDealership,
  });
  const detectionReview = useDetectionEditing(withCoords, selectedId);
  // A version picked for one site would show an unrelated, often much older
  // image at the next: selecting another site returns to the automatic image.
  const releasePinForSite = useMapStore((s) => s.releasePinForSite);
  useEffect(() => {
    if (selectedId) releasePinForSite(selectedId);
  }, [selectedId, releasePinForSite]);
  // The threshold preview of the selected site, while it belongs to the
  // image the map shows and to the site's current boundary.
  const thresholdPreview = useMapStore((s) => s.thresholdPreview);
  const stockViewThreshold = useMapStore((s) => s.stockViewThreshold);
  const previewTarget = imagery.previewImage;
  const detectionPreview = useMemo((): DetectionPreview | null => {
    if (
      !thresholdPreview ||
      !previewTarget ||
      !selectedDealership ||
      thresholdPreview.siteId !== selectedDealership.id ||
      thresholdPreview.imageKey !== thresholdPreviewKey(previewTarget) ||
      thresholdPreview.boundary !== selectedDealership.boundary
    ) {
      return null;
    }
    const { sweep } = thresholdPreview;
    const index = sweepIndex(
      sweep.thresholds,
      stockViewThreshold ?? sweep.threshold,
    );
    return {
      siteId: thresholdPreview.siteId,
      boxes: sweep.boxes,
      visible: sweep.boxes.map((box) => keptAtIndex(box.kept, index)),
    };
  }, [thresholdPreview, previewTarget, selectedDealership, stockViewThreshold]);
  // An image of the site's series picked in the detail dialog or the
  // stepper: its stored vehicles replace the site's own dots. Those were
  // counted on another (newer) image, so they are not drawn over this one,
  // not even faintly, until the image's own vehicles are there.
  const seriesImage = useSeriesImageVehicles(selectedDealership, previewTarget);
  const offImage = imagery.offImageDetections;
  const hiddenDetectionsId =
    seriesImage.active &&
    detectionPreview == null &&
    selectedDealership != null &&
    offImage != null &&
    (offImage.all
      ? selectedDealership.id !== offImage.except
      : selectedDealership.id === offImage.only)
      ? selectedDealership.id
      : null;
  const isOffImage = useCallback(
    (id: string): boolean =>
      offImage != null &&
      (offImage.all ? id !== offImage.except : id === offImage.only),
    [offImage],
  );

  /**
   * Edits the boundaries; from the review notice the map first fits the
   * site's boundary, so its vertex handles do not pile up at a far zoom.
   */
  function startBoundaryEditing(target?: AnalyzedDealership | null): void {
    if (detectionEditing) detectionReview.cancel();
    setLayers({ boundaries: true });
    setEditing(true);
    const bounds = target?.boundary
      ? geometryBounds(target.boundary.polygon)
      : null;
    if (bounds) setFitRequest({ bounds });
  }

  // However editing starts (detail dialog, layer panel, review notice), the
  // map frames the selected lot, so its handles are not a heap of dots.
  const selectedBoundary = selectedDealership?.boundary?.polygon;
  const frameSelectedLot = useEffectEvent(() => {
    if (!editing || !selectedBoundary) return;
    const bounds = geometryBounds(selectedBoundary);
    if (bounds) setFitRequest({ bounds });
  });
  // Only when editing starts or another site is selected meanwhile, not
  // while its outline is being dragged.
  useEffect(() => {
    frameSelectedLot();
  }, [editing, selectedId]);

  // The boundary check frames the outline it asks about. An effect of the
  // page, so it runs after the selection has moved the map to the site.
  const reviewFrameRef = useRef(false);
  const frameForReview = useEffectEvent(() => {
    if (!reviewFrameRef.current) return;
    reviewFrameRef.current = false;
    const bounds = selectedBoundary && geometryBounds(selectedBoundary);
    if (bounds) setFitRequest({ bounds });
  });
  useEffect(() => {
    frameForReview();
  }, [selectedId]);

  // An image of the series opened for the selected site (detail dialog,
  // version list): the map frames the lot, where its vehicles can be
  // checked. Not again while stepping through the images, and not when the
  // user is already close.
  const frameSeriesImage = useEffectEvent(() => {
    if (!seriesImage.active || !selectedBoundary) return;
    if ((mapView?.zoom ?? 0) >= SERIES_IMAGE_MIN_ZOOM) return;
    const bounds = geometryBounds(selectedBoundary);
    if (bounds) setFitRequest({ bounds });
  });
  useEffect(() => {
    frameSeriesImage();
  }, [seriesImage.active, selectedId]);

  // Parcels and Address act on the selected location. With none selected
  // (a fresh start, editing started from the layer panel) they take the one
  // in view: the cadastre overlay may show parcels all the same, and every
  // tap on them would do nothing.
  const toolNeedsSite =
    editing && boundaryTool !== "points" && selectedId == null;
  useEffect(() => {
    if (!toolNeedsSite) return;
    const inView = siteInView(visibleDealerships, viewBounds);
    if (inView) select(inView);
  }, [toolNeedsSite, visibleDealerships, viewBounds, select]);

  // Keys of the review notice: ↵ confirms and moves on, E corrects, N skips.
  const reviewKeysActive =
    !analyzing &&
    !editing &&
    !detectionEditing &&
    !boundaryWarningDismissed &&
    reviewTarget != null;
  useEffect(() => {
    if (!reviewKeysActive || !reviewTarget) return;
    const target = reviewTarget;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.altKey || e.ctrlKey || e.metaKey || isTextEntry(e.target)) return;
      // A dialog or menu on top owns the keyboard.
      if (document.querySelector("[role=dialog],[role=menu]")) return;
      // Enter on a focused button, link or pin already activates it; the
      // letters mean nothing there and keep working.
      if (
        e.key === "Enter" &&
        e.target instanceof Element &&
        e.target.closest("button,a,[role=button]")
      )
        return;
      if (e.key === "Enter") void confirmAndContinue(target.id);
      else if (e.key === "e" || e.key === "E") startBoundaryEditing(target);
      else if (e.key === "n" || e.key === "N") reviewNextBoundary();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  /** Confirms a boundary from the popup and says so. */
  async function confirmWithFeedback(id: string): Promise<void> {
    const before = withCoords.find((d) => d.id === id);
    if (!before) return;
    await confirmBoundary(id);
    notifyReviewed(
      t,
      t("map.page.boundaryConfirmed", { name: before.name }),
      before,
      // Back to the outline that is open again.
      () => selectForReview(id),
    );
  }

  /**
   * Selects a site for the boundary check; the map then frames its outline,
   * since the usual zoom of a selection shows it as a speck.
   */
  function selectForReview(id: string): void {
    if (id !== selectedId) {
      reviewFrameRef.current = true;
      select(id);
      return;
    }
    const outline = withCoords.find((d) => d.id === id)?.boundary?.polygon;
    const bounds = outline && geometryBounds(outline);
    if (bounds) setFitRequest({ bounds });
  }

  /**
   * Re-analyses one location from the context menu: one toast follows the
   * run, since the pin alone only fades while it works.
   */
  async function reanalyzeWithFeedback(id: string): Promise<void> {
    const name = dealerships.find((d) => d.id === id)?.name ?? "";
    const toastId = notify.progress(t("map.page.reanalyzing", { name }));
    await reanalyzeDealership(id);
    const error = useAppStore.getState().analysisErrors[id];
    if (error)
      notify.error(t("map.page.reanalyzeFailed", { name }), {
        id: toastId,
        cause: error,
      });
    else notify.success(t("map.page.reanalyzed", { name }), { id: toastId });
  }

  /** Starts the Dashboard's review run, the same one its "Review" button opens. */
  function startReviewRun(): void {
    if (reviewQueue.length === 0) return;
    usePausedReview.getState().pause(reviewQueue, reviewQueue[0]);
    navigate("/dashboard");
  }

  /** Selects (and flies to) the next location whose boundary needs a check. */
  function reviewNextBoundary(): void {
    if (boundaryReviewIds.length === 0) return;
    const current = selectedId ? boundaryReviewIds.indexOf(selectedId) : -1;
    selectForReview(
      boundaryReviewIds[(current + 1) % boundaryReviewIds.length],
    );
  }

  async function confirmAndContinue(id: string): Promise<void> {
    await confirmWithFeedback(id);
    const remaining = boundaryReviewIds.filter((other) => other !== id);
    if (remaining.length > 0) selectForReview(remaining[0]);
  }

  // Passive hints share one slot with "1 von N" paging instead of stacking
  // over half the map; dismissing one is remembered per portfolio (UW-14).
  const passiveHints = [
    // First: without the model every count and EAL is only a placeholder,
    // which matters more than any single boundary.
    !analyzing &&
      !editing &&
      !modelWarningDismissed &&
      stubDetectionIds.length > 0 && (
        <DetectionModelHint
          count={stubDetectionIds.length}
          total={withCoords.length}
          modelAvailable={modelAvailable === true}
          onReanalyze={() => void reanalyzeDealerships(stubDetectionIds)}
          onDismiss={() => setModelWarningDismissed(true)}
        />
      ),
    !analyzing &&
      !editing &&
      !boundaryWarningDismissed &&
      boundaryReviewCount > 0 && (
        <BoundaryReviewHint
          count={boundaryReviewCount}
          openCount={reviewQueue.length}
          openBoundaryCount={reviewQueueBoundaries}
          fallbackCount={fallbackReviewCount}
          target={reviewTarget}
          position={
            reviewTarget ? boundaryReviewIds.indexOf(reviewTarget.id) + 1 : 0
          }
          fallbackFilterActive={fallbackFilterActive}
          onConfirm={(id) => void confirmAndContinue(id)}
          onCorrect={startBoundaryEditing}
          onNext={reviewNextBoundary}
          onStartReview={startReviewRun}
          onShowFallback={() => setFilters({ boundarySource: "fallback" })}
          onDismiss={() => setBoundaryWarningDismissed(true)}
        />
      ),
    layers.accumulationClusters &&
      !editing &&
      !clustersInfoDismissed &&
      visibleDealerships.length > 0 &&
      (accumulationClusterCount === 0 || clustersInView === 0) && (
        <NoClustersHint
          radiusKm={parameters.accumulationRadiusKm}
          outOfView={accumulationClusterCount}
          onDismiss={() => setClustersInfoDismissed(true)}
        />
      ),
  ].filter((hint): hint is React.JSX.Element => Boolean(hint));
  const hintPosition =
    passiveHints.length > 0 ? hintIndex % passiveHints.length : 0;

  const errorNotice = (
    <AnalysisErrorNotice
      dismissed={errorsDismissed}
      onDismiss={() => setErrorsDismissed(true)}
    />
  );
  const resumeNotice = (
    <ResumeAnalysisNotice
      dismissed={resumeDismissed}
      onDismiss={() => setResumeDismissed(true)}
    />
  );

  // No location on the map yet: the map stays (on Germany) and the Locations
  // panel holds the one empty state with its actions. Only while imported
  // rows are still being located does the map say so. Only while the batch
  // runs; a stopped one has the resume notice.
  const pendingCount = analyzing ? pendingAnalysis.length : 0;
  const emptyHint =
    withCoords.length === 0 && pendingCount > 0 ? (
      <Alert floating variant="info" busy className="max-w-[28rem]">
        <AlertTitle>
          {t("map.page.locatingTitle", { count: pendingCount })}
        </AlertTitle>
        <AlertDescription>{t("map.page.locatingDescription")}</AlertDescription>
      </Alert>
    ) : null;

  return (
    <div ref={setMapArea} className="relative h-full w-full">
      <MapContainer
        center={center}
        zoom={initialZoom}
        // Explicit limits: Leaflet otherwise derives them from the layers
        // present and jumps the zoom when the basemap is swapped while only
        // an overlay with a narrower range (parcels, from z17) is left.
        minZoom={0}
        maxZoom={BASEMAP_MAX_ZOOM}
        zoomControl={false}
        pmIgnore={false}
        className="h-full w-full"
      >
        {imagery.underlayAttribution != null && (
          // Below a state orthophoto, which has holes and loads slowly.
          <TileLayer
            key="underlay"
            attribution={imagery.underlayAttribution}
            url={TILE_URLS.satellite}
            maxZoom={BASEMAP_MAX_ZOOM}
            zIndex={0}
            ancestorFallback
          />
        )}
        <TileLayer
          // Only the basemap kind remounts the layer; a new imagery source
          // or attribution is handed over inside it without blanking the map.
          key={basemap}
          attribution={imagery.tileAttribution}
          url={imagery.tileUrl}
          maxZoom={BASEMAP_MAX_ZOOM}
          maxNativeZoom={imagery.tileMaxNativeZoom}
          ancestorFallback
          opacity={1}
          {...TILE_TEMPLATE_OPTIONS}
        />
        <MapResizer />
        <GeomanLanguage />
        <FitBounds request={fitRequest} overlays={mapOverlays} />
        <MapViewReporter onChange={setMapView} onBounds={setViewBounds} />
        <ZoomControl />

        {layers.parcels && (
          <CadastreLayer
            bounds={viewBounds}
            zoom={mapView?.zoom ?? 0}
            overImagery={basemap === "satellite"}
            onStatus={setParcelsStatus}
          />
        )}
        {layers.hailZones && <HailZoneLayer />}
        {layers.usedArea && <UsedAreaLayer area={usedArea.area} />}
        {layers.buildings && (
          <BuildingLayer
            overlay={buildings.overlay}
            interactive={!editing && !detectionEditing && hailMapMode == null}
          />
        )}
        {layers.accumulationClusters && (
          <AccumulationClusterLayer dealerships={visibleDealerships} />
        )}
        {layers.nearbyInsured && (
          <NearbyInsuredLayer
            subject={selectedDealership}
            dealerships={withCoords}
            radiusKm={parameters.accumulationRadiusKm}
          />
        )}
        {layers.boundaries && (
          <BoundaryLayer
            dealerships={visibleDealerships}
            editable={editing && boundaryTool === "points"}
          />
        )}
        {layers.boundaries && (
          <ParcelPickerLayer
            site={selectedDealership ?? null}
            active={editing && boundaryTool !== "points"}
            tappable={boundaryTool === "parcels"}
            overImagery={basemap === "satellite"}
          />
        )}
        {layers.detections && (
          <DetectionOverlay
            dealerships={visibleDealerships}
            selectedId={selectedId}
            editable={detectionEditing && detectionReview.editId === selectedId}
            draft={
              detectionReview.editId === selectedId
                ? detectionReview.draft
                : null
            }
            onDraftChange={detectionReview.setDraft}
            isOffImage={isOffImage}
            preview={detectionPreview}
            hiddenId={hiddenDetectionsId}
          />
        )}

        <HailEventReplayLayer />

        <HailstormScenarioLayer scenario={scenario} />

        {/* Risk-colored markers with clustering (replaces the old <Marker>) */}
        <ClusteredMarkers
          panObstacles={popupObstacles}
          dealerships={visibleDealerships}
          selectedId={selectedId}
          analyzingIds={analyzingIds}
          onSelect={select}
          onOpenDetails={(id) => {
            select(id);
            openDetailDialog(id);
          }}
          onConfirmBoundary={(id) => void confirmWithFeedback(id)}
          onContextMenu={(d, point) =>
            setContextMenu({ dealership: d, x: point.x, y: point.y })
          }
        />

        {/* View persistence, keyboard navigation */}
        <ViewPersistence
          dealerships={withCoords}
          keyboardOrder={portfolioFiltered}
          selectedId={selectedId}
          lastAddedIds={lastAddedIds}
          onSelect={select}
        />
      </MapContainer>

      {/* Everything floating over the map. Wide: the notices at the top
          centre; below them the card bar — hail cards and legend on the
          left, the layer panel on the right — opening upwards and ending
          above the attribution. Narrow (assistant open): one column, so no
          card covers another's buttons; the scroll area itself ends above
          the attribution, so no card ever covers it, scrolled or not. Same
          tree in both, so a resize keeps every card's state. */}
      <div
        className={cn(
          "pointer-events-none absolute z-[1000]",
          narrowMap
            ? "inset-x-0 top-0 flex flex-col gap-2 overflow-y-auto pl-14 pr-3 pt-3"
            : "inset-0",
        )}
        style={narrowMap ? { bottom: cardsBottom } : undefined}
      >
        <div
          ref={noticesRef}
          className={cn(
            "flex flex-col gap-2 [&>*]:pointer-events-auto [&>*]:shrink-0",
            // Narrow: the notices stick to the top of the scrolling column,
            // so scrolling down to the layer panel's buttons no longer
            // pushes an open review notice half under the header.
            narrowMap
              ? "sticky top-0 z-10 shrink-0"
              : "absolute inset-x-0 top-3 max-h-[55%] items-center overflow-y-auto px-14 pb-2",
          )}
        >
          {detectionEditing &&
            detectionReview.draft &&
            detectionReview.reviewed && (
              <DetectionReviewNotice
                dealership={detectionReview.reviewed}
                draft={detectionReview.draft}
                onSave={() => void detectionReview.save()}
                onDiscard={detectionReview.cancel}
              />
            )}
          {/* The tools first: the save prompt that the first edit brings
              would otherwise push them down under the pointer. */}
          <BoundaryEditingNotice
            site={selectedDealership ?? null}
            onFrame={(geometry) => {
              const bounds = geometryBounds(geometry);
              if (bounds) setFitRequest({ bounds });
            }}
          />
          <BoundaryEditNotices />
          <AnalysisProgressNotice />

          {errorNotice}
          {resumeNotice}

          <PausedReviewNotice />

          {emptyHint}

          {passiveHints[hintPosition]}
          {passiveHints.length > 1 && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="self-center shadow-sm"
              onClick={() => setHintIndex((i) => i + 1)}
            >
              {t("map.page.nextHint", {
                current: hintPosition + 1,
                total: passiveHints.length,
              })}
              <ArrowRight />
            </Button>
          )}
        </div>

        <div
          className={cn(
            "flex gap-2",
            narrowMap
              ? // Back to the map's left edge: the column's left padding
                // only keeps the notices clear of the zoom control.
                "-ml-11 mt-auto shrink-0 flex-wrap items-end justify-between"
              : "absolute inset-x-3 items-end justify-between",
          )}
          style={narrowMap ? undefined : { top: cardsTop, bottom: cardsBottom }}
        >
          {/* Narrow: the legend stays left and the layer panel right, folded
              as small as their headers and open no wider than on a wide
              map; when both no longer fit in one row, the layer panel
              moves to its own row, still on the right. */}
          <div
            ref={cardColumnRef}
            className={cn(
              "flex flex-col gap-2",
              narrowMap
                ? "min-w-0 max-w-full items-start has-[>[data-state=open]]:w-[22rem]"
                : "max-h-full min-h-0 w-[22rem] min-w-0 shrink items-start justify-end",
            )}
          >
            {/* The played storm and the drawn corridor, above the key. */}
            <HailEventCard />
            <MapLegend
              present={presence}
              showClusterNote={layers.accumulationClusters}
              buildings={layers.buildings ? buildings : undefined}
              roofMask={selectedDealership?.detection?.roofMask}
              imagery={imagery.shownImagery}
              otherLevelShown={imagery.otherLevelShown}
              showImagery={basemap === "satellite"}
              narrow={narrowMap}
              foldWhen={layersOpen}
              onOpenChange={setLegendOpen}
            />
          </div>
          <div
            ref={layerPanelRef}
            className={cn(
              "flex flex-col",
              narrowMap
                ? "ml-auto min-w-0 max-w-full items-end has-[>[data-state=open]]:w-72"
                : "max-h-full min-h-0 w-72 min-w-0 shrink items-end justify-end",
            )}
          >
            <LayerPanel
              capturing={capturing}
              onExport={exportMap}
              selectedId={selectedId}
              detectionEditing={detectionEditing}
              onStartDetectionEditing={detectionReview.start}
              onCancelDetectionEdits={detectionReview.cancel}
              imageryTimeline={imagery.timeline}
              imageryTimelineLoading={imagery.timelineLoading}
              imageryTimelineStale={imagery.timelineStale}
              pinnedImage={imagery.pinnedImage}
              shownImagery={imagery.shownImagery}
              selectedOffImage={imagery.selectedOffImage}
              imageryTimelineAvailable={imagery.timelineAvailable}
              countedImagery={imagery.countedCandidate}
              autoImagery={imagery.autoImagery}
              recountImage={imagery.recountImage}
              previewImage={imagery.previewImage}
              parcelsStatus={layers.parcels ? parcelsStatus : undefined}
              usedAreaStatus={
                layers.usedArea ? (usedArea.status ?? undefined) : undefined
              }
              onOpenChange={setLayersOpen}
              foldWhen={legendOpen}
              narrow={narrowMap}
            />
          </div>
        </div>
      </div>

      {contextMenu && (
        <MarkerContextMenu
          state={contextMenu}
          onClose={() => setContextMenu(null)}
          onDetails={(id) => {
            select(id);
            openDetailDialog(id);
          }}
          onReanalyze={(id) => void reanalyzeWithFeedback(id)}
          onDelete={(id) =>
            setPendingDelete(dealerships.find((d) => d.id === id) ?? null)
          }
        />
      )}
      {/* Same confirmation as deleting from the locations list. */}
      <DeleteSelectedDialog
        open={pendingDelete != null}
        count={1}
        name={pendingDelete?.name}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        onConfirm={() => {
          if (pendingDelete) {
            removeDealership(pendingDelete.id);
            notify.success(
              t("map.locationsPanel.deleteSelectedToast", { count: 1 }),
            );
          }
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
