import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import type {
  AccumulationCluster,
  AnalyzedDealership,
  RiskParameters,
} from "@shared/types";
import {
  computeAccumulationClusters,
  dealershipHailZone,
} from "@shared/risk-math";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import {
  businessType,
  locationStatus,
  useAppStore,
  type LocationStatus,
  type PortfolioFilters,
} from "@renderer/store/appStore";
import {
  ensureDecisionState,
  useDecisionStore,
} from "@renderer/store/decisionStore";
import { protectionState, type ProtectionState } from "@shared/site-questions";

const PROTECTION_STATES: ProtectionState[] = [
  "seen",
  "notSeen",
  "unclear",
  "unanswered",
];

/** Hail protection from the site questions, read with the measured thresholds. */
function protectionOf(d: AnalyzedDealership): ProtectionState {
  return protectionState(d.siteAnswers, useDecisionStore.getState().thresholds);
}

/** Zone filter value of a location ("none" while it has no zone yet). */
function zoneKey(d: AnalyzedDealership): number | "none" {
  return dealershipHailZone(d)?.zone ?? "none";
}

function statusMatches(d: AnalyzedDealership, status: LocationStatus): boolean {
  if (status === "review") return d.boundary?.reviewRequired === true;
  return locationStatus(d) === status;
}

/** Counts per hail zone and per processing state, for the filter options. */
function useOptionCounts(dealerships: AnalyzedDealership[]): {
  zones: Array<{ key: number | "none"; count: number }>;
  status: Record<LocationStatus, number>;
} {
  return useMemo(() => {
    const zones = new Map<number | "none", number>();
    const status: Record<LocationStatus, number> = {
      analyzed: 0,
      pending: 0,
      review: 0,
    };
    for (const d of dealerships) {
      const key = zoneKey(d);
      zones.set(key, (zones.get(key) ?? 0) + 1);
      status[locationStatus(d)]++;
      if (d.boundary?.reviewRequired) status.review++;
    }
    return {
      zones: [...zones]
        .map(([key, count]) => ({ key, count }))
        .sort((a, b) =>
          a.key === "none" ? 1 : b.key === "none" ? -1 : a.key - b.key,
        ),
      status,
    };
  }, [dealerships]);
}

/** Trigger that sizes to its label instead of clipping it. */
const TRIGGER = "h-9 w-auto min-w-36 gap-2 bg-background text-sm";

const ALL = "__all__";

/**
 * An option's label for the closed trigger: the count "(12)" belongs to
 * the open list, where it helps to choose; on the trigger it only adds
 * noise, and it would not follow the other filters.
 */
function withoutCount(label: string): string {
  return label.replace(/\s*\([\d.,\s\u00a0\u202f]+\)$/u, "");
}

/** Sorted, unique, non-empty values of a metadata field. */
function distinct(
  dealerships: AnalyzedDealership[],
  key: "salesPartner" | "subPortfolio" | "group",
): string[] {
  const set = new Set<string>();
  for (const d of dealerships) {
    const v = d[key];
    if (v) set.add(v);
  }
  return [...set].sort((a, b) => a.localeCompare(b, "de"));
}

/**
 * Filter bar for the portfolio view: business type (existing vs. new),
 * sub-portfolio, sales partner, and group. Writes to the store's `filters` slice; the table, cluster view,
 * and map read from it. Only shown if at least one field has data.
 * `variant="panel"` stacks the selects full-width for the map layer panel.
 * `showReset={false}` hides the reset button when the page already offers
 * one (the dashboard's "no locations match" empty state).
 */
