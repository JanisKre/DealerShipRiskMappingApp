import { Fragment, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Layers, MapPin, X } from "lucide-react";
import type {
  AccumulationCluster,
  AnalyzedDealership,
  RiskParameters,
} from "@shared/types";
import {
  computeAccumulationClusters,
  countedVehicles,
  dealershipHailZone,
  haversineKm,
  isCountUnavailable,
} from "@shared/risk-math";
import { capacityUse, type CapacityUse } from "@shared/capacity";
import { declinedCount } from "@shared/review-scope";
import { Button } from "@renderer/components/ui/button";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Progress } from "@renderer/components/ui/progress";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { eur, eurCompact, num, pct } from "@renderer/lib/format";
import { useAppStore } from "@renderer/store/appStore";
import { HailZoneBadge } from "./HailZoneBadge";
import { EstimateMark, NoEalBadge, estimatedShareSuffix } from "./EstimateMark";
import {
  countedNoVehicles,
  ealCoverage,
  estimatedExposure,
  estimateReasons,
  hasEalBasis,
} from "./estimates";
import { TileInfo } from "./TileInfo";

/**
 * Largest distance between two members (km): single linkage chains sites,
 * so an accumulation can span far more than the radius (UW-21).
 */
export function clusterExtentKm(members: AnalyzedDealership[]): number {
  let max = 0;
  for (let i = 0; i < members.length; i++)
    for (let j = i + 1; j < members.length; j++) {
      const a = members[i];
      const b = members[j];
      max = Math.max(max, haversineKm(a.lat, a.lon, b.lat, b.lon));
    }
  return max;
}

/**
 * Share of the capacity per accumulation that is used, with what is left
 * (or by how much it is exceeded) and, where the business type is known for
 * both, the part that is new business.
 */
export function CapacityCell({
  use,
}: Readonly<{ use: CapacityUse }>): React.JSX.Element {
  const { t } = useTranslation();
  const over = use.status === "exhausted";
  return (
    <div className="ml-auto w-24 space-y-1">
      <div
        className={`font-medium tabular-nums ${over ? "text-destructive" : ""}`}
      >
        {pct(use.utilisation)}
      </div>
      <Progress
        value={Math.min(100, use.utilisation * 100)}
        aria-label={t("dashboard.accumulations.capacityUsed", {
          share: pct(use.utilisation),
        })}
        className={
          over ? "[&>[data-slot=progress-indicator]]:bg-destructive" : undefined
        }
      />
      <div className="text-xs font-normal text-muted-foreground">
        {use.remainingEur >= 0
          ? t("dashboard.accumulations.capacityFree", {
              amount: eurCompact(use.remainingEur),
            })
          : t("dashboard.accumulations.capacityOver", {
              amount: eurCompact(-use.remainingEur),
            })}
        {use.boundEur > 0 && use.prospectEur > 0 && (
          <span className="block">
            {t("dashboard.accumulations.capacityProspect", {
              amount: eurCompact(use.prospectEur),
            })}
          </span>
        )}
      </div>
    </div>
  );
}

/** Accumulations shown before "show all". */
const INITIAL_ROWS = 10;

/**
 * Accumulations of two or more located sites, largest exposure first. Also
 * used by the dashboard to leave the tile out when there are none (the KPI
 * already says so). Computed over the whole portfolio, as in the export: an
 * accumulation is physical and reaches beyond any filter (KR-6). `shown`
 * (the filtered sites) only picks which accumulations are listed: those
 * with at least one member among them. Declined sites are in none
 * (`computeAccumulationClusters`).
 */
export function largestAccumulations(
  portfolio: readonly AnalyzedDealership[],
  parameters: RiskParameters,
  shown?: readonly AnalyzedDealership[],
): AccumulationCluster[] {
  const located = portfolio.filter((d) => d.lat != null && d.lon != null);
  const shownIds =
    shown && shown.length !== portfolio.length
      ? new Set(shown.map((d) => d.id))
      : null;
  return computeAccumulationClusters(
    located,
    parameters.accumulationRadiusKm,
    parameters,
  )
    .filter(
      (c) =>
        c.count > 1 &&
        (!shownIds || c.memberIds.some((id) => shownIds.has(id))),
    )
    .sort((a, b) => b.totalExposureEur - a.totalExposureEur);
}

