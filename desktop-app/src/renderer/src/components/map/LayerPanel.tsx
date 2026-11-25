import { eur, isoDate } from "@renderer/lib/format";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  Camera,
  Car,
  ChevronDown,
  CloudHail,
  ChevronRight,
  Clipboard,
  Layers,
  Loader2,
  Map,
  MousePointerClick,
  Pencil,
} from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { Label } from "@renderer/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import {
  byCaptureDate,
  isSameImage,
  type ImageryTimeline,
} from "@shared/imagery-wayback";
import {
  imageryCandidateSummary,
  imageryFullSummary,
} from "@renderer/lib/imageryFormat";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import {
  DETECTION_MAX_RESOLUTION_M,
  type ImageryCandidate,
  type ImagerySelection,
} from "@shared/imagery-sources";
import {
  BASEMAPS,
  countActiveLayers,
  useMapStore,
  type Basemap,
  type MapLayers,
} from "@renderer/store/mapStore";
import { HailSimSection } from "./HailSimSection";
import type { RecountImage } from "./useMapImagery";
import { recountConcerns } from "./recountConcerns";
import { ThresholdPreviewControl } from "./ThresholdPreviewControl";
import { notify } from "@renderer/lib/notify";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { useAppStore } from "@renderer/store/appStore";
import {
  PANEL_ACTION_CLASS,
  PANEL_CONTROL_CLASS,
  PANEL_HINT_CLASS,
} from "./panelStyles";

/** Basemap display labels, translated. */
function basemapLabels(t: TFunction): Record<Basemap, string> {
  return {
    satellite: t("map.satellite"),
    official: t("map.layerPanel.basemapOfficial"),
    streets: t("map.street"),
    terrain: t("map.layerPanel.basemapTerrain"),
  };
}

/** Collapsible section with a title and optional badge for the active state. */
function Section({
  icon,
  title,
  badge,
  defaultOpen = false,
  forceOpen = false,
  children,
}: Readonly<{
  icon?: React.ReactNode;
  title: string;
  badge?: string;
  defaultOpen?: boolean;
  /** Opens the section when it turns true (e.g. editing started elsewhere). */
  forceOpen?: boolean;
  children: React.ReactNode;
}>): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen || forceOpen);
  const rootRef = useRef<HTMLDivElement>(null);
  const openedByClick = useRef(false);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  // An opened section can lie below the visible part of the panel: bring
  // it into view (UW-25).
  useEffect(() => {
    if (!open || !openedByClick.current) return;
    openedByClick.current = false;
    rootRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open]);
  return (
    <div ref={rootRef} className="border-t first:border-t-0">
      <button
        type="button"
        onClick={() => {
          openedByClick.current = !open;
          setOpen((o) => !o);
        }}
        className="flex w-full items-center gap-1.5 rounded-sm px-1 py-2 text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        aria-expanded={open}
      >
        <ChevronRight
          className={`size-3 shrink-0 text-muted-foreground transition-transform duration-150 ${open ? "rotate-90" : ""}`}
        />
        {icon && <span className="text-muted-foreground">{icon}</span>}
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-muted-foreground">
          {title}
        </span>
        {badge && !open && (
          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
            {badge}
          </span>
        )}
      </button>
      {open && <div className="pb-2.5">{children}</div>}
    </div>
  );
}

function LayerToggle({
  label,
  hint,
  notice,
  checked,
  onChange,
}: Readonly<{
  label: string;
  /**
   * What the layer shows, for names that do not say it themselves. Shown
   * under the name while the layer is on; while it is off, on hover only,
   * so the list of overlays stays short.
   */
  hint?: string;
  /** Shown instead of the hint while the layer is on, e.g. what it needs. */
  notice?: string;
  checked: boolean;
  onChange: () => void;
}>): React.JSX.Element {
  const line = checked ? (notice ?? hint) : undefined;
  return (
    // Long labels wrap in a narrow panel instead of being clipped.
    <label
      className="flex cursor-pointer items-start gap-2 text-sm leading-snug"
      title={checked ? undefined : hint}
    >
      <Checkbox
        checked={checked}
        onCheckedChange={onChange}
        className="mt-px shrink-0"
      />
      <span className="min-w-0">
        {label}
        {line && (
          <span className="block text-[11px] leading-snug text-muted-foreground">
            {line}
          </span>
        )}
      </span>
    </label>
  );
}

