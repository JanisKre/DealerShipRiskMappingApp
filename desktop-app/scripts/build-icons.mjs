#!/usr/bin/env node
/**
 * Renders the app icons from `resources/icon.svg`:
 *
 * - `resources/icon.png`: 1024 px, the window and Dock icon and the Linux icon.
 * - `resources/icon.ico`: 16 to 256 px, the Windows icon.
 * - `resources/icon.icns`: the macOS icon, built with `iconutil`. That tool
 *   ships only with macOS, so on other systems this file is left as it is.
 *
 * Run with `npm run icons` after editing the SVG and commit the results.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const resources = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "resources",
);
const source = join(resources, "icon.svg");

/** The SVG rendered at `size` px; small sizes are drawn directly, not scaled down. */
function render(size) {
  return sharp(source, { density: (72 * size) / 1024 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** An ICO file holding the given PNG images (the format allows PNG entries). */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, index) => {
    const entry = 6 + 16 * index;
    // Width and height: one byte each, 0 stands for 256.
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((image) => image.data)]);
}

writeFileSync(join(resources, "icon.png"), await render(1024));

const icoSizes = [16, 32, 48, 64, 128, 256];
writeFileSync(
  join(resources, "icon.ico"),
  ico(
    await Promise.all(
      icoSizes.map(async (size) => ({ size, data: await render(size) })),
    ),
  ),
);

if (process.platform === "darwin") {
  const work = mkdtempSync(join(tmpdir(), "icons-"));
  try {
    const iconset = join(work, "icon.iconset");
    mkdirSync(iconset);
    for (const points of [16, 32, 128, 256, 512]) {
      writeFileSync(
        join(iconset, `icon_${points}x${points}.png`),
        await render(points),
      );
      writeFileSync(
        join(iconset, `icon_${points}x${points}@2x.png`),
        await render(points * 2),
      );
    }
    execFileSync("iconutil", [
      "--convert",
      "icns",
      "--output",
      join(resources, "icon.icns"),
      iconset,
    ]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  console.log("Wrote icon.png, icon.ico and icon.icns");
} else {
  console.log(
    "Wrote icon.png and icon.ico. icon.icns needs iconutil (macOS) and was left unchanged.",
  );
}
