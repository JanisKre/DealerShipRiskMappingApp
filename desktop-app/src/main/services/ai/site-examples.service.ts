import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import sharp from "sharp";
import { z } from "zod";
import {
  PROTECTION_QUESTIONS,
  SiteQuestionExampleSchema,
  type ExampleQuestionId,
  type SiteQuestionExample,
} from "@shared/site-questions";
import type { BoundaryResult } from "@shared/types";
import { aerialImageForBoundary } from "../imagery/tiles.service";
import type { LlmImage } from "./llm-client";
import { encodeAerialImage, provenance } from "./site-check.service";

/**
 * Example images for the site questions: the aerial image of a location the
 * user confirmed, one per protection question, kept on this computer
 * (`site-question-examples/`, removed by "Delete all data"). They are sent
 * only with the OpenAI Decisions engine, which takes images per question.
 */

const DIRECTORY = "site-question-examples";
/** Longest side of an example; the nets and roofs stay visible. */
const EXAMPLE_MAX_PX = 1024;
const THUMBNAIL_PX = 240;

const StoredExampleSchema = SiteQuestionExampleSchema.extend({
  lat: z.number(),
  lon: z.number(),
  /** JPEG, base64. */
  image: z.string().max(4_000_000),
});
type StoredExample = z.infer<typeof StoredExampleSchema>;

const fileOf = (question: ExampleQuestionId): string =>
  join(app.getPath("userData"), DIRECTORY, `${question}.json`);

/** The stored example, or null when there is none or it is not readable. */
function load(question: ExampleQuestionId): StoredExample | null {
  try {
    const file = fileOf(question);
    if (!existsSync(file)) return null;
    return StoredExampleSchema.parse(JSON.parse(readFileSync(file, "utf-8")));
  } catch (error) {
    console.warn(`Example image for ${question} is not readable:`, error);
    return null;
  }
}

export function listExamples(): SiteQuestionExample[] {
  return PROTECTION_QUESTIONS.flatMap((question) => {
    const stored = load(question);
    return stored ? [SiteQuestionExampleSchema.parse(stored)] : [];
  });
}

/** Keeps the location's aerial image as the example for `question`. */
export async function setExample(input: {
  question: ExampleQuestionId;
  name: string;
  lat: number;
  lon: number;
  boundary?: BoundaryResult;
}): Promise<SiteQuestionExample[]> {
  const { question, name, lat, lon, boundary } = input;
  const capture = await aerialImageForBoundary(lat, lon, boundary);
  const encoded = await encodeAerialImage(capture, boundary);
  if (!encoded)
    throw new Error("No aerial image is available for this location.");
  const source = Buffer.from(encoded.base64, "base64");
  const resized = (side: number, quality: number): Promise<Buffer> =>
    sharp(source)
      .resize(side, side, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality })
      .toBuffer();
  const [image, thumbnail] = await Promise.all([
    resized(EXAMPLE_MAX_PX, 80),
    resized(THUMBNAIL_PX, 70),
  ]);
  const stored: StoredExample = {
    question,
    name: name.slice(0, 300),
    ...provenance(capture),
    savedAt: new Date().toISOString(),
    thumbnail: `data:image/jpeg;base64,${thumbnail.toString("base64")}`,
    lat,
    lon,
    image: image.toString("base64"),
  };
  const file = fileOf(question);
  mkdirSync(join(app.getPath("userData"), DIRECTORY), {
    recursive: true,
    mode: 0o700,
  });
  // Written beside and moved: a crash leaves the old example.
  writeFileSync(`${file}.tmp`, JSON.stringify(stored), {
    encoding: "utf-8",
    mode: 0o600, // like every data file (docs/admin-guide.md)
  });
  renameSync(`${file}.tmp`, file);
  return listExamples();
}

export function removeExample(
  question: ExampleQuestionId,
): SiteQuestionExample[] {
  rmSync(fileOf(question), { force: true });
  return listExamples();
}

/** Degrees within which an example counts as the location itself (~100 m). */
const SAME_PLACE = 0.001;

/**
 * The examples to send along with a question about the location at `at`.
 * An example is left out for its own location: it would show the answer.
 * `mark` names the image, so thresholds are measured per example.
 */
export async function exampleImages(at: {
  lat: number;
  lon: number;
}): Promise<Map<string, { image: LlmImage; mark: string }>> {
  const examples = new Map<string, { image: LlmImage; mark: string }>();
  for (const question of PROTECTION_QUESTIONS) {
    const stored = load(question);
    if (
      !stored ||
      (Math.abs(stored.lat - at.lat) < SAME_PLACE &&
        Math.abs(stored.lon - at.lon) < SAME_PLACE)
    )
      continue;
    examples.set(question, {
      image: { mediaType: "image/jpeg", base64: stored.image },
      mark: createHash("sha256").update(stored.image).digest("hex").slice(0, 8),
    });
  }
  return examples;
}
