import { create } from "zustand";
import {
  NO_SHIFT,
  summarizeEvent,
  type EventShift,
  type HailEventDetail,
  type HailEventList,
} from "@shared/hail-events";
import {
  SIM_DEFAULT_DURATION_MIN,
  SIM_DEFAULT_HEADING_DEG,
  SIM_DEFAULT_SPEED_KMH,
  simulateRecipe,
  type SimRecipe,
  type SimSettings,
} from "@shared/hail-sim";
import type { HailstormScenario } from "@shared/types";
import { RADAR_HAIL_RADIUS_KM } from "@shared/radar-hail";
import { useAppStore } from "./appStore";
import { onPortfolioChange } from "./portfolioChange";

/** Replay speeds: radar time per second of playback. */
export const REPLAY_SPEEDS = [
  { id: "slow", msPerSecond: 3 * 60 * 1000 },
  { id: "normal", msPerSecond: 8 * 60 * 1000 },
  { id: "fast", msPerSecond: 25 * 60 * 1000 },
] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number]["id"];

/** The panel's two modes: make a storm, or open a real or saved one. */
export type HailPanelTab = "create" | "open";

/**
 * Where a new storm's path comes from: aimed by the app, from a clicked
 * start point, or along a line drawn on the map.
 */
export type StormPath = "auto" | "start" | "line";

/**
 * What a drawn line becomes: a storm that moves along it (played like a
 * simulation) or a static corridor screened with a return period.
 */
export type DrawKind = "track" | "corridor";

/** Settings a newly drawn corridor starts with. */
export interface CorridorSettings {
  widthKm: number;
  intensityLevel: HailstormScenario["intensityLevel"];
  returnPeriodYears: 10 | 50 | 100;
  exposureMultiplier: number;
}

/** What a map click does while the hail panel is open. */
export type HailMapMode = "pickStart" | "draw" | null;

/**
 * State of the hail simulation and replay on the map. Not persisted: a
 * simulation is played with, not kept (saved scenarios live in the main
 * process); only the panel's settings would be worth keeping, and they
 * have sensible defaults.
 */
interface HailReplayState {
  /** Mode of the layer panel's hail section. */
  tab: HailPanelTab;
  /** How the next storm gets its path. */
  path: StormPath;
  /** The event card's list of reached locations and settings is open. */
  detailsOpen: boolean;
  list: HailEventList | null;
  listLoading: boolean;
  listError: string | null;
  /** The loaded event, or null when none is selected. */
  detail: HailEventDetail | null;
  detailLoading: boolean;
  /** Replay clock (Unix ms) within the event. */
  time: number;
  playing: boolean;
  speed: ReplaySpeed;
  /** Event moved on the ground ("what if 30 km further south"). */
  shift: EventShift;
  /** A location counts as reached within this distance of a cell. */
  radiusKm: number;
  /**
   * The event's figures and hit list also count new business (sites not
   * marked as existing business). Off: existing business only (CL-8).
   */
  includeNewBusiness: boolean;
  mapMode: HailMapMode;
  /** Settings of the next storm, and of the generated storm on the map. */
  sim: SimSettings & { seed: number };
  /**
   * How the storm on the map was generated, while it can still be made
   * again with other settings; null for an opened, saved or real event.
   */
  recipe: SimRecipe | null;
  /** A drawn line: storm track or corridor; a track uses the `sim` settings. */
  draw: { kind: DrawKind };
  /** Settings of the next corridor (the drawn one carries its own). */
  corridor: CorridorSettings;
  /** Points of the track being drawn ([lon, lat]). */
  drawPoints: [number, number][];
  historicDay: string;
  historicLoading: boolean;

  setDetailsOpen: (open: boolean) => void;
  setTab: (tab: HailPanelTab) => void;
  setPath: (path: StormPath) => void;
  setList: (list: HailEventList | null) => void;
  setListLoading: (loading: boolean) => void;
  setListError: (error: string | null) => void;
  /**
   * Loads an event; `autoplay` starts it at once. `recipe` keeps a
   * generated storm adjustable (see `tune`).
   */
  setDetail: (
    detail: HailEventDetail | null,
    autoplay?: boolean,
    recipe?: SimRecipe | null,
  ) => void;
  setDetailLoading: (loading: boolean) => void;
  setTime: (time: number) => void;
  setPlaying: (playing: boolean) => void;
  setSpeed: (speed: ReplaySpeed) => void;
  setShift: (shift: EventShift) => void;
  setRadiusKm: (km: number) => void;
  setIncludeNewBusiness: (include: boolean) => void;
  setMapMode: (mode: HailMapMode) => void;
  setSim: (patch: Partial<HailReplayState["sim"]>) => void;
  /**
   * Changes a setting and, when the storm on the map was generated here,
   * makes that storm again with it: same seed and place, so the figures
   * answer "what if it were stronger, faster, turned". The replay keeps
   * its place in the storm's life and its shift.
   */
  tune: (patch: Partial<SimSettings>) => void;
  setDraw: (patch: Partial<HailReplayState["draw"]>) => void;
  setCorridor: (patch: Partial<CorridorSettings>) => void;
  setDrawPoints: (points: [number, number][]) => void;
  setHistoricDay: (day: string) => void;
  setHistoricLoading: (loading: boolean) => void;
}

