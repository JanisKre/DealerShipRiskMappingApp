/**
 * Writes every box the app's pipeline finds on the validation sites, for one
 * or more views of each site (`count-views.ts`). training/rescore.py calls it
 * and does the scoring: the boxes depend on the model and the images only, so
 * corrected labels need no new model run. Skipped unless DETECTION_BOXES_MODEL
 * is set:
 *
 *   DETECTION_BOXES_MODEL=…/dealer_vehicles.onnx \
 *   DETECTION_BOXES_TILES=…/dataset/images/val \
 *   DETECTION_BOXES_JSON=/tmp/boxes.json \
 *   DETECTION_BOXES_VIEWS=r0,r90 npm run benchmark:detection:boxes
 *
 * The path is the one of `detection-sweep.run.test.ts` ("mosaic"): stitched
 * tiles, resampled to the model's resolution, overlapping windows, NMS per
 * window and across windows. Boxes are written from FLOOR upwards. For a model
 * without class offsets, those with a score of at least t are exactly the
 * boxes the app counts at t; a model with offsets is refused.
 *
 * Only a folder of validation or training tiles is read; sites listed in
 * DETECTION_BOXES_SEALED (the test sites) stop the run, and so does any tile of
 * the sealed test set (T001 …, training/sealed.py). Only sealed_score.py, which
 * scores a release once, sets DETECTION_BOXES_OPEN_SEALED=1.
 */
import { readdirSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { performance } from "perf_hooks";
import { describe, expect, it } from "vitest";
import { parseVehicleModelManifest } from "@shared/model-manifest";
import { fromView, parseView, viewCrops, viewImage } from "./count-views";
import { inferWindow } from "./onnx-infer";
import {
  nms,
  nmsOptionsFor,
  resampleFactor,
  windowStride,
  type VehicleCandidate,
} from "./yolo";

const modelPath = process.env.DETECTION_BOXES_MODEL;
const TILE_GSD_M = 0.1;
const TILE_PX = 640;
const FLOOR = 0.05;

/** The neutral names of the sealed test set, as in training/common.py. */
const SEALED_SITE = /^T\d{3}$/;

const listed = (value: string | undefined): string[] =>
  (value ?? "").split(",").filter(Boolean);

describe.skipIf(!modelPath)("vehicle boxes per site and view", () => {
  it(
    "writes the boxes",
    async () => {
      const ort = await import("onnxruntime-node");
      const sharp = (await import("sharp")).default;
      const model = resolve(modelPath!);
      const manifest = parseVehicleModelManifest(
        JSON.parse(readFileSync(model.replace(/\.onnx$/, ".json"), "utf8")),
      );
      if (!manifest) throw new Error(`no valid manifest next to ${model}`);
      if (Object.values(manifest.classOffsets).some((offset) => offset !== 0)) {
        throw new Error("a model with class offsets needs one run per level");
      }
      const views = listed(process.env.DETECTION_BOXES_VIEWS ?? "r0");
      const factor = resampleFactor(TILE_GSD_M, manifest.gsdM);
      const metersPerPixel = TILE_GSD_M / factor;
      const session = await ort.InferenceSession.create(model, {
        executionProviders: ["cpu"],
      });
      const folder = resolve(process.env.DETECTION_BOXES_TILES!);
      const sealed = new Set(listed(process.env.DETECTION_BOXES_SEALED));
      const only = new Set(listed(process.env.DETECTION_BOXES_SITES));
      const openSealed = process.env.DETECTION_BOXES_OPEN_SEALED === "1";
      const sites = new Map<
        string,
        Array<{ row: number; col: number; file: string }>
      >();
      for (const file of readdirSync(folder).sort()) {
        // Copies (`…__lr.jpg`) and seam crops (`…__s0_1.jpg`) do not match.
        const cell = /^(.+?)__(\d+)_(\d+)\.jpg$/.exec(file);
        if (!cell || /neg/.test(cell[1])) continue;
        if (SEALED_SITE.test(cell[1]) && !openSealed) {
          throw new Error("a tile of the sealed test set is in there");
        }
        if (only.size > 0 && !only.has(cell[1])) continue;
        if (sealed.has(cell[1])) throw new Error("a sealed site is in there");
        sites.set(cell[1], [
          ...(sites.get(cell[1]) ?? []),
          { row: Number(cell[2]), col: Number(cell[3]), file },
        ]);
      }
      expect(sites.size).toBeGreaterThan(0);

      const boxes: Record<string, Record<string, number[][]>> = {};
      const timing: Record<string, { ms: number; windows: number }> = {};
      for (const view of views) {
        boxes[view] = {};
        timing[view] = { ms: 0, windows: 0 };
      }
      const round = (value: number, digits: number): number =>
        Number(value.toFixed(digits));
      for (const [site, tiles] of sites) {
        const n = Math.max(...tiles.map((t) => Math.max(t.row, t.col))) + 1;
        if (tiles.length !== n * n) continue;
        const full = n * TILE_PX;
        const size = Math.round(full * factor);
        const stitched = await sharp({
          create: {
            width: full,
            height: full,
            channels: 4,
            background: { r: 128, g: 128, b: 128, alpha: 1 },
          },
        })
          .composite(
            tiles.map((t) => ({
              input: join(folder, t.file),
              left: t.col * TILE_PX,
              top: t.row * TILE_PX,
            })),
          )
          .raw()
          .toBuffer();
        const mosaic =
          factor === 1
            ? stitched
            : await sharp(stitched, {
                raw: { width: full, height: full, channels: 4 },
              })
                .resize(size, size, { fit: "fill", kernel: "lanczos3" })
                .raw()
                .toBuffer();
        for (const name of views) {
          const view = parseView(name);
          const started = performance.now();
          const seen = viewImage(
            { data: mosaic, width: size, height: size },
            view,
          );
          const candidates: VehicleCandidate[] = [];
          const crops = viewCrops(
            seen.width,
            seen.height,
            manifest.imgsz,
            windowStride(manifest.imgsz, metersPerPixel),
            view,
          );
          for (const c of crops) {
            const pixels = new Uint8ClampedArray(c.w * c.h * 4);
            for (let y = 0; y < c.h; y++) {
              const from = ((c.cropY + y) * seen.width + c.cropX) * 4;
              pixels.set(seen.data.subarray(from, from + c.w * 4), y * c.w * 4);
            }
            const found = await inferWindow(ort, session, manifest, {
              pixels,
              width: c.w,
              height: c.h,
              confidenceThreshold: FLOOR,
              metersPerPixel,
            });
            for (const d of found) {
              candidates.push({ ...d, cx: d.cx + c.cropX, cy: d.cy + c.cropY });
            }
          }
          const kept = nms(candidates, nmsOptionsFor(manifest.task));
          timing[name].ms += performance.now() - started;
          timing[name].windows += crops.length;
          boxes[name][site] = kept.map((d) => {
            const b = fromView(d, view, size, size);
            return [
              round(b.cx / factor, 2),
              round(b.cy / factor, 2),
              round(b.w / factor, 2),
              round(b.h / factor, 2),
              round(b.angle, 5),
              round(b.score, 7),
            ];
          });
        }
      }
      writeFileSync(
        process.env.DETECTION_BOXES_JSON!,
        JSON.stringify({
          pipeline: "app-mosaic-boxes",
          model: manifest.name,
          version: manifest.version,
          sha256: manifest.sha256 ?? null,
          imgsz: manifest.imgsz,
          gsdM: manifest.gsdM,
          floor: FLOOR,
          date: new Date().toISOString(),
          sites: Object.keys(boxes[views[0]]).length,
          timing: Object.fromEntries(
            Object.entries(timing).map(([k, t]) => [
              k,
              { ms: Math.round(t.ms), windows: t.windows },
            ]),
          ),
          views: boxes,
        }),
      );
    },
    3 * 60 * 60 * 1000,
  );
});
