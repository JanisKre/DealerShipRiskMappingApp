import { describe, expect, it, vi } from "vitest";
import { utilityProcess } from "electron";
import type { BoundaryResult, DetectionResult } from "@shared/types";
import type { AerialCapture } from "./tiles.service";

vi.mock("electron", () => ({
  app: {
    getPath: vi.fn(() => "/tmp/dealership-risk-test"),
    getAppPath: vi.fn(() => "/tmp/dealership-risk-test"),
  },
  utilityProcess: { fork: vi.fn() },
}));

import { createHash } from "crypto";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { DETECTION_CONFIDENCE } from "@shared/constants";
import {
  LEGACY_VISDRONE_MANIFEST,
  parseVehicleModelManifest,
  type VehicleModelManifest,
} from "@shared/model-manifest";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import {
  boxCorners,
  effectiveThreshold,
  nms,
  nmsOptionsFor,
  nmsSweep,
  thresholdMask,
  type VehicleCandidate,
} from "./detection/yolo";
import {
  inferencePoolSize,
  OnnxYoloDetector,
  activeModelId,
  attachImageryProvenance,
  captureZoomLimitations,
  coverageLimitations,
  detectVehiclesInContext,
  effectiveDetectionConfidence,
  filterDetectionToBoundary,
  georeferenceCorners,
  loadModelManifest,
  modelMatchesManifest,
  MODEL_FILENAME,
  resetDetector,
  StubVehicleDetector,
  TRAINED_MODEL_FILENAME,
} from "./detection.service";
import { app } from "electron";

describe("loadModelManifest", () => {
  const dir = mkdtempSync(join(tmpdir(), "vehicle-model-"));

  it("falls back to the built-in description for the legacy model", () => {
    expect(loadModelManifest(join(dir, MODEL_FILENAME))).toBe(
      LEGACY_VISDRONE_MANIFEST,
    );
  });

  it("refuses an unknown model without a manifest", () => {
    expect(loadModelManifest(join(dir, TRAINED_MODEL_FILENAME))).toBeNull();
  });

  it("reads a valid sidecar manifest and rejects an invalid one", () => {
    const modelPath = join(dir, TRAINED_MODEL_FILENAME);
    const manifest = {
      ...LEGACY_VISDRONE_MANIFEST,
      name: "dealer_vehicles",
      task: "obb",
    };
    writeFileSync(
      modelPath.replace(".onnx", ".json"),
      JSON.stringify(manifest),
    );
    expect(loadModelManifest(modelPath)?.task).toBe("obb");

    writeFileSync(modelPath.replace(".onnx", ".json"), "{ not json");
    expect(loadModelManifest(modelPath)).toBeNull();
  });
});