/**
 * "Largest accumulations": locations chained within the accumulation radius
 * (single linkage), largest exposure first. Each row expands into its member
 * locations; "Map" filters the portfolio to the accumulation and fits the map
 * to its members. The loss scenario (exposure × medium scenario damage)
 * replaces the former PML tile.
 */
export function AccumulationClusterTable({
  dealerships,
  portfolio,
  onSelect,
  onShowOnMap,
}: Readonly<{
  /** The sites the filter shows. */
  dealerships: AnalyzedDealership[];
  /** The whole portfolio the accumulations are computed over. */
  portfolio?: AnalyzedDealership[];
  onSelect: (d: AnalyzedDealership) => void;
  onShowOnMap: (cluster: AccumulationCluster) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const activeClusterId = useAppStore((s) => s.filters.clusterId);
  const parameters = useAppStore((s) => s.parameters);
  const setFilters = useAppStore((s) => s.setFilters);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);

  const whole = portfolio ?? dealerships;
  const byId = useMemo(() => new Map(whole.map((d) => [d.id, d])), [whole]);
  const shownIds = useMemo(
    () => new Set(dealerships.map((d) => d.id)),
    [dealerships],
  );
  const filtered = whole.length !== dealerships.length;
  const declined = useMemo(() => declinedCount(whole), [whole]);
  const clusters = useMemo(
    () => largestAccumulations(whole, parameters, dealerships),
    [whole, dealerships, parameters],
  );

  const radius = parameters.accumulationRadiusKm;
  const capacityEur = parameters.accumulationReinsureThresholdEur;
  const visible = showAll ? clusters : clusters.slice(0, INITIAL_ROWS);

  function members(c: AccumulationCluster): AnalyzedDealership[] {
    return c.memberIds
      .map((id) => byId.get(id))
      .filter((d): d is AnalyzedDealership => d != null)
      .sort((a, b) => (b.risk?.exposureEur ?? 0) - (a.risk?.exposureEur ?? 0));
  }

  function toggle(id: string): void {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          {t("dashboard.accumulations.title")}
          <TileInfo
            topic="accumulations"
            label={t("dashboard.accumulations.title")}
            values={{
              radius,
              scenario: pct(parameters.scenarioDamageMedium),
              capacity: eur(capacityEur),
            }}
          />
        </CardTitle>
        <CardDescription>
          {[
            clusters.length > 0
              ? t("dashboard.accumulations.description", {
                  count: clusters.length,
                  radius,
                })
              : "",
            // The basis of the sums, when it is not simply what is shown.
            filtered && clusters.length > 0
              ? t("dashboard.accumulations.wholePortfolio")
              : "",
            declined > 0
              ? t("dashboard.accumulations.declinedNotCounted", {
                  count: declined,
                })
              : "",
          ]
            .filter(Boolean)
            .join(" ") || null}
        </CardDescription>
        {activeClusterId && (
          <div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setFilters({ clusterId: null })}
            >
              <X /> {t("dashboard.accumulations.clearFilter")}
            </Button>
          </div>
        )}
      </CardHeader>
      {clusters.length === 0 && (
        <CardContent>
          <EmptyState
            compact
            icon={Layers}
            title={t("dashboard.accumulations.empty", { radius })}
          />
        </CardContent>
      )}
      {clusters.length > 0 && (
        <CardContent>
          {/* Framed like the location table: one look for data tables. */}
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  {/* Takes the remaining width; `max-w-0` on its cells lets long
                    names and addresses truncate instead of pushing the
                    numeric columns out of view. */}
                  <TableHead className="w-full min-w-48 whitespace-normal">
                    {t("dashboard.accumulations.name")}
                  </TableHead>
                  {/* Secondary columns drop out on narrower tiles so the key
                    figures (exposure, EAL, zone, loss scenario) stay visible
                    without horizontal scrolling. The number of locations
                    goes first (the name says "+ n more"), then the vehicles. */}
                  <TableHead className="hidden @7xl:table-cell text-right">
                    {t("dashboard.locations")}
                  </TableHead>
                  <TableHead className="hidden @6xl:table-cell text-right">
                    {t("common.vehicles")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("dashboard.totalExposure")}
                  </TableHead>
                  {capacityEur > 0 && (
                    <TableHead className="text-right">
                      {t("dashboard.accumulations.capacity")}
                    </TableHead>
                  )}
                  <TableHead className="text-right">
                    {t("dashboard.hailEal")}
                  </TableHead>
                  <TableHead>{t("dashboard.accumulations.maxZone")}</TableHead>
                  <TableHead className="hidden @4xl:table-cell text-right whitespace-normal">
                    {t("dashboard.accumulations.scenario", {
                      share: pct(parameters.scenarioDamageMedium),
                    })}
                  </TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((c, index) => {
                  const list = members(c);
                  const open = expanded.has(c.clusterId);
                  const active = c.clusterId === activeClusterId;
                  const zones = list
                    .map((d) => dealershipHailZone(d)?.zone ?? 0)
                    .filter((z) => z > 0);
                  const maxZone = zones.length ? Math.max(...zones) : 0;
                  // Members still waiting for analysis: the sums are partial,
                  // so they carry "teilweise analysiert" instead of reading as
                  // final (UW-21).
                  const analyzedCount = list.filter((d) => d.risk).length;
                  const pending = analyzedCount < list.length;
                  const sum = (text: string): string =>
                    analyzedCount === 0 ? "–" : text;
                  const estimated = estimatedExposure(list);
                  const coverage = ealCoverage(list);
                  const use = capacityUse(list, capacityEur);
                  const label = list[0]?.name ?? c.clusterId;
                  return (
                    <Fragment key={c.clusterId}>
                      <TableRow
                        data-state={active ? "selected" : undefined}
                        className="cursor-pointer"
                        onClick={() => toggle(c.clusterId)}
                      >
                        <TableCell>
                          <HintButton
                            variant="ghost"
                            size="icon-xs"
                            aria-expanded={open}
                            aria-label={t(
                              open
                                ? "dashboard.accumulations.collapse"
                                : "dashboard.accumulations.expand",
                              { name: label },
                            )}
                            side="right"
                            onClick={(event) => {
                              event.stopPropagation();
                              toggle(c.clusterId);
                            }}
                          >
                            <ChevronRight
                              className={`size-4 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
                            />
                          </HintButton>
                        </TableCell>
                        <TableCell className="max-w-0 font-medium">
                          <span className="mr-2 text-muted-foreground tabular-nums">
                            {index + 1}.
                          </span>
                          {label}
                          {c.count > 1 && (
                            <span className="font-normal text-muted-foreground">
                              {" "}
                              {t("dashboard.accumulations.more", {
                                count: c.count - 1,
                              })}
                            </span>
                          )}
                          {list.length > 1 && (
                            <span className="block text-xs font-normal text-muted-foreground">
                              {t("dashboard.accumulations.extent", {
                                km: num(clusterExtentKm(list), 1),
                              })}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="hidden @7xl:table-cell text-right tabular-nums">
                          {c.count}
                        </TableCell>
                        <TableCell className="hidden @6xl:table-cell text-right tabular-nums">
                          {sum(num(c.totalVehicles))}
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">
                          {sum(
                            `${estimated.share > 0 ? "≈" : ""}${eur(c.totalExposureEur)}`,
                          )}
                          {analyzedCount > 0 &&
                            (estimated.share > 0 || pending) && (
                              <span className="block text-xs font-normal text-muted-foreground">
                                {[
                                  estimatedShareSuffix(t, estimated.share),
                                  pending
                                    ? t("dashboard.accumulations.partial", {
                                        analyzed: analyzedCount,
                                        total: list.length,
                                      })
                                    : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            )}
                        </TableCell>
                        {capacityEur > 0 && (
                          <TableCell className="text-right">
                            {use && analyzedCount > 0 ? (
                              <CapacityCell use={use} />
                            ) : (
                              "–"
                            )}
                          </TableCell>
                        )}
                        <TableCell className="text-right tabular-nums">
                          {analyzedCount > 0 && coverage.withBasis === 0 ? (
                            <NoEalBadge />
                          ) : (
                            sum(eur(c.totalEalEur))
                          )}
                        </TableCell>
                        <TableCell>
                          {maxZone > 0 ? <HailZoneBadge zone={maxZone} /> : "–"}
                        </TableCell>
                        <TableCell className="hidden @4xl:table-cell text-right tabular-nums">
                          {sum(eur(c.natCatKpiEur))}
                        </TableCell>
                        <TableCell className="text-right">
                          {/* Icon only on narrower tiles, so the figures keep
                            their room. */}
                          <HintButton
                            variant="ghost"
                            size="sm"
                            aria-label={t("dashboard.accumulations.showOnMap")}
                            side="left"
                            onClick={(event) => {
                              event.stopPropagation();
                              onShowOnMap(c);
                            }}
                          >
                            <MapPin />
                            <span className="hidden @7xl:inline">
                              {t("dashboard.accumulations.showOnMap")}
                            </span>
                          </HintButton>
                        </TableCell>
                      </TableRow>
                      {open &&
                        list.map((d) => {
                          const zone = dealershipHailZone(d);
                          return (
                            <TableRow
                              key={`${c.clusterId}-${d.id}`}
                              className="cursor-pointer bg-muted/30 text-muted-foreground"
                              onClick={() => onSelect(d)}
                            >
                              <TableCell />
                              <TableCell className="max-w-0 pl-8">
                                <Button
                                  variant="link"
                                  size="inline"
                                  className="block text-left font-normal break-words whitespace-normal text-foreground"
                                  aria-label={t("dashboard.table.openDetails", {
                                    name: d.name,
                                  })}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    onSelect(d);
                                  }}
                                >
                                  {d.name}
                                </Button>
                                {!shownIds.has(d.id) && (
                                  <span className="block text-xs">
                                    {t("dashboard.accumulations.outsideFilter")}
                                  </span>
                                )}
                                {d.address && (
                                  <span className="line-clamp-2 break-words text-xs">
                                    {d.address}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="hidden @7xl:table-cell" />
                              <TableCell className="hidden @6xl:table-cell text-right tabular-nums">
                                {num(countedVehicles(d.detection))}
                              </TableCell>
                              <TableCell className="text-right tabular-nums">
                                {d.risk ? (
                                  <>
                                    <EstimateMark
                                      reasons={estimateReasons(d)}
                                    />
                                    {eur(d.risk.exposureEur)}
                                  </>
                                ) : (
                                  "–"
                                )}
                              </TableCell>
                              {capacityEur > 0 && <TableCell />}
                              <TableCell className="text-right tabular-nums">
                                {!d.risk ? (
                                  "–"
                                ) : hasEalBasis(d) ? (
                                  eur(d.risk.eal)
                                ) : (
                                  <NoEalBadge
                                    zeroCounted={countedNoVehicles(d)}
                                    noImage={isCountUnavailable(d.detection)}
                                  />
                                )}
                              </TableCell>
                              <TableCell>
                                {zone ? (
                                  <HailZoneBadge
                                    zone={zone.zone}
                                    estimated={zone.source === "estimated"}
                                  />
                                ) : (
                                  "–"
                                )}
                              </TableCell>
                              <TableCell className="hidden @4xl:table-cell" />
                              <TableCell />
                            </TableRow>
                          );
                        })}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          {clusters.length > INITIAL_ROWS && (
            <div className="mt-3 flex justify-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowAll((value) => !value)}
              >
                {showAll
                  ? t("dashboard.showLess")
                  : t("dashboard.showAll", { count: clusters.length })}
              </Button>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