export const useHailReplayStore = create<HailReplayState>((set) => ({
  detailsOpen: false,
  tab: "create",
  path: "auto",
  list: null,
  listLoading: false,
  listError: null,
  detail: null,
  detailLoading: false,
  time: 0,
  playing: false,
  speed: "normal",
  shift: NO_SHIFT,
  radiusKm: RADAR_HAIL_RADIUS_KM,
  includeNewBusiness: false,
  mapMode: null,
  sim: {
    strength: "severe",
    headingDeg: SIM_DEFAULT_HEADING_DEG,
    speedKmh: SIM_DEFAULT_SPEED_KMH,
    durationMin: SIM_DEFAULT_DURATION_MIN,
    storms: 5,
    seed: 1,
  },
  recipe: null,
  draw: { kind: "track" },
  corridor: {
    widthKm: 20,
    intensityLevel: "HIGH",
    returnPeriodYears: 100,
    exposureMultiplier: 1,
  },
  drawPoints: [],
  historicDay: "2013-07-28",
  historicLoading: false,

  setDetailsOpen: (detailsOpen) => set({ detailsOpen }),
  setTab: (tab) => set({ tab, mapMode: null, drawPoints: [] }),
  setPath: (path) => set({ path, mapMode: null, drawPoints: [] }),
  setList: (list) => set({ list }),
  setListLoading: (listLoading) => set({ listLoading }),
  setListError: (listError) => set({ listError }),
  // A new event starts at its beginning, unshifted.
  setDetail: (detail, autoplay = false, recipe = null) =>
    set({
      detail,
      recipe: detail ? recipe : null,
      time: detail?.summary.timed
        ? detail.summary.start
        : (detail?.summary.end ?? 0),
      playing: autoplay && detail?.summary.timed === true,
      shift: NO_SHIFT,
    }),
  setDetailLoading: (detailLoading) => set({ detailLoading }),
  setTime: (time) => set({ time }),
  setPlaying: (playing) => set({ playing }),
  setSpeed: (speed) => set({ speed }),
  setShift: (shift) => set({ shift }),
  setRadiusKm: (radiusKm) => set({ radiusKm }),
  setIncludeNewBusiness: (includeNewBusiness) => set({ includeNewBusiness }),
  setMapMode: (mapMode) => set({ mapMode, drawPoints: [] }),
  setSim: (patch) => set((s) => ({ sim: { ...s.sim, ...patch } })),
  tune: (patch) =>
    set((s) => {
      const sim = { ...s.sim, ...patch };
      if (!s.recipe || !s.detail) return { sim };
      const cells = simulateRecipe(s.recipe, sim);
      if (cells.length === 0) return { sim };
      const { summary } = s.detail;
      const next = summarizeEvent(
        summary.id,
        summary.source,
        summary.name,
        true,
        cells,
      );
      // The same moment of the storm's life, not the same clock time: a
      // faster or longer storm has another length.
      const span = summary.end - summary.start;
      const lived = span > 0 ? (s.time - summary.start) / span : 0;
      return {
        sim,
        detail: { ...s.detail, summary: next, cells },
        time:
          s.time >= summary.end
            ? // Past the end stays as far past it (the storm has faded).
              next.end + (s.time - summary.end)
            : next.start + Math.max(0, lived) * (next.end - next.start),
      };
    }),
  setDraw: (patch) => set((s) => ({ draw: { ...s.draw, ...patch } })),
  setCorridor: (patch) =>
    set((s) => ({ corridor: { ...s.corridor, ...patch } })),
  setDrawPoints: (drawPoints) => set({ drawPoints }),
  setHistoricDay: (historicDay) => set({ historicDay }),
  setHistoricLoading: (historicLoading) => set({ historicLoading }),
}));

// A storm is aimed at, and named after, the portfolio it was made for; on
// another one its card and evidence would claim things nobody searched.
onPortfolioChange(() => {
  const { setDetail, setMapMode, setIncludeNewBusiness, setDetailsOpen } =
    useHailReplayStore.getState();
  setDetail(null);
  setMapMode(null);
  setIncludeNewBusiness(false);
  setDetailsOpen(false);
});

/**
 * One hail scenario on the map at a time: a storm takes the place of the
 * corridor and a corridor the place of the storm. Both at once stacked two
 * result cards over the map, each with figures of its own.
 */
export function showStorm(
  detail: HailEventDetail,
  autoplay = false,
  recipe: SimRecipe | null = null,
): void {
  useAppStore.getState().setScenario(null);
  useHailReplayStore.getState().setDetail(detail, autoplay, recipe);
}

export function showCorridor(corridor: HailstormScenario): void {
  useHailReplayStore.getState().setDetail(null);
  useAppStore.getState().setScenario(corridor);
}
