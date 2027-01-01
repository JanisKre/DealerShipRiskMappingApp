// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type QuickQuestions } from "@studio/api";
import {
  advance,
  controlTimers,
  rect,
  renderStudio,
  stubImages,
} from "@studio/test/renderStudio";
import type { Question } from "./quick";
import { QuickCheck, type QuickCheckProps } from "./QuickCheck";
import { saveQueue } from "./TileEditor";

const A = "NW-demo__0_0";
const B = "NW-demo__0_1";

const question = (index: number, more: Partial<Question> = {}): Question => ({
  stem: A,
  index,
  corners: rect(100 + 50 * index, 200),
  kind: "check",
  ...more,
});

const list = (
  questions: Question[],
  more: Partial<QuickQuestions> = {},
): QuickQuestions => ({
  mode: "label",
  questions,
  boxes: {},
  heldOut: 0,
  left: 0,
  ...more,
});

const answers = (): ReturnType<typeof vi.mocked<typeof api.saveAnswers>> =>
  vi.mocked(api.saveAnswers);
/** The decisions of the last request, by box. */
const sent = (): Record<number, string | null> =>
  Object.fromEntries(
    answers().mock.lastCall![1].map((a) => [a.index, a.decision]),
  );

async function open(
  data: QuickQuestions,
  more: Partial<QuickCheckProps> = {},
): Promise<QuickCheckProps & ReturnType<typeof renderStudio>> {
  vi.mocked(api.questions).mockResolvedValue(data);
  const props: QuickCheckProps = {
    mode: data.mode,
    stems: new Set([A, B]),
    locked: false,
    answeredTiles: 0,
    onFinishAnswered: vi.fn(),
    onOpenTile: vi.fn(),
    onSaved: vi.fn(),
    ...more,
  };
  const result = renderStudio(<QuickCheck {...props} />);
  await advance(0);
  await advance(0);
  return { ...props, ...result };
}

const press = async (
  key: string,
  more: KeyboardEventInit = {},
): Promise<void> => {
  fireEvent.keyDown(document.body, { key, ...more });
  await advance(0);
};
const click = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(screen.getByRole("button", { name }));
  await advance(0);
};

let images: string[];
beforeEach(() => {
  controlTimers();
  images = stubImages();
  vi.spyOn(api, "questions");
  vi.spyOn(api, "saveAnswers").mockResolvedValue({
    ok: true,
    saved: 1,
    stale: 0,
    tiles: { [A]: { done: false, questions: 0 } },
  });
});