/** A titled group of toggles inside a panel section. */
function ToggleGroup({
  title,
  children,
}: Readonly<{ title: string; children: React.ReactNode }>): React.JSX.Element {
  return (
    <div role="group" aria-label={title} className="space-y-1.5">
      <div className="text-[11px] font-medium text-muted-foreground">
        {title}
      </div>
      {children}
    </div>
  );
}

/** Toggles in the "overlays" section. */
const OVERLAY_KEYS: readonly (keyof MapLayers)[] = [
  "boundaries",
  "detections",
  "buildings",
  "hailZones",
  "accumulationClusters",
  "nearbyInsured",
  "parcels",
];

export interface LayerPanelProps {
  capturing: boolean;
  onExport: (mode: "save" | "clipboard") => void;
  selectedId: string | null;
  detectionEditing: boolean;
  onStartDetectionEditing: () => void;
  onSaveDetectionEdits: () => void;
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
  /**
   * The map is too narrow for the hail card and the open panel side by
   * side: the panel folds away when the card appears.
   */
  narrowMap?: boolean;
  /** Reports whether the panel is open (the hail card steps back then). */
  onOpenChange?: (open: boolean) => void;
}

const AUTO_IMAGERY = "auto";
const COUNTED_IMAGERY = "counted";

/** Two-line entry: what it is, then the image it stands for. */
function ImageryOption({
  title,
  detail,
}: Readonly<{ title: string; detail?: string }>): React.JSX.Element {
  return (
    <span className="flex min-w-0 flex-col text-left">
      <span className="truncate font-medium">{title}</span>
      {detail && (
        <span className="truncate text-[11px] text-muted-foreground">
          {detail}
        </span>
      )}
    </span>
  );
}

/**
 * Picks which version of the satellite image the map shows: the image the
 * selected site's vehicles were counted on, the automatic per-location
 * choice, or an archived Esri Wayback version.
 *
 * The control is never disabled and never swapped for a placeholder: the
 * archive list depends on the map centre and zoom and is looked up after
 * every pan, but "Automatic" is always a valid choice. While the archive is
 * looked up, the previous list stays; when it belongs to another place it
 * is shown as such and cannot be picked from.
 */
