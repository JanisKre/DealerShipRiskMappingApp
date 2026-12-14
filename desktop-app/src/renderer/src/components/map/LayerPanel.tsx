import { eur, isoDate, num } from "@renderer/lib/format";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  Camera,
  Car,
  CloudHail,
  Clipboard,
  Layers,
  Loader2,
  Map,
  MousePointerClick,
  Pencil,
} from "lucide-react";
import { effectiveVehicleCount } from "@shared/risk-math";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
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
} from "@renderer/store/mapStore";
import { HailSimSection } from "./HailSimSection";
import type { UsedAreaStatus } from "./UsedAreaLayer";
import { thresholdPreviewKey, type RecountImage } from "./useMapImagery";
import { recountConcerns } from "./recountConcerns";
import { ThresholdPreviewControl } from "./ThresholdPreviewControl";
import { SeriesImageControl } from "./SeriesImageControl";
import { sceneOfImage } from "./seriesSteps";
import { useStockSeries } from "@renderer/lib/useStockSeries";
import { sceneCountAt } from "@shared/stock-series";
import { notify } from "@renderer/lib/notify";
import { useHailReplayStore } from "@renderer/store/hailReplayStore";
import { useAppStore } from "@renderer/store/appStore";
import { MapCard } from "./MapCard";
import type { ParcelsStatus } from "./CadastreLayer";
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

/**
 * A section of the panel (basemap, overlays, editing, hail scenarios): the
 * app's Disclosure, with its current state as a badge beside the title.
 */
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
    <div ref={rootRef} className="-mx-3 border-t first:border-t-0">
      <Disclosure
        title={
          <span className="flex items-center gap-1.5">
            {icon && (
              <span className="text-muted-foreground [&_svg]:size-4">
                {icon}
              </span>
            )}
            {title}
          </span>
        }
        summary={badge ? <Badge variant="secondary">{badge}</Badge> : undefined}
        open={open}
        onOpenChange={(next) => {
          openedByClick.current = next;
          setOpen(next);
        }}
        className="rounded-none border-0"
        contentClassName="border-t-0 px-3 pb-3 pt-1"
      >
        {children}
      </Disclosure>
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
  const row = (
    // Long labels wrap in a narrow panel instead of being clipped.
    <label className="flex cursor-pointer items-start gap-2 text-sm leading-snug">
      <Checkbox
        checked={checked}
        onCheckedChange={onChange}
        className="mt-px shrink-0"
      />
      <span className="min-w-0">
        {label}
        {line && (
          <span className="block text-xs leading-snug text-muted-foreground">
            {line}
          </span>
        )}
      </span>
    </label>
  );
  // While off, what the layer shows comes on hover (native titles do not
  // show in Electron).
  if (checked || !hint) return row;
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>{row}</TooltipTrigger>
      <TooltipContent side="left" className="max-w-56">
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}

