import { basename, join } from "path";
import { app, utilityProcess, type UtilityProcess } from "electron";
import { createHash } from "crypto";
import { closeSync, existsSync, fstatSync, openSync, readFileSync } from "fs";
import { cpus } from "os";
import sharp from "sharp";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { point as turfPoint } from "@turf/helpers";
import type {
  BoundaryResult,
  DetectionBox,
  DetectionResult,
  VehicleClass,
} from "@shared/types";
import { DomainError, type DomainErrorCode } from "@shared/domain-errors";
import {
  alternateEndpointLimitations,
  flightIndexLimitations,
  describeImagerySelection,
  IMAGERY_FULL_COVERAGE,
  unstatedResolutionLimitations,
  type ImageryCandidate,
  type ImagerySelection,
} from "@shared/imagery-sources";
import {
  CUSTOM_MODEL_LIMITATION,
  LEGACY_VISDRONE_MANIFEST,
  parseVehicleModelManifest,
  type VehicleModelManifest,
} from "@shared/model-manifest";
import {
  ALTERNATIVE_MODEL_LIMITATION,
  ALTERNATIVE_MODELS,
  installableModelId,
  modelKind,
  type InstallableModelId,
  type ModelKind,
} from "@shared/model-catalog";
import { MODEL_RELEASE, modelReleaseFile } from "@shared/model-release";
import type { AerialCapture } from "./tiles.service";
import { DETECTION_CONFIDENCE } from "@shared/constants";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import {
  AREA_ESTIMATE_DETECTOR,
  COUNTED_ON_PREFIX,
  isAreaEstimatedDetection,
  isImageMissing,
  NO_IMAGE_METHOD,
} from "@shared/risk-math";
import type { RiskParameters } from "@shared/types";
import {
  boxCorners,
  blockSmoothingM,
  coarseImageryLimitations,
  hullSize,
  keptAt,
  mosaicMetersPerPixel,
  nms,
  nmsOptionsFor,
  nmsSweep,
  planCrops,
  resampleFactor,
  windowStride,
  type SweepCandidate,
  type VehicleCandidate,
} from "./detection/yolo";
import { sweepThresholds } from "@shared/vehicle-timeline";
import { throwIfJobAborted, withAbortSignal } from "../analysis/job-signal";

/**
 * Swappable detector interface. The ONNX model itself is described by a
 * sidecar manifest (see @shared/model-manifest), so retrained models swap in
 * without changing calling code.
 */
export interface VehicleDetector {
  readonly modelName: string;
  /** Loads the model ahead of the first detection (optional). */
  warmUp?(): Promise<void>;
  /** Ends the detector's processes (optional). */
  dispose?(): void;
  detect(
    image: AerialImage,
    boundary?: BoundaryResult,
    parameters?: RiskParameters,
  ): Promise<DetectionResult>;
  /** The whole image at every sweep threshold, from one model run (optional). */
  detectSweep?(
    image: AerialImage,
    parameters?: RiskParameters,
  ): Promise<DetectionSweep>;
}

/**
 * One image counted at a list of base confidence thresholds. Each entry of
 * `detections` is what `detect` returns for the image at that threshold
 * (no boundary), so the boundary filter and the roof mask apply to it as to
 * any detection.
 */
export interface DetectionSweep {
  /** Base thresholds, ascending. */
  thresholds: number[];
  /** The threshold the analysis itself uses; one of `thresholds`. */
  standard: number;
  /** The detection at each threshold, in the order of `thresholds`. */
  detections: DetectionResult[];
}

export interface AerialImage {
  rgba: Uint8Array | null; // raw pixel buffer (RGBA); null when no image is available
  width: number;
  height: number;
  /** Geo bounds of the image: [west, south, east, north] */
  bbox: [number, number, number, number];
}

// --- Raw worker types --------------------------------------------------------

interface WorkerResult {
  type: "result";
  id: string;
  /** Candidates in crop pixels; with `kept` when a sweep was asked for. */
  detections?: (VehicleCandidate & Partial<Pick<SweepCandidate, "kept">>)[];
  inferenceMs?: number;
  error?: string;
}

// --- Model path --------------------------------------------------------------

/** Filename of the downloadable ONNX model — used by the installation wizard. */
export const MODEL_FILENAME = "yolov26s_aerial_vehicles.onnx";

/**
 * Filename `training/export.py --install` gives a locally fine-tuned model.
 * Preferred over the downloadable model when present; it must ship with a
 * `<name>.json` manifest.
 */
export const TRAINED_MODEL_FILENAME = "dealer_vehicles.onnx";

/** Directory the installation wizard downloads the model into (survives updates). */
export function modelsDir(): string {
  return join(app.getPath("userData"), "models");
}

function manifestPathFor(modelPath: string): string {
  return modelPath.replace(/\.onnx$/i, ".json");
}

/**
 * Reads the sidecar manifest for a model. The legacy VisDrone model may lack
 * one and gets the built-in description; any other model without a valid
 * manifest is unusable because its output layout is unknown.
 */
export function loadModelManifest(
  modelPath: string,
): VehicleModelManifest | null {
  const manifestPath = manifestPathFor(modelPath);
  if (existsSync(manifestPath)) {
    try {
      return parseVehicleModelManifest(
        JSON.parse(readFileSync(manifestPath, "utf8")),
      );
    } catch {
      return null;
    }
  }
  return basename(modelPath) === MODEL_FILENAME
    ? LEGACY_VISDRONE_MANIFEST
    : null;
}

interface ResolvedModel {
  path: string;
  manifest: VehicleModelManifest;
}

/** Files already checked against their manifest, by path, size and mtime. */
const verifiedModels = new Map<string, boolean>();

