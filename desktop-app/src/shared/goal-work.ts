import type { A2uiFilter } from "./a2ui";
import { applyFilter } from "./a2ui-data";
import { needsAction } from "./dealer-case";
import { needsQuestionnaire } from "./dealer-questionnaire";
import { decisionSites } from "./decision-list";
import { GOAL_STEPS, type GoalStep } from "./goal-plan";
import type { PortfolioWork } from "./readiness";
import { dealershipHailZone } from "./risk-math";
import type { AnalyzedDealership, DealershipInput } from "./types";

/**
 * From a goal to its work (docs/agentic-workflows.md, "Goal in one
 * sentence"): which locations it covers and what is open at them, counted by
 * the app from the same rules as the work status. Nothing here starts
 * anything.
 */

export interface GoalScope {
  /** Locations and rows without a place that the filter selects. */
  ids: string[];
  /**
   * Would be selected but have no hail zone yet (not on the map or not
   * analysed), so a zone filter can say nothing about them.
   */
  withoutZone: number;
}

export function goalScope(
  filter: A2uiFilter | undefined,
  dealerships: readonly AnalyzedDealership[],
  rows: readonly DealershipInput[],
): GoalScope {
  // The filter reads only optional fields a row may carry, never its position.
  const all = [...dealerships, ...rows] as AnalyzedDealership[];
  const ids = applyFilter(all, filter).map((d) => d.id);
  if (filter?.minHailZone == null && filter?.maxHailZone == null)
    return { ids, withoutZone: 0 };
  const { minHailZone: _min, maxHailZone: _max, ...rest } = filter;
  return {
    ids,
    withoutZone: applyFilter(all, rest).filter(
      (d) => dealershipHailZone(d) == null,
    ).length,
  };
}

/** `ids` without those outside `only`; all of them without a limit. */
export function limitTo(
  ids: readonly string[],
  only: readonly string[] | undefined,
): string[] {
  if (!only) return [...ids];
  const wanted = new Set(only);
  return ids.filter((id) => wanted.has(id));
}

/** What is open per step at these locations, as it is now. */
export function goalWork(
  ids: readonly string[],
  work: PortfolioWork,
  dealerships: readonly AnalyzedDealership[],
  /** YYYY-MM-DD, local. */
  today: string,
): Record<GoalStep, string[]> {
  const wanted = new Set(ids);
  const open: Record<GoalStep, readonly string[]> = {
    ...work.open,
    dealers: dealerships
      .filter(
        (d) =>
          wanted.has(d.id) &&
          (needsQuestionnaire(d) ||
            d.dealerCases?.some((c) => needsAction(c, today))),
      )
      .map((d) => d.id),
    decisions: decisionSites(work.ready, dealerships),
  };
  const result = {} as Record<GoalStep, string[]>;
  for (const step of GOAL_STEPS)
    result[step] = open[step].filter((id) => wanted.has(id));
  return result;
}
