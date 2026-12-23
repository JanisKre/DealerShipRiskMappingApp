import release from "@shared/model-release.json";
import { parseVehicleModelManifest } from "@shared/model-manifest";
import manifestJson from "./dealer_vehicles.json";

/**
 * The model the app pins (@shared/model-release), read from its Hugging Face
 * repo at that commit. The manifest is a copy in this folder; a test holds
 * it to the pinned checksum.
 */
const file = release.files.find((f) => f.name.endsWith(".onnx"))!;

export const MODEL_SHA256 = file.sha256;
export const MODEL_URL = `https://huggingface.co/${release.huggingFace.repository}/resolve/${release.huggingFace.revision}/${file.name}`;
export const MODEL_PAGE = `https://huggingface.co/${release.huggingFace.repository}`;
export const SOURCE_PAGE = `https://github.com/${release.repository}`;

const manifest = parseVehicleModelManifest(manifestJson);
if (!manifest) throw new Error("dealer_vehicles.json is not a valid manifest");
export const MANIFEST = manifest;

const CACHE = "dealer-vehicles-model";

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** The browser's cache can be missing or blocked; the demo works without it. */
async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(CACHE);
  } catch {
    return null;
  }
}

export async function readAll(
  response: Response,
  onProgress: (loaded: number, total: number) => void,
): Promise<ArrayBuffer> {
  const total = Number(response.headers.get("content-length")) || 0;
  if (!response.body) return response.arrayBuffer();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(loaded, total);
  }
  return new Blob(chunks).arrayBuffer();
}

/** The model file, from the browser's cache or the Hub; refused unless its checksum matches. */
export async function loadModel(
  onProgress: (loaded: number, total: number) => void,
): Promise<ArrayBuffer> {
  const cache = await openCache();
  const cached = await cache?.match(MODEL_URL).catch(() => undefined);
  if (cached) {
    const bytes = await cached.arrayBuffer();
    if ((await sha256(bytes)) === MODEL_SHA256) return bytes;
    await cache?.delete(MODEL_URL);
  }
  const response = await fetch(MODEL_URL);
  if (!response.ok) {
    throw new Error(`Hugging Face answered ${response.status}`);
  }
  const bytes = await readAll(response, onProgress);
  if ((await sha256(bytes)) !== MODEL_SHA256) {
    throw new Error("the downloaded file is not the expected model");
  }
  await cache?.put(MODEL_URL, new Response(bytes)).catch(() => undefined);
  return bytes;
}