function ImageryVersionSelect({
  timeline,
  loading,
  stale,
  countedImagery,
  autoImagery,
  pinnedImage,
  recountImage,
  previewImage,
  selectedId,
  selectedOffImage,
}: Readonly<{
  timeline: ImageryTimeline | null;
  loading: boolean;
  /** The listed versions describe another place (a new list is on its way). */
  stale: boolean;
  /** Image a selected site's vehicles were counted on, when it can be drawn. */
  countedImagery: ImageryCandidate | null;
  /** What "Automatic" resolves to at the map centre (null while it is looked up). */
  autoImagery: ImageryCandidate | null;
  /** What the pinned version shows at the map centre, once known. */
  pinnedImage: ImageryCandidate | null;
  recountImage?: RecountImage | null;
  previewImage?: RecountImage | null;
  selectedId: string | null;
  /** Counted image of the selected site while its dots lie on another image. */
  selectedOffImage: ImageryCandidate | null;
}>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const pinned = useMapStore((s) => s.pinnedWayback);
  const setPinned = useMapStore((s) => s.setPinnedWayback);
  const useCountedImage = useMapStore((s) => s.useCountedImage);
  const setUseCountedImage = useMapStore((s) => s.setUseCountedImage);
  const detectionsShown = useMapStore((s) => s.layers.detections);
  // The list always shows what the map really draws: a pinned version, else
  // the counted image of the selected site, else the automatic choice.
  const countedActive = countedImagery != null && useCountedImage;
  const summary = (c: ImageryCandidate): string =>
    imageryFullSummary(c, t, i18n.language);
  const published = (c: ImageryCandidate): string =>
    t("map.layerPanel.imageryVersionPublished", {
      date: isoDate(c.wayback!.publishedAt),
    });
  // Newest capture first: Esri's version order puts a re-published 2017
  // aerial before a 2019 satellite scene.
  const candidates = byCaptureDate(
    (timeline?.candidates ?? []).filter((c) => c.wayback),
  );
  const pinnedListed = pinned
    ? candidates.find((c) => c.wayback?.release === pinned.release)
    : undefined;
  const value = pinned
    ? String(pinned.release)
    : countedActive
      ? COUNTED_IMAGERY
      : AUTO_IMAGERY;
  // Counted and automatic image are often the same (a state orthophoto):
  // one entry then, not two that read alike.
  const countedIsAuto =
    countedImagery != null &&
    autoImagery != null &&
    isSameImage(countedImagery, autoImagery);

  const autoDetail = autoImagery
    ? summary(autoImagery)
    : t("map.layerPanel.imageryVersionResolving");
  const current: { title: string; detail: string } = pinned
    ? {
        title: t("map.layerPanel.imageryVersionArchiveTitle"),
        detail: pinnedImage
          ? imageryCandidateSummary(pinnedImage, t, i18n.language)
          : t("map.layerPanel.imageryVersionResolving"),
      }
    : countedActive
      ? {
          title: countedIsAuto
            ? t("map.layerPanel.imageryVersionAutoCounted")
            : t("map.layerPanel.imageryVersionCountedTitle"),
          detail: summary(countedImagery),
        }
      : {
          title: countedIsAuto
            ? t("map.layerPanel.imageryVersionAutoCounted")
            : t("map.layerPanel.imageryVersionAuto"),
          detail: autoDetail,
        };

  const archiveStatus = stale
    ? t("map.layerPanel.imageryVersionStale")
    : !timeline
      ? loading
        ? t("map.layerPanel.imageryVersionLoading")
        : t("map.layerPanel.imageryVersionZoomHint")
      : candidates.length === 0
        ? t("map.layerPanel.imageryVersionNone")
        : t("map.layerPanel.imageryVersionHint", { count: candidates.length });

  return (
    <div className="space-y-1.5">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <Label
          htmlFor="imagery-version"
          className="flex items-center gap-1.5 text-xs"
        >
          {t("map.layerPanel.imageryVersionLabel")}
          {loading && (
            <Loader2
              className="size-3 animate-spin text-muted-foreground"
              aria-label={t("map.layerPanel.imageryVersionLoading")}
            />
          )}
        </Label>
        {pinned && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px]"
            onClick={() => {
              setPinned(null);
              setUseCountedImage(true);
            }}
          >
            {t("map.layerPanel.imageryVersionReset")}
          </Button>
        )}
      </div>
      <Select
        value={value}
        onValueChange={(v) => {
          if (v === AUTO_IMAGERY || v === COUNTED_IMAGERY) {
            setPinned(null);
            setUseCountedImage(v === COUNTED_IMAGERY);
            return;
          }
          const c = candidates.find((x) => String(x.wayback?.release) === v);
          if (c?.wayback) setPinned(c.wayback, selectedId);
        }}
      >
        <SelectTrigger
          id="imagery-version"
          className={PANEL_CONTROL_CLASS}
          title={`${current.title} · ${current.detail}`}
        >
          <SelectValue>{current.title}</SelectValue>
        </SelectTrigger>
        <SelectContent className="max-w-[min(24rem,90vw)] text-xs">
          <SelectGroup>
            {countedImagery && !countedIsAuto && (
              <SelectItem value={COUNTED_IMAGERY} className="text-xs">
                <ImageryOption
                  title={t("map.layerPanel.imageryVersionCountedTitle")}
                  detail={summary(countedImagery)}
                />
              </SelectItem>
            )}
            <SelectItem
              // The one entry for both stands for what the map shows now.
              value={
                countedIsAuto && countedActive ? COUNTED_IMAGERY : AUTO_IMAGERY
              }
              className="text-xs"
            >
              <ImageryOption
                title={
                  countedIsAuto
                    ? t("map.layerPanel.imageryVersionAutoCounted")
                    : t("map.layerPanel.imageryVersionAuto")
                }
                detail={autoDetail}
              />
            </SelectItem>
          </SelectGroup>
          <SelectGroup>
            <SelectLabel>
              {t("map.layerPanel.imageryVersionArchiveGroup")}
            </SelectLabel>
            {pinned && !pinnedListed && (
              // Picked in the image history, or beyond the list cut-off.
              <SelectItem value={String(pinned.release)} className="text-xs">
                <ImageryOption
                  title={
                    pinnedImage
                      ? imageryCandidateSummary(pinnedImage, t, i18n.language)
                      : t("map.layerPanel.imageryVersionResolving")
                  }
                  detail={t("map.layerPanel.imageryVersionPublished", {
                    date: isoDate(pinned.publishedAt),
                  })}
                />
              </SelectItem>
            )}
            {candidates.map((c) => (
              <SelectItem
                key={c.id}
                value={String(c.wayback!.release)}
                className="text-xs"
                disabled={stale}
              >
                <ImageryOption
                  title={imageryCandidateSummary(c, t, i18n.language)}
                  detail={published(c)}
                />
              </SelectItem>
            ))}
            {(candidates.length === 0 || stale) && (
              <p className="px-2 py-1.5 text-[11px] text-muted-foreground">
                {archiveStatus}
              </p>
            )}
          </SelectGroup>
        </SelectContent>
      </Select>
      <div className="space-y-0.5 text-[11px] leading-snug">
        <dl className="flex gap-1.5">
          <dt className="shrink-0 text-muted-foreground">
            {t("map.layerPanel.imageryVersionShown")}
          </dt>
          <dd className="min-w-0" title={current.detail}>
            {current.detail}
          </dd>
        </dl>
        <p className="text-[11px] leading-snug text-muted-foreground">
          {archiveStatus}
        </p>
        {detectionsShown && selectedOffImage && (
          <p className="text-[11px] leading-snug text-amber-700 dark:text-amber-400">
            {t("map.layerPanel.dotsOffImage", {
              image: summary(selectedOffImage),
            })}
          </p>
        )}
      </div>
      {recountImage && <CountOnShownImage target={recountImage} />}
      {previewImage && <ThresholdPreviewControl target={previewImage} />}
    </div>
  );
}

