import sharp, { type Sharp } from "sharp";
import { describe, expect, it } from "vitest";
import { decodeNetworkImage, isNetworkImage } from "./network-image";

const picture = (): Sharp =>
  sharp({
    create: { width: 4, height: 4, channels: 3, background: "#336699" },
  });

describe("images from the network", () => {
  it.each(["png", "jpeg", "webp"] as const)("decodes %s", async (format) => {
    const bytes = await picture().toFormat(format).toBuffer();
    expect(isNetworkImage(bytes)).toBe(true);
    const { width } = await decodeNetworkImage(bytes).metadata();
    expect(width).toBe(4);
  });

  it("hands nothing else to a decoder", async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>',
    );
    // sharp itself would read these.
    expect((await sharp(svg).metadata()).format).toBe("svg");
    for (const bytes of [
      svg,
      await picture().tiff().toBuffer(),
      await picture().gif().toBuffer(),
      await picture().avif().toBuffer(),
      Buffer.from("RIFF....WAVE"),
      Buffer.alloc(0),
    ])
      expect(() => decodeNetworkImage(bytes)).toThrow(
        "not a PNG, JPEG or WebP",
      );
  });

  it("refuses a small file that declares a huge picture", async () => {
    const bytes = await sharp({
      create: { width: 8_200, height: 8_200, channels: 3, background: "#000" },
    })
      .png()
      .toBuffer();
    await expect(decodeNetworkImage(bytes).raw().toBuffer()).rejects.toThrow(
      /pixel limit/,
    );
  });
});
