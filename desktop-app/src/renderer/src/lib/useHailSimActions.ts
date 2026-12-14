import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { errorReason, notify } from "@renderer/lib/notify";
import {
  classDamageFromParameters,
  MAX_FOOTPRINT_BYTES,
  summarizeEvent,
  type HailEventDetail,
} from "@shared/hail-events";
import {
  findWorstTrack,
  simulateRecipe,
  simulationEvidence,
  type SimRecipe,
} from "@shared/hail-sim";
import {
  showCorridor,
  showStorm,
  useHailReplayStore,
} from "@renderer/store/hailReplayStore";
import { useAppStore } from "@renderer/store/appStore";
import { SCENARIO_MODEL_VERSION } from "@renderer/components/map/ScenarioFromSentence";
import { usePortfolioSites, usePortfolioTargets } from "./useHailEventImpact";

/** Afternoon of today (13:00 UTC): when generated storms start. */
function simulationStart(): number {
  const d = new Date();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 13);
}

/**
 * Shows the storm of a recipe at the panel's settings and keeps the recipe,
 * so the settings go on changing this storm. False when the recipe gives
 * no storm (a line without length).
 */
function showRecipe(
  recipe: SimRecipe,
  source: "simulation" | "drawn",
  name: string,
): boolean {
  const cells = simulateRecipe(recipe, useHailReplayStore.getState().sim);
  if (cells.length === 0) return false;
  const detail: HailEventDetail = {
    summary: summarizeEvent(`sim-${recipe.seed}`, source, name, true, cells),
    cells,
    evidence: simulationEvidence(
      source,
      recipe.kind === "through" ? recipe.searched : undefined,
    ),
  };
  showStorm(detail, true, recipe);
  return true;
}

/** Known import errors of the main process, in the UI's language. */
const IMPORT_ERRORS: [RegExp, string][] = [
  [/larger than 20 MB/, "hailReplay.importTooLarge"],
  [/not valid JSON/, "hailReplay.importInvalidJson"],
  [/Expected a GeoJSON/, "hailReplay.importNotGeojson"],
  [/no polygon footprints/, "hailReplay.importNoPolygons"],
  [/more than \d+ polygons/, "hailReplay.importTooManyPolygons"],
];

