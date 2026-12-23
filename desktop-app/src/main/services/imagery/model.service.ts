import { createHash } from "crypto";
import { createReadStream, createWriteStream, existsSync } from "fs";
import {
  copyFile,
  mkdir,
  open,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "fs/promises";
import { extname, join } from "path";
import { pipeline } from "stream/promises";
import { Readable } from "stream";
import { parseVehicleModelManifest } from "@shared/model-manifest";
import {
  MODEL_RELEASE,
  modelReleaseFile,
  modelReleaseUrl,
  modelReleaseUrls,
  type ModelRelease,
} from "@shared/model-release";
import {
  alternativeModel,
  type AlternativeModel,
  type InstallableModelId,
} from "@shared/model-catalog";
import {
  bundledModelDirs,
  modelsDir,
  resetDetector,
  TRAINED_MODEL_FILENAME,
} from "./detection.service";
import { fetchWithResilience } from "../core/http.service";

/**
 * GitHub address of the recommended model (see @shared/model-release). The
 * installation wizard tries the Hugging Face copy first and this one second.
 * Release builds bundle the same files, so the wizard only downloads in
 * builds without a model. The files land in `userData/models/`, which
 * survives app updates.
 */
export const MODEL_DOWNLOAD_URL = modelReleaseUrl(
  MODEL_RELEASE,
  modelReleaseFile(MODEL_RELEASE, "onnx").name,
);

/** Filename the wizard installs the model under. */
export const MODEL_INSTALL_FILENAME = modelReleaseFile(
  MODEL_RELEASE,
  "onnx",
).name;

/** Thrown when no download is configured (→ IPC reports `unavailable`). */
export class ModelDownloadUnavailableError extends Error {
  constructor() {
    super("No download source configured for the model.");
    this.name = "ModelDownloadUnavailableError";
  }
}

/**
 * Downloads the model and its manifest into `userData/models/`. Both files
 * are written to temp files and checked against the SHA-256 pinned in the
 * app; the manifest must also parse and name the same ONNX hash. Only then
 * are they renamed into place, manifest first, so an abort never leaves a
 * model that's recognized as "present" without its manifest.
 */
export async function downloadModel(
  onProgress: (receivedBytes: number, totalBytes: number | null) => void,
  signal: AbortSignal,
  release: ModelRelease = MODEL_RELEASE,
  targetDir: string = modelsDir(),
): Promise<void> {
  const onnx = modelReleaseFile(release, "onnx");
  const manifest = modelReleaseFile(release, "json");

  await mkdir(targetDir, { recursive: true });
  const onnxPath = join(targetDir, onnx.name);
  const manifestPath = join(targetDir, manifest.name);
  const onnxTmp = `${onnxPath}.download`;
  const manifestTmp = `${manifestPath}.download`;

  try {
    await downloadVerified(
      modelReleaseUrls(release, manifest.name),
      manifest,
      manifestTmp,
      signal,
      30_000,
    );
    const parsed = parseVehicleModelManifest(
      JSON.parse(await readFile(manifestTmp, "utf8")),
    );
    if (!parsed || parsed.sha256 !== onnx.sha256) {
      throw new Error("Model manifest does not describe the pinned model");
    }

    await downloadVerified(
      modelReleaseUrls(release, onnx.name),
      onnx,
      onnxTmp,
      signal,
      120_000,
      onProgress,
    );

    await rename(manifestTmp, manifestPath);
    await rename(onnxTmp, onnxPath);
    resetDetector();
  } catch (err) {
    for (const tmp of [onnxTmp, manifestTmp]) {
      await unlink(tmp).catch(() => {
        // Temp file doesn't exist or couldn't be removed — doesn't matter.
      });
    }
    throw err;
  }
}

/**
 * Downloads one pinned file, source by source, until one of them serves
 * the bytes with the pinned hash. A source that is down, slow or serves
 * something else only costs time; an abort stops at once.
 */
async function downloadVerified(
  urls: readonly string[],
  file: ModelRelease["files"][number],
  path: string,
  signal: AbortSignal,
  timeoutMs: number,
  onProgress?: (receivedBytes: number, totalBytes: number | null) => void,
): Promise<void> {
  let failure: unknown;
  for (const url of urls) {
    try {
      await downloadTo(url, path, signal, timeoutMs, onProgress);
      await verifySha256(path, file.sha256, file.name);
      return;
    } catch (err) {
      if (signal.aborted) throw err;
      failure = err;
      console.warn(
        `Model download from ${new URL(url).host} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  throw failure;
}

/**
 * Makes the recommended model the active one. A build that came with it
 * only needs the copy in `userData/models/` out of the way (an imported or
 * earlier model); every other build downloads it.
 */
export async function installRecommendedModel(
  onProgress: (receivedBytes: number, totalBytes: number | null) => void,
  signal: AbortSignal,
  release: ModelRelease = MODEL_RELEASE,
  targetDir: string = modelsDir(),
  bundledDirs: readonly string[] = bundledModelDirs(),
): Promise<void> {
  const onnx = modelReleaseFile(release, "onnx");
  const manifest = modelReleaseFile(release, "json");
  for (const dir of bundledDirs) {
    const bundled = await Promise.all(
      [onnx, manifest].map((f) => hasSha256(join(dir, f.name), f.sha256)),
    );
    if (!bundled.every(Boolean)) continue;
    // The ONNX file first: a manifest without its model is ignored, a
    // model without its manifest too, so neither order leaves a half model.
    for (const name of [onnx.name, manifest.name]) {
      await unlink(join(targetDir, name)).catch(() => {
        // Nothing to remove.
      });
    }
    resetDetector();
    return;
  }
  await downloadModel(onProgress, signal, release, targetDir);
}

/**
 * Downloads an alternative model and makes it the active one, under the
 * name the detector looks for. Its manifest comes from the app
 * (@shared/model-catalog), the ONNX file must match the pinned hash.
 */
export async function installAlternativeModel(
  model: AlternativeModel,
  onProgress: (receivedBytes: number, totalBytes: number | null) => void,
  signal: AbortSignal,
  targetDir: string = modelsDir(),
): Promise<void> {
  await mkdir(targetDir, { recursive: true });
  const onnxPath = join(targetDir, TRAINED_MODEL_FILENAME);
  const manifestPath = onnxPath.replace(/\.onnx$/i, ".json");
  const onnxTmp = `${onnxPath}.download`;
  const manifestTmp = `${manifestPath}.download`;
  try {
    await downloadVerified(
      [model.url],
      { name: TRAINED_MODEL_FILENAME, sha256: model.sha256 },
      onnxTmp,
      signal,
      120_000,
      onProgress,
    );
    await writeFile(manifestTmp, JSON.stringify(model.manifest, null, 2));
    await rename(manifestTmp, manifestPath);
    await rename(onnxTmp, onnxPath);
    resetDetector();
  } catch (err) {
    for (const tmp of [onnxTmp, manifestTmp]) {
      await unlink(tmp).catch(() => {
        // Never written or already renamed.
      });
    }
    throw err;
  }
}

/** Installs the model picked in the wizard's list. */
export async function installModel(
  id: InstallableModelId,
  onProgress: (receivedBytes: number, totalBytes: number | null) => void,
  signal: AbortSignal,
): Promise<void> {
  if (id === "recommended") return installRecommendedModel(onProgress, signal);
  return installAlternativeModel(alternativeModel(id), onProgress, signal);
}

/** Why an own model was not taken over. */
export type ModelImportFailure =
  | "noManifest"
  | "invalidManifest"
  | "noChecksum"
  | "checksumMismatch"
  | "tooLarge";

const MAX_IMPORT_ONNX_BYTES = 1024 ** 3;
const MAX_IMPORT_MANIFEST_BYTES = 1024 ** 2;

/**
 * Text of the manifest next to an own model, or null when it is too large.
 * Size and content come from the same open file, so the path cannot point to
 * another file in between.
 */
async function readImportManifest(path: string): Promise<string | null> {
  const file = await open(path, "r");
  try {
    if ((await file.stat()).size > MAX_IMPORT_MANIFEST_BYTES) return null;
    return await file.readFile("utf8");
  } finally {
    await file.close();
  }
}

/**
 * Takes over an own model: an ONNX file with its manifest (`<name>.json`)
 * next to it, as `training/export.py` writes them. The manifest must be
 * valid and name the checksum of exactly this ONNX file; without that the
 * app could not tell later whether the file was changed. Both are copied
 * into `userData/models/` under the name the detector looks for, manifest
 * first. The model is the user's own: every count made with it says so
 * (`CUSTOM_MODEL_LIMITATION`).
 */
export async function importCustomModel(
  onnxPath: string,
  targetDir: string = modelsDir(),
): Promise<
  | { ok: true; name: string; version: string }
  | { ok: false; reason: ModelImportFailure }
> {
  const fail = (
    reason: ModelImportFailure,
  ): { ok: false; reason: ModelImportFailure } => ({ ok: false, reason });
  if (extname(onnxPath).toLowerCase() !== ".onnx") return fail("noManifest");
  const manifestPath = onnxPath.replace(/\.onnx$/i, ".json");
  let manifestText: string | null;
  try {
    manifestText = await readImportManifest(manifestPath);
  } catch (err) {
    return fail(
      (err as NodeJS.ErrnoException).code === "ENOENT"
        ? "noManifest"
        : "invalidManifest",
    );
  }
  if (manifestText === null) return fail("invalidManifest");
  if ((await stat(onnxPath)).size > MAX_IMPORT_ONNX_BYTES) {
    return fail("tooLarge");
  }
  let json: unknown;
  try {
    json = JSON.parse(manifestText);
  } catch {
    return fail("invalidManifest");
  }
  const manifest = parseVehicleModelManifest(json);
  if (!manifest) return fail("invalidManifest");
  if (!manifest.sha256) return fail("noChecksum");

  await mkdir(targetDir, { recursive: true });
  const onnxTarget = join(targetDir, TRAINED_MODEL_FILENAME);
  const manifestTarget = onnxTarget.replace(/\.onnx$/i, ".json");
  const onnxTmp = `${onnxTarget}.import`;
  const manifestTmp = `${manifestTarget}.import`;
  try {
    // The copy is what gets checked and installed, not the file the user
    // picked: it cannot change between the check and the rename.
    await copyFile(onnxPath, onnxTmp);
    if (!(await hasSha256(onnxTmp, manifest.sha256))) {
      return fail("checksumMismatch");
    }
    // Likewise the manifest text that was validated above, not a second read.
    await writeFile(manifestTmp, manifestText);
    await rename(manifestTmp, manifestTarget);
    await rename(onnxTmp, onnxTarget);
    resetDetector();
    return { ok: true, name: manifest.name, version: manifest.version };
  } finally {
    for (const tmp of [onnxTmp, manifestTmp]) {
      await unlink(tmp).catch(() => {
        // Already renamed into place or never written.
      });
    }
  }
}

async function downloadTo(
  url: string,
  path: string,
  signal: AbortSignal,
  timeoutMs: number,
  onProgress?: (receivedBytes: number, totalBytes: number | null) => void,
): Promise<void> {
  const res = await fetchWithResilience(
    url,
    { signal },
    { retries: 0, timeoutMs },
  );
  if (!res.ok || !res.body) {
    throw new Error(`Download failed: HTTP ${res.status}`);
  }
  const totalBytes = Number(res.headers.get("content-length")) || null;
  let receivedBytes = 0;
  const nodeStream = Readable.fromWeb(
    res.body as unknown as import("stream/web").ReadableStream,
  );
  if (onProgress) {
    nodeStream.on("data", (chunk: Buffer) => {
      receivedBytes += chunk.length;
      onProgress(receivedBytes, totalBytes);
    });
  }
  await pipeline(nodeStream, createWriteStream(path), { signal });
}

/** Whether the file exists and has this SHA-256. */
async function hasSha256(path: string, expected: string): Promise<boolean> {
  if (!existsSync(path)) return false;
  const hash = createHash("sha256");
  try {
    await pipeline(createReadStream(path), hash);
  } catch {
    return false;
  }
  return hash.digest("hex") === expected;
}

async function verifySha256(
  path: string,
  expected: string,
  name: string,
): Promise<void> {
  if (!(await hasSha256(path, expected))) {
    throw new Error(`Downloaded ${name} does not match its pinned checksum`);
  }
}