describe("modelMatchesManifest", () => {
  it("loads only the file its manifest names, re-checking after a change", () => {
    const dir = mkdtempSync(join(tmpdir(), "vehicle-model-hash-"));
    const modelPath = join(dir, TRAINED_MODEL_FILENAME);
    writeFileSync(modelPath, "onnx bytes");
    const sha256 = createHash("sha256").update("onnx bytes").digest("hex");
    const manifest = { ...LEGACY_VISDRONE_MANIFEST, sha256 };
    expect(modelMatchesManifest(modelPath, manifest)).toBe(true);

    // Swapped or truncated file, same manifest.
    writeFileSync(modelPath, "other bytes!");
    utimesSync(modelPath, new Date(), new Date(Date.now() + 5_000));
    expect(modelMatchesManifest(modelPath, manifest)).toBe(false);
    expect(modelMatchesManifest(join(dir, "missing.onnx"), manifest)).toBe(
      false,
    );
  });

  it("refuses a manifest without a checksum (legacy model): the file cannot be checked", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      modelMatchesManifest("/nowhere/model.onnx", LEGACY_VISDRONE_MANIFEST),
    ).toBe(false);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("effectiveDetectionConfidence", () => {
  const calibrated = { ...LEGACY_VISDRONE_MANIFEST, defaultConfidence: 0.45 };

  it("uses the model's calibrated value while the parameter is the default", () => {
    expect(
      effectiveDetectionConfidence(DETECTION_CONFIDENCE, calibrated),
    ).toEqual({ threshold: 0.45, fromModel: true });
  });

  it("keeps a value the user chose", () => {
    expect(effectiveDetectionConfidence(0.3, calibrated)).toEqual({
      threshold: 0.3,
      fromModel: false,
    });
  });

  it("keeps the global default for a model without a calibrated value", () => {
    expect(
      effectiveDetectionConfidence(
        DETECTION_CONFIDENCE,
        LEGACY_VISDRONE_MANIFEST,
      ),
    ).toEqual({ threshold: DETECTION_CONFIDENCE, fromModel: false });
  });

  it("accepts a calibrated value in the manifest and rejects one out of range", () => {
    expect(parseVehicleModelManifest(calibrated)?.defaultConfidence).toBe(0.45);
    expect(
      parseVehicleModelManifest({ ...calibrated, defaultConfidence: 1.5 }),
    ).toBeNull();
  });
});

describe("StubVehicleDetector", () => {
  it("returns an area-based fallback with low confidence", async () => {
    const detector = new StubVehicleDetector();
    const boundary = {
      areaSqm: 1_250,
    } as BoundaryResult;

    const result = await detector.detect(
      { rgba: null, width: 0, height: 0, bbox: [7, 51, 7.01, 51.01] },
      boundary,
    );

    expect(result.model).toBe("stub-area-heuristic");
    expect(result.vehicleCount).toBe(50);
    expect(result.confidence).toBe(0.3);
    expect(result.classCounts).toEqual({ car: 50, van: 0, truck: 0, bus: 0 });
    expect(result.evidence?.fallbackUsed).toBe(true);
  });

  it("returns zero vehicles when no boundary is available", async () => {
    const result = await new StubVehicleDetector().detect({
      rgba: null,
      width: 0,
      height: 0,
      bbox: [0, 0, 1, 1],
    });

    expect(result.vehicleCount).toBe(0);
    expect(result.confidence).toBe(0.1);
  });
});

describe("detectVehiclesInContext", () => {
  it("detects without clipping to a boundary (stub falls back to zero, not an area estimate)", async () => {
    // With no model installed in the test environment, getDetector() resolves
    // to the stub, whose count comes only from `boundary.areaSqm` — omitting
    // the boundary here is the point: a context pass must not itself decide
    // the site's shape.
    const result = await detectVehiclesInContext({
      rgba: null,
      width: 0,
      height: 0,
      bbox: [7, 51, 7.01, 51.01],
    });
    expect(result.vehicleCount).toBe(0);
    expect(result.boxes).toBeUndefined();
  });
});

describe("filterDetectionToBoundary", () => {
  const square = (halfDeg: number): BoundaryResult["polygon"] => ({
    type: "Polygon",
    coordinates: [
      [
        [13.4 - halfDeg, 52.5 - halfDeg],
        [13.4 + halfDeg, 52.5 - halfDeg],
        [13.4 + halfDeg, 52.5 + halfDeg],
        [13.4 - halfDeg, 52.5 + halfDeg],
        [13.4 - halfDeg, 52.5 - halfDeg],
      ],
    ],
  });

  const boundary = { polygon: square(0.001) } as BoundaryResult;

  const contextDetection: DetectionResult = {
    vehicleCount: 3,
    confidence: 0.8,
    model: "test-model",
    classCounts: { car: 3, van: 0, truck: 0, bus: 0 },
    boxes: [
      { x: 0.1, y: 0.1, w: 0.02, h: 0.02, score: 0.9, lon: 13.4, lat: 52.5 }, // inside
      {
        x: 0.2,
        y: 0.2,
        w: 0.02,
        h: 0.02,
        score: 0.7,
        lon: 13.4005,
        lat: 52.5005,
      }, // inside
      { x: 0.3, y: 0.3, w: 0.02, h: 0.02, score: 0.6, lon: 13.5, lat: 52.6 }, // far outside
    ],
    evidence: {
      source: "test",
      retrievedAt: "2026-01-01T00:00:00Z",
      method: "test",
      confidence: 0.8,
      fallbackUsed: false,
      limitations: [],
    },
  };

  it("re-clips boxes to the boundary without touching the source detection", () => {
    const filtered = filterDetectionToBoundary(contextDetection, boundary);
    expect(filtered).not.toBeNull();
    expect(filtered!.vehicleCount).toBe(2);
    expect(filtered!.boxes).toHaveLength(2);
    expect(filtered!.classCounts).toEqual({ car: 2, van: 0, truck: 0, bus: 0 });
    expect(filtered!.confidence).toBeCloseTo((0.9 + 0.7) / 2, 6);
    expect(filtered!.evidence?.confidence).toBeCloseTo((0.9 + 0.7) / 2, 6);
    // The source detection is untouched — this only produces a new view.
    expect(contextDetection.vehicleCount).toBe(3);
  });

  it("shrinks to zero when a tighter boundary excludes every box", () => {
    const tinyBoundary = { polygon: square(0.00001) } as BoundaryResult;
    const filtered = filterDetectionToBoundary(
      { ...contextDetection, boxes: [contextDetection.boxes![2]] },
      tinyBoundary,
    );
    expect(filtered!.vehicleCount).toBe(0);
    expect(filtered!.confidence).toBe(0);
  });

  it("returns null when the source has no per-vehicle geometry (stub fallback)", () => {
    const stubResult: DetectionResult = {
      vehicleCount: 5,
      confidence: 0.3,
      model: "stub-area-heuristic",
      classCounts: { car: 5, van: 0, truck: 0, bus: 0 },
    };
    expect(filterDetectionToBoundary(stubResult, boundary)).toBeNull();
  });

  it("ignores boxes without georeferencing rather than crashing", () => {
    const filtered = filterDetectionToBoundary(
      {
        ...contextDetection,
        boxes: [{ x: 0, y: 0, w: 0.01, h: 0.01, score: 0.5 }],
      },
      boundary,
    );
    expect(filtered!.vehicleCount).toBe(0);
  });
});

describe("attachImageryProvenance", () => {
  const imagery = {
    mode: "auto" as const,
    chosen: {
      id: "dop:NW",
      kind: "state-dop" as const,
      label: "DOP10 Nordrhein-Westfalen",
      capturedAt: "2025-04-07",
      dateSource: "bkg-flight-index" as const,
      resolutionM: 0.1,
      zoom: 20,
      attribution: "© GeoBasis-DE / NRW (2026), dl-de/zero-2-0",
      state: "NW" as const,
    },
    reason: "sharper-within-tolerance" as const,
    candidates: [],
    toleranceDays: 183,
    resolvedAt: "2026-10-04T00:00:00.000Z",
  };
  const base: DetectionResult = {
    vehicleCount: 3,
    confidence: 0.8,
    model: "yolo",
    evidence: {
      source: "YOLOv26 ONNX",
      retrievedAt: "2026-10-04T00:00:00.000Z",
      method: "m",
      confidence: 0.8,
      fallbackUsed: false,
      limitations: ["Accuracy depends on imagery resolution and capture date"],
    },
  };

  it("stores the selection and a dated evidence line", () => {
    const result = attachImageryProvenance(base, imagery);
    expect(result.imagery).toBe(imagery);
    expect(result.evidence?.limitations).toEqual([
      "Accuracy depends on imagery resolution and capture date",
      "Vehicles counted on DOP10 Nordrhein-Westfalen (2025-04-07, 0.1 m, z20; selection: sharper-within-tolerance)",
    ]);
  });

  it("replaces rather than duplicates the line on re-analysis", () => {
    const twice = attachImageryProvenance(
      attachImageryProvenance(base, imagery),
      imagery,
    );
    expect(
      twice.evidence?.limitations.filter((l) =>
        l.startsWith("Vehicles counted on"),
      ),
    ).toHaveLength(1);
  });

  it("leaves detections without a capture record untouched", () => {
    expect(attachImageryProvenance(base, undefined)).toBe(base);
  });
});

describe("inference pool", () => {
  it("uses two processes on machines with at least four cores", () => {
    expect(inferencePoolSize(8)).toBe(2);
    expect(inferencePoolSize(4)).toBe(2);
    expect(inferencePoolSize(2)).toBe(1);
  });

  it("starts every worker on warm-up and shares the cores between them", async () => {
    const fork = vi.mocked(utilityProcess.fork);
    fork.mockReset();
    const sent: unknown[] = [];
    fork.mockImplementation(() => {
      const listeners: Array<(message: unknown) => void> = [];
      return {
        on(event: string, listener: (message: unknown) => void) {
          if (event === "message") listeners.push(listener);
        },
        postMessage(message: unknown) {
          sent.push(message);
          queueMicrotask(() => listeners.forEach((l) => l({ type: "ready" })));
        },
      } as never;
    });
    const detector = new OnnxYoloDetector(
      "/models/test.onnx",
      LEGACY_VISDRONE_MANIFEST,
    );
    await detector.warmUp();
    const size = inferencePoolSize();
    expect(fork).toHaveBeenCalledTimes(size);
    expect(sent).toHaveLength(size);
    for (const message of sent) {
      expect(message).toMatchObject({
        type: "init",
        intraOpNumThreads: expect.any(Number),
      });
    }
    // A second warm-up reuses the running workers.
    await detector.warmUp();
    expect(fork).toHaveBeenCalledTimes(size);
  });
});

describe("OnnxYoloDetector.detectSweep", () => {
  const manifest: VehicleModelManifest = {
    schemaVersion: 1,
    name: "dealer_vehicles",
    version: "test",
    task: "obb",
    outputFormat: "raw",
    imgsz: 640,
    gsdM: 0.1,
    classes: { "0": "car", "1": "large vehicle" },
    vehicleClasses: { "0": "car", "1": "truck" },
    classOffsets: { "1": 0.13 },
    trainingData: [],
    limitations: [],
  };
  const offsetOf = (c: VehicleCandidate): number =>
    manifest.classOffsets[String(c.classId)] ?? 0;

  // A lot wider and taller than one window, so vehicles on a window seam
  // are seen twice. Seeded clusters of overlapping candidates in two classes.
  const [width, height] = [1000, 800];
  let seed = 11;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const scene: VehicleCandidate[] = [];
  for (let cluster = 0; cluster < 90; cluster++) {
    const [cx, cy] = [20 + random() * 960, 20 + random() * 760];
    const angle = random() * Math.PI;
    for (let i = 0; i < 1 + Math.floor(random() * 4); i++) {
      const truck = random() < 0.3;
      scene.push({
        cx: cx + (random() - 0.5) * 16,
        cy: cy + (random() - 0.5) * 16,
        w: 38 + random() * 14,
        h: 19,
        angle: angle + (random() - 0.5) * 0.2,
        score: 0.1 + random() * 0.8,
        classId: truck ? 1 : 0,
        classLabel: truck ? "truck" : "car",
      });
    }
  }

  // Each pixel carries its own position, so the stand-in worker knows which
  // window it was handed.
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      rgba.set([x >> 8, x & 255, y >> 8, y & 255], (y * width + x) * 4);
    }
  }
  const lonSpan = (width * manifest.gsdM) / 111_320;
  const image = {
    rgba,
    width,
    height,
    bbox: [0, -0.0004, lonSpan, 0.0004] as [number, number, number, number],
    originLon: 0,
    originLat: 0.0004,
    lonSpan,
    latSpan: 0.0008,
    tileCount: 1,
    validTileCount: 1,
  };

  /** A worker that "sees" the scene's candidates inside its window. */
  function forkSceneWorker(): void {
    const fork = vi.mocked(utilityProcess.fork);
    fork.mockReset();
    fork.mockImplementation(() => {
      const listeners: Array<(message: unknown) => void> = [];
      const answer = (message: unknown): void =>
        queueMicrotask(() => listeners.forEach((l) => l(message)));
      return {
        on(event: string, listener: (message: unknown) => void) {
          if (event === "message") listeners.push(listener);
        },
        postMessage(message: {
          type: string;
          id: string;
          pixels: Uint8Array;
          width: number;
          height: number;
          confidenceThreshold: number;
          sweepThresholds?: number[];
        }) {
          if (message.type === "init") return answer({ type: "ready" });
          const [cropX, cropY] = [
            (message.pixels[0] << 8) | message.pixels[1],
            (message.pixels[2] << 8) | message.pixels[3],
          ];
          const seen = scene
            .filter(
              (c) =>
                c.cx >= cropX &&
                c.cx < cropX + message.width &&
                c.cy >= cropY &&
                c.cy < cropY + message.height,
            )
            .map((c) => ({ ...c, cx: c.cx - cropX, cy: c.cy - cropY }));
          const opts = nmsOptionsFor(manifest.task);
          const sweep = message.sweepThresholds;
          answer({
            type: "result",
            id: message.id,
            inferenceMs: 1,
            detections: sweep
              ? nmsSweep(
                  seen.map((c) => ({
                    ...c,
                    kept: thresholdMask(c.score, offsetOf(c), sweep),
                  })),
                  opts,
                )
              : nms(
                  seen.filter(
                    (c) =>
                      c.score >=
                      effectiveThreshold(
                        message.confidenceThreshold,
                        offsetOf(c),
                      ),
                  ),
                  opts,
                ),
          });
        },
      } as never;
    });
  }

  it("equals a detection per threshold, from one run of the windows", async () => {
    forkSceneWorker();
    const detector = new OnnxYoloDetector("/models/test.onnx", manifest);

    const sweep = await detector.detectSweep(image);
    expect(sweep.standard).toBe(DETECTION_CONFIDENCE);
    expect(sweep.thresholds).toContain(DETECTION_CONFIDENCE);
    expect(sweep.detections).toHaveLength(sweep.thresholds.length);

    const keys = (d: DetectionResult): string[] =>
      (d.boxes ?? []).map((b) => `${b.x}:${b.y}:${b.score}`);
    let fewerAtStricter = false;
    for (const [index, threshold] of sweep.thresholds.entries()) {
      if (index % 7 !== 0 && threshold !== sweep.standard) continue;
      const fresh = await detector.detect(image, undefined, {
        ...DEFAULT_RISK_PARAMETERS,
        detectionConfidence: threshold,
      });
      const swept = sweep.detections[index];
      expect(swept.vehicleCount).toBe(fresh.vehicleCount);
      expect(keys(swept)).toEqual(keys(fresh));
      expect(swept.confidence).toBeCloseTo(fresh.confidence, 10);
      if (swept.vehicleCount < sweep.detections[0].vehicleCount) {
        fewerAtStricter = true;
      }
    }
    expect(sweep.detections[0].vehicleCount).toBeGreaterThan(50);
    expect(fewerAtStricter).toBe(true);
  });

  it("puts a standard threshold off the grid into the sweep", async () => {
    forkSceneWorker();
    const detector = new OnnxYoloDetector("/models/test.onnx", manifest);
    const sweep = await detector.detectSweep(image, {
      ...DEFAULT_RISK_PARAMETERS,
      detectionConfidence: 0.905,
    });
    expect(sweep.standard).toBe(0.905);
    expect(sweep.thresholds.at(-1)).toBe(0.905);
    const fresh = await detector.detect(image, undefined, {
      ...DEFAULT_RISK_PARAMETERS,
      detectionConfidence: 0.905,
    });
    expect(sweep.detections.at(-1)!.vehicleCount).toBe(fresh.vehicleCount);
  });
});

