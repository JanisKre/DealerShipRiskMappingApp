import { contains, TILE_PX, type Pt } from "./geometry";

/**
 * Rules of the whole-site view (Validierung): nine tiles as one image, looked
 * at section by section. Coordinates are site pixels, as in
 * training/site_check.py. Kept free of the DOM so they can be tested.
 */
export const GRID = 3;
export const SITE_PX = GRID * TILE_PX;
export const SECTIONS = GRID * GRID;

export type PassName = "blind" | "search";
export type PointKind = "vehicle" | "unsure";

export interface SitePoint {
  id: string;
  x: number;
  y: number;
  kind: PointKind;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far a section shows its neighbours: a vehicle on the border is seen whole. */
const MARGIN = 48;

/** A click this close to a point of yours takes the point away (0.8 m). */
const ON_POINT = 8;

/** Section `index` (rows from the north, west to east), without the margin. */
export const section = (index: number): Rect => ({
  x: (index % GRID) * TILE_PX,
  y: Math.floor(index / GRID) * TILE_PX,
  w: TILE_PX,
  h: TILE_PX,
});

/** What the page shows for a section. */
export function sectionView(index: number): Rect {
  const s = section(index);
  return {
    x: s.x - MARGIN,
    y: s.y - MARGIN,
    w: s.w + 2 * MARGIN,
    h: s.h + 2 * MARGIN,
  };
}

/** A square around a box with room to see what is next to it (at least 26 m). */
export function questionView(corners: Pt[]): Rect {
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const size = Math.max(260, 2.5 * Math.max(x1 - x0, y1 - y0));
  return {
    x: (x0 + x1 - size) / 2,
    y: (y0 + y1 - size) / 2,
    w: size,
    h: size,
  };
}

/** The next section you have not looked at, after `from`, wrapping around; null when all are done. */
export function nextSection(
  seen: readonly number[],
  from: number,
): number | null {
  for (let k = 1; k <= SECTIONS; k++) {
    const i = (from + k) % SECTIONS;
    if (!seen.includes(i)) return i;
  }
  return null;
}

export type Click =
  | { type: "add"; points: SitePoint[] }
  | { type: "remove"; points: SitePoint[] }
  /** On a covered vehicle or off the image: nothing changes. */
  | { type: "masked" | "outside"; points: SitePoint[] };

/** What a click does: it takes your point under it away, or sets a new one. */
export function clickAt(
  points: SitePoint[],
  [x, y]: Pt,
  kind: PointKind,
  masks: Pt[][],
  id: string,
): Click {
  if (x < 0 || y < 0 || x > SITE_PX || y > SITE_PX)
    return { type: "outside", points };
  const near = points
    .map((p, i) => ({ i, d: Math.hypot(p.x - x, p.y - y) }))
    .filter((p) => p.d <= ON_POINT)
    .sort((a, b) => a.d - b.d)[0];
  if (near)
    return { type: "remove", points: points.filter((_, i) => i !== near.i) };
  if (masks.some((m) => contains(m, [x, y]))) return { type: "masked", points };
  const round = (v: number): number => Math.round(v * 10) / 10;
  return {
    type: "add",
    points: [...points, { id, x: round(x), y: round(y), kind }],
  };
}

/**
 * Saves the latest state, one request at a time: states set while one is under
 * way are skipped except the last. After a failure the state stays pending
 * until `flush` or the next `set`.
 */
export class LatestSaver<T> {
  private pending: { value: T } | null = null;
  private running: Promise<void> | null = null;

  constructor(
    private readonly send: (value: T) => Promise<void>,
    private readonly onChange: (state: "saving" | "saved" | "failed") => void,
    private readonly onError: (e: unknown) => void,
  ) {}

  get unsaved(): boolean {
    return this.running != null || this.pending != null;
  }

  set(value: T): Promise<void> {
    this.pending = { value };
    return this.flush();
  }

  /** Resolves when nothing is under way any more: saved, or failed. */
  flush(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<void> {
    try {
      while (this.pending) {
        const job = this.pending;
        this.onChange("saving");
        await this.send(job.value);
        if (this.pending === job) this.pending = null;
      }
      this.onChange("saved");
    } catch (e) {
      this.onChange("failed");
      this.onError(e);
    }
  }
}
