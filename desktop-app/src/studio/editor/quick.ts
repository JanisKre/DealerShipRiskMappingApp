import type { Pt } from "./geometry";

/**
 * Quick check: open questions of many tiles as a page of crops. You mark the
 * exceptions, then one key answers all the others. Kept free of the DOM so the
 * rules can be tested on their own.
 */
export type QuestionKind =
  /** Audit: one of your labels that no model sees. */
  | "label"
  /** Audit: a model box without a label. */
  | "missing"
  /** Only the second model found it. */
  | "second"
  /** Your model is sure, the second one does not see it. */
  | "disagree"
  | "check"
  | "candidate";

export interface Question {
  stem: string;
  /** Position of the box in its tile file. */
  index: number;
  corners: Pt[];
  kind: QuestionKind;
  claude?: string | null;
}

export interface Answer {
  stem: string;
  index: number;
  corners: Pt[];
  /** null takes an answer back. */
  decision: "car" | "no" | null;
}

/** Few enough to see each crop large, and one digit key per crop. */
export const PAGE_SIZE = 8;

export const questionKey = (q: Pick<Question, "stem" | "index">): string =>
  `${q.stem}#${q.index}`;

/** The next page: the first open questions of one kind, never two kinds mixed. */
export function nextPage(
  questions: Question[],
  later: ReadonlySet<string>,
): Question[] {
  const open = questions.filter((q) => !later.has(questionKey(q)));
  return open.filter((q) => q.kind === open[0].kind).slice(0, PAGE_SIZE);
}

/**
 * The answers of a page: `rest` for every crop you did not mark, the opposite
 * for the marked ones. Crops left for later get no answer at all.
 */
export function pageAnswers(
  page: Question[],
  marked: ReadonlySet<string>,
  later: ReadonlySet<string>,
  rest: "car" | "no",
): Answer[] {
  const other = rest === "car" ? "no" : "car";
  return page
    .filter((q) => !later.has(questionKey(q)))
    .map((q) => ({
      stem: q.stem,
      index: q.index,
      corners: q.corners,
      decision: marked.has(questionKey(q)) ? other : rest,
    }));
}
