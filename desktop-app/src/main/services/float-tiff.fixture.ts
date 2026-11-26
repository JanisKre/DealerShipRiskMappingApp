/**
 * Single-band float GeoTIFFs as the height services send them, for tests
 * of the reader and of the height service.
 */

export interface FloatTiffOptions {
  width: number;
  height: number;
  values: number[];
  rowsPerStrip?: number;
  tile?: number;
  compression?: number;
  bits?: number;
  noData?: string;
  bigEndian?: boolean;
}

/** A single-band float TIFF as the height services send it. */
export function floatTiff(o: FloatTiffOptions): Uint8Array {
  const le = !o.bigEndian;
  const blocks: number[][] = [];
  const tile = o.tile;
  if (tile) {
    for (let ty = 0; ty < o.height; ty += tile) {
      for (let tx = 0; tx < o.width; tx += tile) {
        const block: number[] = [];
        for (let r = 0; r < tile; r += 1) {
          for (let c = 0; c < tile; c += 1) {
            const x = tx + c;
            const y = ty + r;
            block.push(
              x < o.width && y < o.height ? o.values[y * o.width + x] : 0,
            );
          }
        }
        blocks.push(block);
      }
    }
  } else {
    const rows = o.rowsPerStrip ?? o.height;
    for (let y = 0; y < o.height; y += rows) {
      blocks.push(
        o.values.slice(y * o.width, Math.min(o.height, y + rows) * o.width),
      );
    }
  }
  const tags: Array<[number, number, number[]]> = [
    [256, 4, [o.width]],
    [257, 4, [o.height]],
    [258, 3, [o.bits ?? 32]],
    [259, 3, [o.compression ?? 1]],
    [277, 3, [1]],
    [339, 3, [3]],
  ];
  const dataStart = 8;
  const offsets: number[] = [];
  let at = dataStart;
  for (const b of blocks) {
    offsets.push(at);
    at += b.length * 4;
  }
  const sizes = blocks.map((b) => b.length * 4);
  if (tile) {
    tags.push(
      [322, 3, [tile]],
      [323, 3, [tile]],
      [324, 4, offsets],
      [325, 4, sizes],
    );
  } else {
    tags.push(
      [273, 4, offsets],
      [278, 4, [o.rowsPerStrip ?? o.height]],
      [279, 4, sizes],
    );
  }
  const noData = o.noData ? Buffer.from(`${o.noData}\0`, "latin1") : null;
  tags.sort((a, b) => a[0] - b[0]);
  const ifdAt = at;
  const entries = tags.length + (noData ? 1 : 0);
  const extraAt = ifdAt + 2 + entries * 12 + 4;
  let extraOffset = extraAt;
  const buf = Buffer.alloc(extraAt + 64 * 1024);
  const u16 = (v: number, p: number): void => {
    if (le) buf.writeUInt16LE(v, p);
    else buf.writeUInt16BE(v, p);
  };
  const u32 = (v: number, p: number): void => {
    if (le) buf.writeUInt32LE(v, p);
    else buf.writeUInt32BE(v, p);
  };
  buf.write(le ? "II" : "MM", 0, "latin1");
  u16(42, 2);
  u32(ifdAt, 4);
  let p = dataStart;
  for (const b of blocks) {
    for (const v of b) {
      if (le) buf.writeFloatLE(v, p);
      else buf.writeFloatBE(v, p);
      p += 4;
    }
  }
  u16(entries, ifdAt);
  let e = ifdAt + 2;
  const all: Array<[number, number, number[] | Buffer]> = [...tags];
  if (noData) all.push([42113, 2, noData]);
  all.sort((a, b) => a[0] - b[0]);
  for (const [tag, type, values] of all) {
    u16(tag, e);
    u16(type, e + 2);
    const size = type === 3 ? 2 : type === 4 ? 4 : 1;
    const count = values.length;
    u32(count, e + 4);
    const write = (q: number): void => {
      if (Buffer.isBuffer(values)) values.copy(buf, q);
      else
        values.forEach((v, k) =>
          size === 2 ? u16(v, q + k * 2) : u32(v, q + k * 4),
        );
    };
    if (count * size <= 4) write(e + 8);
    else {
      u32(extraOffset, e + 8);
      write(extraOffset);
      extraOffset += count * size;
    }
    e += 12;
  }
  return new Uint8Array(buf.subarray(0, extraOffset));
}
