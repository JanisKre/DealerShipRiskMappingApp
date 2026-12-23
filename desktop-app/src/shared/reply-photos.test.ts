import { describe, expect, it } from "vitest";
import { ReplyPhotoSchema, groundPhotoFindings } from "./reply-photos";

const finding = {
  photo: 1,
  questionId: "hailProtection",
  answer: "Hagelnetze vorhanden.",
  visible: "Netze über der vorderen Reihe.",
  certain: true,
};

describe("groundPhotoFindings", () => {
  const asked = ["hailProtection", "averageStock"] as const;

  it("keeps findings about a photo that was sent and a question asked", () => {
    expect(groundPhotoFindings([finding], 1, asked)).toEqual([finding]);
  });

  it.each([
    ["a photo that does not exist", { photo: 2 }],
    ["photo zero", { photo: 0 }],
    ["a question a photo cannot answer", { questionId: "averageStock" }],
    ["a question that was not asked", { questionId: "siteChanges" }],
    ["an unknown question", { questionId: "price" }],
    ["a count", { answer: "Netze über 40 Plätzen." }],
    ["nothing visible named", { visible: " " }],
  ])("drops %s", (_, change) => {
    expect(groundPhotoFindings([{ ...finding, ...change }], 1, asked)).toEqual(
      [],
    );
  });

  it("keeps one finding per photo and question, by photo", () => {
    const list = groundPhotoFindings(
      [{ ...finding, photo: 2 }, finding, { ...finding, certain: false }],
      2,
      asked,
    );
    expect(list.map((f) => [f.photo, f.certain])).toEqual([
      [1, true],
      [2, true],
    ]);
  });
});

describe("ReplyPhotoSchema", () => {
  it("takes photo data URLs only", () => {
    const ok = (v: string): boolean => ReplyPhotoSchema.safeParse(v).success;
    expect(ok("data:image/jpeg;base64,/9j/4AAQ")).toBe(true);
    expect(ok("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(ok("https://example.com/a.jpg")).toBe(false);
  });
});