/**
 * Counts the selected site's vehicles on the image the map shows (an
 * archived version or the automatic choice) and stores that count in place
 * of the old one, so the dots sit on the cars of the image in view. An
 * older, coarser or undated image is confirmed first; the toast can undo.
 */
function CountOnShownImage({
  target,
}: Readonly<{ target: RecountImage }>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const countOnImage = useAppStore((s) => s.countVehiclesOnImage);
  const restoreCount = useAppStore((s) => s.restoreVehicleCount);
  const running = useAppStore((s) =>
    s.detectionUpdateIds.includes(target.siteId),
  );
  const manualCount = useAppStore(
    (s) =>
      s.dealerships.find((d) => d.id === target.siteId)?.detection
        ?.manualVehicleCount,
  );
  const detectionsShown = useMapStore((s) => s.layers.detections);
  const toggleLayer = useMapStore((s) => s.toggleLayer);
  const setUseCountedImage = useMapStore((s) => s.setUseCountedImage);
  const [confirming, setConfirming] = useState(false);
  const concerns = recountConcerns(target.candidate, target.counted);
  const n = (value: number): string => value.toLocaleString(i18n.language);
  const euro = (value: number | null): string =>
    value == null ? t("map.layerPanel.countOnImageNoEal") : eur(value);

  async function count(): Promise<void> {
    setConfirming(false);
    try {
      const result = await countOnImage(target.siteId, target.wayback);
      if (!result) return;
      // The new count belongs to the image in view: show its vehicles there.
      if (!detectionsShown) toggleLayer("detections");
      setUseCountedImage(true);
      const resolutionM = target.candidate.resolutionM;
      const notes = [
        result.ealBefore !== result.ealAfter
          ? t("map.layerPanel.countOnImageEal", {
              from: euro(result.ealBefore),
              to: euro(result.ealAfter),
            })
          : null,
        // The detector is trained on 0.10–0.20 m orthophotos.
        resolutionM != null && resolutionM > DETECTION_MAX_RESOLUTION_M
          ? t("map.layerPanel.countOnImageCoarse", {
              resolution: resolutionM.toLocaleString(i18n.language),
              limit: DETECTION_MAX_RESOLUTION_M.toLocaleString(i18n.language),
            })
          : null,
        result.roofRemoved
          ? t("map.layerPanel.countOnImageRoofs", {
              count: result.roofRemoved,
              formatted: n(result.roofRemoved),
            })
          : null,
        manualCount != null
          ? t("map.layerPanel.countOnImageManualKept", {
              count: manualCount,
              formatted: n(manualCount),
            })
          : null,
      ].filter(Boolean);
      notify.success(
        t("map.layerPanel.countOnImageDone", {
          from: n(result.from),
          to: n(result.to),
        }),
        {
          description: notes.length > 0 ? notes.join(" ") : undefined,
          action: {
            label: t("map.layerPanel.countOnImageUndo"),
            onClick: () => {
              void restoreCount(target.siteId, result.previous).then((done) =>
                done
                  ? notify.success(t("map.layerPanel.countOnImageUndone"))
                  : notify.info(t("map.layerPanel.countOnImageUndoStale")),
              );
            },
          },
        },
      );
    } catch (error) {
      notify.error(t("map.layerPanel.countOnImageFailed"), { cause: error });
    }
  }

  return (
    <div>
      <Button
        variant="outline"
        size="sm"
        className={PANEL_ACTION_CLASS}
        disabled={target.modelMissing || running}
        onClick={() =>
          concerns.length > 0 ? setConfirming(true) : void count()
        }
      >
        {running ? (
          <Loader2 className="size-3 animate-spin" />
        ) : (
          <Car className="size-3" />
        )}
        {running
          ? t("map.layerPanel.countOnImageRunning")
          : t("map.layerPanel.countOnImageButton")}
      </Button>
      <p className={PANEL_HINT_CLASS}>
        {target.modelMissing
          ? t("dashboard.detailDialog.imageryHistory.countNeedsModel")
          : t("map.layerPanel.countOnImageHint")}
      </p>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("map.layerPanel.countOnImageConfirmTitle")}
            </DialogTitle>
            <DialogDescription>
              {t("map.layerPanel.countOnImageConfirmIntro", {
                image: imageryCandidateSummary(
                  target.candidate,
                  t,
                  i18n.language,
                ),
              })}
            </DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {concerns.map((concern) => (
              <li key={concern}>
                {t(`map.layerPanel.countOnImageConcern.${concern}`, {
                  counted: target.counted
                    ? imageryFullSummary(target.counted, t, i18n.language)
                    : "",
                  resolution: target.candidate.resolutionM?.toLocaleString(
                    i18n.language,
                  ),
                  limit: DETECTION_MAX_RESOLUTION_M.toLocaleString(
                    i18n.language,
                  ),
                })}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">
            {t("map.layerPanel.countOnImageConfirmUndo")}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={() => void count()}>
              <Car className="size-4" />
              {t("map.layerPanel.countOnImageButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function LayerPanel({
  capturing,
  onExport,
  selectedId,
  detectionEditing,
  onStartDetectionEditing,
  onSaveDetectionEdits,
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
  narrowMap = false,
  onOpenChange,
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
  const activeOverlayCount = countActiveLayers(layers, OVERLAY_KEYS);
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
  // Vehicle review keeps its tools in the panel; a boundary edit has its own
  // notice with "Done", and an opened panel covered the lot being edited.
  useEffect(() => {
    if (detectionEditing) setOpen(true);
  }, [detectionEditing]);

  // On a narrow map the hail card (top left) and the open panel (bottom
  // right, opening upwards) overlap. When the card appears there, the panel
  // folds away; opening it again is the user's choice, and the card steps
  // back while it is open (MapPage).
  const hailCardShown = hailPlaying || hailMapMode != null || hasCorridor;
  const headerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!narrowMap || !hailCardShown) return;
    setOpen(false);
    // The click that started the storm came from inside the panel: keep
    // the focus on its header instead of losing it to the page.
    if (panelRef.current?.contains(document.activeElement))
      headerRef.current?.focus();
  }, [narrowMap, hailCardShown]);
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
    <div
      ref={panelRef}
      className="pointer-events-auto flex max-h-full min-h-0 flex-col rounded-lg border bg-card shadow-lg"
    >
      {/* Fixed header — collapses/expands the entire panel */}
      <button
        ref={headerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        aria-expanded={open}
      >
        <Layers className="size-4" />
        {t("map.layerPanel.title")}
        {activeLayerCount > 0 && (
          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
            {t("map.layerPanel.activeCount", { count: activeLayerCount })}
          </span>
        )}
        {open ? (
          <ChevronDown className="size-3.5 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-3.5 text-muted-foreground" />
        )}
      </button>

      {open && (
        <>
          {/* Scrolls when the open sections are taller than the map. */}
          <div className="min-h-0 overflow-y-auto px-3">
            {/* Basemap — collapsed, current value as badge */}
            <Section
              icon={<Map className="size-3" />}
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
              icon={<Layers className="size-3" />}
              title={t("map.layerPanel.overlaysSectionTitle")}
              badge={
                activeOverlayCount > 0
                  ? t("map.layerPanel.activeCount", {
                      count: activeOverlayCount,
                    })
                  : undefined
              }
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
              icon={<Pencil className="size-3" />}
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
              <div className="space-y-2">
                <div>
                  <Button
                    variant={editing ? "default" : "outline"}
                    size="sm"
                    className={PANEL_ACTION_CLASS}
                    onClick={() => {
                      if (!editing && detectionEditing)
                        onCancelDetectionEdits();
                      setEditing(!editing);
                      if (!editing) setDetectionEditing(false);
                    }}
                    disabled={!layers.boundaries}
                  >
                    <Pencil className="size-3" />
                    {editing
                      ? t("map.layerPanel.stopEditingButton")
                      : t("map.layerPanel.editBoundariesButton")}
                  </Button>
                  {!layers.boundaries && (
                    <p className={PANEL_HINT_CLASS}>
                      {t("map.layerPanel.boundariesLayerOffHint")}
                    </p>
                  )}
                </div>
                <div>
                  <Button
                    variant={detectionEditing ? "default" : "outline"}
                    size="sm"
                    className={PANEL_ACTION_CLASS}
                    disabled={!layers.detections || !selectedId}
                    onClick={() => {
                      if (detectionEditing) {
                        onSaveDetectionEdits();
                      } else {
                        onStartDetectionEditing();
                      }
                    }}
                  >
                    <MousePointerClick className="size-3" />
                    {detectionEditing
                      ? t("map.layerPanel.saveDetectionEditsButton")
                      : t("map.layerPanel.editDetectionsButton")}
                  </Button>
                  {!detectionEditing && (!layers.detections || !selectedId) && (
                    <p className={PANEL_HINT_CLASS}>
                      {!layers.detections
                        ? t("map.layerPanel.detectionLayerOffHint")
                        : t("map.layerPanel.detectionNeedsSelectionHint")}
                    </p>
                  )}
                  {detectionEditing && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="mt-1.5 w-full text-xs"
                        onClick={onCancelDetectionEdits}
                      >
                        {t("map.layerPanel.cancelDetectionEditsButton")}
                      </Button>
                      <p className={PANEL_HINT_CLASS}>
                        {t("map.layerPanel.detectionEditingHint")}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </Section>

            {/* Hail scenarios: generated, drawn (track or corridor),
                historic or archived storms */}
            <Section
              icon={<CloudHail className="size-3" />}
              title={t("hailReplay.title")}
              badge={hailBadge}
              forceOpen={hailMapMode != null}
            >
              <HailSimSection />
            </Section>
          </div>

          {/* Compact export bar at the bottom */}
          <div className="flex gap-1.5 border-t px-3 py-2">
            <Button
              variant="ghost"
              size="sm"
              className="flex-1 text-xs"
              onClick={() => onExport("save")}
              disabled={capturing}
              title={t("map.layerPanel.saveMapTitle")}
            >
              {capturing ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Camera className="size-3" />
              )}
              {t("common.save")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="flex-1 text-xs"
              onClick={() => onExport("clipboard")}
              disabled={capturing}
              title={t("map.layerPanel.copyTitle")}
            >
              <Clipboard className="size-3" />
              {t("map.layerPanel.copyButton")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
