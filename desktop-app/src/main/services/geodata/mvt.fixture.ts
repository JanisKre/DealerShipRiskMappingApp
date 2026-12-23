/**
 * Test helper: writes a Mapbox Vector Tile with polygon features, so tests
 * decode tiles built from known coordinates instead of a binary file.
 */

type Value = string | number | boolean;

export interface FixtureFeature {
  properties: Record<string, Value>;
  /**
   * Rings in tile coordinates, without the closing point. An exterior ring
   * runs clockwise on screen (y down), a hole the other way round.
   */
  rings: [number, number][][];
  /** Geometry type; 3 (polygon) unless a test needs another, 1 for points. */
  type?: number;
}

export interface FixtureLayer {
  name: string;
  extent?: number;
  features: FixtureFeature[];
}

function varint(n: number): number[] {
  const out: number[] = [];
  let rest = n;
  while (rest >= 128) {
    out.push((rest % 128) + 128);
    rest = Math.floor(rest / 128);
  }
  out.push(rest);
  return out;
}

const zigzag = (n: number): number => (n < 0 ? -2 * n - 1 : 2 * n);
const tag = (field: number, wire: number): number[] => varint(field * 8 + wire);
const bytes = (field: number, data: number[]): number[] => [
  ...tag(field, 2),
  ...varint(data.length),
  ...data,
];
const text = (field: number, value: string): number[] =>
  bytes(field, [...new TextEncoder().encode(value)]);

function value(v: Value): number[] {
  if (typeof v === "string") return text(1, v);
  if (typeof v === "boolean") return [...tag(7, 0), v ? 1 : 0];
  return Number.isInteger(v) && v >= 0
    ? [...tag(5, 0), ...varint(v)]
    : [...tag(6, 0), ...varint(zigzag(Math.round(v)))];
}

function geometry(rings: [number, number][][]): number[] {
  const out: number[] = [];
  let x = 0;
  let y = 0;
  for (const ring of rings) {
    ring.forEach(([px, py], i) => {
      if (i === 0) out.push(...varint(1 * 8 + 1));
      if (i === 1) out.push(...varint((ring.length - 1) * 8 + 2));
      out.push(...varint(zigzag(px - x)), ...varint(zigzag(py - y)));
      x = px;
      y = py;
    });
    // A single point has no path to close.
    if (ring.length > 1) out.push(...varint(1 * 8 + 7));
  }
  return out;
}

function layer({ name, extent = 4096, features }: FixtureLayer): number[] {
  const keys: string[] = [];
  const values: Value[] = [];
  const encoded = features.map((feature) => {
    const tags: number[] = [];
    for (const [key, v] of Object.entries(feature.properties)) {
      if (!keys.includes(key)) keys.push(key);
      let index = values.indexOf(v);
      if (index < 0) index = values.push(v) - 1;
      tags.push(...varint(keys.indexOf(key)), ...varint(index));
    }
    return bytes(2, [
      ...bytes(2, tags),
      ...tag(3, 0),
      ...varint(feature.type ?? 3),
      ...bytes(4, geometry(feature.rings)),
    ]);
  });
  return [
    ...text(1, name),
    ...encoded.flat(),
    ...keys.flatMap((key) => text(3, key)),
    ...values.flatMap((v) => bytes(4, value(v))),
    ...tag(5, 0),
    ...varint(extent),
    ...tag(15, 0),
    ...varint(2),
  ];
}

export function encodeMvt(layers: FixtureLayer[]): Uint8Array {
  return new Uint8Array(layers.flatMap((l) => bytes(3, layer(l))));
}
