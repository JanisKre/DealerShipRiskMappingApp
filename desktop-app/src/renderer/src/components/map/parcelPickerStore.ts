import { create } from "zustand";
import type { BoundaryGeometry } from "@shared/types";
import {
  mergeParcels,
  type AddressParcels,
  type PickerParcel,
  type PickerParcelOrigin,
} from "@shared/parcel-picker";

/**
 * How a boundary is edited (docs/boundary-editing.md), in the order offered:
 * - points: drag the corners (Geoman), the default;
 * - parcels: tap a parcel to add it to the selected site's outline or take
 *   it out;
 * - address: add the parcels of a further address of the site.
 */
export type BoundaryTool = "points" | "parcels" | "address";

export interface LastTap {
  siteId: string;
  parcelKey: string;
  geometry: BoundaryGeometry;
}

export type ParcelLoadStatus =
  "idle" | "loading" | "success" | "partial" | "empty" | "unavailable";

interface ParcelPickerState {
  tool: BoundaryTool;
  setTool: (tool: BoundaryTool) => void;
  /** Site whose surroundings are loaded. */
  siteId: string | null;
  status: ParcelLoadStatus;
  origin?: PickerParcelOrigin;
  parcels: PickerParcel[];
  /**
   * The parcel the last tap added or took out, with the outline that tap
   * produced: a second tap on it while the outline is still that one steps
   * back exactly (`tapUndoesLastTap`).
   */
  lastTap: LastTap | null;
  setLastTap: (lastTap: LastTap | null) => void;
  /** An address lookup waiting to be added or discarded. */
  preview: { siteId: string; result: AddressParcels } | null;
  /** Loads the parcels around a site, once per site. */
  loadSite: (site: { id: string; lat: number; lon: number }) => Promise<void>;
  /** Adds the parcels around a point of the same site (a tap off the loaded area). */
  loadAround: (lat: number, lon: number) => Promise<PickerParcel[]>;
  addKnown: (parcels: PickerParcel[]) => void;
  setPreview: (preview: ParcelPickerState["preview"]) => void;
  reset: () => void;
}

const INITIAL = {
  siteId: null,
  status: "idle" as ParcelLoadStatus,
  origin: undefined,
  parcels: [] as PickerParcel[],
  preview: null,
  lastTap: null as LastTap | null,
};

export const useParcelPickerStore = create<ParcelPickerState>((set, get) => ({
  tool: "points",
  setTool: (tool) => set({ tool }),
  ...INITIAL,

  loadSite: async (site) => {
    if (get().siteId === site.id && get().status !== "unavailable") return;
    set({ ...INITIAL, siteId: site.id, status: "loading" });
    try {
      const result = await window.api.parcelsAround(site.lat, site.lon);
      // Another site was selected meanwhile.
      if (get().siteId !== site.id) return;
      set({
        status: result.status,
        origin: result.origin,
        parcels: result.parcels,
      });
    } catch (error) {
      console.error("Loading parcels for the boundary editor failed:", error);
      if (get().siteId === site.id) set({ status: "unavailable" });
    }
  },

  loadAround: async (lat, lon) => {
    const siteId = get().siteId;
    const result = await window.api.parcelsAround(lat, lon);
    if (get().siteId !== siteId) return [];
    set((s) => ({
      parcels: mergeParcels(s.parcels, result.parcels),
      origin: s.origin ?? result.origin,
    }));
    return result.parcels;
  },

  addKnown: (parcels) =>
    set((s) => ({ parcels: mergeParcels(s.parcels, parcels) })),
  setPreview: (preview) => set({ preview }),
  setLastTap: (lastTap) => set({ lastTap }),
  reset: () => set(INITIAL),
}));
