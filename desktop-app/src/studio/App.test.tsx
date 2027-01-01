// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type Job, type Status } from "./api";
import { App } from "./App";
import i18n, { initialLanguage } from "./i18n";
import { OFFLINE_EVENT } from "./lib";
import {
  advance,
  controlTimers,
  makeJob,
  makeStatus,
  openMenu,
  stubImages,
} from "./test/renderStudio";

async function open(more: Partial<Status> = {}): Promise<void> {
  vi.mocked(api.status).mockResolvedValue(makeStatus(more));
  render(<App />);
  await advance(0);
}
const area = (name: string): HTMLElement =>
  within(screen.getByRole("navigation", { name: "Bereiche" })).getByRole(
    "button",
    { name },
  );
const go = async (name: string): Promise<void> => {
  fireEvent.click(area(name));
  await advance(0);
};
const offline = new ApiError("", "offline", 0);

beforeEach(() => {
  controlTimers();
  stubImages();
  vi.spyOn(api, "status");
  vi.spyOn(api, "job").mockResolvedValue({ job: null });
  vi.spyOn(api, "queue").mockResolvedValue({
    mode: "label",
    sites: [],
    skipped: [],
    locked: false,
  });
  vi.spyOn(api, "check").mockResolvedValue({
    ready: false,
    sites: 0,
    train: { open: 0, answered: 0 },
    sets: [],
  });
});

describe("the studio page", () => {
  it("opens every area and remembers the last one", async () => {
    await open();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Übersicht",
    );
    for (const name of ["Labeln", "Aufgaben", "Training", "Modelle"]) {
      await go(name);
      expect(area(name).getAttribute("aria-current")).toBe("page");
    }
    expect(localStorage.getItem("studio.view")).toBe("models");
    await go("Übersicht");
  });

  it("starts where you left, or on the overview", async () => {
    localStorage.setItem("studio.view", "models");
    await open();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Modelle",
    );
  });

  it("still opens when the browser keeps nothing", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await open();
    await go("Training");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Training",
    );
  });

  it("names a sandbox", async () => {
    await open({ sandbox: { data: "/tmp/daten", appModels: null } });
    expect(screen.getByTitle("Daten: /tmp/daten").textContent).toBe("Sandbox");
  });

  it("shows one banner while the studio is gone and comes back by itself", async () => {
    vi.mocked(api.status).mockRejectedValue(offline);
    render(<App />);
    await advance(0);
    expect(screen.getByRole("alert").textContent).toMatch(/nicht erreichbar/);
    expect(screen.getByLabelText("Lädt…")).toBeTruthy();
    vi.mocked(api.status).mockResolvedValue(makeStatus());
    await advance(5000);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });

  it("checks at once when a request elsewhere found nobody", async () => {
    await open();
    vi.mocked(api.status).mockRejectedValue(offline);
    fireEvent(window, new Event(OFFLINE_EVENT));
    await advance(0);
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("looks for news every 30 seconds, but not in a hidden tab", async () => {
    await open();
    await advance(30_000);
    expect(api.status).toHaveBeenCalledTimes(2);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    await advance(30_000);
    expect(api.status).toHaveBeenCalledTimes(2);
  });

  it("speaks the language you choose", async () => {
    await open();
    openMenu(screen.getByRole("button", { name: "Sprache" }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "English" }));
    await advance(0);
    expect(screen.getByRole("button", { name: "Overview" })).toBeTruthy();
    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem("studio.language")).toBe("en");
    await i18n.changeLanguage("de");
  });
});

describe("a running job", () => {
  const ends = async (more: Partial<Job>): Promise<void> => {
    await open({ job: makeJob() });
    vi.mocked(api.job).mockRejectedValueOnce(offline); // one look fails
    await advance(2000);
    vi.mocked(api.job).mockResolvedValueOnce({ job: makeJob({ stage: 0 }) });
    await advance(2000);
    vi.mocked(api.job).mockResolvedValue({ job: makeJob(more) });
    vi.mocked(api.status).mockResolvedValue(makeStatus({ job: makeJob(more) }));
    await advance(2000);
    await advance(4000); // told once, not at every look
  };

  it("is followed to its end", async () => {
    await ends({ status: "done" });
    expect(screen.getAllByText("Kacheln laden: fertig")).toHaveLength(1);
    expect(api.status).toHaveBeenCalledTimes(2);
  });

  it("warns when it went on without a step", async () => {
    await ends({ status: "done", failedStages: ["evaluate"] });
    expect(screen.getByText(/Weitergelaufen ohne: Auswerten/)).toBeTruthy();
  });

  it.each<[string, Job["error"], RegExp]>([
    [
      "with its stage",
      { code: "x", stage: "a", stageKey: "train", message: "Kein Platz" },
      /^Training: Kein Platz$/,
    ],
    [
      "without a stage",
      { code: "x", stage: null, message: "Kein Platz" },
      /^Kein Platz$/,
    ],
    [
      "when it was lost",
      { code: "job_lost", stage: null, message: "" },
      /^Der Schritt lief nicht weiter/,
    ],
    ["or points to the log", undefined, /^Details unter/],
  ])("says why it failed, %s", async (_, error, text) => {
    await ends({ status: "failed", error });
    expect(screen.getByText("Kacheln laden: fehlgeschlagen")).toBeTruthy();
    expect(screen.getByText(text)).toBeTruthy();
  });
});

describe("the first language", () => {
  it("is the remembered one, else the browser's, else German", () => {
    expect(initialLanguage("fr", ["en-US"])).toBe("fr");
    expect(initialLanguage("xx", ["it-IT", "en-GB"])).toBe("en");
    expect(initialLanguage(null, ["it-IT"])).toBe("de");
    expect(initialLanguage()).toBe("en"); // jsdom's browser
  });
});
