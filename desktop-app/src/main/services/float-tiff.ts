/**
 * Minimal reader for the GeoTIFFs a height coverage service (WCS) answers
 * with: one band of 32-bit floats, little- or big-endian, uncompressed, in
 * strips or tiles. Written here rather than taken from a library because
 * that is all the app reads, and the file is remote content: every offset
 * and count is checked against the buffer and the raster size is capped, so
 * a damaged or hostile file ends in an error, not in a hang or an oversized
 * allocation. Compressed files are refused; the services are asked for
 * uncompressed ones.
 */

export interface FloatRaster {
  width: number;
  height: number;
  /** Row-major from the top-left corner. */
  values: Float32Array;
  /** The GDAL no-data value, when the file names one. */
  noData: number | null;
}

/** Most cells read from one file (a 2 × 2 km coverage at 1 m). */
export const FLOAT_TIFF_MAX_CELLS = 4_000_000;

const TAG = {
  width: 256,
  height: 257,
  bitsPerSample: 258,
  compression: 259,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripOffsets: 273,
  stripByteCounts: 279,
  tileWidth: 322,
  tileLength: 323,
  tileOffsets: 324,
  tileByteCounts: 325,
  sampleFormat: 339,
  gdalNoData: 42113,
} as const;

/** Byte size of the TIFF field types read here. */
const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 16: 8 };

export function readFloatTiff(data: Uint8Array): FloatRaster {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const fail = (why: string): never => {
    throw new Error(`TIFF: ${why}`);
  };
  if (data.byteLength < 8) fail("too short");
  const order = String.fromCharCode(data[0], data[1]);
  if (order !== "II" && order !== "MM") fail("not a TIFF");
  const le = order === "II";
  const u16 = (at: number): number => {
    if (at < 0 || at + 2 > data.byteLength) fail("offset beyond file");
    return view.getUint16(at, le);
  };
  const u32 = (at: number): number => {
    if (at < 0 || at + 4 > data.byteLength) fail("offset beyond file");
    return view.getUint32(at, le);
  };
  if (u16(2) !== 42) fail("not a classic TIFF");

  const ifd = u32(4);
  const count = u16(ifd);
  if (count > 200) fail("too many tags");
  const numbers = new Map<number, number[]>();
  let noData: number | null = null;
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12;
    const tag = u16(entry);
    const type = u16(entry + 2);
    const n = u32(entry + 4);
    const size = TYPE_SIZE[type];
    if (!size) continue;
    const bytes = n * size;
    const at = bytes <= 4 ? entry + 8 : u32(entry + 8);
    if (at + bytes > data.byteLength) fail("tag beyond file");
    if (tag === TAG.gdalNoData && type === 2) {
      const text = new TextDecoder()
        .decode(data.subarray(at, at + Math.min(bytes, 64)))
        .replace(/\0.*$/s, "")
        .trim();
      const value = Number(text);
      noData = text !== "" && Number.isFinite(value) ? value : null;
      continue;
    }
    if (type === 2) continue;
    if (n > 100_000) fail("tag too long");
    const values: number[] = [];
    for (let k = 0; k < n; k += 1) {
      const p = at + k * size;
      values.push(
        size === 1
          ? data[p]
          : size === 2
            ? view.getUint16(p, le)
            : size === 4
              ? view.getUint32(p, le)
              : Number(view.getBigUint64(p, le)),
      );
    }
    numbers.set(tag, values);
  }
  const one = (tag: number, fallback?: number): number => {
    const v = numbers.get(tag)?.[0] ?? fallback;
    return v === undefined ? fail(`tag ${tag} missing`) : v;
  };

  const width = one(TAG.width);
  const height = one(TAG.height);
  if (width <= 0 || height <= 0 || width * height > FLOAT_TIFF_MAX_CELLS) {
    fail("raster size out of range");
  }
  if (one(TAG.compression, 1) !== 1) fail("compressed");
  if (one(TAG.samplesPerPixel, 1) !== 1) fail("more than one band");
  if (one(TAG.bitsPerSample) !== 32 || one(TAG.sampleFormat, 1) !== 3) {
    fail("not 32-bit float");
  }

  const values = new Float32Array(width * height);
  const readBlock = (
    offset: number,
    byteCount: number,
    blockWidth: number,
    blockHeight: number,
    left: number,
    top: number,
  ): void => {
    if (byteCount < blockWidth * blockHeight * 4 && top + blockHeight <= height)
      fail("block too short");
    if (offset + byteCount > data.byteLength) fail("block beyond file");
    for (let r = 0; r < blockHeight; r += 1) {
      const y = top + r;
      if (y >= height) break;
      for (let c = 0; c < blockWidth; c += 1) {
        const x = left + c;
        const p = offset + (r * blockWidth + c) * 4;
        if (x >= width || p + 4 > offset + byteCount) continue;
        values[y * width + x] = view.getFloat32(p, le);
      }
    }
  };

  const tileOffsets = numbers.get(TAG.tileOffsets);
  if (tileOffsets) {
    const tw = one(TAG.tileWidth);
    const th = one(TAG.tileLength);
    const counts = numbers.get(TAG.tileByteCounts) ?? fail("tile sizes");
    const across = Math.ceil(width / tw);
    const down = Math.ceil(height / th);
    if (tw <= 0 || th <= 0 || tileOffsets.length !== across * down) {
      fail("tile layout");
    }
    tileOffsets.forEach((offset, i) =>
      readBlock(
        offset,
        counts[i] ?? 0,
        tw,
        th,
        (i % across) * tw,
        Math.floor(i / across) * th,
      ),
    );
  } else {
    const offsets = numbers.get(TAG.stripOffsets) ?? fail("no strips");
    const counts = numbers.get(TAG.stripByteCounts) ?? fail("strip sizes");
    const rows = Math.min(one(TAG.rowsPerStrip, height), height);
    if (rows <= 0 || offsets.length !== Math.ceil(height / rows)) {
      fail("strip layout");
    }
    offsets.forEach((offset, i) =>
      readBlock(offset, counts[i] ?? 0, width, rows, 0, i * rows),
    );
  }
  return { width, height, values, noData };
}
