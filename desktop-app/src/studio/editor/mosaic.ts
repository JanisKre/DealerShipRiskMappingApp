import { TILE_PX, type Pt } from "./geometry";

/**
 * The tiles of a site lie side by side without overlap: `<site>__<row>_<col>`,
 * row 0 in the north, column 0 in the west (training/fetch_tiles.py). About half
 * of all questions touch a tile edge, so a cut vehicle is only recognisable with
 * the neighbouring tile next to it.
 */
export interface PlacedTile {
  stem: string;
  /** Offset of the tile in the pixels of the tile looked at. */
  dx: number;
  dy: number;
}

const STEM = /^(.+)__(\d+)_(\d+)$/;

/** The up to eight tiles around a tile, of those that exist. */
export function neighbours(
  stem: string,
  exists: ReadonlySet<string>,
): PlacedTile[] {
  const m = STEM.exec(stem);
  if (!m) return [];
  const [row, col] = [Number(m[2]), Number(m[3])];
  const out: PlacedTile[] = [];
  for (let r = -1; r <= 1; r++)
    for (let c = -1; c <= 1; c++) {
      const other = `${m[1]}__${row + r}_${col + c}`;
      if ((r || c) && exists.has(other))
        out.push({ stem: other, dx: c * TILE_PX, dy: r * TILE_PX });
    }
  return out;
}

export interface Crop {
  x: number;
  y: number;
  size: number;
}

/** Smallest crop side: 16 m at 0.10 m/px, a car and the two next to it. */
const MIN_CROP = 160;

/** A square crop centred on a box, with room to see what is around it. */
export function cropAround(corners: Pt[]): Crop {
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const size = Math.max(MIN_CROP, 2 * Math.max(x1 - x0, y1 - y0));
  return { x: (x0 + x1) / 2 - size / 2, y: (y0 + y1) / 2 - size / 2, size };
}

/** Whether a box reaches the edge of its tile, so the vehicle may go on next door. */
export const atEdge = (corners: Pt[]): boolean =>
  corners.flat().some((v) => v < 4 || v > TILE_PX - 4);

/** The tiles a crop shows: the tile itself and the neighbours it reaches into. */
export function tilesInCrop(
  stem: string,
  crop: Crop,
  exists: ReadonlySet<string>,
): PlacedTile[] {
  return [{ stem, dx: 0, dy: 0 }, ...neighbours(stem, exists)].filter(
    ({ dx, dy }) =>
      crop.x < dx + TILE_PX &&
      crop.x + crop.size > dx &&
      crop.y < dy + TILE_PX &&
      crop.y + crop.size > dy,
  );
}