/**
 * Whether the manifest names the ONNX file of the pinned release model.
 * Only meaningful together with `modelMatchesManifest`, which checks that
 * the file on disk is the one the manifest names.
 */
export function isReleaseModel(
  manifest: Pick<VehicleModelManifest, "sha256">,
): boolean {
  return manifest.sha256 === modelReleaseFile(MODEL_RELEASE, "onnx").sha256;
}

/** What a count says about the model it was made with; nothing for the release model. */
export function modelLimitations(
  manifest: Pick<VehicleModelManifest, "sha256">,
): string[] {
  if (isReleaseModel(manifest)) return [];
  return [
    modelKind(manifest.sha256) === "alternative"
      ? ALTERNATIVE_MODEL_LIMITATION
      : CUSTOM_MODEL_LIMITATION,
  ];
}

/**
 * Whether the ONNX file is the one its manifest describes. Checked before a
 * model is loaded, not only when it is downloaded: a file swapped or cut
 * short in userData/models would otherwise reach onnxruntime's parser.
 * Hashed once per file version (about 100 MB, a fraction of a second).
 * A manifest without a checksum is refused: the file it describes cannot
 * be checked. The release model and every model `training/export.py`
 * writes carry one; the old VisDrone model without a manifest does not.
 */
export function modelMatchesManifest(
  modelPath: string,
  manifest: VehicleModelManifest,
): boolean {
  if (!manifest.sha256) {
    console.error(
      `Model ${basename(modelPath)} has no checksum in its manifest; not loaded.`,
    );
    return false;
  }
  // One open file for the cache key and the hash: with two calls by path a
  // file swapped in between would be cached under the key of the old one.
  let fd: number;
  try {
    fd = openSync(modelPath, "r");
  } catch {
    return false;
  }
  try {
    const stat = fstatSync(fd);
    const key = `${modelPath}:${stat.size}:${stat.mtimeMs}`;
    const known = verifiedModels.get(key);
    if (known !== undefined) return known;
    let ok: boolean;
    try {
      ok =
        createHash("sha256").update(readFileSync(fd)).digest("hex") ===
        manifest.sha256;
    } catch {
      ok = false;
    }
    if (!ok) {
      console.error(
        `Model ${modelPath} does not match the checksum in its manifest; not loaded.`,
      );
    }
    verifiedModels.set(key, ok);
    return ok;
  } catch {
    return false;
  } finally {
    closeSync(fd);
  }
}

/**
 * Where a model that came with the app lies: packaged extraResources
 * (resources/models) and the repo-local copy of a development build.
 */
export function bundledModelDirs(): string[] {
  return [
    join(process.resourcesPath ?? "", "models"),
    join(app.getAppPath(), "resources", "models"),
    join(app.getAppPath(), "..", "resources", "models"),
  ];
}

function resolveModel(verify = false): ResolvedModel | null {
  // userData/models first: that's where the installation wizard, an
  // imported model and `training/export.py --install` end up. Then the
  // models that came with the app.
  const dirs = [modelsDir(), ...bundledModelDirs()];
  for (const filename of [TRAINED_MODEL_FILENAME, MODEL_FILENAME]) {
    for (const dir of dirs) {
      const path = join(dir, filename);
      if (!existsSync(path)) continue;
      const manifest = loadModelManifest(path);
      if (!manifest) continue;
      // Without a checksum the file cannot be checked: never offered, also
      // not as "available" (verify = false), so the wizard offers the
      // release model instead of the app silently counting with this one.
      if (!manifest.sha256) {
        if (verify) {
          console.error(
            `Model ${path} has no checksum in its manifest; not loaded.`,
          );
        }
        continue;
      }
      // A file that fails its checksum is skipped; the next candidate
      // (the bundled model) is used instead.
      if (verify && !modelMatchesManifest(path, manifest)) continue;
      return { path, manifest };
    }
  }
  return null;
}

/**
 * Environment of the inference processes. ONNX Runtime ships with usage
 * telemetry to Microsoft that is on by default and starts when the native
 * library loads; the app promises none, so it is switched off before that.
 */
export function inferenceWorkerEnv(): NodeJS.ProcessEnv {
  return { ...process.env, ORT_DISABLE_TELEMETRY: "1" };
}

function resolveWorkerPath(): string {
  return join(__dirname, "onnx-inference.worker.cjs");
}

// --- Helpers -----------------------------------------------------------------

/** The image a capture shows: the one selected, or the one asked for. */
function capturedImage(
  image: Pick<AerialCapture, "imagery" | "candidate">,
): ImageryCandidate | undefined {
  return image.imagery?.chosen ?? image.candidate;
}

/** Smallest Gaussian sigma sharp accepts. */
const SHARP_MIN_SIGMA = 0.3;

/**
 * Brings the mosaic to the model's training resolution (see resampleFactor)
 * and smooths it with a Gaussian of `sigmaPx` output pixels (0: not at all,
 * see blockSmoothingM).
 */
async function resampleRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  factor: number,
  sigmaPx: number,
): Promise<{ rgba: Uint8Array; width: number; height: number }> {
  if (sigmaPx > 0) {
    const resized = await resampleRgba(rgba, width, height, factor, 0);
    const smooth = await sharp(resized.rgba, {
      raw: { width: resized.width, height: resized.height, channels: 4 },
    })
      .blur(Math.max(SHARP_MIN_SIGMA, sigmaPx))
      .raw()
      .toBuffer();
    return { ...resized, rgba: new Uint8Array(smooth) };
  }
  if (factor === 1) return { rgba, width, height };
  const newW = Math.max(1, Math.round(width * factor));
  const newH = Math.max(1, Math.round(height * factor));
  const buf = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .resize(newW, newH, {
      fit: "fill",
      kernel: factor > 1 ? "cubic" : "lanczos3",
    })
    .raw()
    .toBuffer();
  return { rgba: new Uint8Array(buf), width: newW, height: newH };
}

