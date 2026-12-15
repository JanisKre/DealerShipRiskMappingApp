// Packs a recording of the web demo (scripts/record-demo.mjs) for the site.
//
// Input:  src/demo/data/recording.json, src/demo/data/tiles.json and
//         src/demo/data/tiles/ (the recorder's output, not committed)
// Output: src/demo/public/recording.json  answers; large ones by reference
//         src/demo/public/answers/*.json   the large answers, fetched on use
//         src/demo/public/tiles.json       tile index (key → extension)
//         src/demo/public/tiles/*.webp     the tiles, re-encoded as WebP
//
// Coordinates in answers are rounded to 7 decimals (about 1 cm).
//
// The website shows a few sites (SITES): the portfolio keeps only them. With
// src/demo/data/keep.json (written by the tile collection, see the README)
// only the tiles and large answers the scenes use are shipped.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { tileKey } from "../src/demo/hash.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(root, "src/demo/data");
const OUT = join(root, "src/demo/public");
/** Answers above this size are fetched on use instead of at start. */
const INLINE_LIMIT = 64 * 1024;
/** The sample sites the website's scenes show, one per state image. */
const SITES = ["BMW Hakvoort", "Auto Fritsch", "Autoschmitt"];
/** Read when the demo starts (portfolio, settings): always inline. */
const ALWAYS_INLINE = new Set([
  "loadSession",
  "getSettings",
  "listSessions",
  "updateStatus",
]);

const round = (_key, value) =>
  typeof value === "number" && !Number.isInteger(value)
    ? Math.round(value * 1e7) / 1e7
    : value;

const entries = JSON.parse(readFileSync(join(RAW, "recording.json"), "utf8"));
for (const entry of entries) {
  if (entry.m === "loadSession" && entry.r) {
    entry.r.dealerships = entry.r.dealerships.filter((d) =>
      SITES.includes(d.name),
    );
    // A reanalysis still listed when the recording ended is not offered.
    entry.r.pendingAnalysis = [];
  }
  // The recording profile's folder is a path on the recording computer.
  if (entry.m === "modelStatus" && entry.r?.installDir) {
    entry.r.installDir = "models/dealer_vehicles.onnx";
  }
}
// The hail zone layer: the postcode areas near the sites, not all Germany.
const sites =
  entries.find((e) => e.m === "loadSession" && e.r)?.r.dealerships ?? [];
const near = (ring) =>
  ring.some(([lon, lat]) =>
    sites.some(
      (d) =>
        Math.hypot(
          (lat - d.lat) * 111,
          (lon - d.lon) * 111 * Math.cos((d.lat * Math.PI) / 180),
        ) < 40,
    ),
  );
for (const entry of entries) {
  if (entry.m === "hailZoneOverlay" && entry.r?.areas) {
    entry.r.areas = entry.r.areas.filter((area) =>
      area.polygons.some((polygon) => polygon.some(near)),
    );
  }
}
const KEEP = join(RAW, "keep.json");
/** Tile keys and answer files the scenes load; null keeps everything. */
const keep = existsSync(KEEP)
  ? new Set(JSON.parse(readFileSync(KEEP, "utf8")))
  : null;
rmSync(join(OUT, "answers"), { recursive: true, force: true });
mkdirSync(join(OUT, "answers"), { recursive: true });
let inline = 0;
let referenced = 0;
const packed = entries.map((entry) => {
  if (entry.r === undefined) return entry;
  const body = JSON.stringify(entry.r, round);
  if (body.length <= INLINE_LIMIT || ALWAYS_INLINE.has(entry.m)) {
    inline++;
    return { ...entry, r: JSON.parse(body) };
  }
  const name = `${tileKey(`${entry.m}|${JSON.stringify(entry.a)}`)}.json`;
  // Not used by a scene: left out, the demo then says it is not available.
  if (keep && !keep.has(name)) return null;
  // Same file name for the same call: the recording keeps one answer each.
  writeFileSync(join(OUT, "answers", name), body);
  referenced++;
  const { r: _answer, ...rest } = entry;
  return { ...rest, f: name };
});
writeFileSync(
  join(OUT, "recording.json"),
  JSON.stringify(packed.filter(Boolean)),
);

const rawTiles = JSON.parse(readFileSync(join(RAW, "tiles.json"), "utf8"));
mkdirSync(join(OUT, "tiles"), { recursive: true });
const index = {};
let bytes = 0;
for (const [key, ext] of Object.entries(rawTiles)) {
  if (keep && !keep.has(key)) continue;
  const source = join(RAW, "tiles", `${key}.${ext}`);
  if (!existsSync(source)) continue;
  const target = join(OUT, "tiles", `${key}.webp`);
  if (!existsSync(target)) {
    // Orthophotos lose little at quality 60; overlays keep their alpha.
    await sharp(source)
      .webp({ quality: ext === "jpg" ? 60 : 72, alphaQuality: 80, effort: 5 })
      .toFile(target);
  }
  bytes += readFileSync(target).length;
  index[key] = "webp";
}
// Tiles of an earlier pack that the recording no longer has.
for (const file of readdirSync(join(OUT, "tiles"))) {
  if (file === "missing.png") continue;
  if (!index[file.replace(/\.webp$/, "")]) rmSync(join(OUT, "tiles", file));
}
// What a tile that was not recorded shows: nothing (src/demo/images.ts).
await sharp({
  create: {
    width: 1,
    height: 1,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})
  .png()
  .toFile(join(OUT, "tiles", "missing.png"));
writeFileSync(join(OUT, "tiles.json"), JSON.stringify(index));
console.log(
  `${inline} answers inline, ${referenced} on demand; ${Object.keys(index).length} tiles, ${(bytes / 1048576).toFixed(1)} MB`,
);
