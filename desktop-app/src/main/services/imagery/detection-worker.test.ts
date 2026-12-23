import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { utilityProcess } from "electron";

/**
 * Lifecycle of the ONNX inference processes (start, crash, timeout,
 * restart) and which models are loaded at all, against a stand-in
 * utilityProcess. No onnxruntime, no Electron.
 */

const paths = vi.hoisted(() => ({ userData: "" }));

vi.mock("electron", () => ({
  app: {
    getPath: vi.fn(() => paths.userData),
    getAppPath: vi.fn(() => paths.userData),
  },
  utilityProcess: { fork: vi.fn() },
}));

import { createHash } from "crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  CUSTOM_MODEL_LIMITATION,
  type VehicleModelManifest,
} from "@shared/model-manifest";
import {
  ALTERNATIVE_MODEL_LIMITATION,
  ALTERNATIVE_MODELS,
} from "@shared/model-catalog";
import { MODEL_RELEASE, modelReleaseFile } from "@shared/model-release";
import { AREA_ESTIMATE_DETECTOR } from "@shared/risk-math";
import {
  DetectionWorkerError,
  detectVehicles,
  INFERENCE_TIMEOUT_MS,
  isModelAvailable,
  isReleaseModel,
  OnnxYoloDetector,
  resetDetector,
  TRAINED_MODEL_FILENAME,
  WORKER_START_TIMEOUT_MS,
  type AerialImage,
} from "./detection.service";

const PINNED_SHA = modelReleaseFile(MODEL_RELEASE, "onnx").sha256;

const manifest: VehicleModelManifest = {
  schemaVersion: 1,
  name: "dealer_vehicles",
  version: "test",
  task: "detect",
  outputFormat: "raw",
  imgsz: 640,
  gsdM: 0.1,
  classes: { "0": "car" },
  vehicleClasses: { "0": "car" },
  classOffsets: {},
  trainingData: [],
  limitations: [],
};

// 100 × 100 px at the model's 0.1 m/px: one window, no resampling.
const lonSpan = (100 * 0.1) / 111_320;
const image: AerialImage & Record<string, unknown> = {
  rgba: new Uint8Array(100 * 100 * 4),
  width: 100,
  height: 100,
  bbox: [0, -0.00005, lonSpan, 0.00005],
  originLon: 0,
  originLat: 0.00005,
  lonSpan,
  latSpan: 0.0001,
  tileCount: 1,
  validTileCount: 1,
};

type Behaviour = {
  /** What the process does on "init". */
  init: "ready" | "error" | "exit" | "silent";
  /** What it does on "infer". */
  infer: "answer" | "silent" | "exit";
};

interface FakeProcess {
  kill: ReturnType<typeof vi.fn>;
  emit: (event: "message" | "exit", value?: unknown) => void;
}

