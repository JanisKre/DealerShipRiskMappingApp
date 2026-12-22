import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { dealershipHailZone } from "@shared/risk-math";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import { eur } from "@renderer/lib/format";
import { Button } from "@renderer/components/ui/button";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Progress } from "@renderer/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { DeclinedBadge, EstimateMark } from "./EstimateMark";
import { ealCoverage, estimateReasons, hasEalBasis } from "./estimates";
import { HailZoneBadge } from "./HailZoneBadge";
import { TileInfo } from "./TileInfo";

const TOP_N = 10;

/**
 * Top locations by hail EAL as a ranked bar list. The EAL (EUR) separates
 * locations that tie on hail zone, which the old 0–100 score ranking could
 * not. Clicking a row opens the detail dialog; the pin opens the map.
 */
export function TopLocationsChart({
  dealerships,
  onSelect,
  onShowOnMap,
}: Readonly<{
  dealerships: AnalyzedDealership[];
  onSelect: (d: AnalyzedDealership) => void;
  onShowOnMap: (d: AnalyzedDealership) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const top = useMemo(
    () =>
      dealerships
        .filter((d) => hasEalBasis(d) && (d.risk?.eal ?? 0) > 0)
        .sort((a, b) => (b.risk?.eal ?? 0) - (a.risk?.eal ?? 0))
        .slice(0, TOP_N),
    [dealerships],
  );
  const max = top[0]?.risk?.eal ?? 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5 text-base">
          {t("dashboard.topLocations.title")}
          <TileInfo
            topic="topLocations"
            label={t("dashboard.topLocations.title")}
          />
        </CardTitle>
        <CardDescription>
          {t("dashboard.topLocations.description", {
            count: Math.max(top.length, 1),
          })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {top.length === 0 ? (
          <EmptyState
            className="p-6"
            title={
              ealCoverage(dealerships).withBasis === 0 &&
              dealerships.some((d) => d.risk)
                ? t("dashboard.topLocations.emptyNoCount")
                : t("dashboard.topLocations.empty")
            }
          />
        ) : (
          <ol className="space-y-1">
            {top.map((d, index) => {
              const eal = d.risk?.eal ?? 0;
              const zone = dealershipHailZone(d);
              return (
                <li key={d.id} className="group flex items-center gap-1">
                  {/* One line per location (rank, name, amount, zone) with the
                      bar under it. The name truncates; the tooltip holds the
                      full name, since Electron shows no native `title`. */}
                  <Tooltip delayDuration={300}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        onClick={() => onSelect(d)}
                        className="grid h-auto min-w-0 flex-1 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center justify-normal gap-x-2 gap-y-1 px-2 py-1.5 text-left font-normal"
                      >
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {index + 1}
                        </span>
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate">{d.name}</span>
                          <DeclinedBadge d={d} />
                        </span>
                        <span className="text-right font-medium whitespace-nowrap tabular-nums">
                          <EstimateMark reasons={estimateReasons(d)} />
                          {eur(eal)}
                        </span>
                        {/* Second line: the bar, with the zone badge under
                            the amount, so the name keeps the first line. */}
                        <span />
                        <Progress
                          aria-hidden
                          value={max > 0 ? (eal / max) * 100 : 0}
                          className="h-1.5 bg-muted"
                        />
                        <span className="flex justify-end">
                          {zone && (
                            <HailZoneBadge
                              zone={zone.zone}
                              estimated={zone.source === "estimated"}
                            />
                          )}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top" align="start">
                      {d.name}
                    </TooltipContent>
                  </Tooltip>
                  <HintButton
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onShowOnMap(d)}
                    aria-label={`${t("ui.showOnMap")}: ${d.name}`}
                    side="left"
                    className="text-muted-foreground hover:text-primary"
                  >
                    <MapPin className="size-4" />
                  </HintButton>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
