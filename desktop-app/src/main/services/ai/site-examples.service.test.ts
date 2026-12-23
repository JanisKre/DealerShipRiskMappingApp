import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ userData: "", jpeg: "" }));

vi.mock("electron", () => ({ app: { getPath: () => mocks.userData } }));
vi.mock("../imagery/tiles.service", () => ({
  aerialImageForBoundary: async () => ({}),
}));
vi.mock("./site-check.service", () => ({
  encodeAerialImage: async () =>
    mocks.jpeg ? { mediaType: "image/jpeg", base64: mocks.jpeg } : null,
  provenance: () => ({
    imageCapturedAt: "2024-05-01",
    imageLabel: "Esri World Imagery",
  }),
}));

import {
  exampleImages,
  listExamples,
  removeExample,
  setExample,
} from "./site-examples.service";

const site = { name: "Sample dealer", lat: 48.1, lon: 11.5 };
const jpeg = async (color: string): Promise<string> =>
  (
    await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: color },
    })
      .jpeg()
      .toBuffer()
  ).toString("base64");

beforeEach(async () => {
  mocks.userData = mkdtempSync(join(tmpdir(), "examples-"));
  mocks.jpeg = await jpeg("#336699");
});
afterEach(() => rmSync(mocks.userData, { recursive: true, force: true }));

describe("example images of the site questions", () => {
  it("keeps a smaller copy with its provenance, and lists it without the image", async () => {
    const [example] = await setExample({ question: "hailNet", ...site });
    expect(example).toMatchObject({
      question: "hailNet",
      name: "Sample dealer",
      imageCapturedAt: "2024-05-01",
    });
    expect(example).not.toHaveProperty("image");
    expect(example).not.toHaveProperty("lat");
    const sent = (await exampleImages({ lat: 50, lon: 9 })).get("hailNet");
    const meta = await sharp(
      Buffer.from(sent!.image.base64, "base64"),
    ).metadata();
    expect([meta.width, meta.height]).toEqual([1024, 768]);
  });

  it("is not sent for the location it shows", async () => {
    await setExample({ question: "hailNet", ...site });
    expect((await exampleImages(site)).size).toBe(0);
  });

  it("gets another mark when the image is replaced", async () => {
    const mark = async (): Promise<string | undefined> =>
      (await exampleImages({ lat: 50, lon: 9 })).get("hailNet")?.mark;
    await setExample({ question: "hailNet", ...site });
    const first = await mark();
    mocks.jpeg = await jpeg("#993333");
    await setExample({ question: "hailNet", ...site });
    expect(await mark()).not.toBe(first);
    expect(listExamples()).toHaveLength(1);
  });

  it("is gone after removal, and a damaged file counts as none", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await setExample({ question: "canopy", ...site });
    writeFileSync(
      join(mocks.userData, "site-question-examples", "canopy.json"),
      "{",
    );
    expect(listExamples()).toEqual([]);
    await setExample({ question: "canopy", ...site });
    expect(removeExample("canopy")).toEqual([]);
    expect((await exampleImages({ lat: 50, lon: 9 })).size).toBe(0);
  });

  it("says when there is no aerial image", async () => {
    mocks.jpeg = "";
    await expect(setExample({ question: "hailNet", ...site })).rejects.toThrow(
      /No aerial image/,
    );
    expect(listExamples()).toEqual([]);
  });
});
