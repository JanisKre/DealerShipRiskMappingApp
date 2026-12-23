import { z } from "zod";
import type { QuestionId } from "./dealer-questionnaire";

/**
 * Photos in a dealership's reply (optional, needs a model that reads
 * images). The model says for each photo which of the questions it speaks
 * to and what is visible; `groundPhotoFindings` keeps only findings that
 * point at a photo that was sent and at a question a photo can speak to.
 * The result is a draft the underwriter compares with the photo and may add
 * to the notes; it changes no figure and answers no site question.
 */

/** Questions a photo of the lot can say something about. */
export const PHOTO_QUESTIONS = [
  "hailProtection",
  "coveredSpaces",
  "siteChanges",
] as const satisfies readonly QuestionId[];
export type PhotoQuestion = (typeof PHOTO_QUESTIONS)[number];

export const REPLY_PHOTOS_MAX = 4;
export const REPLY_PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const REPLY_PHOTO_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
/** Error text of a file that is no readable photo; shown translated. */
export const PHOTO_UNREADABLE = "PHOTO_UNREADABLE";

const FINDING_MAX_CHARS = 300;

/** One photo as a data URL, the form the file picker hands over. */
export const ReplyPhotoSchema = z
  .string()
  .max(Math.ceil((REPLY_PHOTO_MAX_BYTES * 4) / 3) + 100)
  .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]/);

export const PhotoFindingsAnswerSchema = z.object({
  findings: z
    .array(
      z.object({
        photo: z.number().int(),
        questionId: z.string(),
        answer: z.string().max(2_000),
        visible: z.string().max(2_000),
        certain: z.boolean(),
      }),
    )
    .max(40),
});

export const PhotoFindingSchema = z.object({
  /** 1-based, in the order the photos were added. */
  photo: z.number().int().min(1).max(REPLY_PHOTOS_MAX),
  questionId: z.enum(PHOTO_QUESTIONS),
  /** What the photo suggests for the question. */
  answer: z.string().max(FINDING_MAX_CHARS),
  /** What is visible in the photo and led to it. */
  visible: z.string().max(FINDING_MAX_CHARS),
  /** False: the model itself was not sure. */
  certain: z.boolean(),
});
export type PhotoFinding = z.infer<typeof PhotoFindingSchema>;

/**
 * Known photos and questions only, one finding per photo and question. A
 * finding with a figure is dropped: a photo shows a part of the lot, and no
 * count of the model may look like the dealership's answer.
 */
export function groundPhotoFindings(
  findings: z.infer<typeof PhotoFindingsAnswerSchema>["findings"],
  photoCount: number,
  asked: readonly QuestionId[],
): PhotoFinding[] {
  const allowed = PHOTO_QUESTIONS.filter((id) => asked.includes(id));
  const seen = new Set<string>();
  const kept: PhotoFinding[] = [];
  for (const f of findings) {
    const questionId = allowed.find((id) => id === f.questionId);
    const answer = f.answer.replace(/\s+/g, " ").trim();
    const visible = f.visible.replace(/\s+/g, " ").trim();
    const key = `${f.photo}:${f.questionId}`;
    if (!questionId || seen.has(key) || !answer || !visible) continue;
    if (f.photo < 1 || f.photo > photoCount) continue;
    if (/\d/.test(answer + visible)) continue;
    seen.add(key);
    kept.push({
      photo: f.photo,
      questionId,
      answer: answer.slice(0, FINDING_MAX_CHARS),
      visible: visible.slice(0, FINDING_MAX_CHARS),
      certain: f.certain,
    });
  }
  return kept.sort(
    (a, b) =>
      a.photo - b.photo ||
      allowed.indexOf(a.questionId) - allowed.indexOf(b.questionId),
  );
}
