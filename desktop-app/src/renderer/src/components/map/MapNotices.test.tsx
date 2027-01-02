// @vitest-environment jsdom
import { act, fireEvent, screen } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DealershipInput } from "@shared/types";
import { usePausedReview } from "@renderer/components/dashboard/reviewRunStore";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  CENTER,
  editableSites,
  lot,
  makeBoundary,
  makeDetection,
  makeSite,
  plain,
  settle,
} from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import {
  AnalysisErrorNotice,
  AnalysisProgressNotice,
  BoundaryEditNotices,
  BoundaryReviewHint,
  DetectionModelHint,
  DetectionReviewNotice,
  NoClustersHint,
  PausedReviewNotice,
  ResumeAnalysisNotice,
} from "./MapNotices";

const a = makeSite("a");
const b = makeSite("b");

/** The notices sit on the map page, inside the app's router. */
function Path(): ReactNode {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
const show = (
  notice: ReactNode,
  api: Partial<Window["api"]> = {},
): ReturnType<typeof renderWithProviders> =>
  renderWithProviders(
    <MemoryRouter initialEntries={["/map"]}>
      {notice}
      <Path />
    </MemoryRouter>,
    { api },
  );
const path = (): string => document.querySelector("output")!.textContent!;
const text = (): string => plain(document.body.textContent);
const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(button(name));
  await settle();
};
const input = (id: string): DealershipInput => ({
  id,
  name: `Autohaus ${id.toUpperCase()}`,
  address: "Musterweg 1, 99999 Musterstadt",
});

afterEach(() => usePausedReview.getState().clear());

