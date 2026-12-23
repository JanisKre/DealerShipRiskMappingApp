import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type * as ortNode from "onnxruntime-node";
import type { VehicleCandidate } from "../main/services/imagery/detection/yolo";
import { countVehicles, type Pixels } from "./count";
import { loadModel, MANIFEST } from "./model";

/** Inference off the page's thread, so the page stays responsive. */

export interface CountRequest {
  image: Pixels;
  metersPerPixel: number;
}

export type CountMessage =
  | { type: "download"; loaded: number; total: number }
  | { type: "start" }
  | { type: "window"; done: number; total: number }
  | { type: "done"; vehicles: VehicleCandidate[] }
  | { type: "error"; step: "model" | "count"; message: string };

// One thread: more need a cross-origin isolated page, which a page embedded
// by huggingface.co is not.
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, import.meta.url).href };

const post = (message: CountMessage): void => self.postMessage(message);

let session: Promise<ort.InferenceSession> | null = null;

function openSession(): Promise<ort.InferenceSession> {
  session ??= loadModel((loaded, total) =>
    post({ type: "download", loaded, total }),
  ).then((bytes) => {
    post({ type: "start" });
    return ort.InferenceSession.create(bytes, {
      executionProviders: ["wasm"],
    });
  });
  return session;
}

self.onmessage = async (event: MessageEvent<CountRequest>): Promise<void> => {
  const { image, metersPerPixel } = event.data;
  let step: "model" | "count" = "model";
  try {
    const model = await openSession();
    step = "count";
    const vehicles = await countVehicles(
      // Same API in both packages; only the backends differ.
      ort as unknown as typeof ortNode,
      model as unknown as ortNode.InferenceSession,
      MANIFEST,
      image,
      metersPerPixel,
      (done, total) => post({ type: "window", done, total }),
    );
    post({ type: "done", vehicles });
  } catch (e) {
    if (step === "model") session = null; // the next try downloads again
    post({
      type: "error",
      step,
      message: e instanceof Error ? e.message : String(e),
    });
  }
};
