import { beforeEach, describe, expect, it } from "vitest";
import { summarizeEvent, type HailEventDetail } from "@shared/hail-events";
import {
  simulateRecipe,
  simulationEvidence,
  type SimRecipe,
} from "@shared/hail-sim";
import type { HailstormScenario } from "@shared/types";
import { usePausedReview } from "@renderer/components/dashboard/reviewRunStore";
import { useAppStore } from "./appStore";
import { showCorridor, showStorm, useHailReplayStore } from "./hailReplayStore";

const storm: HailEventDetail = {
  summary: summarizeEvent("sim-1", "simulation", "Sturm", true, []),
  cells: [],
  evidence: simulationEvidence("simulation"),
};

const corridor: HailstormScenario = {
  id: "corridor-1",
  name: "Korridor",
  pathCoordinates: [
    [13.7, 51.0],
    [13.9, 51.1],
  ],
  widthKm: 20,
  intensityLevel: "HIGH",
  returnPeriodYears: 100,
  exposureMultiplier: 1,
  modelVersion: "test",
};

describe("one hail scenario at a time", () => {
  beforeEach(() => {
    useAppStore.getState().setScenario(null);
    useHailReplayStore.getState().setDetail(null);
  });

  it("a storm takes the place of the corridor", () => {
    useAppStore.getState().setScenario(corridor);

    showStorm(storm, true);

    expect(useHailReplayStore.getState().detail).toBe(storm);
    expect(useAppStore.getState().scenario).toBeNull();
  });

  it("a corridor takes the place of the storm", () => {
    useHailReplayStore.getState().setDetail(storm);

    showCorridor(corridor);

    expect(useAppStore.getState().scenario).toBe(corridor);
    expect(useHailReplayStore.getState().detail).toBeNull();
  });
});

describe("settings change the generated storm on the map", () => {
  const recipe: SimRecipe = {
    kind: "point",
    seed: 3,
    t0: Date.UTC(2026, 6, 4, 13),
    start: [13.7, 51.0],
  };

  function generated(): HailEventDetail {
    const cells = simulateRecipe(recipe, useHailReplayStore.getState().sim);
    return {
      summary: summarizeEvent(
        "sim-3",
        "simulation",
        "Einzelsturm",
        true,
        cells,
      ),
      cells,
      evidence: simulationEvidence("simulation"),
    };
  }

  beforeEach(() => {
    useAppStore.getState().setScenario(null);
    useHailReplayStore.getState().setDetail(null);
    useHailReplayStore.getState().setSim({
      strength: "severe",
      headingDeg: 55,
      speedKmh: 50,
      durationMin: 120,
    });
  });

  it("makes the same storm again with the new setting", () => {
    showStorm(generated(), false, recipe);
    const before = useHailReplayStore.getState().detail!;

    useHailReplayStore.getState().tune({ headingDeg: 180 });

    const after = useHailReplayStore.getState();
    expect(after.sim.headingDeg).toBe(180);
    // The same event (no new zoom, same name), other cells.
    expect(after.detail!.summary.id).toBe("sim-3");
    expect(after.detail!.summary.name).toBe("Einzelsturm");
    expect(after.detail!.cells[0].p).toEqual(before.cells[0].p);
    expect(after.detail!.cells.at(-1)!.p[1]).toBeLessThan(
      before.cells.at(-1)!.p[1],
    );
    expect(after.detail!.summary.bbox).not.toEqual(before.summary.bbox);
  });

  it("keeps the replay at the same moment of the storm's life", () => {
    showStorm(generated(), false, recipe);
    const { summary } = useHailReplayStore.getState().detail!;
    useHailReplayStore
      .getState()
      .setTime(summary.start + (summary.end - summary.start) / 2);

    useHailReplayStore.getState().tune({ durationMin: 60 });

    const after = useHailReplayStore.getState();
    const span = after.detail!.summary.end - after.detail!.summary.start;
    expect(span).toBe(60 * 60 * 1000);
    expect(after.time).toBe(after.detail!.summary.start + span / 2);
  });

  it("leaves an opened or saved storm as it is", () => {
    const opened = generated();
    showStorm(opened);

    useHailReplayStore.getState().tune({ strength: "extreme" });

    expect(useHailReplayStore.getState().sim.strength).toBe("extreme");
    expect(useHailReplayStore.getState().detail).toBe(opened);
  });

  it("forgets the recipe with the storm", () => {
    showStorm(generated(), false, recipe);
    expect(useHailReplayStore.getState().recipe).toEqual(recipe);
    showCorridor(corridor);
    expect(useHailReplayStore.getState().recipe).toBeNull();
  });
});

describe("another portfolio", () => {
  it("clears the storm made for the portfolio that was left", async () => {
    useAppStore.setState({ dealerships: [], sessionId: null });
    const store = useHailReplayStore.getState();
    showStorm(storm, true);
    store.setIncludeNewBusiness(true);
    store.setMapMode("draw");
    usePausedReview.getState().pause(["a"], "a");

    // A first save only gives the portfolio its id.
    useAppStore.setState({ sessionId: "s1", sessionName: "Bestand" });
    expect(useHailReplayStore.getState().detail).toBe(storm);

    useAppStore.setState({ sessionId: null });
    await useAppStore.getState().newPortfolio();

    expect(useHailReplayStore.getState()).toMatchObject({
      detail: null,
      recipe: null,
      playing: false,
      mapMode: null,
      includeNewBusiness: false,
    });
    expect(usePausedReview.getState().ids).toBeNull();
  });
});
