import { useMemo } from "react";
import type { AnalyzedDealership } from "@shared/types";
import { unlocatedRows, type UnlocatedRow } from "@shared/unlocated-rows";
import { applyMetaFilters } from "@renderer/components/dashboard/PortfolioFilterBar";
import { useAppStore } from "@renderer/store/appStore";
import type { PortfolioFilters } from "@renderer/store/app/types";

/**
 * The rows without a location that match the active filter. Contract
 * filters (business type, partner, sub-portfolio, group) apply as to a
 * site; a row has no accumulation, zone or boundary, so a filter on one of
 * those leaves it out, and it counts as "still to analyse".
 */
export function filterUnlocatedRows(
  rows: readonly UnlocatedRow[],
  filters: PortfolioFilters,
): UnlocatedRow[] {
  if (filters.clusterId) return [];
  // The filters read only optional fields a row may carry, never its position.
  const matching = new Set(
    applyMetaFilters(
      rows.map(({ input }) => input as AnalyzedDealership),
      filters,
    ).map((d) => d.id),
  );
  return rows.filter(({ input }) => matching.has(input.id));
}

/** The portfolio's rows without a location, all and those the filter shows. */
export function useUnlocatedRows(): {
  all: UnlocatedRow[];
  filtered: UnlocatedRow[];
} {
  const pendingAnalysis = useAppStore((s) => s.pendingAnalysis);
  const pendingErrors = useAppStore((s) => s.analysisErrors);
  const dealerships = useAppStore((s) => s.dealerships);
  const filters = useAppStore((s) => s.filters);
  return useMemo(() => {
    const all = unlocatedRows({ pendingAnalysis, pendingErrors, dealerships });
    return { all, filtered: filterUnlocatedRows(all, filters) };
  }, [pendingAnalysis, pendingErrors, dealerships, filters]);
}
