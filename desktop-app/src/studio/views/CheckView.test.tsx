// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  ApiError,
  type CheckOverview,
  type CheckSite,
  type PassSummary,
  type SiteSet,
} from "@studio/api";
import { tilesOf } from "@studio/editor/site";
import {
  advance,
  controlTimers,
  rect,
  renderStudio,
  stubImages,
} from "@studio/test/renderStudio";
import { CheckView } from "./CheckView";

type Ready = Extract<CheckOverview, { ready: true }>;

const pass = (done: boolean, of = 1): PassSummary => ({
  done,
  of,
  sections: done ? of : 0,
  points: 0,
});
const site = (name: string, blind: boolean, search: boolean): CheckSite => ({
  site: name,
  needs: ["blind", "search"],
  blind: pass(blind),
  search: pass(search),
  questions: null,
  applied: false,
});
const overview = (more: Partial<Ready> = {}): Ready => ({
  ready: true,
  rulesApproved: true,
  control: { state: "open" },
  sites: [],
  questions: { total: 0, open: 0 },
  train: { open: 0, answered: 0 },
  sets: [],
  ...more,
});

/** New test sites, the first one looked at or not. */
const testSet = (first: boolean): SiteSet => ({
  name: "neu",
  title: "Testsatz 2027",
  closed: false,
  minSites: 1,
  enough: false,
  blindClosed: false,
  blind: [
    { site: "NW-x", ...pass(first) },
    { site: "NW-y", ...pass(false) },
  ],
  repeat: [],
  review: { open: 0, total: 0 },
});

async function open(
  o: CheckOverview,
  locked = false,
): Promise<ReturnType<typeof vi.fn>> {
  vi.mocked(api.check).mockResolvedValue(o);
  const onLabelled = vi.fn();
  renderStudio(<CheckView locked={locked} onLabelled={onLabelled} />);
  await advance(0);
  return onLabelled;
}
const click = async (name: string | RegExp): Promise<void> => {
  // A real click has a detail: the button gives the keys back to the image.
  fireEvent.click(screen.getByRole("button", { name }), { detail: 1 });
  await advance(0);
};
const press = async (key: string): Promise<void> => {
  fireEvent.keyDown(document.body, { key });
  await advance(0);
};
const current = (): string | null | undefined =>
  within(screen.getByRole("navigation"))
    .getAllByRole("button")
    .find((b) => b.getAttribute("aria-current"))?.textContent;

beforeEach(() => {
  controlTimers();
  stubImages();
  vi.spyOn(api, "check");
  vi.spyOn(api, "sitePass").mockImplementation(async (name, p) => ({
    site: name,
    pass: p,
    layout: "tiles",
    need: [0],
    tiles: tilesOf(name),
    points: [],
    sections: [],
    done: false,
    readOnly: false,
  }));
  vi.spyOn(api, "saveSitePass").mockResolvedValue({
    ok: true,
    points: 0,
    done: true,
  });
  vi.spyOn(api, "checkQuestions").mockResolvedValue({
    questions: [
      {
        site: "NW-a",
        id: "1",
        kind: "label",
        corners: rect(10, 10),
        answer: null,
      },
    ],
    vehicles: {},
  });
  vi.spyOn(api, "answerCheck").mockResolvedValue({ ok: true });
});

