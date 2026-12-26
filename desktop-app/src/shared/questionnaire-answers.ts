import { z } from "zod";
import { QUESTION_IDS, type QuestionId } from "./dealer-questionnaire";
import { DEALER_REPLY_MAX_CHARS } from "./dealer-case";
import { YES_NO, type SiteQuestionId } from "./site-questions";

/**
 * Sorting a dealership's reply to the fixed questions. Without AI the
 * underwriter reads the reply and writes notes by hand. With AI, a model
 * assigns passages of the reply to the questions; `groundAnswers` keeps an
 * answer only when its quote is literally in the reply, so nothing is
 * attributed to the dealership that it did not write; the questions
 * themselves, which a reply usually quotes, prove nothing. The result is a
 * draft: a note, or a proposed answer to a site question that the user
 * accepts one by one. It changes no figure.
 */

/** Characters of a pasted reply. */
export const REPLY_MAX_CHARS = DEALER_REPLY_MAX_CHARS;
export const ANSWER_MAX_CHARS = 300;
export const QUOTE_MAX_CHARS = 300;
/** A quote shorter than this proves nothing. */
export const QUOTE_MIN_CHARS = 8;

/**
 * Site questions a dealer's answer may settle, per question asked. Only
 * these: the outline and the open-air share are judged on the image.
 */
export const STATED_BY: Partial<
  Record<QuestionId, readonly StatedQuestionId[]>
> = {
  hailProtection: ["hailNet", "canopy", "parkingStructure"],
  coveredSpaces: ["canopy", "parkingStructure"],
  siteChanges: ["construction"],
};
export const STATED_QUESTION_IDS = [
  "hailNet",
  "canopy",
  "parkingStructure",
  "construction",
] as const satisfies readonly SiteQuestionId[];
export type StatedQuestionId = (typeof STATED_QUESTION_IDS)[number];

const StatementSchema = z.object({
  question: z.enum(STATED_QUESTION_IDS),
  value: z.enum(YES_NO),
});

export const QuestionnaireAnswersAnswerSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string(),
        answer: z.string().max(2_000),
        quote: z.string().max(2_000),
        states: z
          .array(z.object({ question: z.string(), value: z.string() }))
          .max(10)
          .optional(),
      }),
    )
    .max(40),
});

export const QuestionnaireAnswerSchema = z.object({
  questionId: z.enum(QUESTION_IDS),
  /** The model's short summary of what the dealership says. */
  answer: z.string().max(ANSWER_MAX_CHARS),
  /** The passage of the reply it rests on, verbatim. */
  quote: z.string().max(QUOTE_MAX_CHARS),
  /** Site questions the passage settles, as the model read it. */
  states: z.array(StatementSchema).max(STATED_QUESTION_IDS.length).optional(),
});
export type QuestionnaireAnswer = z.infer<typeof QuestionnaireAnswerSchema>;

function normalise(text: string): string {
  return (
    text
      .normalize("NFKC")
      // Mail programs mark quoted lines with ">".
      .replace(/^[ \t>]*>/gm, "")
      .replace(/[“”„«»"']/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
  );
}

/** What the answer may settle, each site question once. */
function statements(
  id: QuestionId,
  states: ReadonlyArray<{ question: string; value: string }> | undefined,
): z.infer<typeof StatementSchema>[] {
  const found = new Map<string, z.infer<typeof StatementSchema>>();
  for (const s of states ?? []) {
    const parsed = StatementSchema.safeParse(s);
    if (!parsed.success || found.has(s.question)) continue;
    if (STATED_BY[id]?.includes(parsed.data.question))
      found.set(s.question, parsed.data);
  }
  return [...found.values()];
}

/** The reply without the questions it quotes. */
function ownWords(reply: string, questions: readonly string[]): string {
  return questions.reduce(
    // The mark keeps a quote from spanning the gap.
    (text, question) => text.replaceAll(normalise(question), " \u0000 "),
    normalise(reply),
  );
}

/**
 * Known questions only, one answer each, and only with a quote found in the
 * reply (ignoring case, quotation marks and line breaks) outside the quoted
 * questions.
 */
export function groundAnswers(
  answers: z.infer<typeof QuestionnaireAnswersAnswerSchema>["answers"],
  reply: string,
  asked: readonly QuestionId[],
  /** The questions as they were sent. */
  questionTexts: readonly string[] = [],
): QuestionnaireAnswer[] {
  const source = ownWords(reply, questionTexts);
  const allowed = new Set<string>(asked);
  const seen = new Set<string>();
  const grounded: QuestionnaireAnswer[] = [];
  for (const a of answers) {
    if (!allowed.has(a.questionId) || seen.has(a.questionId)) continue;
    const quote = a.quote.replace(/\s+/g, " ").trim();
    const answer = a.answer.replace(/\s+/g, " ").trim();
    if (!answer || quote.length < QUOTE_MIN_CHARS) continue;
    if (!source.includes(normalise(quote))) continue;
    seen.add(a.questionId);
    const questionId = a.questionId as QuestionId;
    const states = statements(questionId, a.states);
    grounded.push({
      questionId,
      answer: answer.slice(0, ANSWER_MAX_CHARS),
      quote: quote.slice(0, QUOTE_MAX_CHARS),
      ...(states.length > 0 ? { states } : {}),
    });
  }
  // In the order the questions were asked.
  return grounded.sort(
    (a, b) => asked.indexOf(a.questionId) - asked.indexOf(b.questionId),
  );
}
