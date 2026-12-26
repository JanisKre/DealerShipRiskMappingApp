import { describe, expect, it } from "vitest";
import {
  fromView,
  parseView,
  viewCrops,
  viewImage,
  type PixelImage,
} from "./count-views";
import { planCrops, type VehicleCandidate } from "./yolo";

const VIEWS = [
  "r0",
  "r90",
  "r180",
  "r270",
  "flip-r0",
  "flip-r90",
  "flip-r180",
  "flip-r270",
];

/** An image whose pixel at (x, y) is unique. */
function numbered(width: number, height: number): PixelImage {
  const values = Uint32Array.from({ length: width * height }, (_, i) => i + 1);
  return { data: new Uint8Array(values.buffer), width, height };
}

function valueAt(image: PixelImage, x: number, y: number): number {
  const at = (y * image.width + x) * 4;
  return new Uint32Array(image.data.slice(at, at + 4).buffer)[0];
}

describe("count views", () => {
  it("rejects a view it does not know", () => {
    expect(() => parseView("r45")).toThrow(/unknown view/);
    expect(parseView("flip-r270-shift")).toEqual({
      flip: true,
      turns: 3,
      shifted: true,
    });
  });

  it.each(VIEWS)("maps a box found in %s back onto its pixel", (name) => {
    const view = parseView(name);
    const image = numbered(7, 5);
    const seen = viewImage(image, view);
    expect([seen.width, seen.height].sort()).toEqual([5, 7]);
    for (let y = 0; y < seen.height; y++) {
      for (let x = 0; x < seen.width; x++) {
        const box: VehicleCandidate = {
          cx: x + 0.5,
          cy: y + 0.5,
          w: 1,
          h: 1,
          angle: 0,
          score: 1,
          classId: 0,
          classLabel: "car",
        };
        const back = fromView(box, view, 7, 5);
        expect(valueAt(image, Math.floor(back.cx), Math.floor(back.cy))).toBe(
          valueAt(seen, x, y),
        );
      }
    }
  });

  it.each(VIEWS)("turns the direction of a box back from %s", (name) => {
    const view = parseView(name);
    // Two points along a slanted box, taken through the image and back.
    const width = 100;
    const height = 60;
    const seenAt = (px: number, py: number): [number, number] => {
      const x = view.flip ? width - px : px;
      return view.turns === 0
        ? [x, py]
        : view.turns === 1
          ? [height - py, x]
          : view.turns === 2
            ? [width - x, height - py]
            : [py, width - x];
    };
    const angle = 0.4;
    const a = seenAt(40, 30);
    const b = seenAt(40 + 10 * Math.cos(angle), 30 + 10 * Math.sin(angle));
    const back = fromView(
      {
        cx: a[0],
        cy: a[1],
        w: 20,
        h: 8,
        angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
        score: 0.5,
        classId: 0,
        classLabel: "car",
      },
      view,
      width,
      height,
    );
    expect(back.cx).toBeCloseTo(40);
    expect(back.cy).toBeCloseTo(30);
    // Directions are the same up to half a turn.
    expect(Math.sin(back.angle - angle)).toBeCloseTo(0);
  });

  it("covers the image with shifted windows of full size", () => {
    const plain = viewCrops(1920, 1920, 640, 448, parseView("r0"));
    expect(plain).toEqual(planCrops(1920, 1920, 640, 448));
    const shifted = viewCrops(1920, 1920, 640, 448, parseView("r0-shift"));
    const starts = [...new Set(shifted.map((c) => c.cropX))];
    expect(starts).toEqual([0, 224, 672, 1120, 1280]);
    expect(shifted).toHaveLength(25);
    expect(viewCrops(500, 500, 640, 448, parseView("r0-shift"))).toEqual([
      { cropX: 0, cropY: 0, w: 500, h: 500 },
    ]);
  });
});
