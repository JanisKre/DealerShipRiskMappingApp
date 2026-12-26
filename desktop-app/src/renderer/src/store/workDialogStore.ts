import { create } from "zustand";

/**
 * Which work dialog is open (components/work/WorkDialogs.tsx). In a store,
 * because the dashboard, the map and a finished run all lead to them.
 */
export type WorkDialog =
  | "addresses"
  | "boundaries"
  | "proposals"
  | "dealers"
  | "decisions"
  | "comparison"
  /** Shown by the work status card, which starts the review run. */
  | "goal";

interface WorkDialogState {
  open: WorkDialog | null;
  /** `comparison`: the saved state to compare with. */
  baselineId?: string;
  /** Only these locations (a step of a goal); all of them without it. */
  only?: readonly string[];
  show: (
    dialog: WorkDialog,
    options?: { baselineId?: string; only?: readonly string[] },
  ) => void;
  close: () => void;
}

export const useWorkDialogStore = create<WorkDialogState>((set) => ({
  open: null,
  show: (open, { baselineId, only } = {}) => set({ open, baselineId, only }),
  close: () => set({ open: null }),
}));
