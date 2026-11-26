/**
 * Where a marker popup may open without lying under the cards floating over
 * the map. Leaflet's auto-pan keeps a popup inside the map minus a padding
 * rectangle; this picks that padding from the real rectangles of the notice
 * stack (top) and the card bar (bottom), for the place the popup opens at.
 */

/** A rectangle in map-container pixels. */
export interface PanRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What floats over the map, in screen coordinates (DOMRect works). */
export interface PanObstacles {
  /** The notice stack at the top. */
  top: readonly PanRect[];
  /** The cards at the bottom (hail cards, legend, layer panel). */
  bottom: readonly PanRect[];
}

export interface PanPadding {
  topLeft: [number, number];
  bottomRight: [number, number];
}

/** Distance kept from the map's edge. */
const EDGE = 16;
/** Distance kept from a card or notice. */
const GAP = 8;

/** Moves every rectangle into the coordinates of `origin` (the map). */
export function relativeTo(
  rects: readonly PanRect[],
  origin: { left: number; top: number },
): PanRect[] {
  return rects.map((r) => ({
    left: r.left - origin.left,
    top: r.top - origin.top,
    right: r.right - origin.left,
    bottom: r.bottom - origin.top,
  }));
}

function overlapsX(r: PanRect, left: number, right: number): boolean {
  return r.left < right && r.right > left;
}

/** Where Leaflet's edge rule puts the popup horizontally. */
function clampX(left: number, width: number, min: number, max: number): number {
  if (width > max - min) return min;
  return Math.min(Math.max(left, min), max - width);
}

function topPadding(
  top: readonly PanRect[],
  left: number,
  right: number,
): number {
  return Math.max(
    EDGE,
    ...top.filter((r) => overlapsX(r, left, right)).map((r) => r.bottom + GAP),
  );
}

/**
 * Auto-pan padding for a popup at `popup` (its box including the tip and
 * the gap to the pin, before any pan) in a map of `size`. `obstacles` are in
 * the same coordinates as `popup`.
 *
 * 1. Above the cards that share its columns and below the notices.
 * 2. Not enough height there: beside the cards, in the gap between the left
 *    and the right card column.
 * 3. No free place big enough: below the notices, so at least the name and
 *    the first rows are readable.
 */
export function popupPanPadding(
  popup: PanRect,
  obstacles: PanObstacles,
  size: { width: number; height: number },
): PanPadding {
  const width = popup.right - popup.left;
  const height = popup.bottom - popup.top;
  const left = clampX(popup.left, width, EDGE, size.width - EDGE);
  const right = left + width;

  const top = topPadding(obstacles.top, left, right);
  const bottom = Math.max(
    EDGE,
    ...obstacles.bottom
      .filter((r) => overlapsX(r, left, right))
      .map((r) => size.height - r.top + GAP),
  );
  if (size.height - top - bottom >= height) {
    return { topLeft: [EDGE, top], bottomRight: [EDGE, bottom] };
  }

  const middle = size.width / 2;
  const leftCards = obstacles.bottom.filter(
    (r) => (r.left + r.right) / 2 < middle,
  );
  const rightCards = obstacles.bottom.filter(
    (r) => (r.left + r.right) / 2 >= middle,
  );
  const gapLeft = Math.max(EDGE, ...leftCards.map((r) => r.right + GAP));
  const gapRight = Math.min(
    size.width - EDGE,
    ...rightCards.map((r) => r.left - GAP),
  );
  if (gapRight - gapLeft >= width) {
    const besideLeft = clampX(popup.left, width, gapLeft, gapRight);
    const besideTop = topPadding(obstacles.top, besideLeft, besideLeft + width);
    if (size.height - besideTop - EDGE >= height) {
      return {
        topLeft: [gapLeft, besideTop],
        bottomRight: [size.width - gapRight, EDGE],
      };
    }
  }

  return { topLeft: [EDGE, top], bottomRight: [EDGE, EDGE] };
}
