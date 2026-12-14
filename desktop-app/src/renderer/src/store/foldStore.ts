import { create } from "zustand";

interface FoldState {
  /** Folds the user set themselves, by `foldId`; absent means the default. */
  open: Record<string, boolean>;
  setOpen: (id: string, open: boolean) => void;
}

/**
 * Which cards the user opened or folded, kept while the app runs. A tab or
 * page change unmounts the cards; without this they would fall back to
 * their defaults each time. Not saved: the next start shows the calm
 * default again.
 */
export const useFoldStore = create<FoldState>((set) => ({
  open: {},
  setOpen: (id, open) =>
    set((state) => ({ open: { ...state.open, [id]: open } })),
}));
