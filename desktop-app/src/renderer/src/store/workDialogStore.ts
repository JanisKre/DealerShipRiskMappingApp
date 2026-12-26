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
  | "comparison";

interface WorkDialogState {
  open: WorkDialog | null;
  /** `comparison`: the saved state to compare with. */
  baselineId?: string;
  show: (dialog: WorkDialog, baselineId?: string) => void;
  close: () => void;
}

export const useWorkDialogStore = create<WorkDialogState>((set) => ({
  open: null,
  show: (open, baselineId) => set({ open, baselineId }),
  close: () => set({ open: null }),
}));
