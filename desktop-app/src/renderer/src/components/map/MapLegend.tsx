import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { List, Satellite } from "lucide-react";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { isoDate } from "@renderer/lib/format";
import { hailZoneColor } from "@renderer/lib/riskColor";
import { cn } from "@renderer/lib/utils";
import { boundarySourceLabel } from "@renderer/lib/boundarySource";
import { sourceColor, sourceDashArray } from "./BoundaryLayer";
import { BUILDING_OVERLAY_COLOR } from "./BuildingLayer";
import type { BuildingOverlayState } from "./useBuildingOverlay";
import { buildingSourceLines } from "@renderer/lib/buildingSources";
import type { BoundarySource } from "@shared/types";
import type { LegendPresence } from "@renderer/lib/legendPresence";
import {
  IMAGERY_STALE_AFTER_YEARS,
  imageryAgeYears,
  satelliteSensorName,
} from "@shared/imagery-metadata";
import type { ImagerySelection } from "@shared/imagery-sources";
import {
  imageryDisplayName,
  imageryGapLines,
} from "@renderer/lib/imageryFormat";
import {
  CONFIDENCE_BANDS,
  detectionColor,
} from "@renderer/lib/detectionDisplay";
import { useMapStore } from "@renderer/store/mapStore";
import { Badge } from "@renderer/components/ui/badge";
import { MapCard } from "./MapCard";

const HAIL_ZONES = [1, 2, 3, 4, 5, 6] as const;

/**
 * An entry not in view: its label turns muted, its swatch steps back only a
 * little — dark zone and vehicle colours vanished on the dark card at 40 %.
 */
const MUTED_SWATCH = "opacity-55 dark:opacity-75";

/** Sources the current boundary engine produces, in cascade order. */
const CURRENT_SOURCES: BoundarySource[] = [
  "alkis",
  "aerial",
  "osm",
  "synthetic",
];

/**
 * Map legend: hail zone scale, boundary sources, vehicle classes and the
 * satellite image metadata, with the key facts on the first level and
 * further details behind a second expandable level.
 */
