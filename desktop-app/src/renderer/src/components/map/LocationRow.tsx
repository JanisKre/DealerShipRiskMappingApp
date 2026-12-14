import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ChevronRight, Loader2, ShieldCheck, Users } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { dealershipHailZone } from "@shared/risk-math";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { HintButton } from "@renderer/components/ui/hint-button";
import { HailZoneBadge } from "@renderer/components/dashboard/HailZoneBadge";
import { NoEalBadge } from "@renderer/components/dashboard/EstimateMark";
import { countedNoVehicles, hasEalBasis } from "@shared/estimates";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { cn } from "@renderer/lib/utils";
import { eur, num } from "@renderer/lib/format";

/** One row of the map's location list. */

/** A row including derived relationship info relative to the selected subject. */
export interface Row {
  d: AnalyzedDealership;
  /** Distance to the subject in km — null if nothing is selected or the row itself is the subject. */
  distanceKm: number | null;
  sameGroup: boolean;
  inRadius: boolean;
}

/** Neighbor summary text (avoids nested ternaries in JSX). */
export function neighborSummaryText(
  t: TFunction,
  count: number,
  radius: number,
  /** The selected site: the line is about it, not about the list. */
  name: string,
): string {
  if (count === 0)
    return t("map.locationsPanel.neighborSummary.none", { radius, name });
  if (count === 1)
    return t("map.locationsPanel.neighborSummary.one", { radius, name });
  return t("map.locationsPanel.neighborSummary.other", {
    count,
    radius,
    name,
  });
}

/** A clickable location row with its hail zone badge and relationship badges. */
export function LocationRow({
  row,
  selected,
  analyzing,
  batchRunning,
  showBusiness,
  onSelect,
  onOpenDetails,
  selectMode = false,
  checked = false,
  onToggleCheck,
  matchHint,
}: Readonly<{
  row: Row;
  selected: boolean;
  /** The analysis of this location is running right now. */
  analyzing: boolean;
  /** A batch analysis is running (rows without a result are queued). */
  batchRunning: boolean;
  /** Business chips only help when the portfolio mixes both types. */
  showBusiness: boolean;
  onSelect: (id: string) => void;
  onOpenDetails: (id: string) => void;
  selectMode?: boolean;
  checked?: boolean;
  onToggleCheck?: (id: string) => void;
  /** Where a search found the row when not in its name (address, note…). */
  matchHint?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const { d, distanceKm, sameGroup, inRadius } = row;
  const hailZone = dealershipHailZone(d);

  return (
    <li
      data-row-id={d.id}
      className={cn("flex items-stretch", selected && "bg-accent")}
    >
      {selectMode && (
        <label className="flex shrink-0 items-center pl-2.5">
          <Checkbox
            checked={checked}
            onCheckedChange={() => onToggleCheck?.(d.id)}
            aria-label={t("map.locationsPanel.selectFor", { name: d.name })}
          />
        </label>
      )}
      {/* Selection button (fills the row) */}
      <Button
        type="button"
        variant="ghost"
        className={cn(
          // select-none: a click on the name must not highlight its text.
          "h-auto min-w-0 flex-1 select-none items-start justify-start gap-2 whitespace-normal rounded-none px-2.5 py-2 text-left font-normal hover:bg-accent/60",
          FOCUS_RING_INSET,
        )}
        onClick={() => (selectMode ? onToggleCheck?.(d.id) : onSelect(d.id))}
        aria-pressed={selectMode ? checked : selected}
      >
        <div className="min-w-0 flex-1">
          {/* Full width for the name, two lines before it is cut (MAP-02). */}
          <div className="line-clamp-2 font-medium break-words">{d.name}</div>
          {matchHint && (
            <div className="line-clamp-2 text-xs break-words text-muted-foreground">
              {matchHint}
            </div>
          )}
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            {/* The zone as the table's badge: text, not only a color. */}
            {hailZone != null && (
              <HailZoneBadge
                zone={hailZone.zone}
                estimated={hailZone.source === "estimated"}
              />
            )}
            {analyzing ? (
              <>
                <PendingSpinner pending />
                {t("map.locationsPanel.analyzing")}
              </>
            ) : !d.risk ? (
              t(
                batchRunning
                  ? "map.locationsPanel.pending"
                  : "map.locationsPanel.notAnalyzed",
              )
            ) : hasEalBasis(d) ? (
              t("map.locationsPanel.ealValue", { value: eur(d.risk.eal) })
            ) : (
              // No EAL basis (never counted, or no vehicles counted): the
              // row still reads "Hail EAL …" like the others (MAP-03), with
              // the Dashboard table's badge in place of the figure (UI-12);
              // its tooltip says why there is no EAL and what to do.
              <>
                {t("map.locationsPanel.ealLabel")}
                <NoEalBadge
                  className="px-1.5 py-0"
                  zeroCounted={countedNoVehicles(d)}
                />
              </>
            )}
          </div>
          <div className="mt-1 flex flex-wrap gap-1 empty:hidden">
            {d.group && (
              <Chip>
                <Users className="size-3" />
                {d.group}
              </Chip>
            )}
            {showBusiness && d.insured && (
              <Chip>
                <ShieldCheck className="size-3" />
                {t("map.locationsPanel.insuredChip")}
              </Chip>
            )}
            {d.boundary?.source === "synthetic" && (
              <Chip warning>{t("ui.fallbackBoundary")}</Chip>
            )}
            {sameGroup && (
              <Chip accent>{t("map.locationsPanel.sameGroupChip")}</Chip>
            )}
            {/* The distance only matters inside the accumulation radius;
                hundreds of km under every row were noise (MAP-01). */}
            {inRadius && distanceKm != null && (
              <Chip accent>
                {t("map.locationsPanel.inRadiusDistanceChip", {
                  distance: num(distanceKm, 1),
                })}
              </Chip>
            )}
          </div>
        </div>
      </Button>
      {/* Open details (separate button, not nested) — hidden while selecting */}
      {!selectMode && (
        <HintButton
          type="button"
          size="icon-xs"
          variant="ghost"
          side="left"
          className="mr-1 self-center text-muted-foreground"
          onClick={() => onOpenDetails(d.id)}
          aria-label={t("map.locationsPanel.viewDetailsFor", {
            name: d.name,
          })}
        >
          <ChevronRight />
        </HintButton>
      )}
    </li>
  );
}

/** Right side of the row: spinner while the analysis is running. */
function PendingSpinner({
  pending,
}: Readonly<{
  pending: boolean;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  if (!pending) return null;
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <Loader2 className="size-3.5 animate-spin" />
      </TooltipTrigger>
      <TooltipContent side="left">
        {t("map.locationsPanel.analyzing")}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Small info badge under the row; `accent` marks a relationship to the
 * selected location, `warning` a fallback boundary.
 */
function Chip({
  children,
  accent,
  warning,
}: Readonly<{
  children: React.ReactNode;
  accent?: boolean;
  warning?: boolean;
}>): React.JSX.Element {
  return (
    <Badge
      variant={warning ? "warning" : accent ? "outline" : "secondary"}
      className="gap-0.5 px-1.5 py-0 font-normal"
    >
      {children}
    </Badge>
  );
}

/** Keyboard focus ring for raw buttons (spec: same as the `Button` ring). */
export const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
/** Inset variant for full-width rows, whose outer edge the list clips. */
export const FOCUS_RING_INSET =
  "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50";
