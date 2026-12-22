import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  Camera,
  CloudHail,
  Clipboard,
  Layers,
  Loader2,
  Map,
  MousePointerClick,
  Pencil,
} from "lucide-react";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import type { ImageryTimeline } from "@shared/imagery-wayback";
import type {
  ImageryCandidate,
  ImagerySelection,
} from "@shared/imagery-sources";
import {
  BASEMAPS,
  countActiveLayers,
  useMapStore,
  type Basemap,
} from "@renderer/store/mapStore";
import { HailSimSection } from "./HailSimSection";
import type { UsedAreaStatus } from "./UsedAreaLayer";
import type { RecountImage } from "./useMapImagery";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { useAppStore } from "@renderer/store/appStore";
import { MapCard } from "./MapCard";
import type { ParcelsStatus } from "./CadastreLayer";
import {
  PANEL_ACTION_CLASS,
  PANEL_CONTROL_CLASS,
  PANEL_HINT_CLASS,
} from "./panelStyles";
import { LayerToggle, Section, ToggleGroup } from "./LayerPanelParts";
import { ImageryVersionSelect } from "./ImageryVersionSelect";

/** Basemap display labels, translated. */
function basemapLabels(t: TFunction): Record<Basemap, string> {
  return {
    satellite: t("map.satellite"),
    official: t("map.layerPanel.basemapOfficial"),
    streets: t("map.street"),
    terrain: t("map.layerPanel.basemapTerrain"),
  };
}

export interface LayerPanelProps {
  capturing: boolean;
  onExport: (mode: "save" | "clipboard") => void;
  selectedId: string | null;
  detectionEditing: boolean;
  onStartDetectionEditing: () => void;
  onCancelDetectionEdits: () => void;
  /** Wayback versions at the map centre; null below the selection zoom. */
  imageryTimeline: ImageryTimeline | null;
  imageryTimelineLoading: boolean;
  /** The listed versions still describe another place. */
  imageryTimelineStale?: boolean;
  /** What the pinned version shows at the map centre, once known. */
  pinnedImage?: ImageryCandidate | null;
  /** The image the map shows (for the basemap badge). */
  shownImagery?: ImagerySelection | null;
  /** Counted image of the selected site while its dots lie on another image. */
  selectedOffImage?: ImageryCandidate | null;
  /** False when the basemap is not satellite or a custom WMS replaces Esri. */
  imageryTimelineAvailable: boolean;
  /** Counted image of the selected site (null when none or out of view). */
  countedImagery: ImageryCandidate | null;
  /** What automatic selection yields at the map centre (null while loading). */
  autoImagery: ImageryCandidate | null;
  /** The shown image, when the selected site could be recounted on it. */
  recountImage?: RecountImage | null;
  /** The shown image, when the selected site's threshold can be checked on it. */
  previewImage?: RecountImage | null;
  /** What the parcel overlay is doing (shown under its toggle while on). */
  parcelsStatus?: ParcelsStatus;
  /** What the used-area layer shows for the selected site, while on. */
  usedAreaStatus?: UsedAreaStatus;
  /** Reports whether the panel is open (map fits keep clear of it). */
  onOpenChange?: (open: boolean) => void;
  /** The legend is open: the panel folds, so both never cover the map. */
  foldWhen?: boolean;
  /**
   * The map is narrow (assistant open): the panel folds when the map gets
   * narrow and spans the column, like the legend.
   */
  narrow?: boolean;
}

