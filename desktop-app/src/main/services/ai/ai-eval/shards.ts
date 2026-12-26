import type { EvalSet } from "./cases";
import {
  scoreEvalSet,
  summarise,
  type EvalTask,
  type TaskScore,
} from "./score";

/** Every `count`-th case of each task, starting at `index`. */
export function evalShard(set: EvalSet, index: number, count: number): EvalSet {
  const pick = <T>(cases: T[]): T[] =>
    cases.filter((_, i) => i % count === index);
  return {
    ...set,
    columnMapping: pick(set.columnMapping),
    scenarioDraft: pick(set.scenarioDraft),
    dealerReply: pick(set.dealerReply),
    portfolioQuery: pick(set.portfolioQuery),
    goalPlan: pick(set.goalPlan),
  };
}

/**
 * The same score as `scoreEvalSet`, with `lanes` requests at a time. Every
 * case is still asked exactly once; the results are in the order of ids.
 */
export async function scoreInLanes(
  set: EvalSet,
  tasks: readonly EvalTask[],
  lanes: number,
): Promise<TaskScore[]> {
  const parts = await Promise.all(
    Array.from({ length: lanes }, (_, i) =>
      scoreEvalSet(evalShard(set, i, lanes), { tasks }),
    ),
  );
  return tasks.map((task) =>
    summarise(
      task,
      parts
        .flatMap((scores) => scores.filter((s) => s.task === task))
        .flatMap((s) => s.results)
        .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true })),
    ),
  );
}