function emptyCounts(): Record<VehicleClass, number> {
  return { car: 0, van: 0, truck: 0, bus: 0 };
}

// --- ONNX detector -------------------------------------------------------

/**
 * YOLO ONNX detector (axis-aligned or oriented boxes, per manifest). Spawns a
 * persistent utilityProcess, resamples the RGBA mosaic to the model's
 * training resolution, slices it into overlapping full-size windows, runs
 * inference, deduplicates with hard NMS, clips to the boundary polygon, and
 * converts the centers to lon/lat.
 */
/** One inference utilityProcess with its own ONNX session. */
interface InferenceWorker {
  proc: UtilityProcess | null;
  ready: Promise<void> | null;
  pending: Map<
    string,
    { resolve: (r: WorkerResult) => void; reject: (e: Error) => void }
  >;
  /** Windows run one at a time per worker; this chains them. */
  tail: Promise<unknown>;
}

/**
 * Longest wait for one inference window. A 640 px window takes well under a
 * second on a current CPU and a few seconds on a slow one under load; two
 * minutes leaves a wide margin for a machine that is swapping, and still
 * ends an analysis whose worker hangs (a deadlocked native session, a
 * process stopped by the OS) instead of leaving it waiting for ever.
 */
export const INFERENCE_TIMEOUT_MS = 120_000;

/**
 * Longest wait for a worker to load its model. Loading a ~100 MB ONNX model
 * takes a few seconds; the margin covers a cold disk and a busy machine.
 */
export const WORKER_START_TIMEOUT_MS = 120_000;

const WORKER_ERROR_CODES = {
  exited: "DETECTOR_EXITED",
  timeout: "DETECTOR_TIMEOUT",
  "load-failed": "DETECTOR_LOAD_FAILED",
  disposed: "DETECTOR_STOPPED",
} as const satisfies Record<string, DomainErrorCode>;

/**
 * Why a count could not be made: the inference process ended, did not
 * answer in time, or could not load the model. The message names the model,
 * so the site's analysis error says which detector failed; the analysis
 * fails visibly instead of reporting a count of zero.
 */
export class DetectionWorkerError extends DomainError {
  constructor(
    readonly reason: keyof typeof WORKER_ERROR_CODES,
    readonly model: string,
    detail: string,
  ) {
    super(
      WORKER_ERROR_CODES[reason],
      `Vehicle count failed (model ${model}): ${detail}`,
      { model },
    );
    this.name = "DetectionWorkerError";
  }
}

/**
 * How many inference processes to run. Windows of one image are independent,
 * so two sessions roughly halve detection time on a multi-core machine; each
 * gets half the cores so they do not compete for the same threads. Single-
 * and dual-core machines keep one process.
 */
export function inferencePoolSize(cpuCount: number = cpus().length): number {
  return cpuCount >= 4 ? 2 : 1;
}

/**
 * Base confidence threshold for one detection run. While the user's parameter
 * is still the global default, the model's own calibrated value applies (the
 * default was never chosen by the user, the same rule as RETIRED_DEFAULTS in
 * parameters.ts); a value the user set always wins.
 */
export function effectiveDetectionConfidence(
  userConfidence: number,
  manifest: Pick<VehicleModelManifest, "defaultConfidence">,
): { threshold: number; fromModel: boolean } {
  if (
    userConfidence === DETECTION_CONFIDENCE &&
    manifest.defaultConfidence !== undefined
  ) {
    return { threshold: manifest.defaultConfidence, fromModel: true };
  }
  return { threshold: userConfidence, fromModel: false };
}

/**
 * YOLO ONNX detector (axis-aligned or oriented boxes, per manifest). Runs a
 * small pool of persistent utilityProcesses, resamples the RGBA mosaic to the
 * model's training resolution, slices it into overlapping full-size windows,
 * spreads the windows over the pool, deduplicates with hard NMS, clips to the
 * boundary polygon, and converts the centers to lon/lat.
 */
export class OnnxYoloDetector implements VehicleDetector {
  readonly modelName: string;
  private readonly modelPath: string;
  private readonly manifest: VehicleModelManifest;
  private readonly workers: InferenceWorker[];
  private readonly threadsPerWorker: number;
  /** The pinned release model; any other model's counts say so. */
  private seq = 0;

  /**
   * The model's name and checksum: what its counts are labelled with. Taken
   * from the manifest this detector was created with, not from the files on
   * disk now (a model installed while running counts only after a reset).
   */
  get modelId(): string {
    const { name, sha256 } = this.manifest;
    return sha256 ? `${name}@${sha256.slice(0, 12)}` : name;
  }

  constructor(modelPath: string, manifest: VehicleModelManifest) {
    this.modelPath = modelPath;
    this.manifest = manifest;
    this.modelName = manifest.name;
    const size = inferencePoolSize();
    this.threadsPerWorker = Math.max(1, Math.floor(cpus().length / size));
    this.workers = Array.from({ length: size }, () => ({
      proc: null,
      ready: null,
      pending: new Map(),
      tail: Promise.resolve(),
    }));
  }

  /**
   * Ends the inference processes. Running windows fail ("Worker exited");
   * a detector replaced after a model install must not keep the old model's
   * processes and memory for the rest of the session.
   */
  dispose(): void {
    for (const worker of this.workers) {
      this.stopWorker(
        worker,
        this.workerError("disposed", "the detector was replaced"),
      );
    }
  }

  /** The model as it appears in error messages: name and version. */
  private get modelLabel(): string {
    return `${this.manifest.name} ${this.manifest.version}`;
  }

  private workerError(
    reason: DetectionWorkerError["reason"],
    detail: string,
  ): DetectionWorkerError {
    return new DetectionWorkerError(reason, this.modelLabel, detail);
  }