export function LayerPanel({
  capturing,
  onExport,
  selectedId,
  detectionEditing,
  onStartDetectionEditing,
  onCancelDetectionEdits,
  imageryTimeline,
  imageryTimelineLoading,
  imageryTimelineStale = false,
  pinnedImage = null,
  shownImagery = null,
  selectedOffImage = null,
  imageryTimelineAvailable,
  countedImagery,
  autoImagery,
  recountImage,
  previewImage,
  parcelsStatus,
  usedAreaStatus,
  onOpenChange,
  foldWhen = false,
  narrow = false,
}: LayerPanelProps): React.JSX.Element {
  const { t } = useTranslation();
  const layers = useMapStore((s) => s.layers);
  const toggleLayer = useMapStore((s) => s.toggleLayer);
  const basemap = useMapStore((s) => s.basemap);
  const setBasemap = useMapStore((s) => s.setBasemap);
  const editing = useMapStore((s) => s.editing);
  const setEditing = useMapStore((s) => s.setEditing);
  const setDetectionEditing = useMapStore((s) => s.setDetectionEditing);

  const activeLayerCount = countActiveLayers(layers);
  const [open, setOpen] = useState(false);
  const hailPlaying = useHailReplayStore((st) => st.detail != null);
  const hailMapMode = useHailReplayStore((st) => st.mapMode);
  const hasCorridor = useAppStore((st) => st.scenario != null);
  const hailBadge = hailMapMode
    ? t("map.layerPanel.drawingBadge")
    : hailPlaying
      ? t("hailReplay.loadedBadge")
      : hasCorridor
        ? t("hailReplay.corridorBadge")
        : undefined;
  // On a narrow map (assistant open) an open panel covers most of it: it
  // folds when the map gets narrow. Boundary editing and the vehicle review
  // keep their tools in their notice at the top, so neither opens it.
  useEffect(() => {
    if (narrow) setOpen(false);
  }, [narrow]);
  useEffect(() => {
    if (foldWhen) setOpen(false);
  }, [foldWhen]);
  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);
  const bmLabels = basemapLabels(t);
  const pinnedWayback = useMapStore((s) => s.pinnedWayback);
  // The year the shown image was taken (for a pinned version, not when Esri
  // published it: a 2022 version can show a 2020 orthophoto), so the closed
  // section already says which image is on the map.
  const shownYear =
    basemap === "satellite" && imageryTimelineAvailable
      ? (pinnedWayback
          ? pinnedImage?.capturedAt
          : shownImagery?.chosen.capturedAt
        )?.slice(0, 4)
      : undefined;
  const basemapBadge =
    basemap === "satellite" && pinnedWayback && imageryTimelineAvailable
      ? shownYear
        ? `${bmLabels[basemap]} · ${shownYear}`
        : `${bmLabels[basemap]} · ${t("map.layerPanel.imageryVersionPinnedBadge")}`
      : shownYear
        ? `${bmLabels[basemap]} · ${shownYear}`
        : bmLabels[basemap];

  return (
    <MapCard
      icon={<Layers />}
      title={t("map.layerPanel.title")}
      badge={
        activeLayerCount > 0 ? (
          <Badge variant="secondary">
            {t("map.layerPanel.activeCount", { count: activeLayerCount })}
          </Badge>
        ) : undefined
      }
      open={open}
      onOpenChange={setOpen}
      // Folded, only as wide as its header; open, the column's width.
      className={open ? undefined : "w-auto"}
      detailsClassName="py-0"
      details={
        <>
          {/* Basemap — collapsed, current value as badge */}
          <Section
            icon={<Map />}
            title={t("map.layerPanel.basemapSectionTitle")}
            badge={basemapBadge}
            defaultOpen={pinnedWayback != null}
          >
            <div className="space-y-2">
              <Select
                value={basemap}
                onValueChange={(v) => setBasemap(v as Basemap)}
              >
                <SelectTrigger
                  className={PANEL_CONTROL_CLASS}
                  aria-label={t("map.layerPanel.basemapSelectAriaLabel")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BASEMAPS.map((bm) => (
                    <SelectItem key={bm} value={bm}>
                      {bmLabels[bm]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {imageryTimelineAvailable && (
                <ImageryVersionSelect
                  timeline={imageryTimeline}
                  loading={imageryTimelineLoading}
                  stale={imageryTimelineStale}
                  countedImagery={countedImagery}
                  autoImagery={autoImagery}
                  pinnedImage={pinnedImage}
                  recountImage={recountImage}
                  previewImage={previewImage}
                  selectedId={selectedId}
                  selectedOffImage={selectedOffImage}
                />
              )}
            </div>
          </Section>

          {/* Overlays — open by default */}
          <Section
            icon={<Layers />}
            title={t("map.layerPanel.overlaysSectionTitle")}
            // The card's header already counts the active layers.
            defaultOpen
          >
            <div className="space-y-3">
              {/* What the analysis found at the locations. */}
              <ToggleGroup title={t("map.layerPanel.overlayGroupAnalysis")}>
                <LayerToggle
                  label={t("map.layerPanel.boundariesLayerLabel")}
                  checked={layers.boundaries}
                  onChange={() => toggleLayer("boundaries")}
                />
                <LayerToggle
                  label={t("common.vehicles")}
                  checked={layers.detections}
                  onChange={() => toggleLayer("detections")}
                />
                <LayerToggle
                  label={t("map.layerPanel.buildingsLayerLabel")}
                  hint={t("map.layerPanel.buildingsLayerHint")}
                  notice={
                    selectedId
                      ? undefined
                      : t("map.layerPanel.buildingsLayerNeedsSelection")
                  }
                  checked={layers.buildings}
                  onChange={() => toggleLayer("buildings")}
                />
                <LayerToggle
                  label={t("map.layerPanel.usedAreaLayerLabel")}
                  hint={t("map.layerPanel.usedAreaLayerHint")}
                  notice={
                    !selectedId
                      ? t("map.layerPanel.buildingsLayerNeedsSelection")
                      : usedAreaStatus?.kind === "few"
                        ? t("map.layerPanel.usedAreaFew", {
                            count: usedAreaStatus.images,
                          })
                        : usedAreaStatus?.kind === "failed"
                          ? t("map.layerPanel.usedAreaFailed")
                          : usedAreaStatus?.kind === "shown"
                            ? t("map.layerPanel.usedAreaShown", {
                                count: usedAreaStatus.images,
                              })
                            : undefined
                  }
                  checked={layers.usedArea}
                  onChange={() => toggleLayer("usedArea")}
                />
              </ToggleGroup>
              {/* Hail exposure across the portfolio. */}
              <ToggleGroup title={t("map.layerPanel.overlayGroupRisk")}>
                <LayerToggle
                  label={t("map.layerPanel.hailZonesLayerLabel")}
                  checked={layers.hailZones}
                  onChange={() => toggleLayer("hailZones")}
                />
                <LayerToggle
                  label={t("map.layerPanel.accumulationClustersLayerLabel")}
                  hint={t("map.layerPanel.accumulationClustersLayerHint")}
                  checked={layers.accumulationClusters}
                  onChange={() => toggleLayer("accumulationClusters")}
                />
                <LayerToggle
                  label={t("map.layerPanel.nearbyInsuredLayerLabel")}
                  hint={t("map.layerPanel.nearbyInsuredLayerHint")}
                  checked={layers.nearbyInsured}
                  onChange={() => toggleLayer("nearbyInsured")}
                />
              </ToggleGroup>
              {/* Official reference maps, for orientation only. */}
              <ToggleGroup title={t("map.layerPanel.overlayGroupOfficial")}>
                <LayerToggle
                  label={t("map.layerPanel.parcelsLayerLabel")}
                  hint={t("map.layerPanel.parcelsLayerHint")}
                  notice={
                    parcelsStatus && parcelsStatus !== "shown"
                      ? t(`map.layerPanel.parcelsStatus.${parcelsStatus}`)
                      : undefined
                  }
                  checked={layers.parcels}
                  onChange={() => toggleLayer("parcels")}
                />
              </ToggleGroup>
            </div>
          </Section>

          {/* Correcting the analysis: the lot boundary and the counted
              vehicles. Both are explicit modes, so ordinary map clicks
              stay safe. */}
          <Section
            icon={<Pencil />}
            title={t("map.layerPanel.editSectionTitle")}
            badge={
              editing
                ? t("map.layerPanel.editingActiveBadge")
                : detectionEditing
                  ? t("map.layerPanel.detectionEditingActiveBadge")
                  : undefined
            }
            forceOpen={editing || detectionEditing}
          >
            <div className="space-y-3">
              <div>
                {/* One way out of boundary editing: "Done" in the editing
                    notice at the top of the map. */}
                {editing ? (
                  <p className="text-xs leading-snug text-muted-foreground">
                    {t("map.layerPanel.editingInProgress")}
                  </p>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className={PANEL_ACTION_CLASS}
                      onClick={() => {
                        if (detectionEditing) onCancelDetectionEdits();
                        setEditing(true);
                        setDetectionEditing(false);
                      }}
                      disabled={!layers.boundaries}
                    >
                      <Pencil />
                      {t("map.layerPanel.editBoundariesButton")}
                    </Button>
                    {!layers.boundaries && (
                      <p className={PANEL_HINT_CLASS}>
                        {t("map.layerPanel.boundariesLayerOffHint")}
                      </p>
                    )}
                  </>
                )}
              </div>
              <div>
                {/* Save and discard sit in the review notice at the top,
                    next to the counts they act on. */}
                {detectionEditing ? (
                  <p className="text-xs leading-snug text-muted-foreground">
                    {t("map.layerPanel.detectionEditingInProgress")}
                  </p>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className={PANEL_ACTION_CLASS}
                      disabled={!layers.detections || !selectedId}
                      onClick={onStartDetectionEditing}
                    >
                      <MousePointerClick />
                      {t("map.layerPanel.editDetectionsButton")}
                    </Button>
                    {(!layers.detections || !selectedId) && (
                      <p className={PANEL_HINT_CLASS}>
                        {!layers.detections
                          ? t("map.layerPanel.detectionLayerOffHint")
                          : t("map.layerPanel.detectionNeedsSelectionHint")}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          </Section>

          {/* Hail scenarios: generated, drawn (track or corridor),
              historic or archived storms */}
          <Section
            icon={<CloudHail />}
            title={t("hailReplay.title")}
            badge={hailBadge}
            forceOpen={hailMapMode != null}
            tall
          >
            <HailSimSection />
          </Section>
        </>
      }
      footer={
        // Compact export bar at the bottom
        <div className="flex flex-wrap gap-1.5 px-3 py-2">
          <Button
            variant="ghost"
            size="sm"
            className="flex-1 has-[>svg]:px-2"
            onClick={() => onExport("save")}
            disabled={capturing}
            aria-label={t("map.layerPanel.saveMapTitle")}
          >
            {capturing ? <Loader2 className="animate-spin" /> : <Camera />}
            {t("map.layerPanel.saveImageButton")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="flex-1 has-[>svg]:px-2"
            onClick={() => onExport("clipboard")}
            disabled={capturing}
            aria-label={t("map.layerPanel.copyTitle")}
          >
            <Clipboard />
            {t("map.layerPanel.copyButton")}
          </Button>
        </div>
      }
    />
  );
}
