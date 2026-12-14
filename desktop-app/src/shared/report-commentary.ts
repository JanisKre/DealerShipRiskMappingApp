import type { AiCommentary } from "./ai-commentary";
import {
  MEMO_MAX_SENTENCES,
  MEMO_SENTENCE_MAX_CHARS,
  memoFacts,
  verifyMemo,
} from "./evidence-memo";

/**
 * Optional AI commentary in the site report (docs/ai-features.md, "Report
 * commentary"). Built only from memo sentences that passed the figure
 * check (`verifyMemo`), stored with the location when the user takes it
 * into the report ("In Bericht übernehmen"), with the model, the prompt
 * template and the dates. The report prints it under its own heading,
 * labelled as AI-generated, and only while it still describes the result:
 * a re-analysis after the approval leaves it out until the user takes a
 * new memo. Without AI nothing changes; the report has no such section.
 *
 * Pure (no figure from the model): `reportCommentary` checks the stored
 * sentences against the location's current facts again, so a commentary
 * edited outside the app cannot smuggle a figure into the PDF.
 */

export type AiCommentaryStatus = "none" | "current" | "outdated";

interface CommentarySite {
  aiCommentary?: AiCommentary;
  risk?: { computedAt: string } | undefined;
}

/** Whether the stored commentary still describes the location's result. */
export function aiCommentaryStatus(d: CommentarySite): AiCommentaryStatus {
  if (!d.aiCommentary) return "none";
  return d.risk && d.aiCommentary.basedOn === d.risk.computedAt
    ? "current"
    : "outdated";
}

/**
 * The commentary to store when the user takes a checked memo into the
 * report; null when no sentence is left or the location has no result.
 */
export function commentaryFromMemo(
  d: CommentarySite,
  memo: {
    sentences: ReadonlyArray<{ text: string }>;
    model?: string;
    promptId?: string;
  },
  writtenAt: string,
  now: Date = new Date(),
): AiCommentary | null {
  const sentences = memo.sentences
    .map((s) => s.text.trim().slice(0, MEMO_SENTENCE_MAX_CHARS))
    .filter(Boolean)
    .slice(0, MEMO_MAX_SENTENCES);
  if (sentences.length === 0 || !d.risk) return null;
  return {
    sentences,
    model: (memo.model || "unknown").slice(0, 200),
    promptId: (memo.promptId || "evidenceMemo").slice(0, 120),
    createdAt: writtenAt,
    basedOn: d.risk.computedAt,
    approvedAt: now.toISOString(),
  };
}

/**
 * The sentences the site report prints: only an approved commentary on the
 * current result, and of it only the sentences that still pass the figure
 * check against the location's facts. Null when nothing is to be printed.
 */
export function reportCommentary(
  d: Parameters<typeof memoFacts>[0] & CommentarySite,
): { sentences: string[]; commentary: AiCommentary } | null {
  const commentary = d.aiCommentary;
  if (!commentary || aiCommentaryStatus(d) !== "current") return null;
  const checked = verifyMemo(
    { sentences: commentary.sentences.map((text) => ({ text, facts: [] })) },
    memoFacts(d),
  );
  const sentences = checked.sentences.map((s) => s.text);
  return sentences.length > 0 ? { sentences, commentary } : null;
}
