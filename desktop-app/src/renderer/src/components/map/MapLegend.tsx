import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronRight, Info, Satellite } from "lucide-react";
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
import { imageryDisplayName } from "@renderer/lib/imageryFormat";
import {
  CONFIDENCE_BANDS,
  DETECTION_COLORS,
} from "@renderer/lib/detectionDisplay";
import { useMapStore } from "@renderer/store/mapStore";

const HAIL_ZONES = [1, 2, 3, 4, 5, 6] as const;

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
  showImagery = false,
  showClusterNote = false,
  buildings,
  roofMask,
  present,
}: Readonly<{
  /** Metadata at the map centre; null while the first lookup is pending. */
  imagery?: ImagerySelection | null;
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
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const detectionDisplay = useMapStore((s) => s.detectionDisplay);
  const byConfidence = detectionDisplay.color === "confidence";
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

  return (
    <div className="pointer-events-auto flex max-h-full min-h-0 w-full flex-col rounded-lg border bg-card shadow-lg">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        aria-expanded={open}
      >
        <Info className="size-4" />
        {t("map.legend.title")}
        {open ? (
          <ChevronDown className="size-3.5 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-3.5 text-muted-foreground" />
        )}
      </button>
      {open && (
        <div className="min-h-0 space-y-2 overflow-y-auto border-t px-3 py-2.5 text-xs">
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
              <div className="col-span-2 text-muted-foreground">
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
                color={DETECTION_COLORS[detectionDisplay.color]}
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
              <BuildingSources state={buildings} />
              {roofMask && (
                <div className="mt-1 text-muted-foreground">
                  {t("map.legend.buildingRemoved", { count: roofMask.removed })}
                </div>
              )}
            </LegendGroup>
          )}
          {showImagery && (
            <div className="border-t pt-2">
              <ImageryDetails selection={imagery ?? null} />
            </div>
          )}
        </div>
      )}
    </div>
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
}: Readonly<{ selection: ImagerySelection | null }>): React.JSX.Element {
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
  // dateStyle "medium" is unambiguous in every UI language (no 02/04 vs 04/02).
  const formatDate = (iso: string): string =>
    new Intl.DateTimeFormat(i18n.language, {
      dateStyle: "medium",
      timeZone: "UTC",
    }).format(new Date(`${iso}T00:00:00Z`));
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
          <span
            className={cn("font-semibold", stale && "text-warning-foreground")}
          >
            {chosen.capturedAt
              ? formatDate(chosen.capturedAt)
              : t("map.legend.imageryUnknown")}
          </span>
          {stale && (
            <span className="text-warning-foreground">
              {" "}
              ({t("map.legend.imageryAge", { count: ageYears })})
            </span>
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
      <details className="mt-1 rounded-md border bg-muted/20">
        <summary className="cursor-pointer px-2 py-1.5 text-[11px] font-medium text-muted-foreground">
          {t("map.legend.imageryMoreDetails")}
        </summary>
        <div className="space-y-1 border-t px-2 py-2">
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
          <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
            {t("map.legend.imageryHint")}
          </p>
        </div>
      </details>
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
        muted && "text-muted-foreground opacity-60",
      )}
    >
      <span
        // Keeps its colour in Windows contrast themes (globals.css).
        data-color-key
        className={cn(
          "shrink-0",
          dot ? "size-2 rounded-full" : "size-3 rounded-sm",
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
        muted && "text-muted-foreground opacity-60",
      )}
    >
      <span aria-hidden className="relative mx-0.5 inline-flex shrink-0">
        <span
          className="size-2.5 -rotate-45 border-2 border-card bg-muted-foreground shadow-sm"
          style={{ borderRadius: "50% 50% 50% 0" }}
        />
        {hollow && (
          <span className="absolute -right-1.5 -top-1.5 flex size-2.5 items-center justify-center rounded-full border border-card bg-primary text-[7px] font-bold leading-none text-primary-foreground">
            +
          </span>
        )}
      </span>
      {label}
    </div>
  );
}
