import { isoDate, num } from "@renderer/lib/format";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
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
import type { ImageryCandidate } from "@shared/imagery-sources";
import { useMapStore } from "@renderer/store/mapStore";
import { thresholdPreviewKey, type RecountImage } from "./useMapImagery";
import { ThresholdPreviewControl } from "./ThresholdPreviewControl";
import { SeriesImageControl } from "./SeriesImageControl";
import { sceneOfImage } from "./seriesSteps";
import { useStockSeries } from "@renderer/lib/useStockSeries";
import { sceneCountAt } from "@shared/stock-series";
import { useAppStore } from "@renderer/store/appStore";
import { PANEL_CONTROL_CLASS } from "./panelStyles";
import { CountOnShownImage } from "./CountOnShownImage";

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
export function ImageryVersionSelect({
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
        {/* With an archived image pinned the site's own dots are not
            drawn at all (useSeriesImageVehicles); the stepper says
            whether the image has its own vehicles. */}
        {detectionsShown &&
          selectedOffImage &&
          !previewShown &&
          pinned == null &&
          pinnedArchive == null && (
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
      {previewImage &&
        !previewImage.candidate.archive &&
        !previewImage.uncertain && (
          // An archive flight shows its stored count; a live preview would
          // count the automatic image instead.
          <ThresholdPreviewControl target={previewImage} />
        )}
    </div>
  );
}
