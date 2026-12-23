import { ArrowDown, ArrowUp, GripVertical, X } from "lucide-react";
import type { AccumulationCluster, AnalyzedDealership } from "@shared/types";
import { HintButton } from "@renderer/components/ui/hint-button";
import { AccumulationClusterTable } from "@renderer/components/dashboard/AccumulationClusterTable";
import { DealershipTable } from "@renderer/components/dashboard/DealershipTable";
import { AsIfHistoryPanel } from "@renderer/components/dashboard/AsIfHistoryPanel";
import { PortfolioStockTrendPanel } from "@renderer/components/dashboard/PortfolioStockTrendPanel";
import { SeriesRankingPanel } from "@renderer/components/dashboard/SeriesRankingPanel";
import { HailEnginePanel } from "./HailEnginePanel";
import { HailZoneDistribution } from "@renderer/components/dashboard/HailZoneDistribution";
import { InsightsPanel } from "@renderer/components/dashboard/InsightsPanel";
import { ChangeReportPanel } from "@renderer/components/dashboard/ChangeReportPanel";
import { SummaryCards } from "@renderer/components/dashboard/SummaryCards";
import { TopLocationsChart } from "@renderer/components/dashboard/TopLocationsChart";
import type { DashboardTileId } from "./dashboardTiles";

/** The content of one built-in dashboard tile. */
export function renderTile(
  id: DashboardTileId,
  props: {
    filtered: AnalyzedDealership[];
    dealerships: AnalyzedDealership[];
    onSelect: (d: AnalyzedDealership) => void;
    onShowOnMap: (d: AnalyzedDealership) => void;
    onShowAccumulation: (cluster: AccumulationCluster) => void;
    onShowLocations: (ids: string[]) => void;
    onTableOrder: (ids: string[]) => void;
  },
): React.JSX.Element {
  switch (id) {
    case "summary":
      return (
        <SummaryCards
          dealerships={props.filtered}
          portfolio={props.dealerships}
        />
      );
    case "hailEngine":
      return (
        <HailEnginePanel
          portfolio={props.dealerships}
          onSelect={props.onSelect}
          onShowLocations={props.onShowLocations}
        />
      );
    case "clusters":
      return (
        <AccumulationClusterTable
          dealerships={props.filtered}
          portfolio={props.dealerships}
          onSelect={props.onSelect}
          onShowOnMap={props.onShowAccumulation}
        />
      );
    case "asIf":
      return (
        <AsIfHistoryPanel
          dealerships={props.filtered}
          onSelect={props.onSelect}
        />
      );
    case "stockTrend":
      return <PortfolioStockTrendPanel dealerships={props.filtered} />;
    case "seriesRanking":
      return (
        <SeriesRankingPanel
          dealerships={props.filtered}
          onSelect={props.onSelect}
        />
      );
    case "zones":
      return <HailZoneDistribution dealerships={props.filtered} />;
    case "topLocations":
      return (
        <TopLocationsChart
          dealerships={props.filtered}
          onSelect={props.onSelect}
          onShowOnMap={props.onShowOnMap}
        />
      );
    case "insights":
      return (
        <InsightsPanel
          dealerships={props.filtered}
          portfolio={props.dealerships}
          onSelect={props.onSelect}
          onShowAccumulation={props.onShowLocations}
        />
      );
    case "changes":
      return (
        <ChangeReportPanel
          dealerships={props.filtered}
          onSelect={props.onSelect}
        />
      );
    case "table":
      return (
        <DealershipTable
          dealerships={props.filtered}
          portfolio={props.dealerships}
          onSelect={props.onSelect}
          onShowOnMap={props.onShowOnMap}
          onOrderChange={props.onTableOrder}
        />
      );
  }
}

/** A built-in tile's frame: drag, move and remove controls. */
export function DashboardTile({
  span,
  label,
  dragged,
  onDragStart,
  onDragEnd,
  onDrop,
  onShift,
  first,
  last,
  onRemove,
  t,
  children,
}: Readonly<{
  id: DashboardTileId;
  span: string;
  label: string;
  dragged: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDrop: () => void;
  /** Moves the tile one place earlier (-1) or later (1). */
  onShift: (step: -1 | 1) => void;
  first: boolean;
  last: boolean;
  onRemove: () => void;
  t: (key: string) => string;
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <section
      className={`group relative flex min-w-0 flex-col [&>:last-child]:flex-1 ${span} ${dragged ? "opacity-50" : ""}`}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
      aria-label={label}
    >
      {/* Sits in the gap above the tile, not inside it, so it covers
          neither the tile title nor the KPI icons. Transparent rather than
          invisible while idle: the remove button stays reachable with Tab
          and the toolbar shows as soon as it has keyboard focus. */}
      <div className="pointer-events-none absolute -top-5 right-3 z-20 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <span
          aria-hidden
          className="pointer-events-auto cursor-grab rounded-md border bg-background p-0.5 text-muted-foreground shadow-sm"
        >
          <GripVertical className="size-4" />
        </span>
        <HintButton
          type="button"
          variant="outline"
          size="icon-xs"
          className="pointer-events-auto bg-background"
          onClick={() => onShift(-1)}
          disabled={first}
          aria-label={`${t("dashboard.moveTileEarlier")}: ${label}`}
        >
          <ArrowUp className="size-3.5" />
        </HintButton>
        <HintButton
          type="button"
          variant="outline"
          size="icon-xs"
          className="pointer-events-auto bg-background"
          onClick={() => onShift(1)}
          disabled={last}
          aria-label={`${t("dashboard.moveTileLater")}: ${label}`}
        >
          <ArrowDown className="size-3.5" />
        </HintButton>
        <HintButton
          type="button"
          variant="outline"
          size="icon-xs"
          className="pointer-events-auto bg-background"
          onClick={onRemove}
          aria-label={`${t("dashboard.removeTile")}: ${label}`}
        >
          <X className="size-3.5" />
        </HintButton>
      </div>
      {children}
    </section>
  );
}
