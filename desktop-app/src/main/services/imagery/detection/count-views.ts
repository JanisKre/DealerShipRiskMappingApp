import { planCrops, type Crop, type VehicleCandidate } from "./yolo";

/**
 * Looking at the same site more than once: the image mirrored, turned by
 * quarter turns, or cut into windows at other places. Used by the measurement
 * in `detection-boxes.run.test.ts`; the app counts one plain view
 * (docs/detection-benchmark.md, "Several views of one site").
 */
export interface CountView {
  /** Mirrored left to right, before turning. */
  flip: boolean;
  /** Quarter turns clockwise. */
  turns: 0 | 1 | 2 | 3;
  /** The windows between the edges start half a stride later. */
  shifted: boolean;
}

export interface PixelImage {
  /** RGBA. */
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

const VIEW_NAME = /^(flip-)?r(0|90|180|270)(-shift)?$/;

/** `r0`, `r90`, `flip-r180`, `r0-shift` …; `r0` is what the app does. */
export function parseView(name: string): CountView {
  const parts = VIEW_NAME.exec(name);
  if (!parts) throw new Error(`unknown view "${name}"`);
  return {
    flip: parts[1] !== undefined,
    turns: (Number(parts[2]) / 90) as CountView["turns"],
    shifted: parts[3] !== undefined,
  };
}

/** The image as the view shows it. */
export function viewImage(image: PixelImage, view: CountView): PixelImage {
  if (!view.flip && view.turns === 0) return image;
  const { width: w, height: h } = image;
  const swap = view.turns % 2 === 1;
  const width = swap ? h : w;
  const height = swap ? w : h;
  const from = new Uint32Array(
    image.data.buffer.slice(
      image.data.byteOffset,
      image.data.byteOffset + w * h * 4,
    ),
  );
  const to = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const fx = view.flip ? w - 1 - x : x;
      const [tx, ty] =
        view.turns === 0
          ? [fx, y]
          : view.turns === 1
            ? [h - 1 - y, fx]
            : view.turns === 2
              ? [w - 1 - fx, h - 1 - y]
              : [y, w - 1 - fx];
      to[ty * width + tx] = from[y * w + x];
    }
  }
  return { data: new Uint8Array(to.buffer), width, height };
}

/**
 * A box found in the view, back in the pixels of the original image, whose
 * size is `width` × `height`.
 */
export function fromView<T extends VehicleCandidate>(
  box: T,
  view: CountView,
  width: number,
  height: number,
): T {
  const { cx, cy } = box;
  const [x, y] =
    view.turns === 0
      ? [cx, cy]
      : view.turns === 1
        ? [cy, height - cx]
        : view.turns === 2
          ? [width - cx, height - cy]
          : [width - cy, cx];
  const angle = box.angle - (view.turns * Math.PI) / 2;
  return view.flip
    ? { ...box, cx: width - x, cy: y, angle: -angle }
    : { ...box, cx: x, cy: y, angle };
}

/** Window starts along one axis, moved by half a stride between the edges. */
function shiftedOffsets(
  length: number,
  window: number,
  stride: number,
): number[] {
  if (length <= window) return [0];
  const offsets = [0];
  const first = Math.round(stride / 2);
  for (let o = first; o + window < length; o += stride) offsets.push(o);
  offsets.push(length - window);
  return offsets;
}

/** The windows of a view; every part of the image stays covered. */
export function viewCrops(
  width: number,
  height: number,
  window: number,
  stride: number,
  view: CountView,
): Crop[] {
  if (!view.shifted) return planCrops(width, height, window, stride);
  return shiftedOffsets(height, window, stride).flatMap((cropY) =>
    shiftedOffsets(width, window, stride).map((cropX) => ({
      cropX,
      cropY,
      w: Math.min(window, width),
      h: Math.min(window, height),
    })),
  );
}
