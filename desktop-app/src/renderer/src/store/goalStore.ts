import { create } from "zustand";
import type { GoalPlan, GoalStep } from "@shared/goal-plan";
import { onPortfolioChange } from "./portfolioChange";

/**
 * The goal the user is working on (components/work/GoalDialog.tsx): which
 * locations and which steps. The locations are those selected when it was
 * set, so a finished analysis does not move any out of it; what is still
 * open is counted afresh. Until the app is closed or the portfolio changes.
 */
export interface WorkGoal {
  /** The user's sentence and its translation; without: the dashboard filter. */
  request?: { sentence: string; plan: GoalPlan };
  ids: string[];
  steps: readonly GoalStep[];
  withoutZone: number;
}

interface GoalState {
  goal: WorkGoal | null;
  setGoal: (goal: WorkGoal | null) => void;
}

export const useGoalStore = create<GoalState>((set) => ({
  goal: null,
  setGoal: (goal) => set({ goal }),
}));

onPortfolioChange(() => useGoalStore.setState({ goal: null }));