/** A titled group of toggles inside a panel section. */
function ToggleGroup({
  title,
  children,
}: Readonly<{ title: string; children: React.ReactNode }>): React.JSX.Element {
  return (
    <div role="group" aria-label={title} className="space-y-1.5">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      {children}
    </div>
  );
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

const AUTO_IMAGERY = "auto";
const COUNTED_IMAGERY = "counted";
/** Select value prefix of a state archive flight of the series. */
const ARCHIVE_PREFIX = "archive:";

/** Two-line entry: what it is, then the image it stands for. */
function ImageryOption({
  title,
  detail,
}: Readonly<{ title: string; detail?: string }>): React.JSX.Element {
  return (
    <span className="flex min-w-0 flex-col text-left">
      <span className="truncate font-medium">{title}</span>
      {detail && (
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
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
  const pinnedArchive = useMapStore((s) => s.pinnedArchive);
  const setPinned = useMapStore((s) => s.setPinnedWayback);
  const setPinnedArchive = useMapStore((s) => s.setPinnedArchive);
  const useCountedImage = useMapStore((s) => s.useCountedImage);
  const setUseCountedImage = useMapStore((s) => s.setUseCountedImage);
  const detectionsShown = useMapStore((s) => s.layers.detections);
  const viewThreshold = useMapStore((s) => s.stockViewThreshold);
  const thresholdPreview = useMapStore((s) => s.thresholdPreview);
  const site = useAppStore((s) =>
    selectedId
      ? (s.dealerships.find((d) => d.id === selectedId) ?? null)
      : null,
  );
  // The selected site's image series, while its lot is in view: the list
  // shows each archived image's stored count, the stepper walks through it.
  const seriesShown =
    site != null &&
    (previewImage != null || pinned != null || pinnedArchive != null);
  const { series, progress } = useStockSeries(seriesShown ? site : null);
  // Vehicles of the image in view are drawn (threshold preview or the
  // series' stored ones): the site's own dots are not on the map then.
  const previewShown =
    previewImage != null &&
    thresholdPreview != null &&
    thresholdPreview.siteId === previewImage.siteId &&
    thresholdPreview.imageKey === thresholdPreviewKey(previewImage) &&
    thresholdPreview.boundary === site?.boundary;
  const seriesCount = (c: ImageryCandidate): number | null => {
    const scene = series ? sceneOfImage(series.scenes, c) : undefined;
    return scene?.status === "done" && !scene.stale
      ? sceneCountAt(scene, viewThreshold)
      : null;
  };
  // The list always shows what the map really draws: a pinned version, else
  // the counted image of the selected site, else the automatic choice.
  const countedActive = countedImagery != null && useCountedImage;
  const summary = (c: ImageryCandidate): string =>
    imageryFullSummary(c, t, i18n.language);
  const published = (c: ImageryCandidate): string => {
    const date = t("map.layerPanel.imageryVersionPublished", {
      date: isoDate(c.wayback!.publishedAt),
    });
    const count = seriesCount(c);
    return count == null
      ? date
      : `${date} · ${t("map.layerPanel.series.countShort", {
          count,
          vehicles: num(count),
        })}`;
  };
  // Newest capture first: Esri's version order puts a re-published 2017
  // aerial before a 2019 satellite scene.
  const candidates = byCaptureDate(
    (timeline?.candidates ?? []).filter((c) => c.wayback),
  );
  const pinnedListed = pinned
    ? candidates.find((c) => c.wayback?.release === pinned.release)
    : undefined;
  // The state archive's flights of the site's series (NRW, Bayern).
  const stateFlights = (series?.scenes ?? [])
    .map((s) => s.image)
    .filter((image) => image.archive === true);
  const value = pinnedArchive
    ? `${ARCHIVE_PREFIX}${pinnedArchive.id}`
    : pinned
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
  const current: { title: string; detail: string } = pinnedArchive
    ? {
        title: t("map.layerPanel.imageryVersionStateArchiveShort", {
          date: isoDate(pinnedArchive.capturedAt ?? ""),
        }),
        // The summary names the flight ("Historische DOP NRW 2010").
        detail: summary(pinnedArchive),
      }
    : pinned
      ? {
          title: t("map.layerPanel.imageryVersionArchiveShort", {
            date: isoDate(pinnedImage?.capturedAt ?? pinned.publishedAt),
          }),
          detail: pinnedImage
            ? imageryCandidateSummary(pinnedImage, t, i18n.language)
            : t("map.layerPanel.imageryVersionResolving"),
        }
      : countedActive
        ? {
            // Short in the field; the dropdown says what each one is.
            title: countedIsAuto
              ? t("map.layerPanel.imageryVersionAuto")
              : t("map.layerPanel.imageryVersionCountedTitle"),
            detail: summary(countedImagery),
          }
        : {
            title: t("map.layerPanel.imageryVersionAuto"),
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
              className="size-3.5 animate-spin text-muted-foreground"
              aria-label={t("map.layerPanel.imageryVersionLoading")}
            />
          )}
        </Label>
        {(pinned || pinnedArchive) && (
          <Button
            variant="ghost"
            size="xs"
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
          if (v.startsWith(ARCHIVE_PREFIX)) {
            const flight = stateFlights.find(
              (f) => f.id === v.slice(ARCHIVE_PREFIX.length),
            );
            if (flight) setPinnedArchive(flight, selectedId);
            return;
          }
          const c = candidates.find((x) => String(x.wayback?.release) === v);
          if (c?.wayback) setPinned(c.wayback, selectedId);
        }}
      >
        <SelectTrigger id="imagery-version" className={PANEL_CONTROL_CLASS}>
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
              <p className="px-2 py-1.5 text-xs text-muted-foreground">
                {archiveStatus}
              </p>
            )}
          </SelectGroup>
          {stateFlights.length > 0 && (
            <SelectGroup>
              <SelectLabel>
                {t("map.layerPanel.imageryVersionStateArchiveGroup")}
              </SelectLabel>
              {stateFlights.map((f) => {
                const count = seriesCount(f);
                return (
                  <SelectItem
                    key={f.id}
                    value={`${ARCHIVE_PREFIX}${f.id}`}
                    className="text-xs"
                  >
                    <ImageryOption
                      title={imageryCandidateSummary(f, t, i18n.language)}
                      detail={
                        count == null
                          ? f.label
                          : `${f.label} · ${t("map.layerPanel.series.countShort", { count, vehicles: num(count) })}`
                      }
                    />
                  </SelectItem>
                );
              })}
            </SelectGroup>
          )}
        </SelectContent>
      </Select>
      <div className="space-y-1 text-xs leading-snug">
        <dl className="flex gap-1.5">
          <dt className="shrink-0 text-muted-foreground">
            {t("map.layerPanel.imageryVersionShown")}
          </dt>
          <dd className="min-w-0">{current.detail}</dd>
        </dl>
        <p className="text-muted-foreground">{archiveStatus}</p>
        {detectionsShown && selectedOffImage && !previewShown && (
          <Alert variant="warning" className="px-2.5 py-2">
            <AlertDescription className="text-foreground">
              {t("map.layerPanel.dotsOffImage", {
                image: summary(selectedOffImage),
              })}
            </AlertDescription>
          </Alert>
        )}
      </div>
      {seriesShown && site && (
        <SeriesImageControl
          site={site}
          target={previewImage ?? null}
          series={series}
          progress={progress}
          archive={candidates}
        />
      )}
      {recountImage && <CountOnShownImage target={recountImage} />}
      {previewImage && !previewImage.candidate.archive && (
        // An archive flight shows its stored count; a live preview would
        // count the automatic image instead.
        <ThresholdPreviewControl target={previewImage} />
      )}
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
  const site = useAppStore((s) =>
    s.dealerships.find((d) => d.id === target.siteId),
  );
  const manualCount = site?.detection?.manualVehicleCount;
  const storedCount = site?.detection
    ? effectiveVehicleCount(site.detection)
    : null;
  const detectionsShown = useMapStore((s) => s.layers.detections);
  const toggleLayer = useMapStore((s) => s.toggleLayer);
  const setUseCountedImage = useMapStore((s) => s.setUseCountedImage);
  const [confirming, setConfirming] = useState(false);
  const concerns = recountConcerns(target.candidate, target.counted);
  const n = (value: number): string => num(value, 3);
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
              resolution: num(resolutionM, 3),
              limit: num(DETECTION_MAX_RESOLUTION_M, 3),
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

  const imageName = imageryCandidateSummary(target.candidate, t, i18n.language);
  return (
    <div>
      {/* It replaces the saved count and the risk: always confirmed. */}
      <Button
        variant="outline"
        size="sm"
        className={PANEL_ACTION_CLASS}
        disabled={target.modelMissing || running}
        onClick={() => setConfirming(true)}
      >
        {running ? <Loader2 className="animate-spin" /> : <Car />}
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
              {storedCount != null
                ? t("map.layerPanel.countOnImageConfirmBody", {
                    name: site?.name ?? "",
                    image: imageName,
                    count: storedCount,
                    formatted: n(storedCount),
                  })
                : t("map.layerPanel.countOnImageConfirmBodyNoCount", {
                    name: site?.name ?? "",
                    image: imageName,
                  })}
            </DialogDescription>
          </DialogHeader>
          {concerns.length > 0 && (
            <Alert variant="warning">
              <AlertDescription className="text-foreground">
                {t("map.layerPanel.countOnImageConfirmConcerns")}
              </AlertDescription>
              <ul className="list-disc space-y-1 pl-4 text-xs">
                {concerns.map((concern) => (
                  <li key={concern}>
                    {t(`map.layerPanel.countOnImageConcern.${concern}`, {
                      counted: target.counted
                        ? imageryFullSummary(target.counted, t, i18n.language)
                        : "",
                      resolution: num(target.candidate.resolutionM, 3),
                      limit: num(DETECTION_MAX_RESOLUTION_M, 3),
                    })}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <p className="text-sm text-muted-foreground">
            {t("map.layerPanel.countOnImageConfirmUndo")}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={() => void count()}>
              <Car />
              {t("map.layerPanel.countOnImageConfirmAction")}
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
          >
            <HailSimSection />
          </Section>
        </>
      }
      footer={
        // Compact export bar at the bottom
        <div className="flex gap-1.5 px-3 py-2">
          <Button
            variant="ghost"
            size="sm"
            className="flex-1"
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
            className="flex-1"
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