describe("OnnxYoloDetector on coarse archive images", () => {
  const manifest: VehicleModelManifest = {
    schemaVersion: 1,
    name: "dealer_vehicles",
    version: "test",
    task: "obb",
    outputFormat: "raw",
    imgsz: 640,
    gsdM: 0.1,
    classes: { "0": "car" },
    vehicleClasses: { "0": "car" },
    classOffsets: {},
    trainingData: [],
    limitations: [],
  };
  // Hard blocks of 4 px (0.4 m), as the archive services deliver them.
  const size = 200;
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = ((x >> 2) + (y >> 2)) % 2 === 0 ? 40 : 200;
      rgba.set([v, v, v, 255], (y * size + x) * 4);
    }
  }
  const span = (size * manifest.gsdM) / 111_320;
  const flight = (resolutionM: number, archive: boolean): AerialCapture =>
    ({
      rgba,
      width: size,
      height: size,
      bbox: [0, -span / 2, span, span / 2],
      originLon: 0,
      originLat: span / 2,
      lonSpan: span,
      latSpan: span,
      zoom: 20,
      tileCount: 1,
      validTileCount: 1,
      // As the series captures it: an image asked for, not selected.
      candidate: { resolutionM, ...(archive ? { archive: true } : {}) },
    }) as unknown as AerialCapture;

  /** The pixels the model was handed, and the method line of the count. */
  async function seen(
    image: AerialCapture,
    how: "detect" | "detectSweep",
  ): Promise<{ pixels: Uint8ClampedArray; method: string }> {
    const windows: Uint8ClampedArray[] = [];
    const fork = vi.mocked(utilityProcess.fork);
    fork.mockReset();
    fork.mockImplementation(() => {
      const listeners: Array<(message: unknown) => void> = [];
      const answer = (message: unknown): void =>
        queueMicrotask(() => listeners.forEach((l) => l(message)));
      return {
        on(event: string, listener: (message: unknown) => void) {
          if (event === "message") listeners.push(listener);
        },
        postMessage(message: {
          type: string;
          id: string;
          pixels: Uint8ClampedArray;
        }) {
          if (message.type === "init") return answer({ type: "ready" });
          windows.push(message.pixels);
          answer({ type: "result", id: message.id, detections: [] });
        },
      } as never;
    });
    const detector = new OnnxYoloDetector("/models/test.onnx", manifest);
    const result =
      how === "detect"
        ? await detector.detect(image)
        : (await detector.detectSweep(image)).detections[0];
    expect(windows).toHaveLength(1);
    return { pixels: windows[0], method: result.evidence!.method };
  }

  /** Largest step between neighbouring pixels of the middle row. */
  function hardestEdge(pixels: Uint8ClampedArray): number {
    let edge = 0;
    for (let x = 1; x < size; x++) {
      const at = ((size / 2) * size + x) * 4;
      edge = Math.max(edge, Math.abs(pixels[at] - pixels[at - 4]));
    }
    return edge;
  }

  it.each(["detect", "detectSweep"] as const)(
    "smooths the blocks before the model sees them (%s)",
    async (how) => {
      const { pixels, method } = await seen(flight(0.4, true), how);
      expect(hardestEdge(pixels)).toBeLessThan(60);
      expect(pixels[3]).toBe(255);
      expect(method).toContain("coarse archive image smoothed (σ 0.15 m)");
    },
  );

  it("hands every other image to the model unchanged", async () => {
    for (const image of [flight(0.2, true), flight(0.4, false)]) {
      const { pixels, method } = await seen(image, "detect");
      expect(pixels).toEqual(new Uint8ClampedArray(rgba));
      expect(method).not.toContain("smoothed");
    }
  });
});

