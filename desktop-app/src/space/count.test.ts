import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as ort from "onnxruntime-node";
import { describe, expect, it } from "vitest";
import release from "@shared/model-release.json";
import {
  countVehicles,
  MAX_SIDE_PX,
  parseScale,
  planImage,
  suspiciousLength,
  type Pixels,
} from "./count";
import { MANIFEST, MODEL_SHA256, MODEL_URL } from "./model";

const N = 8400;

/** A model that finds each vehicle of a scene whose centre lies in the window. */
function fakeRuntime(vehicles: { x: number; y: number }[]): {
  runtime: typeof ort;
  session: ort.InferenceSession;
  runs: () => number;
} {
  let runs = 0;
  class Tensor {
    constructor(
      readonly type: string,
      readonly data: Float32Array,
      readonly dims: number[],
    ) {}
  }
  const session = {
    inputNames: ["images"],
    outputNames: ["output0"],
    // The red channel of the window's first pixel holds the window's column,
    // the green one its row (see `scene`), in steps of 32 px.
    run: async ({ images }: { images: Tensor }) => {
      runs++;
      const plane = 640 * 640;
      const left = Math.round(images.data[0] * 255) * 32;
      const top = Math.round(images.data[plane] * 255) * 32;
      const data = new Float32Array(6 * N);
      vehicles.forEach((v, i) => {
        const [x, y] = [v.x - left, v.y - top];
        if (x < 0 || y < 0 || x >= 640 || y >= 640) return;
        [x, y, 20, 45, 0.9, 0].forEach((value, row) => {
          data[row * N + i] = value;
        });
      });
      return { output0: new Tensor("float32", data, [1, 6, N]) };
    },
  };
  return {
    runtime: { Tensor } as unknown as typeof ort,
    session: session as unknown as ort.InferenceSession,
    runs: () => runs,
  };
}

function scene(width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data[(y * width + x) * 4] = Math.floor(x / 32);
      data[(y * width + x) * 4 + 1] = Math.floor(y / 32);
    }
  }
  return { data, width, height };
}

describe("vehicle counter (browser demo)", () => {
  it("uses the model the app pins, with the pinned manifest", () => {
    const pinned = (name: string): string | undefined =>
      release.files.find((f) => f.name === name)?.sha256;
    // Git may check the file out with CRLF on Windows.
    const manifest = readFileSync(
      join(__dirname, "dealer_vehicles.json"),
      "utf-8",
    ).replaceAll("\r\n", "\n");
    expect(createHash("sha256").update(manifest).digest("hex")).toBe(
      pinned("dealer_vehicles.json"),
    );
    expect(MODEL_SHA256).toBe(pinned("dealer_vehicles.onnx"));
    expect(MANIFEST.sha256).toBe(MODEL_SHA256);
    expect(MODEL_URL).toContain(`/resolve/${release.huggingFace.revision}/`);
  });

  it("counts a vehicle seen in several windows once, at its place", async () => {
    // 1088 px: windows start at 0 and 448, so the middle is seen four times.
    const vehicles = [
      { x: 100, y: 100 },
      { x: 544, y: 544 },
      { x: 1000, y: 900 },
    ];
    const { runtime, session, runs } = fakeRuntime(vehicles);
    const steps: string[] = [];
    const found = await countVehicles(
      runtime,
      session,
      MANIFEST,
      scene(1088, 1088),
      0.1,
      (done, total) => steps.push(`${done}/${total}`),
    );
    expect(runs()).toBe(4);
    expect(steps).toEqual(["0/4", "1/4", "2/4", "3/4", "4/4"]);
    expect(found.map((v) => [v.cx, v.cy]).sort((a, b) => a[0] - b[0])).toEqual(
      vehicles.map((v) => [v.x, v.y]),
    );
  });

  it("brings the image to the model's scale and refuses one that is too large", () => {
    expect(planImage(640, 320, 10, MANIFEST)).toMatchObject({
      width: 640,
      height: 320,
      factor: 1,
      tooLarge: false,
    });
    const coarse = planImage(500, 500, 20, MANIFEST);
    expect(coarse.width).toBe(1000);
    expect(coarse.metersPerPixel).toBeCloseTo(0.1);
    expect(planImage(MAX_SIDE_PX, 10, 10, MANIFEST).tooLarge).toBe(false);
    expect(planImage(MAX_SIDE_PX + 1, 10, 10, MANIFEST).tooLarge).toBe(true);
  });

  it("reads the scale with a point or a comma, within the range", () => {
    expect(parseScale("10")).toBe(10);
    expect(parseScale(" 12,5 ")).toBe(12.5);
    for (const bad of ["", " ", "abc", "4", "26", "-10", "Infinity"]) {
      expect(parseScale(bad)).toBeNull();
    }
  });

  it("points out vehicles too long or too short for the scale", () => {
    const cars = (length: number): { w: number; h: number }[] =>
      Array.from({ length: 9 }, () => ({ w: length, h: 20 }));
    expect(suspiciousLength(cars(46), 0.1)).toBeNull();
    expect(suspiciousLength(cars(46), 0.2)).toBeCloseTo(9.2);
    expect(suspiciousLength(cars(46), 0.05)).toBeCloseTo(2.3);
    expect(suspiciousLength(cars(46).slice(0, 4), 0.2)).toBeNull();
  });
});