  /**
   * Detaches the worker's process, fails its running windows with `error`
   * and kills the process. The next window starts a fresh one. The old
   * process's late "exit" sees it was replaced and leaves the worker alone.
   */
  private stopWorker(worker: InferenceWorker, error: Error): void {
    const proc = worker.proc;
    worker.proc = null;
    worker.ready = null;
    const pending = [...worker.pending.values()];
    worker.pending.clear();
    for (const entry of pending) entry.reject(error);
    proc?.kill();
  }

  /** Starts every worker and loads the model, so the first analysis does not wait for it. */
  warmUp(): Promise<void> {
    return Promise.all(this.workers.map((w) => this.start(w))).then(
      () => undefined,
    );
  }

  private start(worker: InferenceWorker): Promise<void> {
    if (worker.ready) return worker.ready;
    worker.ready = new Promise<void>((resolve, reject) => {
      const proc = utilityProcess.fork(resolveWorkerPath(), [], {
        env: inferenceWorkerEnv(),
      });
      worker.proc = proc;
      let settled = false;
      // Settles the start once: ready, a load error, the process ending
      // before it was ready, or the start timeout. A failed start kills the
      // process, so a half-started worker never lingers.
      const fail = (error: DetectionWorkerError): void => {
        clearTimeout(startTimer);
        if (settled) return;
        settled = true;
        reject(error);
        if (worker.proc === proc) this.stopWorker(worker, error);
        else proc.kill();
      };
      const startTimer = setTimeout(
        () =>
          fail(
            this.workerError(
              "timeout",
              `the model did not load within ${WORKER_START_TIMEOUT_MS / 1000} s`,
            ),
          ),
        WORKER_START_TIMEOUT_MS,
      );

      proc.on(
        "message",
        (msg: WorkerResult | { type: string; error?: string }) => {
          if (msg.type === "ready") {
            if (settled) return;
            settled = true;
            clearTimeout(startTimer);
            resolve();
            return;
          }
          if (msg.type === "error" && !settled) {
            fail(
              this.workerError(
                "load-failed",
                msg.error ?? "the inference process could not start",
              ),
            );
            return;
          }
          if (msg.type === "result") {
            const res = msg as WorkerResult;
            const entry = worker.pending.get(res.id);
            if (entry) {
              worker.pending.delete(res.id);
              entry.resolve(res);
            }
          }
        },
      );

      proc.on("exit", (code?: number) => {
        // Before "ready" (e.g. onnxruntime-node not rebuilt for this
        // Electron) the start itself fails; afterwards the running windows.
        const error = this.workerError(
          settled ? "exited" : "load-failed",
          `the inference process ended${code === undefined ? "" : ` (exit code ${code})`}`,
        );
        fail(error);
        if (worker.proc === proc) this.stopWorker(worker, error);
      });

      proc.postMessage({
        type: "init",
        modelPath: this.modelPath,
        manifest: this.manifest,
        intraOpNumThreads: this.threadsPerWorker,
      });
    });
    // A failed start must be retried on the next call, not cached (unless
    // a newer start has already taken its place).
    const ready = worker.ready;
    ready.catch(() => {
      if (worker.ready === ready) worker.ready = null;
    });
    return ready;
  }