describe("OnnxYoloDetector without imagery", () => {
  /** A worker that loads and sees no vehicle in any window. */
  function forkEmptyWorker(): ReturnType<typeof vi.fn> {
    const fork = vi.mocked(utilityProcess.fork);
    fork.mockReset();
    fork.mockImplementation(() => {
      const listeners: Array<(message: unknown) => void> = [];
      const answer = (message: unknown): void =>
        queueMicrotask(() => listeners.forEach((l) => l(message)));
      return {
        on(event: string, listener: (message: unknown) => void) {
          if (event === "message") listeners.push(listener);
        },
        postMessage(message: { type: string; id: string }) {
          if (message.type === "init") return answer({ type: "ready" });
          answer({
            type: "result",
            id: message.id,
            inferenceMs: 1,
            detections: [],
          });
        },
      } as never;
    });
    return fork as never;
  }

  // 3 × 3 grey fallback tiles at z15: what an imagery outage leaves after
  // the capture stepped down from z20.
  const [width, height] = [768, 768];
  const grey = {
    rgba: new Uint8Array(width * height * 4).fill(128),
    width,
    height,
    bbox: [7, 51, 7.01, 51.01] as [number, number, number, number],
    originLon: 7,
    originLat: 51.01,
    lonSpan: 0.01,
    latSpan: 0.01,
    zoom: 15,
    requestedZoom: 20,
    tileCount: 9,
    validTileCount: 0,
  };

  it("takes the no-image path when not one tile loaded", async () => {
    // Counting on grey reported a normal "0 vehicles" (boxes: [], read by
    // the boundary as "no vehicles seen") instead of "not seen".
    const fork = forkEmptyWorker();
    const detector = new OnnxYoloDetector(
      "/models/test.onnx",
      LEGACY_VISDRONE_MANIFEST,
    );

    const result = await detector.detect(grey);
    expect(result.vehicleCount).toBe(0);
    expect(result.boxes).toBeUndefined();
    expect(result.evidence?.fallbackUsed).toBe(true);
    expect(result.evidence?.limitations).toContain(
      "9 of 9 image tiles missing (100 % of the image); the vehicle count is likely too low where the image is missing",
    );

    const sweep = await detector.detectSweep(grey);
    for (const detection of sweep.detections) {
      expect(detection.boxes).toBeUndefined();
      expect(detection.evidence?.fallbackUsed).toBe(true);
    }
    expect(fork).not.toHaveBeenCalled();
  });

  it("says when the count was made below the chosen zoom", async () => {
    forkEmptyWorker();
    const detector = new OnnxYoloDetector(
      "/models/test.onnx",
      LEGACY_VISDRONE_MANIFEST,
    );

    const steppedDown: typeof grey = { ...grey, zoom: 19, validTileCount: 5 };
    const result = await detector.detect(steppedDown);
    expect(result.boxes).toEqual([]);
    expect(result.evidence?.fallbackUsed).toBe(false);
    expect(result.evidence?.limitations).toContain(
      "Image captured at z19 instead of the chosen z20 (fewer than half its " +
        "tiles loaded); vehicles are harder to recognise and the count may be too low",
    );
  });
});