export function PortfolioFilterBar({
  dealerships,
  variant = "bar",
  showReset = true,
}: Readonly<{
  dealerships: AnalyzedDealership[];
  variant?: "bar" | "panel";
  showReset?: boolean;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const filters = useAppStore((s) => s.filters);
  const setFilters = useAppStore((s) => s.setFilters);
  const resetFilters = useAppStore((s) => s.resetFilters);

  const partners = useMemo(
    () => distinct(dealerships, "salesPartner"),
    [dealerships],
  );
  const subs = useMemo(
    () => distinct(dealerships, "subPortfolio"),
    [dealerships],
  );
  const groups = useMemo(() => distinct(dealerships, "group"), [dealerships]);
  const businessCounts = useBusinessCounts(dealerships);
  const mixedBusiness = businessCounts.existing > 0 && businessCounts.fresh > 0;
  const parameters = useAppStore((s) => s.parameters);
  // Readable name for an active cluster filter ("Autohaus X + 1 weiterer")
  // instead of the internal cluster id.
  const clusterName = useMemo(() => {
    if (!filters.clusterId) return null;
    const located = dealerships.filter((d) => d.lat != null && d.lon != null);
    const cluster = resolveFilterCluster(dealerships, filters, parameters);
    if (!cluster) return null;
    const largest = cluster.memberIds
      .map((id) => located.find((d) => d.id === id))
      .filter((d): d is AnalyzedDealership => d != null)
      .sort(
        (a, b) => (b.risk?.exposureEur ?? 0) - (a.risk?.exposureEur ?? 0),
      )[0];
    if (!largest) return null;
    return cluster.count > 1
      ? `${largest.name} ${t("dashboard.accumulations.more", { count: cluster.count - 1 })}`
      : largest.name;
  }, [dealerships, filters, parameters, t]);
  const counts = useOptionCounts(dealerships);
  const showZone = counts.zones.length > 1 || filters.hailZone != null;
  useEffect(ensureDecisionState, []);
  const thresholds = useDecisionStore((s) => s.thresholds);
  const protectionCounts = useMemo(() => {
    const out: Record<ProtectionState, number> = {
      seen: 0,
      notSeen: 0,
      unclear: 0,
      unanswered: 0,
    };
    for (const d of dealerships) {
      out[protectionState(d.siteAnswers, thresholds)]++;
    }
    return out;
  }, [dealerships, thresholds]);
  // Only once some location has an answer: otherwise every one is "unanswered".
  const showProtection =
    protectionCounts.unanswered < dealerships.length ||
    filters.protection != null;
  const showStatus =
    counts.status.pending > 0 ||
    counts.status.review > 0 ||
    filters.status != null;
  const fallbackCount = useMemo(
    () => dealerships.filter((d) => d.boundary?.source === "synthetic").length,
    [dealerships],
  );

  const active =
    filters.protection != null ||
    filters.hailZone != null ||
    filters.status ||
    filters.business ||
    filters.subPortfolio ||
    filters.salesPartner ||
    filters.group ||
    filters.clusterId ||
    filters.boundarySource;

  // Nothing to show if no metadata is present — unless a filter is active
  // (e.g. a cluster set from "Show on map"), which must stay visible and
  // resettable even when the tile that set it is hidden.
  if (
    !active &&
    !mixedBusiness &&
    partners.length === 0 &&
    subs.length === 0 &&
    groups.length === 0 &&
    fallbackCount === 0 &&
    !showZone &&
    !showStatus &&
    !showProtection
  )
    return null;

  const panel = variant === "panel";
  const selectClass = panel ? "h-8 w-full bg-background text-xs" : undefined;

  return (
    <div
      className={
        panel ? "flex flex-col gap-2" : "flex flex-wrap items-center gap-2"
      }
    >
      {showZone && (
        <Select
          value={filters.hailZone == null ? ALL : String(filters.hailZone)}
          onValueChange={(v) =>
            setFilters({
              hailZone: v === ALL ? null : v === "none" ? "none" : Number(v),
            })
          }
        >
          <SelectTrigger
            className={selectClass ?? TRIGGER}
            aria-label={t("dashboard.hailZone")}
          >
            <SelectValue>
              {filters.hailZone == null
                ? t("ui.filter.allZones")
                : filters.hailZone === "none"
                  ? withoutCount(t("ui.filter.noZone", { count: 0 }))
                  : t("dashboard.zoneShort", { zone: filters.hailZone })}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t("ui.filter.allZones")}</SelectItem>
            {counts.zones.map(({ key, count }) => (
              <SelectItem key={key} value={String(key)}>
                {key === "none"
                  ? t("ui.filter.noZone", { count })
                  : t("ui.filter.zone", { zone: key, count })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {showStatus && (
        <Select
          value={filters.status ?? ALL}
          onValueChange={(v) =>
            setFilters({ status: v === ALL ? null : (v as LocationStatus) })
          }
        >
          <SelectTrigger
            className={selectClass ?? TRIGGER}
            aria-label={t("ui.filter.statusLabel")}
          >
            <SelectValue>
              {filters.status
                ? withoutCount(
                    t(`ui.filter.${filters.status}`, {
                      count: counts.status[filters.status],
                    }),
                  )
                : t("ui.filter.allStatus")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t("ui.filter.allStatus")}</SelectItem>
            <SelectItem value="analyzed">
              {t("ui.filter.analyzed", { count: counts.status.analyzed })}
            </SelectItem>
            {counts.status.pending > 0 && (
              <SelectItem value="pending">
                {t("ui.filter.pending", { count: counts.status.pending })}
              </SelectItem>
            )}
            {counts.status.review > 0 && (
              <SelectItem value="review">
                {t("ui.filter.review", { count: counts.status.review })}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      )}
      {showProtection && (
        <Select
          value={filters.protection ?? ALL}
          onValueChange={(v) =>
            setFilters({
              protection: v === ALL ? null : (v as ProtectionState),
            })
          }
        >
          <SelectTrigger
            className={selectClass ?? TRIGGER}
            aria-label={t("ui.filter.protectionLabel")}
          >
            <SelectValue>
              {filters.protection
                ? withoutCount(
                    t(`ui.filter.protection.${filters.protection}`, {
                      count: protectionCounts[filters.protection],
                    }),
                  )
                : t("ui.filter.allProtection")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t("ui.filter.allProtection")}</SelectItem>
            {PROTECTION_STATES.map((state) => (
              <SelectItem key={state} value={state}>
                {t(`ui.filter.protection.${state}`, {
                  count: protectionCounts[state],
                })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <BusinessTypeSelect dealerships={dealerships} className={selectClass} />
      {subs.length > 0 && (
        <FilterSelect
          label={t("ui.subPortfolio")}
          value={filters.subPortfolio}
          options={subs}
          onChange={(v) => setFilters({ subPortfolio: v })}
          className={selectClass}
        />
      )}
      {partners.length > 0 && (
        <FilterSelect
          label={t("ui.salesPartner")}
          value={filters.salesPartner}
          options={partners}
          onChange={(v) => setFilters({ salesPartner: v })}
          className={selectClass}
        />
      )}
      {groups.length > 0 && (
        <FilterSelect
          label={t("ui.group")}
          value={filters.group}
          options={groups}
          onChange={(v) => setFilters({ group: v })}
          className={selectClass}
        />
      )}
      {fallbackCount > 0 && (
        <Select
          value={filters.boundarySource ?? ALL}
          onValueChange={(v) =>
            setFilters({
              boundarySource: v === ALL ? null : (v as "fallback"),
            })
          }
        >
          <SelectTrigger
            className={selectClass ?? TRIGGER}
            aria-label={t("ui.boundarySource")}
          >
            <SelectValue placeholder={t("ui.boundarySource")}>
              {filters.boundarySource
                ? t("ui.fallbackBoundary")
                : t("ui.allBoundaries")}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t("ui.allBoundaries")}</SelectItem>
            <SelectItem value="fallback">
              {t("ui.fallbackBoundary")} ({fallbackCount})
            </SelectItem>
          </SelectContent>
        </Select>
      )}
      {filters.clusterId && (
        <Badge variant="secondary">
          {clusterName
            ? t("ui.clusterFilterLabel", { name: clusterName })
            : t("ui.clusterLabel", { id: filters.clusterId })}
        </Badge>
      )}
      {active && showReset && (
        <Button variant="ghost" size="sm" onClick={resetFilters}>
          <X /> {t("ui.resetFilters")}
        </Button>
      )}
    </div>
  );
}

function useBusinessCounts(dealerships: AnalyzedDealership[]): {
  existing: number;
  fresh: number;
} {
  return useMemo(() => {
    let existing = 0;
    for (const d of dealerships) if (businessType(d) === "existing") existing++;
    return { existing, fresh: dealerships.length - existing };
  }, [dealerships]);
}

/**
 * Business-type filter (existing vs. new). Only rendered when the portfolio
 * mixes both types, or while a business filter is still active.
 */
function BusinessTypeSelect({
  dealerships,
  className = TRIGGER,
}: Readonly<{
  dealerships: AnalyzedDealership[];
  className?: string;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const business = useAppStore((s) => s.filters.business);
  const setFilters = useAppStore((s) => s.setFilters);
  const counts = useBusinessCounts(dealerships);
  const mixed = counts.existing > 0 && counts.fresh > 0;
  if (!mixed && !business) return null;
  return (
    <Select
      value={business ?? ALL}
      onValueChange={(v) =>
        setFilters({ business: v === ALL ? null : (v as "existing" | "new") })
      }
    >
      <SelectTrigger className={className} aria-label={t("ui.businessType")}>
        <SelectValue placeholder={t("ui.businessType")}>
          {business === "existing"
            ? t("ui.existingBusiness")
            : business === "new"
              ? t("ui.newBusiness")
              : t("ui.allBusiness")}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{t("ui.allBusiness")}</SelectItem>
        <SelectItem value="existing">
          {t("ui.existingBusiness")} ({counts.existing})
        </SelectItem>
        <SelectItem value="new">
          {t("ui.newBusiness")} ({counts.fresh})
        </SelectItem>
      </SelectContent>
    </Select>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
  className = TRIGGER,
}: Readonly<{
  label: string;
  value: string | null;
  options: string[];
  onChange: (v: string | null) => void;
  className?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(v) => onChange(v === ALL ? null : v)}
    >
      <SelectTrigger className={className} aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>
          {t("ui.all")} · {label}
        </SelectItem>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Applies the active metadata filters to a dealership list (without cluster). */
/**
 * The accumulation behind `filters.clusterId`. A cluster id names its
 * members, and the dashboard tile builds its accumulations from the
 * filtered list while the map builds them from the whole portfolio: look
 * in the list under the other filters first, then in the whole portfolio.
 */
export function resolveFilterCluster(
  dealerships: AnalyzedDealership[],
  filters: PortfolioFilters,
  parameters: RiskParameters,
): AccumulationCluster | undefined {
  if (!filters.clusterId) return undefined;
  const find = (list: AnalyzedDealership[]): AccumulationCluster | undefined =>
    computeAccumulationClusters(
      list.filter((d) => d.lat != null && d.lon != null),
      parameters.accumulationRadiusKm,
      parameters,
    ).find((c) => c.clusterId === filters.clusterId);
  return find(applyMetaFilters(dealerships, filters)) ?? find(dealerships);
}

export function applyMetaFilters(
  dealerships: AnalyzedDealership[],
  filters: PortfolioFilters,
): AnalyzedDealership[] {
  return dealerships.filter(
    (d) =>
      (!filters.business || businessType(d) === filters.business) &&
      (!filters.subPortfolio || d.subPortfolio === filters.subPortfolio) &&
      (!filters.salesPartner || d.salesPartner === filters.salesPartner) &&
      (!filters.group || d.group === filters.group) &&
      (!filters.boundarySource ||
        (filters.boundarySource === "fallback" &&
          d.boundary?.source === "synthetic")) &&
      (filters.hailZone == null || zoneKey(d) === filters.hailZone) &&
      (!filters.status || statusMatches(d, filters.status)) &&
      (!filters.protection || protectionOf(d) === filters.protection),
  );
}