export function MapLegend({
  imagery,
  otherLevelShown = false,
  showImagery = false,
  showClusterNote = false,
  buildings,
  roofMask,
  present: presentProp,
  narrow = false,
  foldWhen = false,
  onOpenChange,
}: Readonly<{
  /** Metadata at the map centre; null while the first lookup is pending. */
  imagery?: ImagerySelection | null;
  /** The vehicles were counted at a deeper zoom level than the one drawn. */
  otherLevelShown?: boolean;
  /** Whether the satellite basemap is active (the section is hidden otherwise). */
  showImagery?: boolean;
  /** Accumulation clusters are shown: explain their opacity. */
  showClusterNote?: boolean;
  /** The roof-mask building layer is on: its footprints and their sources. */
  buildings?: BuildingOverlayState;
  /** Roof mask of the selected site's count (absent: none or no site). */
  roofMask?: { removed: number };
  /**
   * What the locations in view show. Entries they don't use are greyed out;
   * older boundary sources are listed only then. Undefined: nothing greyed.
   */
  present?: LegendPresence;
  /**
   * The map is narrow (assistant open): the legend folds when the map gets
   * narrow, so the column does not cover the map, and spans the column.
   */
  narrow?: boolean;
  /** The layer panel is open: the legend folds, so both never cover the map. */
  foldWhen?: boolean;
  onOpenChange?: (open: boolean) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (narrow || foldWhen) setOpen(false);
  }, [narrow, foldWhen]);
  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);
  let present = presentProp;
  const detectionDisplay = useMapStore((s) => s.detectionDisplay);
  const byConfidence = detectionDisplay.color === "confidence";
  // Nothing in view at all (zoomed into an empty area): a key in which every
  // entry is greyed reads as disabled, so then nothing is greyed.
  if (
    present &&
    present.hailZones.length === 0 &&
    present.business.length === 0 &&
    present.boundarySources.length === 0 &&
    !present.vehicles
  )
    present = undefined;
  // Vehicles are listed the way the map draws them: dots or box outlines.
  const vehicleMark = {
    dot: detectionDisplay.shape === "dot",
    outline: detectionDisplay.shape !== "dot",
    muted: present != null && !present.vehicles,
  };
  const boundarySources = present?.boundarySources ?? [];
  const absent = {
    zone: (zone: number) =>
      present != null && !present.hailZones.includes(zone),
    business: (type: "existing" | "new") =>
      present != null && !present.business.includes(type),
    source: (source: BoundarySource) =>
      present != null && !boundarySources.includes(source),
  };
  // Boundaries from engines that no longer exist keep their colour, so they
  // are explained only while such a boundary is on the map.
  const automaticSources = [
    ...CURRENT_SOURCES,
    ...boundarySources.filter(
      (s) => s !== "manual" && !CURRENT_SOURCES.includes(s),
    ),
  ];
  // The grey hint only when something is greyed.
  const anyMuted =
    HAIL_ZONES.some((zone) => absent.zone(zone)) ||
    absent.business("existing") ||
    absent.business("new") ||
    absent.source("manual") ||
    automaticSources.some((source) => absent.source(source)) ||
    vehicleMark.muted;

  return (
    <MapCard
      // A plain list icon: ⓘ is the app's clickable explanation.
      icon={<List />}
      title={t("map.legend.title")}
      open={open}
      onOpenChange={setOpen}
      // Folded, only as wide as its header; open, the column's width.
      className={open ? undefined : "w-auto"}
      detailsClassName="space-y-2.5 text-xs"
      details={
        <>
          {anyMuted && (
            <p className="text-muted-foreground">{t("map.legend.greyHint")}</p>
          )}
          <LegendGroup title={t("map.legend.risk")}>
            {HAIL_ZONES.map((zone) => (
              <LegendRow
                key={zone}
                color={hailZoneColor(zone)}
                label={t("dashboard.zoneShort", { zone })}
                muted={absent.zone(zone)}
              />
            ))}
            {showClusterNote && (
              <div className="col-span-2 mt-0.5 text-muted-foreground">
                {t("ui.opacityEalShare")}
              </div>
            )}
          </LegendGroup>
          <LegendGroup title={t("map.legend.business")} single>
            <BusinessLegendRow
              hollow={false}
              label={t("map.legend.existingBusiness")}
              muted={absent.business("existing")}
            />
            <BusinessLegendRow
              hollow
              label={t("map.legend.newBusiness")}
              muted={absent.business("new")}
            />
          </LegendGroup>
          <LegendGroup title={t("map.legend.boundarySource")} single>
            {/* A boundary someone edited is drawn as manual whatever its
                source was; every other boundary in its source's colour. */}
            <LegendRow
              color={sourceColor("manual")}
              label={t("map.legend.boundaryManual")}
              outline
              muted={absent.source("manual")}
            />
            <div className="mt-1 text-muted-foreground">
              {t("map.legend.boundaryAutomatic")}
            </div>
            {automaticSources.map((source) => (
              <LegendRow
                key={source}
                color={sourceColor(source)}
                label={boundarySourceLabel(t, source)}
                outline
                dashed={sourceDashArray(source) != null}
                muted={absent.source(source)}
              />
            ))}
          </LegendGroup>
          <LegendGroup
            title={t(
              byConfidence
                ? "map.legend.vehiclesByConfidence"
                : "map.legend.vehicles",
            )}
          >
            {byConfidence ? (
              CONFIDENCE_BANDS.map((band, i) => (
                <LegendRow
                  key={band.key}
                  color={band.color}
                  // A band ends where the one above it starts.
                  label={t(`map.legend.confidence.${band.key}`, {
                    min: Math.round(band.min * 100),
                    max: Math.round((CONFIDENCE_BANDS[i - 1]?.min ?? 1) * 100),
                  })}
                  {...vehicleMark}
                />
              ))
            ) : (
              <LegendRow
                // Not "confidence" here, so the score does not matter.
                color={detectionColor(detectionDisplay.color, 1)}
                label={t("map.legend.carCategory")}
                {...vehicleMark}
              />
            )}
          </LegendGroup>
          {buildings && (
            <LegendGroup title={t("map.legend.buildings")} single>
              <LegendRow
                color={BUILDING_OVERLAY_COLOR}
                label={t("map.legend.buildingRoof")}
                outline
              />
              <LegendRow
                color={BUILDING_OVERLAY_COLOR}
                label={t("map.legend.buildingParking")}
                outline
                dashed
              />
              {buildings.overlay?.buildings.some(
                (b) => b.role === "canopy",
              ) && (
                <LegendRow
                  color={BUILDING_OVERLAY_COLOR}
                  label={t("map.legend.buildingCanopy")}
                  outline
                  dashed
                />
              )}
              <Disclosure
                title={t("map.legend.buildingDetails")}
                className="mt-1 text-xs"
                contentClassName="p-2"
              >
                <BuildingSources state={buildings} />
                {roofMask && (
                  <div className="mt-1 text-muted-foreground">
                    {t("map.legend.buildingRemoved", {
                      count: roofMask.removed,
                    })}
                  </div>
                )}
              </Disclosure>
            </LegendGroup>
          )}
          {showImagery && (
            <div className="border-t pt-2.5">
              <ImageryDetails
                selection={imagery ?? null}
                otherLevelShown={otherLevelShown}
              />
            </div>
          )}
        </>
      }
    />
  );
}