  private runWindow(
    worker: InferenceWorker,
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    confidenceThreshold: number,
    metersPerPixel: number,
    sweepThresholds?: number[],
  ): Promise<WorkerResult> {
    const run = async (): Promise<WorkerResult> => {
      await this.start(worker);
      const proc = worker.proc;
      if (!proc) {
        throw this.workerError("exited", "the inference process ended");
      }
      const id = `${this.seq++}`;
      return new Promise<WorkerResult>((resolve, reject) => {
        // A window that never answers stops this worker: its process is
        // killed and the next window starts a fresh one.
        const timer = setTimeout(() => {
          if (!worker.pending.has(id) || worker.proc !== proc) return;
          this.stopWorker(
            worker,
            this.workerError(
              "timeout",
              `no answer from the inference process within ${INFERENCE_TIMEOUT_MS / 1000} s; it was restarted`,
            ),
          );
        }, INFERENCE_TIMEOUT_MS);
        worker.pending.set(id, {
          resolve: (result) => {
            clearTimeout(timer);
            resolve(result);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        });
        proc.postMessage({
          type: "infer",
          id,
          pixels,
          width,
          height,
          confidenceThreshold,
          metersPerPixel,
          ...(sweepThresholds ? { sweepThresholds } : {}),
        });
      });
    };
    const result = worker.tail.then(run, run);
    worker.tail = result.catch(() => undefined);
    return result;
  }

  /**
   * The result for an image without pixels, also for a mosaic of nothing
   * but grey fallback tiles (`hasNoImagery`).
   */
  private noImage(
    tiles: Partial<
      Pick<AerialCapture, "validTileCount" | "tileCount" | "coverage">
    > = {},
  ): DetectionResult {
    return {
      vehicleCount: 0,
      confidence: 0,
      model: this.modelName,
      classCounts: emptyCounts(),
      evidence: {
        source: "aerial imagery",
        retrievedAt: new Date().toISOString(),
        method: NO_IMAGE_METHOD,
        confidence: 0,
        fallbackUsed: true,
        limitations: [
          "No aerial image was available for inference",
          ...(tiles.coverage
            ? tooLittleImageLimitations(tiles.coverage)
            : coverageLimitations(tiles, { failedWindows: 0, windows: 0 })),
        ],
      },
    };
  }

  /**
   * Resamples the image and runs every window through the pool. The
   * candidates come back in mosaic pixels, each window already deduplicated,
   * not yet across windows. With `sweep` the windows are evaluated at all of
   * its thresholds and every candidate carries `kept`.
   */
  private async runWindows(
    image: AerialImage,
    threshold: number,
    sweep?: number[],
  ): Promise<{
    candidates: (VehicleCandidate & Partial<Pick<SweepCandidate, "kept">>)[];
    width: number;
    height: number;
    factor: number;
    sourceResolutionM: number;
    inferenceMs: number;
    windows: { failedWindows: number; windows: number };
  }> {
    // Bring the imagery to the model's training resolution, so vehicles have
    // the pixel size the model learned regardless of zoom 19/20 or DOP source.
    // Boxes stay in normalized mosaic coordinates, so georeferencing below is
    // unaffected by the resample.
    if (!image.rgba) throw new Error("No aerial image to run the model on");
    const sourceMpp = mosaicMetersPerPixel(image as AerialCapture);
    const factor = resampleFactor(sourceMpp, this.manifest.gsdM);
    const source = capturedImage(image as AerialCapture);
    const smoothingM = blockSmoothingM(source);
    const { rgba, width, height } = await resampleRgba(
      image.rgba,
      image.width,
      image.height,
      factor,
      (smoothingM * factor) / sourceMpp,
    );
    const metersPerPixel = (sourceMpp * image.width) / width;
    // Real detail of the scene: tiles can be upsampled from coarser imagery,
    // so the source's published resolution counts, not just the tile zoom.
    const sourceResolutionM = Math.max(sourceMpp, source?.resolutionM ?? 0);

    const window = this.manifest.imgsz;
    const stride = windowStride(window, metersPerPixel);
    let inferenceMs = 0;

    // Windows are independent: spread them over the pool, each worker
    // working through its share one window at a time. A window is copied
    // out of the mosaic only when its turn comes, so a large lot holds one
    // crop per worker instead of all of them at once.
    const crops = planCrops(width, height, window, stride);
    const shares = this.workers.map((_, w) =>
      crops.filter((_c, index) => index % this.workers.length === w),
    );
    const results = (
      await Promise.all(
        this.workers.map(async (worker, w) => {
          const done: Array<{
            res: WorkerResult;
            c: (typeof crops)[number];
          }> = [];
          for (const c of shares[w]) {
            // A cancelled batch analysis stops between windows.
            throwIfJobAborted();
            const res = await this.runWindow(
              worker,
              this.extractCrop(rgba, width, c.cropX, c.cropY, c.w, c.h),
              c.w,
              c.h,
              threshold,
              metersPerPixel,
              sweep,
            );
            done.push({ res, c });
          }
          return done;
        }),
      )
    ).flat();
    const candidates: (VehicleCandidate &
      Partial<Pick<SweepCandidate, "kept">>)[] = [];
    let failedWindows = 0;
    for (const { res, c } of results) {
      if (res.error || !res.detections) {
        failedWindows += 1;
        continue;
      }
      inferenceMs += res.inferenceMs ?? 0;
      for (const d of res.detections) {
        candidates.push({ ...d, cx: d.cx + c.cropX, cy: d.cy + c.cropY });
      }
    }
    return {
      candidates,
      width,
      height,
      factor,
      sourceResolutionM,
      inferenceMs,
      windows: { failedWindows, windows: crops.length },
    };
  }

  async detect(
    image: AerialImage,
    boundary?: BoundaryResult,
    parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  ): Promise<DetectionResult> {
    if (hasNoImagery(image)) return this.noImage(image as AerialCapture);
    const confidence = effectiveDetectionConfidence(
      parameters.detectionConfidence,
      this.manifest,
    );
    const run = await this.runWindows(image, confidence.threshold);
    // Overlapping windows see the same vehicle twice; dedupe in mosaic pixels
    // (not normalized coordinates, which would distort rotated boxes).
    const deduped = nms(run.candidates, nmsOptionsFor(this.manifest.task));
    return this.finalize(
      deduped,
      run.width,
      run.height,
      image as AerialCapture,
      boundary,
      run.inferenceMs,
      run.factor,
      run.sourceResolutionM,
      confidence,
      run.windows,
    );
  }

  /**
   * The image at every sweep threshold, from one model run: the windows are
   * decoded at the lowest threshold and each candidate keeps the thresholds
   * it survives at, through the NMS of its window and the one across
   * windows. Each entry equals `detect` at that threshold without a boundary.
   */
  async detectSweep(
    image: AerialImage,
    parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  ): Promise<DetectionSweep> {
    const confidence = effectiveDetectionConfidence(
      parameters.detectionConfidence,
      this.manifest,
    );
    const thresholds = sweepThresholds(confidence.threshold);
    if (hasNoImagery(image)) {
      return {
        thresholds,
        standard: confidence.threshold,
        detections: thresholds.map(() => this.noImage(image as AerialCapture)),
      };
    }
    const run = await this.runWindows(image, confidence.threshold, thresholds);
    const deduped = nmsSweep(
      run.candidates.map((c) => ({ ...c, kept: c.kept ?? [] })),
      nmsOptionsFor(this.manifest.task),
    );
    // Without a boundary `finalize` keeps every candidate, in order.
    const all = this.finalize(
      deduped,
      run.width,
      run.height,
      image as AerialCapture,
      undefined,
      run.inferenceMs,
      run.factor,
      run.sourceResolutionM,
      confidence,
      run.windows,
    );
    const boxes = all.boxes ?? [];
    return {
      thresholds,
      standard: confidence.threshold,
      detections: thresholds.map((_t, index) =>
        withBoxes(
          all,
          boxes.filter((_box, i) => keptAt(deduped[i], index)),
        ),
      ),
    };
  }

  /** Copies a rectangular RGBA window out of the mosaic into a dense buffer. */
  private extractCrop(
    rgba: Uint8Array,
    width: number,
    cropX: number,
    cropY: number,
    w: number,
    h: number,
  ): Uint8ClampedArray {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
      const srcStart = ((cropY + row) * width + cropX) * 4;
      const dstStart = row * w * 4;
      out.set(rgba.subarray(srcStart, srcStart + w * 4), dstStart);
    }
    return out;
  }

