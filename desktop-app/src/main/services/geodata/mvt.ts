/**
 * Minimal reader for Mapbox Vector Tiles (specification 2.1): the polygons
 * or points of chosen layers with their attributes. Written here rather than taken
 * from a library because the app needs two geometry types of few layers, and
 * a tile is remote content: every length is checked against the buffer and
 * the counts are capped, so a damaged or hostile tile ends in an error, not
 * in a hang or an oversized allocation.
 *
 * Coordinates stay in the tile's own grid (0 … `extent`, y pointing down;
 * values outside that range lie in the tile's buffer). `tilePointToLonLat`
 * converts them.
 */

export type MvtValue = string | number | boolean;

export interface MvtPolygon {
  /** Exterior ring, closed (first point repeated), in tile coordinates. */
  ring: [number, number][];
  /** Interior rings (holes), closed. */
  holes: [number, number][][];
}

export interface MvtPolygonFeature {
  properties: Record<string, MvtValue>;
  polygons: MvtPolygon[];
}

export interface MvtPointFeature {
  properties: Record<string, MvtValue>;
  /** The first point, in tile coordinates. */
  point: [number, number];
}

export interface MvtLayer {
  name: string;
  /** Grid size of the tile, 4096 unless the layer says otherwise. */
  extent: number;
  features: MvtPolygonFeature[];
  /** Point features (house numbers) of the layer. */
  points: MvtPointFeature[];
}

/** Most features read from one layer; a dense city tile holds a few thousand. */
export const MVT_MAX_FEATURES = 50_000;
/** Most vertices read from one feature. */
export const MVT_MAX_VERTICES = 100_000;

class Reader {
  private pos: number;
  private readonly end: number;
  private readonly buf: Uint8Array;
  constructor(buf: Uint8Array, start = 0, end = buf.length) {
    this.buf = buf;
    this.pos = start;
    this.end = end;
  }

  get done(): boolean {
    return this.pos >= this.end;
  }

  varint(): number {
    let result = 0;
    let factor = 1;
    for (let i = 0; i < 10; i += 1) {
      if (this.pos >= this.end) throw new Error("MVT: truncated varint");
      const byte = this.buf[this.pos++];
      result += (byte & 0x7f) * factor;
      if ((byte & 0x80) === 0) return result;
      factor *= 128;
    }
    throw new Error("MVT: varint too long");
  }

  /** A length-delimited field as a reader over its bytes. */
  sub(): Reader {
    const length = this.varint();
    const start = this.pos;
    if (length > this.end - start) throw new Error("MVT: field beyond buffer");
    this.pos = start + length;
    return new Reader(this.buf, start, start + length);
  }

  text(): string {
    const length = this.varint();
    const start = this.pos;
    if (length > this.end - start) throw new Error("MVT: field beyond buffer");
    this.pos = start + length;
    return new TextDecoder().decode(this.buf.subarray(start, start + length));
  }

  fixed(bytes: 4 | 8): DataView {
    if (bytes > this.end - this.pos) throw new Error("MVT: truncated number");
    const view = new DataView(
      this.buf.buffer,
      this.buf.byteOffset + this.pos,
      bytes,
    );
    this.pos += bytes;
    return view;
  }

  skip(wireType: number): void {
    if (wireType === 0) this.varint();
    else if (wireType === 1) this.fixed(8);
    else if (wireType === 2) this.sub();
    else if (wireType === 5) this.fixed(4);
    else throw new Error(`MVT: unsupported wire type ${wireType}`);
  }
}

function zigzag(n: number): number {
  return n % 2 === 0 ? n / 2 : -(n + 1) / 2;
}

function readValue(r: Reader): MvtValue | undefined {
  let value: MvtValue | undefined;
  while (!r.done) {
    const tag = r.varint();
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (field === 1 && wire === 2) value = r.text();
    else if (field === 2 && wire === 5) value = r.fixed(4).getFloat32(0, true);
    else if (field === 3 && wire === 1) value = r.fixed(8).getFloat64(0, true);
    else if ((field === 4 || field === 5) && wire === 0) value = r.varint();
    else if (field === 6 && wire === 0) value = zigzag(r.varint());
    else if (field === 7 && wire === 0) value = r.varint() !== 0;
    else r.skip(wire);
  }
  return value;
}

function readPacked(r: Reader, limit: number): number[] {
  const out: number[] = [];
  while (!r.done) {
    if (out.length >= limit) throw new Error("MVT: feature too large");
    out.push(r.varint());
  }
  return out;
}

/** Twice the signed area in tile coordinates (y down): exterior rings are positive. */
function signedArea2(ring: [number, number][]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j][0] - ring[i][0]) * (ring[i][1] + ring[j][1]);
  }
  return sum;
}