describe("CheckView", () => {
  it("says how to prepare the check", async () => {
    await open({
      ready: false,
      sites: 4,
      train: { open: 0, answered: 0 },
      sets: [],
    });
    expect(screen.getByText("Noch nicht vorbereitet")).toBeTruthy();
  });

  it("asks for the rules first", async () => {
    const approve = vi
      .spyOn(api, "approveRules")
      .mockRejectedValueOnce(new ApiError("Platte voll", "odd", 500))
      .mockResolvedValue({ ok: true });
    await open(
      overview({ rulesApproved: false, sites: [site("NW-a", false, false)] }),
    );
    expect(screen.getByText("Was zählt")).toBeTruthy();
    await click("Regeln gelten so");
    await screen.findByText("Platte voll");
    expect(screen.queryByRole("application")).toBeNull();
    vi.mocked(api.check).mockResolvedValue(
      overview({ sites: [site("NW-a", false, false)] }),
    );
    await click("Regeln gelten so");
    expect(approve).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Standort NW-a, Abschnitt 1")).toBeTruthy();
  });

  it("goes from site to site, then to the next task", async () => {
    await open(
      overview({
        sites: [site("NW-a", false, false), site("NW-b", false, false)],
      }),
    );
    expect(current()).toMatch(/Kontrolle2 · 2 Min/);
    expect(screen.getByText("0 / 2 Standorte fertig")).toBeTruthy();
    vi.mocked(api.check).mockResolvedValue(
      overview({
        sites: [site("NW-a", true, false), site("NW-b", false, false)],
      }),
    );
    await press("Enter");
    expect(screen.getByLabelText("Standort NW-b, Abschnitt 1")).toBeTruthy();
    expect(screen.getByText("1 / 2 Standorte fertig")).toBeTruthy();
    vi.mocked(api.check).mockResolvedValue(
      overview({
        sites: [site("NW-a", true, false), site("NW-b", true, false)],
      }),
    );
    await press("Enter");
    expect(current()).toMatch(/Suche/);
    expect(api.sitePass).toHaveBeenLastCalledWith("NW-a", "search", undefined);
  });

  it("opens a site and a task you pick", async () => {
    await open(
      overview({
        sites: [site("NW-a", true, false), site("NW-b", true, false)],
      }),
    );
    await click(/^NW-b/);
    expect(screen.getByLabelText("Standort NW-b, Abschnitt 1")).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
    await click(/Kontrolle/);
    expect(api.sitePass).toHaveBeenLastCalledWith("NW-a", "blind", undefined);
    // What an earlier task has to open stays closed.
    expect(screen.getByRole("button", { name: /^3Fragen/ })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("stays in the task you picked, although an earlier one is open", async () => {
    const train = { open: 5, answered: 0 };
    vi.spyOn(api, "queue").mockReturnValue(new Promise(() => {}));
    await open(overview({ train, sets: [testSet(false)] }));
    expect(current()).toMatch(/Fragen beantworten/);
    await click(/Fahrzeuge anklicken/);
    vi.mocked(api.check).mockResolvedValue(
      overview({ train, sets: [testSet(true)] }),
    );
    await press("Enter");
    expect(current()).toMatch(/Fahrzeuge anklicken/);
    expect(api.sitePass).toHaveBeenLastCalledWith("NW-y", "blind", "neu");
  });

  it("asks the questions and goes on when they are answered", async () => {
    const done = { sites: [site("NW-a", true, true)] };
    await open(
      overview({
        ...done,
        questions: { total: 1, open: 1 },
        control: { state: "enough", gaps: 20, found: 18, share: 0.9 },
      }),
    );
    expect(screen.getByText("Dieses Label sieht kein Modell.")).toBeTruthy();
    expect(screen.getByText("Die Suche reicht aus")).toBeTruthy();
    expect(screen.getByText(/fand die Suche 18 \(90\s%\)/)).toBeTruthy();
    vi.mocked(api.check).mockResolvedValue(
      overview({ ...done, questions: { total: 1, open: 0 } }),
    );
    await press("j");
    expect(screen.getByText("Alles erledigt")).toBeTruthy();
  });

  it("warns when the search is not enough", async () => {
    await open(
      overview({
        sites: [site("NW-a", false, false)],
        control: { state: "blindAll", share: null },
      }),
    );
    expect(screen.getByText(/Die Suche reicht nicht/)).toBeTruthy();
    expect(
      screen.getByText("Die Kontrolle fand kein Fahrzeug ohne Label."),
    ).toBeTruthy();
    await click("Label-Regeln");
    expect(screen.getByText("Was nicht zählt")).toBeTruthy();
  });

  it("asks about the train sites and takes the answers over", async () => {
    vi.spyOn(api, "queue").mockResolvedValue({
      mode: "audit",
      sites: [],
      skipped: [],
      locked: false,
    });
    vi.spyOn(api, "questions").mockResolvedValue({
      mode: "audit",
      questions: [],
      boxes: {},
      heldOut: 2,
      left: 0,
    });
    const finish = vi
      .spyOn(api, "finishAnswered")
      .mockRejectedValueOnce(new ApiError("", "labels_locked", 409))
      .mockResolvedValue({ ok: true, finished: 3 });
    const onLabelled = await open({
      ready: false,
      sites: 4,
      train: { open: 0, answered: 3 },
      sets: [],
    });
    await advance(0);
    // No tile editor here: nothing about sites checked elsewhere.
    expect(screen.queryByText(/Test- und Validierungsstandorten/)).toBeNull();
    await click("3 beantwortete Kacheln übernehmen");
    await screen.findByText(/Vorschläge werden gerade neu berechnet/);
    expect(onLabelled).not.toHaveBeenCalled();
    vi.mocked(api.check).mockResolvedValue(overview());
    await click("3 beantwortete Kacheln übernehmen");
    await screen.findByText("3 Kacheln übernommen.");
    expect(finish).toHaveBeenCalledTimes(2);
    expect(onLabelled).toHaveBeenCalledOnce();
    expect(screen.getByText("Alles erledigt")).toBeTruthy();
  });

  it("shows new test sites under their name, and faulty ones", async () => {
    await open(
      overview({
        sets: [
          testSet(false),
          { name: "alt", title: "Alt", error: "Kachel fehlt" },
        ],
      }),
    );
    expect(screen.getByRole("heading", { name: "Testsatz 2027" })).toBeTruthy();
    expect(screen.getByText("Kachel fehlt")).toBeTruthy();
    expect(screen.getByText(/1 von 2 Standorten genügen/)).toBeTruthy();
    expect(api.sitePass).toHaveBeenLastCalledWith("NW-x", "blind", "neu");
  });

  it("reports when the tasks cannot be loaded", async () => {
    vi.mocked(api.check).mockRejectedValue(new ApiError("", "http", 500));
    renderStudio(<CheckView locked={false} onLabelled={vi.fn()} />);
    await screen.findByText("Fehler 500.");
  });
});
