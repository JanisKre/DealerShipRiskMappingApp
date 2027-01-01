// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type CheckQuestion } from "@studio/api";
import {
  advance,
  controlTimers,
  rect,
  renderStudio,
  stubImages,
} from "@studio/test/renderStudio";
import { SiteQuestions } from "./SiteQuestions";

const question = (
  id: string,
  more: Partial<CheckQuestion> = {},
): CheckQuestion => ({
  site: "NW-demo",
  id,
  kind: "disputed",
  corners: rect(100, 100),
  answer: null,
  ...more,
});

async function open(
  questions: CheckQuestion[],
  set?: string,
): Promise<ReturnType<typeof vi.fn>> {
  vi.mocked(api.checkQuestions).mockResolvedValue({
    questions,
    vehicles: { "NW-demo": [rect(300, 300)] },
  });
  const onAnswered = vi.fn();
  renderStudio(<SiteQuestions set={set} onAnswered={onAnswered} />);
  await advance(0);
  return onAnswered;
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
const given = (): unknown[][] =>
  vi.mocked(api.answerCheck).mock.calls.map((c) => c.slice(0, 3));
const outlines = (): number =>
  document.querySelectorAll("[role=application] polygon").length;

let images: string[];
beforeEach(() => {
  controlTimers();
  images = stubImages();
  vi.spyOn(api, "checkQuestions");
  vi.spyOn(api, "answerCheck").mockResolvedValue({ ok: true });
});

describe("SiteQuestions", () => {
  it("asks one question after the other and stores each answer", async () => {
    const onAnswered = await open([
      question("a", { answer: "no" }),
      question("b"),
      question("c"),
      question("d"),
    ]);
    expect(screen.getByText("3 offene Fragen")).toBeTruthy();
    await press("j");
    await press("n");
    await press("k");
    expect(given()).toEqual([
      ["NW-demo", "b", "vehicle"],
      ["NW-demo", "c", "no"],
      ["NW-demo", "d", "unsure"],
    ]);
    expect(onAnswered).toHaveBeenCalledTimes(3);
    expect(screen.getByText("Alle Fragen beantwortet")).toBeTruthy();
  });

  it("goes back to the last question and answers it anew", async () => {
    await open([question("a"), question("b", { kind: "label" })]);
    await click(/^Fahrzeug/);
    expect(screen.getByText("Dieses Label sieht kein Modell.")).toBeTruthy();
    await click(/Letzte Frage zurück/);
    expect(
      screen.getByText("Hier hat früher schon einmal jemand gezweifelt."),
    ).toBeTruthy();
    await click(/Kein Fahrzeug/);
    await press("z", { ctrlKey: true });
    await click(/Nicht erkennbar/);
    expect(given().map((g) => g[2])).toEqual(["vehicle", "no", "unsure"]);
  });

  it("asks about the second of two labels on one place", async () => {
    await open([question("a", { kind: "duplicate", other: rect(110, 104) })]);
    expect(
      screen.getByText("Ist die pinke Box ein eigenes Fahrzeug?"),
    ).toBeTruthy();
    expect(outlines()).toBe(3); // the label, its twin, the site's other vehicle
    await press("m");
    expect(outlines()).toBe(0);
    await click(/Gehört zum anderen/);
    expect(given()).toEqual([["NW-demo", "a", "no"]]);
  });

  it("marks the point of a click and names nothing else", async () => {
    await open([question("a", { kind: "review", point: [120, 110] })], "neu");
    expect(
      document.querySelector("[role=application] circle")?.getAttribute("cx"),
    ).toBe("120");
    expect(outlines()).toBe(1);
    await press("j");
    expect(api.answerCheck).toHaveBeenCalledWith(
      "NW-demo",
      "a",
      "vehicle",
      "neu",
    );
  });

  it("has the images of the next sites ready and brightens on request", async () => {
    await open([question("a"), question("b", { site: "BY-demo" })]);
    expect(images).toHaveLength(9);
    expect(images[8]).toBe("/api/label/img/BY-demo__2_2");
    await press("h");
    expect(document.querySelector("g[filter]")).toBeTruthy();
  });

  it("loads the list again when a question is gone", async () => {
    await open([question("a"), question("b")]);
    vi.mocked(api.answerCheck).mockRejectedValueOnce(
      new ApiError("", "check_question_gone", 409),
    );
    vi.mocked(api.checkQuestions).mockResolvedValue({
      questions: [question("b")],
      vehicles: {},
    });
    await press("j");
    await screen.findByText(/Diese Frage gibt es nicht mehr/);
    expect(screen.getByText("1 offene Frage")).toBeTruthy();
  });

  it("keeps the question when the answer is not stored", async () => {
    const onAnswered = await open([question("a")]);
    vi.mocked(api.answerCheck).mockRejectedValueOnce(
      new ApiError("Platte voll", "odd", 500),
    );
    await press("j");
    await screen.findByText("Platte voll");
    expect(screen.getByText("1 offene Frage")).toBeTruthy();
    expect(onAnswered).not.toHaveBeenCalled();
    expect(api.checkQuestions).toHaveBeenCalledOnce();
  });

  it("says when there are none yet, or they cannot be loaded", async () => {
    await open([]);
    expect(screen.getByText("Noch keine Fragen")).toBeTruthy();
    vi.mocked(api.checkQuestions).mockRejectedValue(
      new ApiError("", "check_not_drawn", 409),
    );
    renderStudio(<SiteQuestions onAnswered={vi.fn()} />);
    await screen.findAllByText(/noch nicht vorbereitet/);
  });
});
