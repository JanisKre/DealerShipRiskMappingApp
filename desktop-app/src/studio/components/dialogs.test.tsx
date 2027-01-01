// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type Job, type Status } from "@studio/api";
import {
  makeJob,
  makeStatus,
  openMenu,
  renderStudio,
} from "@studio/test/renderStudio";
import { askConfirm } from "./ConfirmDialog";
import { JobSheet } from "./JobSheet";
import { RoundDialog } from "./RoundDialog";
import { SetupAction } from "./SetupAction";
import { SitesDialog } from "./SitesDialog";
import { ToolsMenu } from "./ToolsMenu";

const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole("button", { name });
const run = (): ReturnType<typeof vi.mocked<typeof api.run>> =>
  vi.mocked(api.run);

beforeEach(() => {
  vi.spyOn(api, "run").mockResolvedValue({ job: makeJob() });
  vi.spyOn(api, "stop").mockResolvedValue({ ok: true });
  vi.spyOn(api, "uploadDealers").mockResolvedValue({ rows: 120 });
});

describe("askConfirm", () => {
  const question = { title: "Wirklich?", text: "Sicher?", confirm: "Los" };
  const ask = (): Promise<boolean> => {
    let answer!: Promise<boolean>;
    act(() => {
      answer = askConfirm(question);
    });
    return answer;
  };

  it("resolves with the answer", async () => {
    renderStudio(<p />);
    const yes = ask();
    fireEvent.click(button("Los"));
    await expect(yes).resolves.toBe(true);
    const no = ask();
    fireEvent.click(button("Abbrechen"));
    await expect(no).resolves.toBe(false);
    const escaped = ask();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await expect(escaped).resolves.toBe(false);
  });

  it("says no to a question another one replaces, and without a host", async () => {
    const { unmount } = renderStudio(<p />);
    const first = ask();
    const second = ask();
    await expect(first).resolves.toBe(false);
    fireEvent.click(button("Los"));
    await expect(second).resolves.toBe(true);
    unmount();
    await expect(askConfirm(question)).resolves.toBe(false);
  });
});

