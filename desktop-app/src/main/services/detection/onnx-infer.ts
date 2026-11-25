import type * as ort from "onnxruntime-node";
import type { VehicleModelManifest } from "@shared/model-manifest";
import {
  decodeYoloOutput,
  letterbox,
  nms,
  nmsOptionsFor,
  nmsSweep,
  thresholdMask,
  unletterbox,
  type Letterbox,
  type SweepCandidate,
  type VehicleCandidate,
} from "./yolo";

/** One inference window, as the detector sends it to the worker. */
export interface InferWindow {
  /** RGBA crop, at most `manifest.imgsz` on each side. */
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
  /** User's base confidence threshold; per-class offsets come from the manifest. */
  confidenceThreshold: number;
  /** Ground resolution of the crop (m/px), for the real-world size filter. */
  metersPerPixel: number;
  /**
   * Base thresholds to evaluate in one run (`inferWindowSweep`); the result
   * then carries `kept` per candidate and `confidenceThreshold` is unused.
   */
  sweepThresholds?: number[];
}

/** Letterbox, inference and decoding of one window, before NMS. */
async function decodeWindow(
  runtime: typeof ort,
  session: ort.InferenceSession,
  manifest: VehicleModelManifest,
  request: InferWindow,
  baseThreshold: number,
): Promise<{ candidates: VehicleCandidate[]; lb: Letterbox }> {
  const lb = letterbox(
    request.pixels,
    request.width,
    request.height,
    manifest.imgsz,
  );
  const input = new runtime.Tensor("float32", lb.tensor, [
    1,
    3,
    manifest.imgsz,
    manifest.imgsz,
  ]);
  const results = await session.run({ [session.inputNames[0]]: input });
  const output = results[session.outputNames[0]];
  const candidates = decodeYoloOutput(
    output.data as Float32Array,
    output.dims,
    {
      manifest,
      baseThreshold,
      metersPerModelPixel: request.metersPerPixel / lb.scale,
    },
  );
  return { candidates, lb };
}

/**
 * Runs the model on one window: letterbox, inference, decoding, NMS, and back
 * to crop pixels. Shared by the utilityProcess worker and the boundary
 * benchmark, which runs it in-process under plain Node.
 */
export async function inferWindow(
  runtime: typeof ort,
  session: ort.InferenceSession,
  manifest: VehicleModelManifest,
  request: InferWindow,
): Promise<VehicleCandidate[]> {
  const { candidates, lb } = await decodeWindow(
    runtime,
    session,
    manifest,
    request,
    request.confidenceThreshold,
  );
  return nms(candidates, nmsOptionsFor(manifest.task)).map((c) =>
    unletterbox(c, lb),
  );
}

/**
 * One window for every base threshold in `thresholds` at once: decoded at
 * the lowest, each candidate marked with the thresholds it survives at
 * (`nmsSweep`). At each threshold the result is what `inferWindow` returns
 * for it, from a single model run.
 */
export async function inferWindowSweep(
  runtime: typeof ort,
  session: ort.InferenceSession,
  manifest: VehicleModelManifest,
  request: InferWindow,
  thresholds: readonly number[],
): Promise<SweepCandidate[]> {
  const { candidates, lb } = await decodeWindow(
    runtime,
    session,
    manifest,
    request,
    Math.min(...thresholds),
  );
  // Offsets by class id, read like the decoder reads them.
  const offsets = new Map(
    Object.keys(manifest.vehicleClasses).map((id) => [
      Number(id),
      manifest.classOffsets[id] ?? 0,
    ]),
  );
  const marked = candidates.map((c) => ({
    ...c,
    kept: thresholdMask(c.score, offsets.get(c.classId) ?? 0, thresholds),
  }));
  return nmsSweep(marked, nmsOptionsFor(manifest.task)).map((c) => ({
    ...unletterbox(c, lb),
    kept: c.kept,
  }));
}