describe("captureZoomLimitations", () => {
  it("is empty for a capture at the zoom asked for", () => {
    expect(captureZoomLimitations({ zoom: 20 })).toEqual([]);
    expect(captureZoomLimitations({})).toEqual([]);
  });
});

describe("activeModelId", () => {
  /** A trained model in `<userData>/models`, where the wizard puts it. */
  function installModel(dir: string, bytes: string, sha256?: string): string {
    mkdirSync(join(dir, "models"), { recursive: true });
    const modelPath = join(dir, "models", TRAINED_MODEL_FILENAME);
    writeFileSync(modelPath, bytes);
    const real = createHash("sha256").update(bytes).digest("hex");
    writeFileSync(
      modelPath.replace(".onnx", ".json"),
      JSON.stringify({
        ...LEGACY_VISDRONE_MANIFEST,
        name: "dealer_vehicles",
        sha256: sha256 ?? real,
      }),
    );
    return real;
  }

  it("names the model of the detector in use, not the file on disk now", () => {
    const dir = mkdtempSync(join(tmpdir(), "vehicle-model-active-"));
    vi.mocked(app.getPath).mockReturnValue(dir);
    try {
      resetDetector();
      const first = installModel(dir, "first model bytes");
      expect(activeModelId()).toBe(`dealer_vehicles@${first.slice(0, 12)}`);

      // A new model installed while running counts only after a reset.
      const second = installModel(dir, "second model bytes, longer");
      utimesSync(
        join(dir, "models", TRAINED_MODEL_FILENAME),
        new Date(),
        new Date(Date.now() + 5_000),
      );
      expect(activeModelId()).toBe(`dealer_vehicles@${first.slice(0, 12)}`);
      resetDetector();
      expect(activeModelId()).toBe(`dealer_vehicles@${second.slice(0, 12)}`);
    } finally {
      resetDetector();
      vi.mocked(app.getPath).mockReturnValue("/tmp/dealership-risk-test");
    }
  });

  it("is null when the only model fails its checksum (the stub counts)", () => {
    const dir = mkdtempSync(join(tmpdir(), "vehicle-model-active-"));
    vi.mocked(app.getPath).mockReturnValue(dir);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      resetDetector();
      installModel(dir, "tampered bytes", "0".repeat(64));
      expect(activeModelId()).toBeNull();
    } finally {
      error.mockRestore();
      resetDetector();
      vi.mocked(app.getPath).mockReturnValue("/tmp/dealership-risk-test");
    }
  });
});