  /**
   * Clip to polygon + geo-reference + count → DetectionResult.
   *
   * The model still uses its source classes internally for confidence
   * thresholds, but the product deliberately exposes one underwriting category:
   * every detected road vehicle is a `car`.
   */
  private finalize(
    candidates: VehicleCandidate[],
    width: number,
    height: number,
    image: AerialCapture,
    boundary: BoundaryResult | undefined,
    inferenceMs: number,
    resample: number,
    sourceResolutionM: number,
    confidence: { threshold: number; fromModel: boolean },
    windows: { failedWindows: number; windows: number } = {
      failedWindows: 0,
      windows: 0,
    },
  ): DetectionResult {
    // Normalized axis-aligned hulls: consumers only need the extent and the
    // geographic center, and stay independent of the model's box type.
    const boxes = candidates.map((c) => {
      const hull = hullSize(c);
      return {
        x: (c.cx - hull.w / 2) / width,
        y: (c.cy - hull.h / 2) / height,
        w: hull.w / width,
        h: hull.h / height,
        confidence: c.score,
        // The oriented footprint, normalized like the hull, for the map.
        corners: boxCorners(c).map(
          ([px, py]) => [px / width, py / height] as const,
        ),
      };
    });
    const hasGeo =
      typeof image.originLon === "number" &&
      typeof image.lonSpan === "number" &&
      image.lonSpan !== 0 &&
      image.latSpan !== 0;

    const counts = emptyCounts();
    const outBoxes: DetectionBox[] = [];
    let confSum = 0;

    for (const b of boxes) {
      let lon: number | undefined;
      let lat: number | undefined;
      let corners: DetectionBox["corners"];
      if (hasGeo) {
        corners = georeferenceCorners(b.corners, image);
        const cx = b.x + b.w / 2;
        const cy = b.y + b.h / 2;
        lon = image.originLon + cx * image.lonSpan;
        lat = image.originLat - cy * image.latSpan;
        // Clip to the boundary polygon (discard vehicles outside it)
        if (boundary) {
          const inside = booleanPointInPolygon(turfPoint([lon, lat]), {
            type: "Feature",
            properties: {},
            geometry: boundary.polygon,
          });
          if (!inside) continue;
        }
      }
      counts.car += 1;
      confSum += b.confidence;
      outBoxes.push({
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        score: b.confidence,
        classLabel: "car",
        lon,
        lat,
        ...(corners ? { corners } : {}),
      });
    }

    const vehicleCount = outBoxes.length;
    const m = this.manifest;
    const resampleNote =
      resample === 1 ? "" : `, imagery resampled ×${resample.toFixed(2)}`;
    const smoothingM = blockSmoothingM(capturedImage(image));
    const smoothingNote =
      smoothingM > 0
        ? `, coarse archive image smoothed (σ ${smoothingM.toFixed(2)} m)`
        : "";
    return {
      vehicleCount,
      confidence: vehicleCount > 0 ? confSum / vehicleCount : 0,
      model: this.modelName,
      classCounts: counts,
      inferenceMs,
      boxes: outBoxes,
      evidence: {
        source: `${m.name} ONNX`,
        retrievedAt: new Date().toISOString(),
        dataVersion: m.version,
        method:
          `sliding-window ${m.task === "obb" ? "oriented " : ""}aerial vehicle ` +
          `detection at ${m.gsdM} m/px${resampleNote}${smoothingNote}, hard NMS, ` +
          `base confidence ${confidence.threshold}` +
          (confidence.fromModel ? " (model default)" : ""),
        confidence: vehicleCount > 0 ? confSum / vehicleCount : 0,
        fallbackUsed: false,
        limitations: [
          ...coarseImageryLimitations(sourceResolutionM),
          ...unstatedResolutionLimitations(capturedImage(image)),
          ...alternateEndpointLimitations(capturedImage(image)),
          ...flightIndexLimitations(capturedImage(image)),
          ...coverageLimitations(image, windows),
          ...captureZoomLimitations(image),
          "Accuracy depends on imagery resolution and capture date",
          "Screening estimate of vehicles visible on the capture date, not a current stock count",
          ...modelLimitations(this.manifest),
          ...m.limitations,
        ],
      },
    };
  }
}

/** `detection` with its count and confidence taken from `boxes`. */
function withBoxes(
  detection: DetectionResult,
  boxes: DetectionBox[],
): DetectionResult {
  const vehicleCount = boxes.length;
  const confidence =
    vehicleCount > 0
      ? boxes.reduce((sum, box) => sum + box.score, 0) / vehicleCount
      : 0;
  return {
    ...detection,
    vehicleCount,
    confidence,
    classCounts: { ...emptyCounts(), car: vehicleCount },
    boxes,
    evidence: detection.evidence
      ? { ...detection.evidence, confidence }
      : undefined,
  };
}

/**
 * Whether an image has no pixels to count on: none at all, or a mosaic
 * without a tile (an imagery outage, or an image that shows less than half of
 * the place, which the capture passes on empty, `seenOrGrey`). Counting on grey would report "no vehicles" where the truth is
 * "not seen".
 */
export function hasNoImagery(image: AerialImage): boolean {
  return (
    !image.rgba ||
    image.width === 0 ||
    image.height === 0 ||
    (image as Partial<AerialCapture>).validTileCount === 0
  );
}

/** There was some image, but not enough to count on. */
function tooLittleImageLimitations(coverage: number): string[] {
  return [
    `Only ${Math.round(coverage * 100)} % of the place has an image, too little to count vehicles on`,
  ];
}

