import { z } from "zod";

/**
 * Stored form of the optional AI commentary in the site report
 * (docs/ai-features.md, "Report commentary"); the rules that build and
 * print it are in `report-commentary.ts`. Kept free of other app modules
 * because the location schema (types.ts) imports it.
 */

/** Same limits as the evidence memo (`MEMO_MAX_SENTENCES`, …; tested). */
export const AI_COMMENTARY_MAX_SENTENCES = 10;
export const AI_COMMENTARY_SENTENCE_MAX_CHARS = 400;

const IsoDateTime = z.string().min(10).max(40);

export const AiCommentarySchema = z.object({
  /** Checked memo sentences, in order. */
  sentences: z
    .array(z.string().trim().min(1).max(AI_COMMENTARY_SENTENCE_MAX_CHARS))
    .min(1)
    .max(AI_COMMENTARY_MAX_SENTENCES),
  /** The model that wrote it, as the provider reported it. */
  model: z.string().min(1).max(200),
  /** Prompt template and version, e.g. `evidenceMemo@1`. */
  promptId: z.string().min(1).max(120),
  /** When the memo was written. */
  createdAt: IsoDateTime,
  /** `risk.computedAt` of the result the memo describes. */
  basedOn: IsoDateTime,
  /** When the user took it into the report. */
  approvedAt: IsoDateTime,
});
export type AiCommentary = z.infer<typeof AiCommentarySchema>;
