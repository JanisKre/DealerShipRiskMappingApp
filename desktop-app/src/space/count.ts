import type * as ort from "onnxruntime-node";
import type { VehicleModelManifest } from "@shared/model-manifest";
import { inferWindow } from "../main/services/imagery/detection/onnx-infer";
import {
  nms,
  nmsOptionsFor,
  planCrops,
  resampleFactor,
  windowStride,
  type VehicleCandidate,
} from "../main/services/imagery/detection/yolo";

/**
 * Counting for the browser demo. The steps are the app's own: the windows,
 * the decoding, the size filter and the merge come from the detector's
 * modules, so the demo counts what the app counts on the same pixels.
 */

/** Scales the demo accepts, in centimetres per pixel. */
export const MIN_SCALE_CM = 5;
export const MAX_SCALE_CM = 25;

/** Longest image side after resampling to the model's scale (256 m). */
export const MAX_SIDE_PX = 2560;

export interface Pixels {
  /** RGBA, already at `metersPerPixel`. */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface ImagePlan {
  /** Size of the image after resampling to the model's scale. */
  width: number;
  height: number;
  /** Resampled pixels per original pixel. */
  factor: number;
  metersPerPixel: number;
  tooLarge: boolean;
}

/** How an image of this scale is brought to the model's resolution. */
export function planImage(
  width: number,
  height: number,
  scaleCm: number,
  manifest: VehicleModelManifest,
): ImagePlan {
  const gsd = scaleCm / 100;
  const factor = resampleFactor(gsd, manifest.gsdM);
  const w = Math.max(1, Math.round(width * factor));
  const h = Math.max(1, Math.round(height * factor));
  return {
    width: w,
    height: h,
    factor,
    metersPerPixel: gsd / factor,
    tooLarge: Math.max(w, h) > MAX_SIDE_PX,
  };
}

/** The typed scale, or null when it is not a number in the accepted range. */
export function parseScale(text: string): number | null {
  const value = Number(text.trim().replace(",", "."));
  return text.trim() !== "" && value >= MIN_SCALE_CM && value <= MAX_SCALE_CM
    ? value
    : null;
}

export async function countVehicles(
  runtime: typeof ort,
  session: ort.InferenceSession,
  manifest: VehicleModelManifest,
  image: Pixels,
  metersPerPixel: number,
  onWindow: (done: number, total: number) => void,
): Promise<VehicleCandidate[]> {
  const size = manifest.imgsz;
  const crops = planCrops(
    image.width,
    image.height,
    size,
    windowStride(size, metersPerPixel),
  );
  const found: VehicleCandidate[] = [];
  onWindow(0, crops.length);
  for (const [i, crop] of crops.entries()) {
    const pixels = new Uint8ClampedArray(crop.w * crop.h * 4);
    for (let y = 0; y < crop.h; y++) {
      const from = ((crop.cropY + y) * image.width + crop.cropX) * 4;
      pixels.set(image.data.subarray(from, from + crop.w * 4), y * crop.w * 4);
    }
    const inWindow = await inferWindow(runtime, session, manifest, {
      pixels,
      width: crop.w,
      height: crop.h,
      confidenceThreshold: manifest.defaultConfidence ?? 0.5,
      metersPerPixel,
    });
    for (const v of inWindow) {
      found.push({ ...v, cx: v.cx + crop.cropX, cy: v.cy + crop.cropY });
    }
    onWindow(i + 1, crops.length);
  }
  return nms(found, nmsOptionsFor(manifest.task));
}

/**
 * Median vehicle length in metres when it says the scale is probably wrong,
 * else null. On the 28 validation sites the median labelled length per site
 * lies between 4.3 and 5.4 m; a wrong scale moves it by the same factor.
 */
export function suspiciousLength(
  vehicles: readonly Pick<VehicleCandidate, "w" | "h">[],
  metersPerPixel: number,
): number | null {
  if (vehicles.length < 5) return null;
  const lengths = vehicles
    .map((v) => Math.max(v.w, v.h) * metersPerPixel)
    .sort((a, b) => a - b);
  const median = lengths[Math.floor(lengths.length / 2)];
  return median < 3.6 || median > 6.3 ? median : null;
}
