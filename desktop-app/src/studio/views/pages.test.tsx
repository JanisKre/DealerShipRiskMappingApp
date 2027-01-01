// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  ApiError,
  type Evaluation,
  type ModelFiles,
  type Round,
  type Run,
  type Status,
} from "@studio/api";
import {
  makeJob,
  makeStatus,
  openMenu,
  renderStudio,
} from "@studio/test/renderStudio";
import { ModelsView } from "./ModelsView";
import { OverviewView } from "./OverviewView";
import { TrainingView } from "./TrainingView";

const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const disabled = (name: string | RegExp): unknown =>
  (button(name) as HTMLButtonElement).disabled;
const run = (): ReturnType<typeof vi.mocked<typeof api.run>> =>
  vi.mocked(api.run);

const installed = (more: Partial<ModelFiles> = {}): ModelFiles => ({
  sha256: "aa",
  manifestSha256: "aa",
  version: "2027-01-01",
  defaultConfidence: 0.45,
  trainingData: [],
  manifestMatches: true,
  modified: "2027-01-01T10:00:00",
  weights: "round-01",
  ...more,
});
const models = (more: Partial<Status["models"]> = {}): Status["models"] => ({
  ...makeStatus().models,
  ...more,
});
const evaluation = (
  name: string,
  more: Partial<Evaluation> = {},
): Evaluation => ({
  file: `${name}.json`,
  pipeline: "app-inferWindow",
  run: name,
  thresholds: [
    { conf: 0.3, mae: 4, bias: 0.05, within10: 0.5 },
    { conf: 0.4, mae: 3, bias: 0.01, within10: 0.6 },
    { conf: 0.5, mae: 5, bias: -0.1, within10: 0.4 },
  ],
  ...more,
});
const round = (name: string, more: Partial<Round> = {}): Round => ({
  run: name,
  base: "dealer-obb",
  epochs: 15,
  pseudo: false,
  started: "2027-01-01T10:00:00",
  finishedSites: 9,
  checkedTiles: 81,
  state: "done",
  appBest: null,
  ...more,
});
const trained = (name: string, more: Partial<Run> = {}): Run => ({
  name,
  model: "yolo11s-obb",
  epochs: 15,
  lastEpoch: 15,
  best: { epoch: 12, map50: 0.875 },
  state: "finished",
  hasBest: true,
  hasLast: true,
  curve: Array.from({ length: 15 }, (_, i) => [i + 1, 0.6 + i / 50]),
  modified: "2027-01-01T11:00:00",
  ...more,
});

beforeEach(() => {
  vi.spyOn(api, "run").mockResolvedValue({ job: makeJob() });
});

describe("OverviewView", () => {
  const open = (more: Partial<Status>): ReturnType<typeof vi.fn> => {
    const go = vi.fn();
    renderStudio(
      <OverviewView status={makeStatus(more)} go={go} reload={vi.fn()} />,
    );
    return go;
  };
  const review = makeStatus().review;
  const answered = { ...review, questions: 0 };
  const finished = { ...answered, doneTiles: 9 };

  it.each<[string, Partial<Status>, string, string]>([
    ["a running step", { job: makeJob() }, "Kacheln laden", "label"],
    ["tasks by hand", { tasksOpen: true }, "Validierung prüfen", "check"],
    ["open questions", {}, "5 Fragen in 1 Standort", "label"],
    [
      "audit questions",
      { review: answered, audit: { ...review, questions: 1 } },
      "1 Audit-Frage",
      "check",
    ],
    [
      "tiles to finish",
      { review: answered },
      "7 Kacheln noch nicht fertig",
      "label",
    ],
    [
      "a round to compare",
      { review: finished, rounds: [round("round-01")] },
      "Modelle vergleichen",
      "models",
    ],
    ["the first training", { review: finished }, "Erstes Training", "training"],
  ])("leads to %s", (_, more, title, view) => {
    const go = open(more);
    const heading = screen.getByRole("heading", { name: title, level: 2 });
    fireEvent.click(
      within(heading.parentElement!.parentElement!).getByRole("button"),
    );
    expect(go).toHaveBeenCalledExactlyOnceWith(view);
  });

  it("starts the setup of a fresh clone right here", async () => {
    const none = { ...review, tiles: 0 };
    open({
      review: none,
      audit: none,
      sites: { ...makeStatus().sites, tiles: 0 },
    });
    fireEvent.click(button("Kacheln laden"));
    await waitFor(() => expect(run()).toHaveBeenCalledWith("fetch", {}));
  });

  it("shows the installed model with its error and what is shipped", () => {
    open({
      evals: [evaluation("round-01")],
      rounds: [
        round("round-01", {
          appBest: { conf: 0.4, mae: 3, bias: 0.01, within10: 0.6 },
        }),
      ],
      models: models({
        installed: installed(),
        release: { ...models().release, onnxSha256: "aa", tag: "model-1" },
      }),
    });
    expect(screen.getByText("2027-01-01")).toBeTruthy();
    expect(
      screen.getByText(/Zählfehler 3,0 Fahrzeuge je Standort, Bias \+1,0\s%/),
    ).toBeTruthy();
    expect(
      screen.getByText("Wird mit der App ausgeliefert (model-1)."),
    ).toBeTruthy();
    expect(screen.getByText("MAE 3,0 in round-01")).toBeTruthy();
    expect(screen.getByText("installiert = Release")).toBeTruthy();
  });

  it("says what there is not yet", () => {
    open({
      sites: { ...makeStatus().sites, sites: 0, finished: 0, perState: {} },
      rounds: [round("round-02", { state: "failed" })],
      models: models({ release: { ...models().release, tag: "model-1" } }),
    });
    expect(screen.getByText(/^Noch keine Standortliste/)).toBeTruthy();
    expect(screen.getByText("Noch nicht gemessen.")).toBeTruthy();
    expect(screen.getByText("Ausgeliefert wird model-1.")).toBeTruthy();
    expect(
      screen.getByText("1 Runde, zuletzt round-02 (nicht fertig)"),
    ).toBeTruthy();
  });
});

