import { create } from "zustand";

/**
 * Which work dialog is open (components/work/WorkDialogs.tsx). In a store,
 * because the dashboard, the map and a finished run all lead to them.
 */
export type WorkDialog = "addresses" | "boundaries" | "proposals" | "dealers";

interface WorkDialogState {
  open: WorkDialog | null;
  show: (dialog: WorkDialog) => void;
  close: () => void;
}

export const useWorkDialogStore = create<WorkDialogState>((set) => ({
  open: null,
  show: (open) => set({ open }),
  close: () => set({ open: null }),
}));