/**
 * Whether "0 vehicles" on an image is not a finding: part of its middle is
 * missing, and that is where the lot is. A gap further out leaves the zero
 * standing, and vehicles that were found stay a count, with the missing tiles
 * among its limitations.
 */
export function isUnseenZero(
  vehicleCount: number,
  image: Partial<Pick<AerialCapture, "centreCoverage">>,
): boolean {
  return (
    vehicleCount === 0 && (image.centreCoverage ?? 1) < IMAGERY_FULL_COVERAGE
  );
}

/** `detection` as "not seen" instead of a count of 0. */
function asUnseen(detection: DetectionResult): DetectionResult {
  if (!detection.evidence) return detection;
  return {
    ...detection,
    vehicleCount: 0,
    confidence: 0,
    boxes: undefined,
    evidence: {
      ...detection.evidence,
      method: NO_IMAGE_METHOD,
      confidence: 0,
      fallbackUsed: true,
      limitations: [
        "No vehicles found, but part of the image around the site is missing; not a count of 0",
        ...detection.evidence.limitations,
      ],
    },
  };
}

/**
 * A count on an image captured below the zoom asked for: fewer than half
 * the tiles loaded there, so the capture stepped down (`requestedZoom`).
 */
export function captureZoomLimitations(
  image: Partial<Pick<AerialCapture, "zoom" | "requestedZoom">>,
): string[] {
  const { zoom, requestedZoom } = image;
  if (zoom == null || requestedZoom == null || zoom >= requestedZoom) {
    return [];
  }
  return [
    `Image captured at z${zoom} instead of the chosen z${requestedZoom} ` +
      "(fewer than half its tiles loaded); vehicles are harder to recognise " +
      "and the count may be too low",
  ];
}

/**
 * Parts of the image the count could not see: tiles the imagery service did
 * not deliver (filled grey) and inference windows that failed. Both lower
 * the count without a visible trace otherwise.
 */
export function coverageLimitations(
  image: Partial<Pick<AerialCapture, "validTileCount" | "tileCount">>,
  windows: { failedWindows: number; windows: number },
): string[] {
  const out: string[] = [];
  const tiles = image.tileCount ?? 0;
  const valid = image.validTileCount ?? tiles;
  if (tiles > 0 && valid < tiles) {
    out.push(
      `${tiles - valid} of ${tiles} image tiles missing ` +
        `(${Math.max(1, Math.round((1 - valid / tiles) * 100))} % of the image); ` +
        "the vehicle count is likely too low where the image is missing",
    );
  }
  if (windows.failedWindows > 0) {
    out.push(
      `${windows.failedWindows} of ${windows.windows} detection windows failed; vehicles there are not counted`,
    );
  }
  return out;
}

/**
 * Placeholder detector. Provides an area-based heuristic instead of real
 * inference — fallback for when the ONNX model isn't available.
 */
export class StubVehicleDetector implements VehicleDetector {
  readonly modelName = AREA_ESTIMATE_DETECTOR;

  async detect(
    _image: AerialImage,
    boundary?: BoundaryResult,
    _parameters?: RiskParameters,
  ): Promise<DetectionResult> {
    const area = boundary?.areaSqm ?? 0;
    const vehicleCount = Math.round(area / 25);
    return {
      vehicleCount,
      confidence: boundary ? 0.3 : 0.1,
      model: this.modelName,
      classCounts: { car: vehicleCount, van: 0, truck: 0, bus: 0 },
      evidence: {
        source: "synthetic estimate",
        retrievedAt: new Date().toISOString(),
        method: "area-based vehicle estimate",
        confidence: boundary ? 0.3 : 0.1,
        fallbackUsed: true,
        limitations: ["No ML model installed; count is not a detection"],
      },
    };
  }
}

/** Automatically selects the ONNX detector if the model is present, otherwise the stub. */
function createDetector(): VehicleDetector {
  const model = resolveModel(true);
  if (model) {
    try {
      return new OnnxYoloDetector(model.path, model.manifest);
    } catch {
      return new StubVehicleDetector();
    }
  }
  return new StubVehicleDetector();
}

let detector: VehicleDetector | null = null;
function getDetector(): VehicleDetector {
  if (!detector) detector = createDetector();
  return detector;
}

/**
 * Loads the detection model in the background, so the first analysis of a
 * session does not pay for starting the inference processes. Best effort:
 * a failure here only means the first detection starts them itself.
 */
export function warmUpDetector(): void {
  void getDetector()
    .warmUp?.()
    .catch((error: unknown) => {
      console.warn("Detector warm-up failed:", error);
    });
}

/**
 * Forces a re-selection of the detector on the next call — needed after
 * the installation wizard has downloaded the model after the fact
 * (without a restart the process would otherwise be stuck on the stub for the session).
 */
export function resetDetector(): void {
  detector?.dispose?.();
  detector = null;
}

/**
 * The detector counts are made with: the model's name and checksum. A
 * count made with another model is not comparable (the image series
 * offers to recount it). Null without a model. Read from the detector in
 * use, not from the model files: a model installed while running, or a
 * trained one that failed its checksum (the bundled one counts instead),
 * would otherwise label counts with a model that did not make them.
 */
export function activeModelId(): string | null {
  const active = getDetector();
  return active instanceof OnnxYoloDetector ? active.modelId : null;
}

/**
 * The model the next count is made with, for the settings: its name and
 * version from the manifest and what it is to the app. Null without a
 * usable model. Checks the file against its manifest (hashed once per
 * file version), so a damaged copy is not named as the active model.
 */