describe("TrainingView", () => {
  const open = (more: Partial<Status> = {}): ReturnType<typeof vi.fn> => {
    const reload = vi.fn();
    renderStudio(<TrainingView status={makeStatus(more)} reload={reload} />);
    return reload;
  };
  const field = (name: string, value: string): void => {
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  };

  it("lists the rounds, the latest first, with what became of them", () => {
    open({
      runs: [trained("round-01")],
      rounds: [
        round("round-01", {
          appBest: { conf: 0.4, mae: 3, bias: 0.01, within10: 0.6 },
        }),
        round("round-02", { failedStages: ["evaluate"] }),
        round("round-03"),
        round("round-04", { state: "failed", failedStageKey: "train" }),
        round("round-05", { state: "running", failedStageKey: "train" }),
      ],
    });
    const rows = screen.getAllByRole("row").slice(1);
    const row = (i: number): string => rows[i].textContent;
    expect(row(0)).toMatch(/round-05.*läuft$/);
    expect(row(1)).toMatch(/round-04.*fehlgeschlagen bei Training$/);
    expect(row(2)).toMatch(/round-03.*ohne Modell$/);
    expect(row(3)).toMatch(/round-02.*Weitergelaufen ohne: Auswerten/);
    expect(row(4)).toMatch(/round-01.*15 \/ 15.*0,875.*3,0 bei 0,40.*fertig$/);
  });

  it("starts a training from scratch", async () => {
    const reload = open({ baseModels: ["a.pt", "b.pt"] });
    expect(screen.getByText(/^Noch keine Runde/)).toBeTruthy();
    field("Name", "Mein Lauf");
    expect(disabled("Training starten")).toBe(true);
    field("Name", "mein-lauf");
    field("Epochen", "0");
    expect(screen.getByText("Epochen: ganze Zahl von 1 bis 300.")).toBeTruthy();
    field("Epochen", "80");
    openMenu(screen.getByRole("combobox"));
    fireEvent.keyDown(screen.getByRole("option", { name: "b.pt" }), {
      key: "Enter",
    });
    fireEvent.click(button("Training starten"));
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(run()).toHaveBeenCalledWith("train", {
      name: "mein-lauf",
      model: "b.pt",
      epochs: 80,
    });
  });

  it("builds only the dataset, and goes on with an interrupted run", async () => {
    open({
      runs: [
        trained("alt", { state: "interrupted", lastEpoch: 4 }),
        trained("weg", { state: "interrupted", hasLast: false }),
      ],
      dataset: { ...makeStatus().dataset, built: null },
    });
    expect(screen.getByText("Noch nie gebaut")).toBeTruthy();
    expect(disabled("Training starten")).toBe(true);
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(button("Nur Datensatz bauen"));
    await waitFor(() =>
      expect(run()).toHaveBeenCalledWith("dataset", { pseudo: true }),
    );
    expect(screen.queryByRole("button", { name: /^weg/ })).toBeNull();
    fireEvent.click(button("alt fortsetzen"));
    await waitFor(() =>
      expect(run()).toHaveBeenLastCalledWith("train", {
        name: "alt",
        resume: true,
      }),
    );
  });

  it("downloads the start weights only after you agreed", async () => {
    open({ baseModels: [], finishedSites: 1 });
    expect(disabled("Nur Datensatz bauen")).toBe(true);
    fireEvent.click(button("yolo11s-obb.pt laden"));
    fireEvent.click(await screen.findByRole("button", { name: "Abbrechen" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(run()).not.toHaveBeenCalled();
    fireEvent.click(button("yolo11s-obb.pt laden"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Herunterladen" }),
    );
    await waitFor(() =>
      expect(run()).toHaveBeenCalledWith("base-weights", {
        model: "yolo11s-obb.pt",
      }),
    );
  });

  it("selects start weights that arrive meanwhile", () => {
    const { rerender } = renderStudio(
      <TrainingView status={makeStatus({ baseModels: [] })} reload={vi.fn()} />,
    );
    rerender(<TrainingView status={makeStatus()} reload={vi.fn()} />);
    expect(screen.getByRole("combobox").textContent).toBe("yolo11s-obb.pt");
  });

  it("draws a curve per run with the values under the pointer", async () => {
    open({
      runs: [
        trained("round-01"),
        trained("kurz", { curve: [[1, 0.5]] }),
        trained("leer", { curve: [] }),
      ],
    });
    const chart = document.querySelector(".recharts-wrapper")!;
    expect(chart.querySelectorAll(".recharts-line")).toHaveLength(2);
    fireEvent.mouseMove(chart, { clientX: 500, clientY: 100 });
    await screen.findByText(/^Epoche \d+$/);
  });
});

describe("ModelsView", () => {
  const open = (more: Partial<Status> = {}): ReturnType<typeof vi.fn> => {
    const reload = vi.fn();
    renderStudio(<ModelsView status={makeStatus(more)} reload={reload} />);
    return reload;
  };
  const two = {
    weights: ["round-01", "round-02", "round-03"],
    evals: [
      evaluation("round-01"),
      evaluation("round-02", {
        thresholds: [
          { conf: 0.3, mae: 2, bias: 0, within10: 0.7 },
          { conf: 0.4, mae: 4, bias: 0.1, within10: 0.4 },
        ],
      }),
      evaluation("round-02", { pipeline: "ultralytics", map50: 0.912 }),
    ],
  };

  it("compares the runs at the suggested threshold", () => {
    open({ ...two, models: models({ installed: installed() }) });
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0].textContent).toMatch(
      /round-01installiert0,403,0\+1,0\s%60\s%–$/,
    );
    expect(rows[1].textContent).toMatch(
      /round-020,30 \(Rand\)2,00,0\s%70\s%0,912Installieren$/,
    );
    expect(rows[2].textContent).toMatch(/round-03–––––Messen$/);
    expect(screen.getByText(/^„Rand“/)).toBeTruthy();
  });

  it("measures a run and installs one after you agreed", async () => {
    const reload = open(two);
    fireEvent.click(button("Messen"));
    await waitFor(() =>
      expect(run()).toHaveBeenCalledWith("measure", { weights: "round-03" }),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Installieren" })[1]);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch(/Standard-Schwelle 0,30/);
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Installieren" }),
    );
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    expect(run()).toHaveBeenLastCalledWith("export", {
      weights: "round-02",
      defaultConf: 0.3,
      install: true,
    });
  });

  it("ships the installed model and hands out the commands", async () => {
    const pin = vi
      .spyOn(api, "pinRelease")
      .mockRejectedValueOnce(new ApiError("Repo nicht sauber", "odd", 409))
      .mockResolvedValue({ tag: "model-2", commands: ["git status"] });
    const copied = vi.fn(async () => {});
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText: copied },
    });
    const reload = open({ models: models({ installed: installed() }) });
    const ship = async (answer: string): Promise<void> => {
      fireEvent.click(button("Installiertes Modell ausliefern"));
      fireEvent.click(await screen.findByRole("button", { name: answer }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await ship("Abbrechen");
    expect(pin).not.toHaveBeenCalled();
    await ship("Ausliefern");
    await screen.findByText("Repo nicht sauber");
    await ship("Ausliefern");
    await screen.findByText("git status");
    expect(pin).toHaveBeenLastCalledWith("installed");
    expect(reload).toHaveBeenCalledOnce();
    fireEvent.click(button("Kopieren"));
    await screen.findByText("Kopiert.");
    expect(copied).toHaveBeenCalledWith("git status");
  });

  it.each<[string, Partial<Status>, RegExp]>([
    ["nothing is installed", {}, /^Noch kein Modell installiert/],
    [
      "the model does not match its manifest",
      { models: models({ installed: installed({ manifestMatches: false }) }) },
      /passt nicht zu seinem Manifest/,
    ],
    [
      "a step runs",
      { job: makeJob(), models: models({ installed: installed() }) },
      /^Es läuft gerade ein Schritt/,
    ],
    [
      "the studio runs in a sandbox",
      {
        models: models({
          installBlocked: "sandbox_install",
          release: { ...models().release, blocked: "sandbox_release" },
        }),
      },
      /Ausliefern ändert desktop-app/,
    ],
  ])("does not ship when %s", (_, more, why) => {
    open(more);
    expect(screen.getByText(why)).toBeTruthy();
    expect(disabled("Installiertes Modell ausliefern")).toBe(true);
  });

  it("offers nothing when the installed model is the shipped one", () => {
    open({
      weights: [],
      dataset: { ...makeStatus().dataset, valSites: 0 },
      models: models({
        installed: installed(),
        release: { ...models().release, onnxSha256: "aa" },
      }),
    });
    expect(screen.getByText("identisch")).toBeTruthy();
    expect(screen.getByText(/^Noch kein trainiertes Modell/)).toBeTruthy();
    expect(screen.getByText("Noch keine Messwerte.")).toBeTruthy();
  });
});
