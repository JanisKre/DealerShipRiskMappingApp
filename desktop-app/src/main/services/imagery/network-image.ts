import sharp, { type Sharp } from "sharp";

/**
 * Decoding images that came over the network. sharp recognises the format
 * by the content and would hand a server's answer to any decoder it was
 * built with (SVG, TIFF, HEIF, GIF …), in the main process. The map, tile
 * and cadastre services deliver PNG, JPEG or WebP; nothing else gets to a
 * decoder. The check is here and not a global block in sharp, because the
 * app draws its own SVG outlines into reports.
 */

/** Far above any tile or map picture the app asks for (at most 2 048 px). */
const MAX_PIXELS = 8_192 * 8_192;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

/** Whether the bytes start as a JPEG (which has no transparency). */
export function isJpeg(bytes: Uint8Array): boolean {
  return JPEG.equals(bytes.subarray(0, JPEG.length));
}

/** The type of a PNG, JPEG or WebP by its first bytes; null for the rest. */
export function networkImageType(
  bytes: Uint8Array,
): "image/png" | "image/jpeg" | "image/webp" | null {
  const head = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (head.subarray(0, PNG.length).equals(PNG)) return "image/png";
  if (isJpeg(bytes)) return "image/jpeg";
  return head.toString("latin1", 0, 4) === "RIFF" &&
    head.toString("latin1", 8, 12) === "WEBP"
    ? "image/webp"
    : null;
}

/** Whether the bytes start as PNG, JPEG or WebP. */
export function isNetworkImage(bytes: Uint8Array): boolean {
  return networkImageType(bytes) !== null;
}

/** A sharp pipeline for a downloaded image; throws for any other content. */
export function decodeNetworkImage(bytes: Buffer): Sharp {
  if (!isNetworkImage(bytes))
    throw new Error("The answer is not a PNG, JPEG or WebP image");
  return sharp(bytes, { limitInputPixels: MAX_PIXELS });
}