describe("coverageLimitations", () => {
  it("names missing tiles and failed windows", () => {
    expect(
      coverageLimitations(
        { validTileCount: 18, tileCount: 20 },
        { failedWindows: 1, windows: 9 },
      ),
    ).toEqual([
      "2 of 20 image tiles missing (10 % of the image); the vehicle count is likely too low where the image is missing",
      "1 of 9 detection windows failed; vehicles there are not counted",
    ]);
  });

  it("is empty for a complete image", () => {
    expect(
      coverageLimitations(
        { validTileCount: 20, tileCount: 20 },
        { failedWindows: 0, windows: 9 },
      ),
    ).toEqual([]);
  });
});

describe("georeferenceCorners", () => {
  const image = {
    originLon: 7,
    originLat: 51.01,
    lonSpan: 0.01,
    latSpan: 0.006,
  };

  it("puts the corners on the same frame as the box center", () => {
    // A car rotated by 30° around pixel (300, 200) of a 1000 × 800 image.
    const corners = boxCorners({
      cx: 300,
      cy: 200,
      w: 40,
      h: 18,
      angle: Math.PI / 6,
    }).map(([x, y]) => [x / 1000, y / 800] as const);
    const geo = georeferenceCorners(corners, image);
    expect(geo).toHaveLength(4);
    const meanLon = geo.reduce((a, [lon]) => a + lon, 0) / 4;
    const meanLat = geo.reduce((a, [, lat]) => a + lat, 0) / 4;
    expect(meanLon).toBeCloseTo(7 + 0.3 * 0.01, 12);
    expect(meanLat).toBeCloseTo(51.01 - 0.25 * 0.006, 12);
  });

  it("flips the image y axis so north stays up", () => {
    const [top, bottom] = georeferenceCorners(
      [
        [0, 0],
        [0, 1],
      ],
      image,
    );
    expect(top[1]).toBeGreaterThan(bottom[1]);
    expect(bottom).toEqual([7, 51.01 - 0.006]);
  });
});
