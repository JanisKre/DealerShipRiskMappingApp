import { create } from "zustand";
import type { HailModelStatus } from "@shared/hail-engine/contract";

/**
 * Status of the installed hail model, shared by the dashboard tile (which
 * installs it) and the banners that offer a recalculation.
 */
interface HailModelState {
  status: HailModelStatus | null;
  setStatus: (status: HailModelStatus) => void;
  refresh: () => Promise<void>;
}

export const useHailModelStore = create<HailModelState>((set) => ({
  status: null,
  setStatus: (status) => set({ status }),
  refresh: async () => {
    try {
      set({ status: await window.api.hailModelStatus() });
    } catch (err) {
      console.warn("Hail model status unavailable:", err);
    }
  },
}));

/**
 * Version of the installed hail model; null without one. Undefined while the
 * status is unknown or the installed model cannot be used: neither says that
 * there is none.
 */
export const selectHailModelVersion = (
  s: HailModelState,
): string | null | undefined => {
  if (!s.status || s.status.error) return undefined;
  return s.status.installed ? s.status.modelVersion : null;
};