export function installedModel(): {
  name: string;
  version: string;
  kind: ModelKind;
  /** Its entry in the wizard's list; null for an own or earlier model. */
  id: InstallableModelId | null;
  /** The model's own detection threshold; null when it ships none. */
  defaultConfidence: number | null;
} | null {
  const model = resolveModel(true);
  if (!model) return null;
  const kind = modelKind(model.manifest.sha256);
  const id = installableModelId(model.manifest.sha256);
  return {
    name:
      kind === "custom"
        ? model.manifest.name
        : (ALTERNATIVE_MODELS.find((m) => m.id === id)?.label ??
          MODEL_RELEASE.label),
    version: model.manifest.version,
    kind,
    id,
    defaultConfidence: model.manifest.defaultConfidence ?? null,
  };
}

/** Whether a real ONNX model is currently available (for the installation wizard). */
export function isModelAvailable(): boolean {
  return resolveModel() !== null;
}

/**
 * Records which image a detection was made on. The selection goes onto the
 * result for the UI, and a one-line summary onto the evidence limitations so
 * reports and memos that only read `evidence` still carry the capture date.
 * With `image`, a count of 0 beside a hole in its middle becomes "not seen"
 * (`isUnseenZero`); it is decided here because only the count inside the
 * boundary is the site's.
 */
export function attachImageryProvenance(
  counted: DetectionResult,
  imagery: ImagerySelection | undefined,
  image: Partial<Pick<AerialCapture, "centreCoverage">> = {},
): DetectionResult {
  const detection =
    isUnseenZero(counted.vehicleCount, image) &&
    !isImageMissing(counted) &&
    !isAreaEstimatedDetection(counted)
      ? asUnseen(counted)
      : counted;
  if (!imagery) return detection;
  // Nothing was counted on an image that did not load.
  const line = isImageMissing(detection)
    ? null
    : describeImagerySelection(imagery);
  return {
    ...detection,
    imagery,
    evidence: detection.evidence
      ? {
          ...detection.evidence,
          limitations: [
            ...detection.evidence.limitations.filter(
              (l) => !l.startsWith(COUNTED_ON_PREFIX),
            ),
            ...(line ? [line] : []),
          ],
        }
      : undefined,
  };
}

export async function detectVehicles(
  image: AerialImage,
  boundary?: BoundaryResult,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  /** Stops the detection between windows (a cancelled batch analysis). */
  signal?: AbortSignal,
): Promise<DetectionResult> {
  return withAbortSignal(signal, () =>
    getDetector().detect(image, boundary, parameters),
  );
}

/**
 * Detects every vehicle in `image` without clipping to any boundary
 * (docs/boundary-improvement-plan.md P5: run detection on the wider
 * context *before* the final boundary is chosen, so a too-tight boundary
 * cannot hide vehicles the imagery already shows). Reuse the result with
 * `filterDetectionToBoundary` once a boundary is settled, rather than
 * re-running the model.
 */
export async function detectVehiclesInContext(
  image: AerialImage,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
  /** Stops the detection between windows (a cancelled batch analysis). */
  signal?: AbortSignal,
): Promise<DetectionResult> {
  return withAbortSignal(signal, () =>
    getDetector().detect(image, undefined, parameters),
  );
}

/**
 * `detectVehiclesInContext` at every sweep threshold, from one model run per
 * image (`OnnxYoloDetector.detectSweep`). A detector without a sweep answers
 * with its one detection at the threshold in use.
 */
export async function detectVehiclesSweepInContext(
  image: AerialImage,
  parameters: RiskParameters = DEFAULT_RISK_PARAMETERS,
): Promise<DetectionSweep> {
  const active = getDetector();
  if (active.detectSweep) return active.detectSweep(image, parameters);
  return {
    thresholds: [parameters.detectionConfidence],
    standard: parameters.detectionConfidence,
    detections: [await active.detect(image, undefined, parameters)],
  };
}

/**
 * Normalized image corners [x, y] to [lon, lat], on the same linear frame
 * as the box centers, so the corners' mean is the stored center.
 */
export function georeferenceCorners(
  corners: readonly (readonly [number, number])[],
  image: Pick<AerialCapture, "originLon" | "originLat" | "lonSpan" | "latSpan">,
): [number, number][] {
  return corners.map(([nx, ny]) => [
    image.originLon + nx * image.lonSpan,
    image.originLat - ny * image.latSpan,
  ]);
}

/**
 * Re-clips an already-computed detection to a (possibly different) boundary
 * using each box's stored lon/lat — no re-capture, no re-inference. This is
 * what lets a manual boundary edit or a P3 site-membership expansion update
 * the vehicle count instantly.
 *
 * Returns `null` when the source detection carries no per-vehicle geometry
 * to re-clip — the area-based `StubVehicleDetector` fallback has no real
 * boxes, and its area estimate must instead be recomputed directly against
 * the new boundary via `detectVehicles`.
 */
export function filterDetectionToBoundary(
  detection: DetectionResult,
  boundary: BoundaryResult,
): DetectionResult | null {
  if (!detection.boxes) return null;

  const counts = emptyCounts();
  const filtered: DetectionBox[] = [];
  let confSum = 0;
  for (const box of detection.boxes) {
    if (box.lon == null || box.lat == null) continue;
    const inside = booleanPointInPolygon(turfPoint([box.lon, box.lat]), {
      type: "Feature",
      properties: {},
      geometry: boundary.polygon,
    });
    if (!inside) continue;
    counts.car += 1;
    confSum += box.score;
    filtered.push(box);
  }

  const vehicleCount = filtered.length;
  const confidence = vehicleCount > 0 ? confSum / vehicleCount : 0;
  return {
    ...detection,
    vehicleCount,
    confidence,
    classCounts: counts,
    boxes: filtered,
    evidence: detection.evidence
      ? { ...detection.evidence, confidence }
      : undefined,
  };
}