/** Decodes a polygon geometry: MoveTo, LineTo and ClosePath with zigzag deltas. */
function readPolygons(geometry: number[]): MvtPolygon[] {
  const polygons: MvtPolygon[] = [];
  let x = 0;
  let y = 0;
  let ring: [number, number][] = [];
  let i = 0;
  while (i < geometry.length) {
    const command = geometry[i] % 8;
    const count = Math.floor(geometry[i] / 8);
    i += 1;
    if (command === 1 || command === 2) {
      if (i + count * 2 > geometry.length)
        throw new Error("MVT: truncated geometry");
      for (let n = 0; n < count; n += 1) {
        x += zigzag(geometry[i]);
        y += zigzag(geometry[i + 1]);
        i += 2;
        if (command === 1) ring = [];
        ring.push([x, y]);
      }
    } else if (command === 7) {
      if (ring.length >= 3) {
        ring.push([ring[0][0], ring[0][1]]);
        const area = signedArea2(ring);
        if (area > 0 || polygons.length === 0) {
          polygons.push({ ring, holes: [] });
        } else if (area < 0) {
          polygons[polygons.length - 1].holes.push(ring);
        }
      }
      ring = [];
    } else {
      throw new Error(`MVT: unknown geometry command ${command}`);
    }
  }
  return polygons;
}

function readLayer(r: Reader, wanted: ReadonlySet<string>): MvtLayer | null {
  let name = "";
  let extent = 4096;
  const keys: string[] = [];
  const values: (MvtValue | undefined)[] = [];
  const features: Reader[] = [];
  while (!r.done) {
    const tag = r.varint();
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (field === 1 && wire === 2) {
      name = r.text();
      // The name comes first in practice; an unwanted layer is left at once.
      if (!wanted.has(name)) return null;
    } else if (field === 2 && wire === 2) {
      if (features.length >= MVT_MAX_FEATURES)
        throw new Error("MVT: too many features");
      features.push(r.sub());
    } else if (field === 3 && wire === 2) keys.push(r.text());
    else if (field === 4 && wire === 2) values.push(readValue(r.sub()));
    else if (field === 5 && wire === 0) extent = r.varint();
    else r.skip(wire);
  }
  if (!wanted.has(name) || extent <= 0) return null;

  const out: MvtPolygonFeature[] = [];
  const points: MvtPointFeature[] = [];
  for (const f of features) {
    let type = 0;
    let tags: number[] = [];
    let geometry: number[] = [];
    while (!f.done) {
      const tag = f.varint();
      const field = Math.floor(tag / 8);
      const wire = tag % 8;
      if (field === 2 && wire === 2) tags = readPacked(f.sub(), 1_000);
      else if (field === 3 && wire === 0) type = f.varint();
      else if (field === 4 && wire === 2)
        geometry = readPacked(f.sub(), MVT_MAX_VERTICES * 2);
      else f.skip(wire);
    }
    if (type !== 1 && type !== 3) continue;
    const properties: Record<string, MvtValue> = {};
    for (let i = 0; i + 1 < tags.length; i += 2) {
      const key = keys[tags[i]];
      const value = values[tags[i + 1]];
      if (key != null && value !== undefined) properties[key] = value;
    }
    if (type === 1) {
      // MoveTo with at least one point: command 1, then its two deltas.
      if (geometry.length >= 3 && geometry[0] % 8 === 1) {
        points.push({
          properties,
          point: [zigzag(geometry[1]), zigzag(geometry[2])],
        });
      }
      continue;
    }
    const polygons = readPolygons(geometry);
    if (polygons.length > 0) out.push({ properties, polygons });
  }
  return { name, extent, features: out, points };
}

/**
 * The polygon and point features of the layers named in `wanted`. Throws on a tile
 * that is not valid protobuf (also when it is still gzip-compressed).
 */
export function decodeMvtLayers(
  data: Uint8Array,
  wanted: ReadonlySet<string>,
): MvtLayer[] {
  const r = new Reader(data);
  const layers: MvtLayer[] = [];
  while (!r.done) {
    const tag = r.varint();
    const field = Math.floor(tag / 8);
    const wire = tag % 8;
    if (field === 3 && wire === 2) {
      const layer = readLayer(r.sub(), wanted);
      if (layer) layers.push(layer);
    } else r.skip(wire);
  }
  return layers;
}

/** XYZ tile (Web Mercator) containing a point. */
export function tileAt(
  lat: number,
  lon: number,
  z: number,
): { x: number; y: number } {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
  );
  return {
    x: Math.min(n - 1, Math.max(0, x)),
    y: Math.min(n - 1, Math.max(0, y)),
  };
}

/** A point of a tile's grid as [lon, lat]. */
export function tilePointToLonLat(
  point: readonly [number, number],
  tile: { z: number; x: number; y: number },
  extent: number,
): [number, number] {
  const n = 2 ** tile.z;
  const wx = (tile.x + point[0] / extent) / n;
  const wy = (tile.y + point[1] / extent) / n;
  const lon = wx * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * wy))) * 180) / Math.PI;
  return [lon, lat];
}