describe("progress of a running analysis", () => {
  const running = (done: number, total: number, minutesAgo = 0): void =>
    useAppStore.setState({
      analyzing: true,
      progress: { done, total, startedAt: Date.now() - minutesAgo * 60_000 },
    });

  it("counts the locations and names the ones in work", () => {
    useAppStore.setState({
      dealerships: [a],
      analyzingIds: ["a", "n", "x"],
      pendingAnalysis: [input("n")],
    });
    running(1, 4);
    show(<AnalysisProgressNotice />);
    expect(text()).toContain("1 von 4 Standorten analysiert");
    expect(text()).toContain("Restzeit wird geschätzt…");
    expect(text()).toContain("Autohaus A · Autohaus N · x");
    expect(screen.getByRole("progressbar").getAttribute("aria-label")).toBe(
      "1 von 4 Standorten analysiert",
    );
  });

  it.each([
    // 1 min per location: 8 and 200 minutes to go.
    [4, 12, 4, "noch ca. 6–10 Min."],
    [4, 52, 4, "noch ca. 35 Min.–1 Std. 0 Min."],
    [4, 204, 4, "noch ca. 2 Std. 30 Min.–4 Std. 15 Min."],
  ])("estimates the rest after %i of %i", (done, total, minutes, label) => {
    vi.useFakeTimers({ now: new Date("2026-12-01T12:00:00Z") });
    running(done, total, minutes);
    show(<AnalysisProgressNotice />);
    expect(text()).toContain(label);
  });

  it("says at once that it is stopping", async () => {
    running(1, 4);
    show(<AnalysisProgressNotice />);
    await press("Analyse stoppen");
    expect(button("Wird gestoppt…")).toHaveProperty("disabled", true);
    act(() => useAppStore.setState({ analyzing: false }));
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

describe("after an analysis", () => {
  it("names the locations that failed and tries them again", async () => {
    const retry = vi.fn(async () => {});
    const dismiss = vi.fn();
    useAppStore.setState({
      dealerships: [a],
      analysisErrors: { a: "timeout", n: "no image" },
      failedInputs: { n: input("n") },
      retryFailedAnalyses: retry,
    });
    show(<AnalysisErrorNotice dismissed={false} onDismiss={dismiss} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "2 Standorte konnten nicht analysiert werden",
    );
    expect(text()).toContain("Autohaus A · Autohaus N");
    await press("Erneut versuchen");
    expect(retry).toHaveBeenCalledTimes(1);
    await press("Hinweis ausblenden");
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("says nothing without errors, when dismissed or while analysing", () => {
    show(<AnalysisErrorNotice dismissed={false} onDismiss={() => {}} />);
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => useAppStore.setState({ analysisErrors: { a: "timeout" } }));
    expect(screen.getByRole("alert")).toBeTruthy();
    act(() => useAppStore.setState({ analyzing: true }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers to go on with an interrupted one", async () => {
    const resume = vi.fn(async () => {});
    const later = vi.fn();
    useAppStore.setState({
      pendingAnalysis: [input("n")],
      resumeAnalysis: resume,
    });
    show(<ResumeAnalysisNotice dismissed={false} onDismiss={later} />);
    expect(text()).toContain("1 Standort noch nicht analysiert");
    await press("Später");
    expect(later).toHaveBeenCalledTimes(1);
    // The queue is not emptied: those rows exist nowhere else.
    expect(useAppStore.getState().pendingAnalysis).toHaveLength(1);
    await press("Analyse fortsetzen");
    expect(resume).toHaveBeenCalledTimes(1);
    act(() => useAppStore.setState({ analysisErrors: { a: "timeout" } }));
    expect(
      screen.queryByRole("button", { name: "Analyse fortsetzen" }),
    ).toBeNull();
  });
});

describe("unsaved boundaries", () => {
  const original = makeBoundary();
  const edited = {
    ...a,
    boundary: makeBoundary({
      source: "manual",
      polygon: lot(CENTER.lat, CENTER.lon, 0.0004),
    }),
    boundaryBeforeManualEdit: original,
  };

  it("undoes the last change", async () => {
    editableSites(edited);
    useAppStore.setState({
      boundaryEditIds: ["a"],
      boundaryHistory: { a: [original] },
    });
    show(<BoundaryEditNotices />);
    expect(text()).toContain("Grenze für Autohaus A bearbeitet.");
    await press("Rückgängig");
    expect(useAppStore.getState().dealerships[0].boundary?.polygon).toEqual(
      original.polygon,
    );
  });

  it("brings back the automatic boundary", async () => {
    editableSites(edited);
    useAppStore.setState({ boundaryEditIds: ["a"] });
    show(<BoundaryEditNotices />);
    expect(button("Rückgängig")).toHaveProperty("disabled", true);
    await press("Standard wiederherstellen");
    expect(useAppStore.getState().dealerships[0].boundary).toMatchObject({
      source: "alkis",
      polygon: original.polygon,
    });
  });

  it("saves one and steps to the next", async () => {
    const save = vi.fn(async () => {});
    editableSites(edited, b, makeSite("c"));
    useAppStore.setState({
      // A location deleted meanwhile is no edit any more.
      boundaryEditIds: ["gone", "c", "b", "a"],
      selectedId: "a",
      saveBoundaryEdit: save,
    });
    show(<BoundaryEditNotices />);
    await press("Speichern & Fahrzeuge neu zählen");
    expect(save).toHaveBeenCalledWith("a");
    expect(text()).toContain("2 weitere Standorte mit ungespeicherter Grenze.");
    await press("Nächsten zeigen");
    expect(["b", "c"]).toContain(useAppStore.getState().selectedId);
    expect(text()).not.toContain("Grenze für Autohaus A");
  });

  it("waits while the vehicles are counted, and says why that failed", () => {
    editableSites(edited);
    useAppStore.setState({
      boundaryEditIds: ["a"],
      detectionUpdateIds: ["a"],
    });
    show(<BoundaryEditNotices />);
    expect(button("Speichern & Fahrzeuge neu zählen")).toHaveProperty(
      "disabled",
      true,
    );
    act(() =>
      useAppStore.setState({
        detectionUpdateIds: [],
        detectionUpdateErrors: { a: "Kein Luftbild verfügbar" },
      }),
    );
    expect(button("Speichern & Fahrzeuge neu zählen")).toHaveProperty(
      "disabled",
      false,
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Kein Luftbild verfügbar",
    );
  });
});

describe("the vehicle review", () => {
  it("adds up what was counted, added and removed", async () => {
    const save = vi.fn();
    const discard = vi.fn();
    const point = { lat: CENTER.lat, lon: CENTER.lon };
    show(
      <DetectionReviewNotice
        dealership={{ ...a, detection: makeDetection({ vehicleCount: 42 }) }}
        draft={{
          manualVehicleCount: 43,
          manualVehiclePoints: [point, point],
          manualVehicleRemovedPoints: [point],
        }}
        onSave={save}
        onDiscard={discard}
      />,
    );
    expect(text()).toContain(
      "Erkannt 42 · hinzugefügt 2 · entfernt 1 · gesamt 43",
    );
    await press("Prüfung speichern");
    await press("Verwerfen");
    expect([save, discard].map((fn) => fn.mock.calls.length)).toEqual([1, 1]);
  });
});

describe("a review paused for a correction", () => {
  it("waits for the edit, then leads back to the dashboard", async () => {
    usePausedReview.getState().pause(["a", "b"], "a");
    useMapStore.getState().setEditing(true);
    show(<PausedReviewNotice />);
    expect(text()).not.toContain("Prüfung pausiert");
    act(() => useMapStore.getState().setEditing(false));
    await press("Prüfung fortsetzen");
    expect(path()).toBe("/dashboard");
    await press("Prüfung beenden");
    expect(usePausedReview.getState().resumeId).toBeNull();
    expect(text()).not.toContain("Prüfung pausiert");
  });
});

describe("boundaries to check", () => {
  const props = {
    count: 3,
    openCount: 5,
    openBoundaryCount: 3,
    fallbackCount: 2,
    target: null,
    position: 0,
    fallbackFilterActive: false,
    onConfirm: vi.fn(),
    onCorrect: vi.fn(),
    onNext: vi.fn(),
    onStartReview: vi.fn(),
    onShowFallback: vi.fn(),
    onDismiss: vi.fn(),
  } satisfies ComponentProps<typeof BoundaryReviewHint>;
  afterEach(() => vi.clearAllMocks());

  it("says how many there are and where to start", async () => {
    show(<BoundaryReviewHint {...props} />);
    expect(text()).toContain("5 Prüfpunkte, davon 3 Grenzen");
    expect(text()).toContain("2 davon sind nur geschätzte Grenzen");
    await press("Prüfen (5)");
    await press("Grenzen auf der Karte prüfen");
    await press("Geschätzte Grenzen zeigen");
    await press("Hinweis ausblenden");
    for (const called of ["onStartReview", "onNext", "onShowFallback"] as const)
      expect(props[called]).toHaveBeenCalledTimes(1);
    expect(props.onDismiss).toHaveBeenCalledTimes(1);
  });

  it("does not offer the filter that is already set", () => {
    show(<BoundaryReviewHint {...props} fallbackFilterActive />);
    expect(
      screen.queryByRole("button", { name: "Geschätzte Grenzen zeigen" }),
    ).toBeNull();
  });

  it("asks about the selected location", async () => {
    show(<BoundaryReviewHint {...props} target={a} position={2} />);
    expect(text()).toContain(
      "2/3 · Autohaus A: Deckt die Grenze das Autohaus-Gelände ab?",
    );
    await press(/^Ja, bestätigen/);
    await press(/^Korrigieren/);
    await press(/^Nächste/);
    expect(props.onConfirm).toHaveBeenCalledWith("a");
    expect(props.onCorrect).toHaveBeenCalledWith(a);
    expect(props.onNext).toHaveBeenCalledTimes(1);
  });

  it("has no next one after the last", () => {
    show(
      <BoundaryReviewHint
        {...props}
        count={1}
        fallbackCount={0}
        target={a}
        position={1}
      />,
    );
    expect(screen.queryByRole("button", { name: /^Nächste/ })).toBeNull();
    expect(text()).not.toContain("geschätzte");
  });
});

describe("estimated vehicle counts", () => {
  const props = { count: 2, total: 9, onDismiss: () => {} };

  it("leads to the setup while there is no model", async () => {
    show(
      <DetectionModelHint
        {...props}
        modelAvailable={false}
        onReanalyze={() => {}}
      />,
    );
    expect(text()).toContain(
      "Fahrzeugzahlen für 2 von 9 Standorten nur geschätzt",
    );
    await press("Fahrzeugerkennung einrichten");
    expect(path()).toBe("/settings?section=data");
  });

  it("offers the re-analysis once the model is there", async () => {
    const again = vi.fn();
    show(<DetectionModelHint {...props} modelAvailable onReanalyze={again} />);
    await press("2 Standorte neu analysieren");
    expect(again).toHaveBeenCalledTimes(1);
    expect(path()).toBe("/map");
  });
});

describe("no accumulations to see", () => {
  it.each([
    [0, "mindestens 2 Standorte innerhalb von 10 km"],
    [1, "Die Kumulation liegt nicht im Ausschnitt"],
    [3, "Keine der 3 Kumulationen liegt im Ausschnitt"],
  ])("explains it with %i out of view", async (outOfView, message) => {
    const dismiss = vi.fn();
    show(
      <NoClustersHint
        radiusKm={10}
        outOfView={outOfView}
        onDismiss={dismiss}
      />,
    );
    expect(text()).toContain(message);
    await press("Hinweis ausblenden");
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});
