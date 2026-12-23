import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { Settings } from "@shared/types";
import { PHOTO_UNREADABLE } from "@shared/reply-photos";

const mocks = vi.hoisted(() => ({ settings: { language: "de" } as Settings }));

vi.mock("./ollama-cloud.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./ollama-cloud.service")>()),
  remoteModelOrigin: async () => null,
  assertModelDestinationAllowed: async () => null,
}));
vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
  getLlmApiKey: () => "sk-test",
}));
vi.mock("../imagery/tiles.service", () => ({}));
vi.mock("../imagery/wayback.service", () => ({}));

import { preparePhoto, readReplyPhotos } from "./reply-photos.service";

const fetchMock = vi.fn<typeof fetch>();

async function photo(width = 3000, height = 2000): Promise<string> {
  const jpeg = await sharp({
    create: { width, height, channels: 3, background: "#888888" },
  })
    .withExif({
      IFD0: { Make: "PhoneMaker" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "48/1 8/1 0/1" },
    })
    .jpeg()
    .toBuffer();
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  mocks.settings = {
    language: "de",
    llm: { provider: "openai", model: "gpt-test" },
  };
});

describe("preparePhoto", () => {
  it("scales the photo down and leaves place and device out", async () => {
    const source = await photo();
    const before = await sharp(
      Buffer.from(source.split(",")[1], "base64"),
    ).metadata();
    expect(before.exif).toBeDefined();

    const sent = await preparePhoto(source);
    const after = await sharp(Buffer.from(sent.base64, "base64")).metadata();
    expect(sent.mediaType).toBe("image/jpeg");
    expect([after.width, after.height]).toEqual([1568, 1045]);
    expect(after.exif).toBeUndefined();
    expect(Buffer.from(sent.base64, "base64").includes("PhoneMaker")).toBe(
      false,
    );
  });

  it("refuses what is no photo, whatever type it claims", async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
    );
    for (const content of [svg, Buffer.from("no image")])
      await expect(
        preparePhoto(`data:image/jpeg;base64,${content.toString("base64")}`),
      ).rejects.toThrow(PHOTO_UNREADABLE);
  });
});

describe("readReplyPhotos", () => {
  const questions = [
    { id: "hailProtection" as const, text: "Gibt es Hagelschutz?" },
    { id: "averageStock" as const, text: "Wie hoch ist der Bestand?" },
  ];

  it("sends the photos with the fitting questions and grounds the answer", async () => {
    const kept = {
      photo: 2,
      questionId: "hailProtection",
      answer: "Hagelnetze sind vorhanden.",
      visible: "Netze über der linken Reihe.",
      certain: false,
    };
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  findings: [kept, { ...kept, photo: 3 }],
                }),
              },
            },
          ],
        }),
      ),
    );
    const small = await photo(60, 40);
    await expect(readReplyPhotos(questions, [small, small])).resolves.toEqual([
      kept,
    ]);

    const body = String(fetchMock.mock.calls[0][1]?.body);
    expect(body.match(/data:image\/jpeg;base64/g)).toHaveLength(2);
    expect(body).toContain("Gibt es Hagelschutz?");
    expect(body).not.toContain("Wie hoch ist der Bestand?");
  });

  it("asks nothing when no question fits a photo", async () => {
    await expect(readReplyPhotos([questions[1]], ["x"])).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
