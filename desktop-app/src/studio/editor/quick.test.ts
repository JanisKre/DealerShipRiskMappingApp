import { describe, expect, it } from "vitest";
import type { Pt } from "./geometry";
import {
  nextPage,
  pageAnswers,
  PAGE_SIZE,
  questionKey,
  type Question,
  type QuestionKind,
} from "./quick";

const corners: Pt[] = [
  [0, 0],
  [4, 0],
  [4, 2],
  [0, 2],
];
const ask = (index: number, kind: QuestionKind = "check"): Question => ({
  stem: "BY-osm1__0_0",
  index,
  corners,
  kind,
});
const keys = (...qs: Question[]): Set<string> => new Set(qs.map(questionKey));

describe("nextPage", () => {
  it("never mixes two kinds of question on a page", () => {
    const qs = [ask(0, "missing"), ask(1, "missing"), ask(2, "check")];
    expect(nextPage(qs, new Set()).map((q) => q.index)).toEqual([0, 1]);
  });

  it("is full when there are enough questions and skips the ones for later", () => {
    const qs = Array.from({ length: 12 }, (_, i) => ask(i));
    expect(nextPage(qs, new Set())).toHaveLength(PAGE_SIZE);
    expect(nextPage(qs, keys(qs[0], qs[1]))[0].index).toBe(2);
  });

  it("is empty when nothing is left to ask", () => {
    expect(nextPage([], new Set())).toEqual([]);
    expect(nextPage([ask(0)], keys(ask(0)))).toEqual([]);
  });
});

describe("pageAnswers", () => {
  const page = [ask(0), ask(1), ask(2)];

  it("gives the marked crops the opposite answer", () => {
    expect(
      pageAnswers(page, keys(page[1]), new Set(), "car").map((a) => a.decision),
    ).toEqual(["car", "no", "car"]);
    expect(
      pageAnswers(page, keys(page[1]), new Set(), "no").map((a) => a.decision),
    ).toEqual(["no", "car", "no"]);
  });

  it("never answers a crop left for later, not even a marked one", () => {
    const out = pageAnswers(page, keys(page[1]), keys(page[1]), "no");
    expect(out.map((a) => a.index)).toEqual([0, 2]);
  });
});