describe("QuickCheck", () => {
  it("answers a page with one key, the exceptions the other way", async () => {
    const { onSaved } = await open(
      list([question(0), question(1), question(2), question(3)]),
    );
    expect(screen.getByText("Sind das Fahrzeuge?")).toBeTruthy();
    await press("2", { code: "Digit2" });
    await click("Ausschnitt 3 aus NW-demo__0_0 als Ausnahme markieren");
    expect(screen.getAllByText("Ausnahme")).toHaveLength(2);
    await press('"', { code: "Digit4", shiftKey: true }); // later
    await press("j");
    expect(sent()).toEqual({ 0: "car", 1: "no", 2: "no" });
    expect(onSaved).toHaveBeenCalledWith(A, {
      ok: true,
      done: false,
      questions: 0,
    });
    expect(screen.getByText("Fertig bis auf 1 Frage für später")).toBeTruthy();
    await click("Zurückgestellte zeigen");
    await advance(0);
    await press("n");
    expect(sent()).toEqual({ 3: "no" });
    expect(screen.getByText("Alle Fragen beantwortet")).toBeTruthy();
  });

  it("marks and unmarks, also for later", async () => {
    await open(list([question(0), question(1)]));
    await press("1", { code: "Numpad1" });
    await press("1", { code: "Digit1" });
    expect(screen.queryByText("Ausnahme")).toBeNull();
    await click("Später: Ausschnitt 2 offen lassen");
    await click("Ausschnitt 2 doch beantworten");
    await press("9", { code: "Digit9" }); // no such crop
    await click(/2 unmarkierte: kein Fahrzeug/);
    expect(sent()).toEqual({ 0: "no", 1: "no" });
  });

  it("takes the last page back", async () => {
    await open(list([question(0)]));
    await click(/1 unmarkiertes: Fahrzeug/);
    expect(sent()).toEqual({ 0: "car" });
    await press("z", { ctrlKey: true });
    expect(sent()).toEqual({ 0: null });
    expect(api.questions).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Sind das Fahrzeuge?")).toBeTruthy();
    await press("u"); // nothing more to take back
    expect(answers()).toHaveBeenCalledTimes(2);
  });

  it("answers nothing before every crop of the page is visible", async () => {
    vi.stubGlobal("Image", class {}); // never loads
    await open(list([question(0)]));
    await press("j");
    expect(answers()).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /1 unmarkiertes: Fahrzeug/ }),
    ).toHaveProperty("disabled", true);
  });

  it("shows the neighbour of a vehicle cut at the tile edge", async () => {
    await open(
      list([question(0, { corners: rect(610, 200, 30, 20) })], {
        boxes: { [A]: [rect(500, 200)] },
      }),
    );
    expect(
      screen.getByText(/An der dünnen Linie endet die Kachel/),
    ).toBeTruthy();
    expect(new Set(images)).toEqual(
      new Set([`/api/label/img/${A}`, `/api/label/img/${B}`]),
    );
    expect(
      document
        .querySelector('polygon[stroke="var(--box-existing)"]')
        ?.getAttribute("points"),
    ).toBe("500,200 546,200 546,220 500,220");
  });

  it("loads the questions again when a box changed meanwhile", async () => {
    await open(list([question(0), question(1)]));
    answers().mockResolvedValue({ ok: true, saved: 1, stale: 1, tiles: {} });
    await press("j");
    await screen.findByText(/1 Antwort nicht gespeichert/);
    expect(api.questions).toHaveBeenCalledTimes(2);
    expect(screen.getByText("2 offene Fragen")).toBeTruthy();
  });

  it("keeps the page when the answers cannot be stored", async () => {
    await open(list([question(0)]));
    answers().mockRejectedValue(new ApiError("Platte voll", "odd", 500));
    await press("j");
    await screen.findByText("Platte voll");
    expect(screen.getByText("1 offene Frage")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Letzte Seite zurück/ }),
    ).toHaveProperty("disabled", true);
  });

  it("waits while suggestions are being rewritten, then loads them", async () => {
    const { rerender, ...props } = await open(list([question(0)]));
    rerender(<QuickCheck {...props} locked />);
    await advance(0);
    expect(screen.getByText(/Neue Vorschläge werden berechnet/)).toBeTruthy();
    await press("j");
    expect(answers()).not.toHaveBeenCalled();
    rerender(<QuickCheck {...props} locked={false} />);
    await advance(0);
    expect(api.questions).toHaveBeenCalledTimes(2);
  });

  it("stores the edits of the tile you left before it asks", async () => {
    const pending = vi.spyOn(saveQueue, "pending").mockReturnValue(1);
    await open(list([question(0)]));
    expect(api.questions).not.toHaveBeenCalled();
    pending.mockReturnValue(0);
    await advance(250);
    expect(api.questions).toHaveBeenCalledOnce();
  });

  it("asks left out questions on request and names those of test sites", async () => {
    await open(list([question(0)], { left: 12, heldOut: 3 }));
    expect(screen.getByText(/3 Fragen zu Test- und/)).toBeTruthy();
    expect(screen.getByText(/12 Fragen sind ausgelassen/)).toBeTruthy();
    await click("Trotzdem fragen");
    expect(api.questions).toHaveBeenLastCalledWith("label", true);
    expect(screen.queryByText(/sind ausgelassen/)).toBeNull();
  });

  it("opens the tile of a crop and shows Claude's answer", async () => {
    const { onOpenTile } = await open(
      list([question(0, { claude: "unklar" })]),
    );
    expect(screen.getByText("Claude: unklar")).toBeTruthy();
    await click("In der Kachel öffnen");
    expect(onOpenTile).toHaveBeenCalledExactlyOnceWith(A);
  });

  it("offers to take over answered audit tiles", async () => {
    const { onFinishAnswered } = await open(
      { ...list([]), mode: "audit" },
      { answeredTiles: 2 },
    );
    expect(
      screen.getByText(/Beantwortete Kacheln lassen sich zusammen/),
    ).toBeTruthy();
    await click("2 beantwortete Kacheln übernehmen");
    expect(onFinishAnswered).toHaveBeenCalledOnce();
  });

  it("reports when the questions cannot be loaded", async () => {
    vi.mocked(api.questions).mockRejectedValue(
      new ApiError("", "internal", 500, { detail: "KeyError" }),
    );
    renderStudio(
      <QuickCheck
        mode="label"
        stems={new Set()}
        locked={false}
        answeredTiles={0}
        onFinishAnswered={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    await screen.findByText(/Interner Fehler im Studio \(KeyError\)/);
  });
});
