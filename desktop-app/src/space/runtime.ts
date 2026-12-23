import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { readAll } from "./model";

let runtime: Blob | null = null;

/**
 * ONNX Runtime's WebAssembly file, fetched by the page and handed to the
 * worker. The worker must not fetch it: a private Space recognises requests
 * by the page's address in the referrer, which a worker's requests lack.
 */
export async function loadRuntime(
  onProgress: (loaded: number, total: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  if (runtime) return runtime;
  const response = await fetch(new URL(wasmUrl, import.meta.url), { signal });
  if (!response.ok) {
    throw new Error(`Hugging Face answered ${response.status}`);
  }
  runtime = new Blob([await readAll(response, onProgress)]);
  return runtime;
}