function importErrorText(message: string, t: TFunction): string {
  const known = IMPORT_ERRORS.find(([pattern]) => pattern.test(message));
  if (known) return t(known[1]);
  // A schema message (JSON with "code"/"path") is for the log, not the user.
  return /^\s*[[{]/.test(message) ? t("hailReplay.importNotGeojson") : message;
}

/**
 * Everything the hail panel and the map can do with events: load the
 * list, open, generate, draw, fetch a historic day, save, import, delete.
 */
export function useHailSimActions(): {
  refresh: () => Promise<void>;
  open: (id: string, autoplay?: boolean) => Promise<void>;
  simulateOutbreak: (aim: "portfolio" | "germany") => void;
  simulateAt: (point: [number, number]) => void;
  simulateAlong: (path: [number, number][]) => void;
  /** False when the portfolio has no location to search from. */
  simulateWorstTrack: () => boolean;
  finishDrawing: (path: [number, number][]) => void;
  loadHistoric: (day: string) => Promise<void>;
  saveCurrent: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  importFile: (file: File) => Promise<void>;
} {
  const { t } = useTranslation();
  const store = useHailReplayStore;
  const targets = usePortfolioTargets();
  const sites = usePortfolioSites();

  const refresh = useCallback(async (): Promise<void> => {
    const s = store.getState();
    s.setListLoading(true);
    s.setListError(null);
    try {
      s.setList(await window.api.hailEventsList());
    } catch (error) {
      console.warn("Loading hail events failed", error);
      s.setListError(t("hailReplay.listFailed"));
    } finally {
      s.setListLoading(false);
    }
  }, [store, t]);

  const open = useCallback(
    async (id: string, autoplay = true): Promise<void> => {
      const s = store.getState();
      s.setDetailLoading(true);
      try {
        const loaded = await window.api.hailEventsGet(id);
        if (!loaded) {
          notify.error(t("hailReplay.eventGone"));
          await refresh();
          return;
        }
        showStorm(loaded, autoplay);
      } catch (error) {
        console.warn("Loading hail event failed", error);
        notify.error(t("hailReplay.eventFailed"));
      } finally {
        s.setDetailLoading(false);
      }
    },
    [refresh, store, t],
  );

  /** Next seed: every click gives a new storm, the number keeps it reproducible. */
  const nextSeed = useCallback((): number => {
    const seed = (store.getState().sim.seed % 99_999) + 1;
    store.getState().setSim({ seed });
    return seed;
  }, [store]);

  const simulateOutbreak = useCallback(
    (aim: "portfolio" | "germany"): void => {
      const seed = nextSeed();
      const onPortfolio = aim === "portfolio" && targets.length > 0;
      showRecipe(
        {
          kind: "outbreak",
          seed,
          t0: simulationStart(),
          pool: onPortfolio ? targets : undefined,
        },
        "simulation",
        t(
          onPortfolio
            ? "hailReplay.simNamePortfolio"
            : "hailReplay.simNameGermany",
          { seed },
        ),
      );
    },
    [nextSeed, t, targets],
  );

  const simulateAt = useCallback(
    (point: [number, number]): void => {
      const seed = nextSeed();
      showRecipe(
        { kind: "point", seed, t0: simulationStart(), start: point },
        "simulation",
        t("hailReplay.simNamePoint", { seed }),
      );
      store.getState().setMapMode(null);
    },
    [nextSeed, store, t],
  );

  const simulateAlong = useCallback(
    (path: [number, number][]): void => {
      const seed = nextSeed();
      const shown = showRecipe(
        { kind: "track", seed, t0: simulationStart(), path },
        "drawn",
        t("hailReplay.drawnName", { seed }),
      );
      if (shown) store.getState().setMapMode(null);
    },
    [nextSeed, store, t],
  );

  /**
   * The straight track with the largest loss at the panel's strength,
   * speed and duration. The direction found becomes the panel's direction,
   * so turning it from there shows how much the loss depends on it.
   */
  const simulateWorstTrack = useCallback((): boolean => {
    const { sim, radiusKm } = store.getState();
    const seed = nextSeed();
    const t0 = simulationStart();
    const worst = findWorstTrack(
      sites,
      classDamageFromParameters(useAppStore.getState().parameters),
      sim,
      { seed, t0, radiusKm },
    );
    if (!worst) return false;
    store.getState().setSim({ headingDeg: worst.headingDeg });
    return showRecipe(
      {
        kind: "through",
        seed,
        t0,
        center: worst.center,
        searched: worst.searched,
      },
      "simulation",
      t("hailReplay.worstName", { seed }),
    );
  }, [nextSeed, sites, store, t]);

  /**
   * A finished line on the map: a storm along it, or the corridor (which
   * keeps the current corridor's name and id, so redrawing replaces it).
   */
  const finishDrawing = useCallback(
    (path: [number, number][]): void => {
      const { draw, corridor } = store.getState();
      if (draw.kind === "track") {
        simulateAlong(path);
        return;
      }
      if (path.length < 2) return;
      const current = useAppStore.getState().scenario;
      showCorridor({
        id: current?.id ?? crypto.randomUUID(),
        name: current?.name ?? t("map.page.defaultScenarioName"),
        pathCoordinates: path,
        ...corridor,
        modelVersion: SCENARIO_MODEL_VERSION,
      });
      store.getState().setMapMode(null);
    },
    [simulateAlong, store, t],
  );

  const loadHistoric = useCallback(
    async (day: string): Promise<void> => {
      const s = store.getState();
      s.setHistoricLoading(true);
      try {
        const summary = await window.api.hailEventsLoadHistoric(day);
        await refresh();
        if (summary.cells === 0) {
          notify.info(t("hailReplay.historicNone", { day }));
        }
        s.setSpeed("fast");
        await open(summary.id, true);
      } catch (error) {
        notify.error(t("hailReplay.historicFailed"), { cause: error });
      } finally {
        s.setHistoricLoading(false);
      }
    },
    [open, refresh, store, t],
  );

  const saveCurrent = useCallback(async (): Promise<void> => {
    const { detail } = store.getState();
    if (!detail) return;
    const source = detail.summary.source;
    if (source !== "simulation" && source !== "drawn") return;
    try {
      const saved = await window.api.hailEventsSave({
        name: detail.summary.name ?? "",
        source,
        cells: detail.cells,
      });
      notify.success(t("hailReplay.saved", { name: saved.name }));
      await refresh();
    } catch (error) {
      notify.error(t("hailReplay.saveFailed"), { cause: error });
    }
  }, [refresh, store, t]);

  const remove = useCallback(
    async (id: string): Promise<void> => {
      await window.api.hailEventsDelete(id);
      if (store.getState().detail?.summary.id === id)
        store.getState().setDetail(null);
      await refresh();
    },
    [refresh, store],
  );

  const importFile = useCallback(
    async (file: File): Promise<void> => {
      if (file.size > MAX_FOOTPRINT_BYTES) {
        notify.error(t("hailReplay.importTooLarge"));
        return;
      }
      try {
        const content = await file.text();
        // An empty file failed in the request check and showed its raw text.
        if (!content.trim()) {
          notify.error(t("hailReplay.importFailed"), {
            description: t("hailReplay.importInvalidJson"),
          });
          return;
        }
        const summary = await window.api.hailEventsImport(
          file.name.replace(/\.(geo)?json$/i, ""),
          content,
        );
        notify.success(t("hailReplay.imported", { name: summary.name }));
        await refresh();
        await open(summary.id, true);
      } catch (error) {
        notify.error(t("hailReplay.importFailed"), {
          description: importErrorText(errorReason(error), t),
        });
      }
    },
    [open, refresh, t],
  );

  return {
    refresh,
    open,
    simulateOutbreak,
    simulateAt,
    simulateAlong,
    simulateWorstTrack,
    finishDrawing,
    loadHistoric,
    saveCurrent,
    remove,
    importFile,
  };
}