describe("JobSheet", () => {
  const open = (job: Job | null, onChanged = vi.fn()): typeof onChanged => {
    renderStudio(<JobSheet job={job} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole("button"));
    return onChanged;
  };

  it("is empty before the first step", () => {
    open(null);
    expect(screen.getByText("Noch kein Schritt gestartet.")).toBeTruthy();
  });

  it("follows a running step and can stop it", async () => {
    const changed = open(
      makeJob({
        stage: 1,
        stages: [
          { key: "dataset", name: "x" },
          { key: "finetune", name: "x" },
          { name: "Eigener Schritt" },
        ],
        log: ["Zeile 1", "Zeile 2"],
      }),
    );
    expect(screen.getByText("2/3")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((x) => x.textContent)).toEqual(
      expect.arrayContaining([
        "Datensatz bauen",
        "Feintuning",
        "Eigener Schritt",
      ]),
    );
    expect(screen.getByText(/Zeile 1\s+Zeile 2/)).toBeTruthy();
    fireEvent.click(button("Abbrechen"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Weiterlaufen lassen" }),
    );
    await waitFor(() =>
      expect(screen.queryByText(/später fortsetzen/)).toBeNull(),
    );
    expect(api.stop).not.toHaveBeenCalled();
    fireEvent.click(button("Abbrechen"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Schritt abbrechen" }),
    );
    await screen.findByText("Abgebrochen.");
    expect(changed).toHaveBeenCalledOnce();
  });

  it("says when a step could not be stopped", async () => {
    vi.mocked(api.stop).mockRejectedValue(new ApiError("", "no_job", 409));
    const changed = open(makeJob());
    fireEvent.click(button("Abbrechen"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Schritt abbrechen" }),
    );
    await screen.findByText("Es läuft gerade kein Schritt.");
    expect(changed).not.toHaveBeenCalled();
  });

  it("names the reason of a failed step and keeps its log", () => {
    open(
      makeJob({
        status: "failed",
        ended: "2027-01-02T10:20:00",
        failedStages: ["evaluate"],
        error: {
          code: "stage_failed",
          stage: "x",
          stageKey: "train",
          message: "Kein Speicher frei",
        },
        log: ["Traceback"],
      }),
    );
    expect(screen.getByText("Fehlgeschlagen bei „Training“")).toBeTruthy();
    expect(screen.getByText("Kein Speicher frei")).toBeTruthy();
    expect(screen.getByText(/Weitergelaufen ohne: Auswerten/)).toBeTruthy();
    expect(screen.getByText("fehlgeschlagen")).toBeTruthy();
    fireEvent(
      screen.getByText("Traceback").closest("details")!,
      new Event("toggle"),
    );
    expect(screen.queryByRole("button", { name: "Abbrechen" })).toBeNull();
  });

  it("can end what is left of a lost step", () => {
    open(
      makeJob({
        status: "lost",
        orphans: true,
        ended: "2027-01-03T08:00:00",
        error: { code: "job_lost", stage: "Laden", message: "" },
      }),
    );
    expect(screen.getByText("Unterbrochen bei „Laden“")).toBeTruthy();
    expect(screen.getByText(/Der Schritt lief nicht weiter/)).toBeTruthy();
    expect(button("Abbrechen")).toBeTruthy();
  });

  it("stays where you scrolled to, and follows again at the end", () => {
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(100);
    const height = vi
      .spyOn(Element.prototype, "scrollHeight", "get")
      .mockReturnValue(500);
    const { rerender } = renderStudio(
      <JobSheet job={makeJob({ log: ["a"] })} onChanged={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button"));
    const log = screen.getByText("a");
    expect(log.scrollTop).toBe(500);
    const grow = (...lines: string[]): void => {
      height.mockReturnValue(500 + 100 * lines.length);
      rerender(<JobSheet job={makeJob({ log: lines })} onChanged={vi.fn()} />);
    };
    log.scrollTop = 100;
    fireEvent.scroll(log);
    grow("a", "b");
    expect(log.scrollTop).toBe(100);
    log.scrollTop = 700;
    fireEvent.scroll(log);
    grow("a", "b", "c");
    expect(log.scrollTop).toBe(800);
  });
});

describe("RoundDialog", () => {
  const open = (
    status: Status,
  ): { close: ReturnType<typeof vi.fn>; started: ReturnType<typeof vi.fn> } => {
    const [close, started] = [vi.fn(), vi.fn()];
    renderStudio(
      <RoundDialog
        open
        onOpenChange={close}
        status={status}
        onStarted={started}
      />,
    );
    return { close, started };
  };

  it("starts a round with what you chose", async () => {
    const { close, started } = open(
      makeStatus({ weights: ["dealer-obb", "round-01"] }),
    );
    expect(
      screen.getByText(/Messen auf den 2 Validierungsstandorten/),
    ).toBeTruthy();
    expect(screen.getByText("Dauer: etwa 31 Minuten.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Epochen"), {
      target: { value: "20" },
    });
    fireEvent.click(screen.getByRole("switch"));
    openMenu(screen.getByRole("combobox"));
    fireEvent.keyDown(screen.getByRole("option", { name: "round-01" }), {
      key: "Enter",
    });
    fireEvent.click(button("Runde starten"));
    await screen.findByText(/Runde gestartet/);
    expect(run()).toHaveBeenCalledWith("round", {
      base: "round-01",
      epochs: 20,
      pseudo: true,
    });
    expect(close).toHaveBeenCalledWith(false);
    expect(started).toHaveBeenCalledOnce();
  });

  it("refuses a number of epochs out of range", () => {
    open(makeStatus());
    fireEvent.change(screen.getByLabelText("Epochen"), {
      target: { value: "1,5" },
    });
    expect(button("Runde starten")).toHaveProperty("disabled", true);
    expect(screen.queryByText(/Dauer/)).toBeNull();
  });

  it("says why it cannot start", () => {
    const { close } = open(
      makeStatus({
        finishedSites: 1,
        dataset: { ...makeStatus().dataset, valSites: 0 },
        sites: { ...makeStatus().sites, checkedTiles: 108 },
      }),
    );
    expect(screen.getByRole("alert").textContent).toMatch(/mindestens 5/);
    expect(button("Runde starten")).toHaveProperty("disabled", true);
    expect(screen.queryByText(/Neue Vorschläge/)).toBeNull(); // every tile is done
    fireEvent.click(button("Abbrechen"));
    expect(close).toHaveBeenCalledWith(false);
  });

  it("stays open when the round is refused", async () => {
    run().mockRejectedValue(new ApiError("", "job_running", 409));
    const { close } = open(makeStatus());
    fireEvent.click(button("Runde starten"));
    await screen.findByText(/Es läuft schon ein Schritt/);
    expect(close).not.toHaveBeenCalled();
  });
});

describe("SitesDialog", () => {
  const choose = (file: File): void => {
    fireEvent.change(screen.getByLabelText("Händler-CSV"), {
      target: { files: [file] },
    });
  };
  const submit = (): HTMLElement => button("Standortliste anlegen");

  it("uploads the list and selects sites from it", async () => {
    const [close, started] = [vi.fn(), vi.fn()];
    renderStudio(<SitesDialog open onOpenChange={close} onStarted={started} />);
    expect(submit()).toHaveProperty("disabled", true);
    choose(new File(["ID,City\n1,Musterstadt\n"], "haendler.csv"));
    fireEvent.change(screen.getByLabelText("Standorte"), {
      target: { value: "40" },
    });
    fireEvent.click(submit());
    await screen.findByText(/120 Händler gelesen/);
    expect(api.uploadDealers).toHaveBeenCalledWith("ID,City\n1,Musterstadt\n");
    expect(run()).toHaveBeenCalledWith("sites", { count: 40 });
    expect(close).toHaveBeenCalledWith(false);
    expect(started).toHaveBeenCalledOnce();
  });

  it("refuses a file that is too big and an odd number of sites", () => {
    renderStudio(
      <SitesDialog open onOpenChange={vi.fn()} onStarted={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText("Standorte"), {
      target: { value: "3" },
    });
    expect(screen.getByText(/eine ganze Zahl von 5 bis 2000/)).toBeTruthy();
    const big = new File(["x"], "gross.csv");
    Object.defineProperty(big, "size", { value: 2_000_000 });
    choose(big);
    expect(screen.getByText(/höchstens 1,8 MB/)).toBeTruthy();
    expect(submit()).toHaveProperty("disabled", true);
  });

  it("stays open when the list is refused", async () => {
    vi.mocked(api.uploadDealers).mockRejectedValue(
      new ApiError("Spalte City fehlt", "odd", 400),
    );
    const close = vi.fn();
    renderStudio(<SitesDialog open onOpenChange={close} onStarted={vi.fn()} />);
    choose(new File(["ID"], "x.csv"));
    fireEvent.click(submit());
    await screen.findByText("Spalte City fehlt");
    expect(run()).not.toHaveBeenCalled();
    fireEvent.click(button("Abbrechen"));
    expect(close).toHaveBeenCalledExactlyOnceWith(false);
  });
});

describe("ToolsMenu", () => {
  const open = (more: Partial<Status> = {}): void => {
    renderStudio(<ToolsMenu status={makeStatus(more)} reload={vi.fn()} />);
    openMenu(button("Werkzeuge"));
  };
  const item = (name: string | RegExp): HTMLElement =>
    screen.getByRole("menuitem", { name });
  const off = (name: string | RegExp): string | null =>
    item(name).getAttribute("aria-disabled");

  it("starts a step with the current model", async () => {
    open();
    expect(screen.getByText("Modell: round-01")).toBeTruthy();
    fireEvent.click(item(/Fehleranalyse/));
    await screen.findByText(/^Gestartet/);
    expect(run()).toHaveBeenCalledWith("errors", {
      weights: "round-01",
      conf: 0.45,
    });
  });

  it("begins with the start weights", () => {
    open({ weights: [] });
    expect(screen.getByText(/yolo11s-obb.pt \(Startgewichte\)/)).toBeTruthy();
    expect(off(/Audit-Fragen/)).toBe("true");
    fireEvent.click(item(/Erste Vorschläge/));
    expect(run()).toHaveBeenCalledWith("autolabel", { base: "yolo11s-obb.pt" });
  });

  it("says why a step is not possible", () => {
    open({
      weights: [],
      baseModels: [],
      sites: { ...makeStatus().sites, sites: 0 },
      harvestBlocked: "no_app_db",
    });
    expect(screen.getByText("Modell: –")).toBeTruthy();
    expect(screen.getByText("Erst eine Standortliste anlegen.")).toBeTruthy();
    expect(screen.getByText("Keine App-Datenbank gefunden.")).toBeTruthy();
    expect(screen.getByText(/Erst die Startgewichte laden/)).toBeTruthy();
    expect(off(/Claude-Antworten/)).toBe("true");
    expect(off(/Claude-Bögen/)).toBeNull();
  });

  it("starts nothing beside a running step", () => {
    open({ job: makeJob(), harvestBlocked: "sandbox_harvest" });
    for (const x of screen.getAllByRole("menuitem"))
      expect(x.getAttribute("aria-disabled")).toBe("true");
  });

  it("opens the upload of a dealer list", async () => {
    open();
    fireEvent.click(item(/Standortliste aus Händler-CSV/));
    expect(await screen.findByLabelText("Händler-CSV")).toBeTruthy();
  });
});

describe("SetupAction", () => {
  const step = { title: "", text: "", label: "Weiter" };
  it("opens the upload or starts the job", async () => {
    const { unmount } = renderStudio(
      <SetupAction
        step={{ ...step, kind: "dealers" }}
        status={makeStatus()}
        onStarted={vi.fn()}
      />,
    );
    fireEvent.click(button("Weiter"));
    expect(await screen.findByLabelText("Händler-CSV")).toBeTruthy();
    unmount();
    const started = vi.fn();
    renderStudio(
      <SetupAction
        step={{ ...step, kind: "job", step: "fetch", options: {} }}
        status={makeStatus()}
        onStarted={started}
      />,
    );
    fireEvent.click(button("Weiter"));
    await waitFor(() => expect(started).toHaveBeenCalledOnce());
    expect(run()).toHaveBeenCalledWith("fetch", {});
  });
});