/** Each fork takes the next behaviour; the last one repeats. */
function forkFakes(...behaviours: Behaviour[]): FakeProcess[] {
  const procs: FakeProcess[] = [];
  const fork = vi.mocked(utilityProcess.fork);
  fork.mockReset();
  fork.mockImplementation(() => {
    const behaviour = behaviours[Math.min(procs.length, behaviours.length - 1)];
    const listeners = { message: [], exit: [] } as Record<
      "message" | "exit",
      Array<(value: unknown) => void>
    >;
    let alive = true;
    const emit = (event: "message" | "exit", value?: unknown): void => {
      if (!alive) return;
      if (event === "exit") alive = false;
      for (const l of listeners[event]) l(value);
    };
    const later = (event: "message" | "exit", value?: unknown): void =>
      queueMicrotask(() => emit(event, value));
    const proc: FakeProcess = {
      kill: vi.fn(() => later("exit", 0)),
      emit,
    };
    procs.push(proc);
    return {
      on(event: "message" | "exit", listener: (value: unknown) => void) {
        listeners[event].push(listener);
      },
      kill: proc.kill,
      postMessage(message: { type: string; id?: string }) {
        if (message.type === "init") {
          if (behaviour.init === "ready") later("message", { type: "ready" });
          if (behaviour.init === "error")
            later("message", { type: "error", error: "Model load failed" });
          if (behaviour.init === "exit") later("exit", 1);
          return;
        }
        if (behaviour.infer === "answer") {
          later("message", {
            type: "result",
            id: message.id,
            inferenceMs: 1,
            detections: [
              {
                cx: 50,
                cy: 50,
                w: 40,
                h: 18,
                angle: 0,
                score: 0.9,
                classId: 0,
                classLabel: "car",
              },
            ],
          });
        }
        if (behaviour.infer === "exit") later("exit", 3);
      },
    } as never;
  });
  return procs;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("inference process lifecycle", () => {
  it("starts with the telemetry of ONNX Runtime switched off", async () => {
    forkFakes({ init: "ready", infer: "answer" });
    await new OnnxYoloDetector("/models/test.onnx", manifest).warmUp();
    const calls = vi.mocked(utilityProcess.fork).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    for (const [, , options] of calls)
      expect(options?.env).toMatchObject({
        PATH: process.env.PATH,
        ORT_DISABLE_TELEMETRY: "1",
      });
  });

  it("fails the count when the process dies while loading, and retries on the next one", async () => {
    forkFakes(
      { init: "exit", infer: "answer" },
      { init: "ready", infer: "answer" },
    );
    const detector = new OnnxYoloDetector("/models/test.onnx", manifest);

    const failure = await detector.detect(image).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(DetectionWorkerError);
    expect((failure as DetectionWorkerError).reason).toBe("load-failed");
    expect((failure as Error).message).toContain("dealer_vehicles test");
    expect((failure as Error).message).toContain("exit code 1");

    // The failed start is not cached: the next count starts a new process.
    const ok = await detector.detect(image);
    expect(ok.vehicleCount).toBe(1);
  });

  it("fails the count and kills the process on a load error", async () => {
    const procs = forkFakes({ init: "error", infer: "answer" });
    const detector = new OnnxYoloDetector("/models/test.onnx", manifest);
    await expect(detector.warmUp()).rejects.toMatchObject({
      reason: "load-failed",
      message: expect.stringContaining("Model load failed"),
    });
    for (const proc of procs) expect(proc.kill).toHaveBeenCalled();
  });

  it("gives up on a model that never finishes loading", async () => {
    vi.useFakeTimers();
    const procs = forkFakes({ init: "silent", infer: "answer" });
    const detector = new OnnxYoloDetector("/models/test.onnx", manifest);
    const result = detector.detect(image).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS);
    expect(await result).toMatchObject({ reason: "timeout" });
    expect(procs[0].kill).toHaveBeenCalled();
  });

  it("times out a window that never answers, then restarts the process", async () => {
    vi.useFakeTimers();
    const procs = forkFakes(
      { init: "ready", infer: "silent" },
      { init: "ready", infer: "answer" },
    );
    const detector = new OnnxYoloDetector("/models/test.onnx", manifest);
    const result = detector.detect(image).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(INFERENCE_TIMEOUT_MS - 1);
    // Still waiting just before the limit.
    expect(procs[0].kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const failure = await result;
    expect(failure).toBeInstanceOf(DetectionWorkerError);
    expect(failure).toMatchObject({ reason: "timeout" });
    expect(procs[0].kill).toHaveBeenCalled();

    // The next count runs on a fresh process. A late "exit" of the killed
    // one does not touch it.
    const ok = detector.detect(image);
    await vi.advanceTimersByTimeAsync(0);
    expect((await ok).vehicleCount).toBe(1);
    expect(procs.length).toBe(2);
  });

  it("fails the running window when the process dies during inference", async () => {
    forkFakes(
      { init: "ready", infer: "exit" },
      { init: "ready", infer: "answer" },
    );
    const detector = new OnnxYoloDetector("/models/test.onnx", manifest);
    await expect(detector.detect(image)).rejects.toMatchObject({
      reason: "exited",
      message: expect.stringContaining("exit code 3"),
    });
    expect((await detector.detect(image)).vehicleCount).toBe(1);
  });

  it("fails running windows when the detector is disposed", async () => {
    const procs = forkFakes({ init: "ready", infer: "silent" });
    const detector = new OnnxYoloDetector("/models/test.onnx", manifest);
    const result = detector.detect(image);
    // Let the worker start and the window go out.
    await new Promise((resolve) => setTimeout(resolve, 0));
    detector.dispose();
    await expect(result).rejects.toMatchObject({ reason: "disposed" });
    expect(procs[0].kill).toHaveBeenCalled();
  });
});

describe("model provenance", () => {
  it("marks every count of a model other than the pinned release", async () => {
    forkFakes({ init: "ready", infer: "answer" });
    const custom = new OnnxYoloDetector("/models/test.onnx", {
      ...manifest,
      sha256: "0".repeat(64),
    });
    const counted = await custom.detect(image);
    expect(counted.evidence?.limitations).toContain(CUSTOM_MODEL_LIMITATION);

    const release = new OnnxYoloDetector("/models/test.onnx", {
      ...manifest,
      sha256: PINNED_SHA,
    });
    expect((await release.detect(image)).evidence?.limitations).not.toContain(
      CUSTOM_MODEL_LIMITATION,
    );
  });

  it("names an alternative model as a general one, not as an own one", async () => {
    forkFakes({ init: "ready", infer: "answer" });
    const [alternative] = ALTERNATIVE_MODELS;
    const detector = new OnnxYoloDetector("/models/test.onnx", {
      ...manifest,
      sha256: alternative.sha256,
    });
    const limitations = (await detector.detect(image)).evidence?.limitations;
    expect(limitations).toContain(ALTERNATIVE_MODEL_LIMITATION);
    expect(limitations).not.toContain(CUSTOM_MODEL_LIMITATION);
  });

  it("knows the release model by its pinned hash", () => {
    expect(isReleaseModel({ sha256: PINNED_SHA })).toBe(true);
    expect(isReleaseModel({ sha256: "f".repeat(64) })).toBe(false);
    expect(isReleaseModel({})).toBe(false);
  });
});

describe("which installed model is loaded", () => {
  let models: string;

  beforeAll(() => {
    paths.userData = mkdtempSync(join(tmpdir(), "detector-models-"));
    models = join(paths.userData, "models");
  });

  function install(bytes: string, sha256: string | undefined): void {
    rmSync(models, { recursive: true, force: true });
    mkdirSync(models, { recursive: true });
    writeFileSync(join(models, TRAINED_MODEL_FILENAME), bytes);
    writeFileSync(
      join(models, TRAINED_MODEL_FILENAME.replace(".onnx", ".json")),
      JSON.stringify({ ...manifest, ...(sha256 ? { sha256 } : {}) }),
    );
    resetDetector();
  }

  it("refuses a model whose manifest has no checksum", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    install("onnx bytes", undefined);
    expect(isModelAvailable()).toBe(false);
    // The analysis falls back to the labelled area estimate.
    const result = await detectVehicles(image);
    expect(result.model).toBe(AREA_ESTIMATE_DETECTOR);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining("no checksum in its manifest"),
    );
  });

  it("refuses a model that does not match its checksum", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    install("onnx bytes", "a".repeat(64));
    expect((await detectVehicles(image)).model).toBe(AREA_ESTIMATE_DETECTOR);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining("does not match the checksum"),
    );
  });

  it("loads a studio-installed model that matches its own checksum, marked as custom", async () => {
    forkFakes({ init: "ready", infer: "answer" });
    install(
      "studio bytes",
      createHash("sha256").update("studio bytes").digest("hex"),
    );
    expect(isModelAvailable()).toBe(true);
    const result = await detectVehicles(image);
    expect(result.model).toBe("dealer_vehicles");
    expect(result.evidence?.limitations).toContain(CUSTOM_MODEL_LIMITATION);
    resetDetector();
  });
});
