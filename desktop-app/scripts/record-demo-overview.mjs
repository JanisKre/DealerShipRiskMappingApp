// Adds the overview map to a web-demo recording (see src/demo/README.md):
// basemap.de tiles for Germany at zoom 5–9, and at zoom 10–15 around each
// sample site, the levels a visitor passes between the country view and a
// site. src/demo/images.ts draws Esri and OpenStreetMap tiles from these:
// the app shows Esri imagery until a state's orthophoto starts (zoom 16 in
// Hessen, for example), so a site selected at zoom 15 needs them too.
//
// Run after scripts/record-demo.mjs, before scripts/pack-demo.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tileKey } from "../src/demo/hash.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW = join(root, "src/demo/data");
const TEMPLATE =
  "https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png";
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const MAX_TILE_BYTES = 1024 * 1024;
const GERMANY = { west: 5.8, east: 15.1, south: 47.2, north: 55.1 };

const tileX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z,
  );
};

const wanted = new Set();
for (let z = 5; z <= 9; z++) {
  for (let x = tileX(GERMANY.west, z); x <= tileX(GERMANY.east, z); x++) {
    for (let y = tileY(GERMANY.north, z); y <= tileY(GERMANY.south, z); y++) {
      wanted.add(`${z}/${x}/${y}`);
    }
  }
}
const recording = JSON.parse(readFileSync(join(RAW, "recording.json"), "utf8"));
const sites = recording
  .filter((entry) => entry.m === "loadSession" && entry.r)
  .flatMap((entry) => entry.r.dealerships);
for (const site of sites) {
  for (let z = 10; z <= 15; z++) {
    const cx = tileX(site.lon, z);
    const cy = tileY(site.lat, z);
    // Wide enough for the map at full screen around the site.
    const r = z <= 13 ? 2 : 4;
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) wanted.add(`${z}/${cx + dx}/${cy + dy}`);
    }
  }
}

/** The tile, with up to three tries; null when the service keeps failing. */
async function get(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fetch(url);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
  return null;
}

const index = JSON.parse(readFileSync(join(RAW, "tiles.json"), "utf8"));
mkdirSync(join(RAW, "tiles"), { recursive: true });
let fetched = 0;
for (const tile of wanted) {
  const [z, x, y] = tile.split("/");
  const url = TEMPLATE.replace("{z}", z).replace("{x}", x).replace("{y}", y);
  const key = tileKey(url);
  if (index[key] && existsSync(join(RAW, "tiles", `${key}.${index[key]}`)))
    continue;
  const response = await get(url);
  if (
    !response?.ok ||
    !response.headers.get("content-type")?.startsWith("image/")
  )
    continue;
  const body = Buffer.from(await response.arrayBuffer());
  // Only a PNG of tile size goes into the demo: an error page or anything
  // else the service sends back is skipped, not published.
  if (
    body.length > MAX_TILE_BYTES ||
    !body.subarray(0, 8).equals(PNG_SIGNATURE)
  )
    continue;
  writeFileSync(join(RAW, "tiles", `${key}.png`), body);
  index[key] = "png";
  fetched++;
}
writeFileSync(join(RAW, "tiles.json"), JSON.stringify(index));
console.log(`${wanted.size} overview tiles wanted, ${fetched} fetched.`);
