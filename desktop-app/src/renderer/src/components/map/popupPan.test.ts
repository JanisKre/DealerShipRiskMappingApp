import { describe, expect, it } from "vitest";
import { popupPanPadding, relativeTo, type PanRect } from "./popupPan";

const size = { width: 1000, height: 800 };
const rect = (
  left: number,
  top: number,
  right: number,
  bottom: number,
): PanRect => ({ left, top, right, bottom });

/** A popup 240 x 200 px whose tip points at (x, y). */
const popupAt = (x: number, y: number): PanRect =>
  rect(x - 120, y - 200, x + 120, y);

describe("popupPanPadding", () => {
  it("keeps the edge distance when nothing floats over the map", () => {
    expect(
      popupPanPadding(popupAt(500, 400), { top: [], bottom: [] }, size),
    ).toEqual({ topLeft: [16, 16], bottomRight: [16, 16] });
  });

  it("stays below the notices that share the popup's columns", () => {
    const notice = rect(300, 12, 700, 160);
    expect(
      popupPanPadding(popupAt(500, 300), { top: [notice], bottom: [] }, size)
        .topLeft,
    ).toEqual([16, 168]);
    // A notice elsewhere does not push it down.
    expect(
      popupPanPadding(popupAt(120, 300), { top: [notice], bottom: [] }, size)
        .topLeft,
    ).toEqual([16, 16]);
  });

  it("opens above the card in its column", () => {
    const legend = rect(12, 500, 360, 776);
    const padding = popupPanPadding(
      popupAt(200, 700),
      { top: [], bottom: [legend] },
      size,
    );
    expect(padding.bottomRight).toEqual([16, 308]);
  });

  it("moves beside the cards when there is no room above them", () => {
    const legend = rect(12, 100, 360, 776);
    const layers = rect(700, 100, 988, 776);
    const padding = popupPanPadding(
      popupAt(200, 700),
      { top: [], bottom: [legend, layers] },
      size,
    );
    expect(padding).toEqual({ topLeft: [368, 16], bottomRight: [308, 16] });
  });

  it("keeps the title below the notices when no place is free", () => {
    const notice = rect(0, 0, 1000, 150);
    const cards = rect(0, 200, 1000, 776);
    const padding = popupPanPadding(
      popupAt(500, 600),
      { top: [notice], bottom: [cards] },
      size,
    );
    expect(padding).toEqual({ topLeft: [16, 158], bottomRight: [16, 16] });
  });
});

describe("relativeTo", () => {
  it("moves screen rectangles into map coordinates", () => {
    expect(
      relativeTo([rect(110, 220, 210, 320)], { left: 100, top: 200 }),
    ).toEqual([rect(10, 20, 110, 120)]);
  });
});