/** How many footprints are drawn, from which sources, and what is missing. */
function BuildingSources({
  state,
}: Readonly<{ state: BuildingOverlayState }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="mt-1 space-y-0.5 text-muted-foreground">
      {buildingSourceLines(state, t).map((line) => (
        <div key={line}>{line}</div>
      ))}
    </div>
  );
}

/** Source, capture metadata and selection reason of the image at the map centre. */
function ImageryDetails({
  selection,
  otherLevelShown,
}: Readonly<{
  selection: ImagerySelection | null;
  otherLevelShown: boolean;
}>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const title = (
    <div className="mb-1 flex items-center gap-1 font-semibold text-muted-foreground">
      <Satellite className="size-3.5" />
      {t("map.legend.imageryTitle")}
    </div>
  );

  if (!selection) {
    return (
      <div>
        {title}
        <div className="text-muted-foreground">
          {t("map.legend.imageryLoading")}
        </div>
      </div>
    );
  }
  const chosen = selection.chosen;

  // Non-breaking space keeps value and unit on one line in the narrow legend.
  const meters = (value: number): string =>
    `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format(value)}\u00a0m`;
  const formatDate = (iso: string): string => isoDate(iso.slice(0, 10));
  const ageYears = chosen.capturedAt
    ? imageryAgeYears(chosen.capturedAt)
    : null;
  const stale = ageYears != null && ageYears >= IMAGERY_STALE_AFTER_YEARS;
  const esri =
    chosen.kind === "esri" || chosen.kind === "esri-wayback"
      ? chosen.esri
      : undefined;
  const sensor = esri ? satelliteSensorName(esri.description) : null;
  const resolution =
    chosen.resolutionM == null
      ? null
      : esri?.mosaicResolutionM != null &&
          esri.mosaicResolutionM !== chosen.resolutionM
        ? t("map.legend.imageryResolutionMosaic", {
            native: meters(chosen.resolutionM),
            mosaic: meters(esri.mosaicResolutionM),
          })
        : meters(chosen.resolutionM);
  const zoomRange =
    esri?.minZoom != null && esri.maxZoom != null
      ? t("map.legend.imageryZoomRange", {
          zoom: chosen.zoom,
          min: esri.minZoom,
          max: esri.maxZoom,
        })
      : String(chosen.zoom);
  const alternatives = selection.candidates.filter((c) => c.id !== chosen.id);

  return (
    <div>
      {title}
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
        <MetaRow label={t("map.legend.imageryDate")}>
          <span className="font-semibold">
            {chosen.capturedAt
              ? formatDate(chosen.capturedAt)
              : t("map.legend.imageryUnknown")}
          </span>
          {stale && (
            <Badge variant="warning" className="ml-1 align-middle">
              {t("map.legend.imageryAge", { count: ageYears })}
            </Badge>
          )}
        </MetaRow>
        <MetaRow label={t("map.legend.imagerySourceLabel")}>
          {imageryDisplayName(chosen, t, i18n.language)}
        </MetaRow>
      </dl>
      {selection.fallbackFrom && (
        <p className="mt-1 text-muted-foreground">
          {t("map.legend.imageryOwnSourceGap", {
            name: selection.fallbackFrom.label,
          })}
        </p>
      )}
      {imageryGapLines(selection, t, i18n.language, "shown").map((line) => (
        <p key={line} className="mt-1 text-muted-foreground">
          {line}
        </p>
      ))}
      {otherLevelShown && (
        <p className="mt-1 text-muted-foreground">
          {t("map.legend.imageryOtherLevel")}
        </p>
      )}
      <Disclosure
        title={t("map.legend.imageryMoreDetails")}
        className="mt-1.5 text-xs"
        contentClassName="space-y-1 p-2"
      >
        <div className="space-y-1">
          {chosen.kind === "custom" ? (
            <p className="text-muted-foreground">
              {t("map.legend.imageryNoMetadataWms")}
            </p>
          ) : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
              {esri?.source && (
                <MetaRow label={t("map.legend.imagerySource")}>
                  {esri.source}
                </MetaRow>
              )}
              {esri?.description && esri.description !== esri.collection && (
                <MetaRow
                  label={t(
                    sensor
                      ? "map.legend.imagerySensor"
                      : "map.legend.imageryDescription",
                  )}
                >
                  {sensor
                    ? `${sensor} (${esri.description})`
                    : esri.description}
                </MetaRow>
              )}
              {resolution && (
                <MetaRow label={t("map.legend.imageryResolution")}>
                  {resolution}
                </MetaRow>
              )}
              {esri?.accuracyM != null && (
                <MetaRow label={t("map.legend.imageryAccuracy")}>
                  {`±\u00a0${meters(esri.accuracyM)}`}
                </MetaRow>
              )}
              <MetaRow label={t("map.legend.imageryZoom")}>{zoomRange}</MetaRow>
              {chosen.dateSource !== "none" && (
                <MetaRow label={t("map.legend.imageryDateSource")}>
                  {t(`map.legend.imageryDateSources.${chosen.dateSource}`)}
                </MetaRow>
              )}
              {chosen.wayback && (
                <MetaRow label={t("map.legend.imageryWaybackVersion")}>
                  {formatDate(chosen.wayback.publishedAt)}
                </MetaRow>
              )}
              {esri?.release && (
                <MetaRow label={t("map.legend.imageryRelease")}>
                  {esri.release}
                </MetaRow>
              )}
              {chosen.kind === "state-dop" && (
                <MetaRow label={t("map.legend.imageryAttribution")}>
                  {chosen.attribution}
                </MetaRow>
              )}
              <MetaRow label={t("map.legend.imagerySelection")}>
                {t(`map.legend.imageryReasons.${selection.reason}`)}
              </MetaRow>
            </dl>
          )}
          {alternatives.length > 0 && (
            <div className="mt-1">
              <div className="text-muted-foreground">
                {t("map.legend.imageryAlternatives")}
              </div>
              <ul className="space-y-0.5">
                {alternatives.map((c) => (
                  <li key={c.id} className="break-words">
                    {c.label}:{" "}
                    {c.capturedAt
                      ? formatDate(c.capturedAt)
                      : t("map.legend.imageryUnknown")}
                    {c.resolutionM != null && ` · ${meters(c.resolutionM)}`}
                    {c.note && (
                      <span className="text-muted-foreground"> ({c.note})</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-1 leading-snug text-muted-foreground">
            {t("map.legend.imageryHint")}
          </p>
        </div>
      </Disclosure>
    </div>
  );
}

function MetaRow({
  label,
  children,
}: Readonly<{ label: string; children: React.ReactNode }>): React.JSX.Element {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

function LegendGroup({
  title,
  children,
  single,
}: Readonly<{
  title: string;
  children: React.ReactNode;
  /** One entry per row instead of two columns. */
  single?: boolean;
}>): React.JSX.Element {
  return (
    <div>
      <div className="mb-1 font-semibold text-muted-foreground">{title}</div>
      <div
        className={cn(
          "grid gap-x-3 gap-y-0.5",
          single ? "grid-cols-1" : "grid-cols-2",
        )}
      >
        {children}
      </div>
    </div>
  );
}

function LegendRow({
  color,
  label,
  outline,
  dot,
  dashed,
  muted,
}: Readonly<{
  color: string;
  label: string;
  outline?: boolean;
  dot?: boolean;
  /** Outline drawn dashed on the map (the fallback circle). */
  dashed?: boolean;
  /** Not on the map right now: listed for reference, visually stepped back. */
  muted?: boolean;
}>): React.JSX.Element {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5",
        muted && "text-muted-foreground",
      )}
    >
      <span
        // Keeps its colour in Windows contrast themes (globals.css).
        data-color-key
        className={cn(
          "shrink-0",
          dot ? "size-2 rounded-full" : "size-3 rounded-sm",
          muted && MUTED_SWATCH,
        )}
        style={
          outline
            ? {
                border: `2px ${dashed ? "dashed" : "solid"} ${color}`,
                backgroundColor: `${color}33`,
              }
            : { backgroundColor: color }
        }
      />
      {label}
    </div>
  );
}

/** Mini pin as on the map: new business carries the "+" badge. */
function BusinessLegendRow({
  hollow,
  label,
  muted,
}: Readonly<{
  hollow: boolean;
  label: string;
  muted?: boolean;
}>): React.JSX.Element {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5",
        muted && "text-muted-foreground",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "relative mx-0.5 inline-flex shrink-0",
          muted && MUTED_SWATCH,
        )}
      >
        <span
          className="size-2.5 -rotate-45 border-2 border-card bg-muted-foreground shadow-sm"
          style={{ borderRadius: "50% 50% 50% 0" }}
        />
        {hollow && (
          <span className="absolute -right-1.5 -top-1.5 size-2.5 rounded-full border border-card bg-primary" />
        )}
      </span>
      {label}
    </div>
  );
}
