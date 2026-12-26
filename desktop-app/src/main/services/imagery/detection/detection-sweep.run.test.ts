/**
 * Threshold sweep of a vehicle model through the app's own window inference
 * (`inferWindowSweep`: letterbox, decoding, per-class offsets, size filter,
 * hard NMS) on the held-out validation tiles of `training/`. This is the
 * number a manifest's `defaultConfidence` and the best seed are chosen from
 * (docs/detection-benchmark.md, "Model default threshold"). The model runs
 * once per window for all thresholds. It reads local, git-ignored training
 * data and is skipped unless DETECTION_SWEEP_MODEL is set:
 *
 *   DETECTION_SWEEP_MODEL=../training/export/dealer_vehicles.onnx \
 *   DETECTION_SWEEP_TILES=../training/data/dataset \
 *   DETECTION_SWEEP_JSON=/tmp/sweep.json npm run benchmark:detection
 *
 * The number that counts is "mosaic", the app's path: the n×n tiles of a site
 * are stitched into one image, cut into the detector's overlapping windows
 * (`planCrops`, `windowStride`) and merged with the mosaic NMS, so a vehicle on
 * a tile seam is counted once; its ground truth joins the clipped labels of
 * such a vehicle (`countMosaicLabels`). The boundary clip and roof mask are not
 * applied, so the in-app count can be a little lower. Every MAE comes with a
 * seeded 90 % bootstrap interval over sites. In the JSON the top level and
 * `mosaic` hold these numbers; `tiles` holds a diagnostic that runs each
 * 640 px tile on its own, as the model saw it in training, and must not be
 * compared with them.
 *
 * DETECTION_SWEEP_SPLIT picks the dataset split (`val`, default, or `test`).
 * The test sites are sealed: `test` also needs DETECTION_SWEEP_OPEN_TEST=1,
 * which training/release_candidate.py sets after its own checks and records
 * in the test ledger. DETECTION_SWEEP_THRESHOLDS is a comma-separated list of
 * base confidences. The JSON carries the per-site counts (`perSite`), which
 * training/app_benchmark.py turns into the relative metrics of the evaluation
 * protocol (training/stats.py).
 */
import { readdirSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { describe, expect, it } from "vitest";
import {
  bootstrapMaeInterval,
  countMosaicLabels,
  evaluateDetectionBenchmark,
  type DetectionBenchmarkSample,
  type TileLabel,
} from "../detection-benchmark";
import { parseVehicleModelManifest } from "@shared/model-manifest";
import { inferWindowSweep } from "./onnx-infer";
import {
  keptAt,
  nmsOptionsFor,
  nmsSweep,
  planCrops,
  resampleFactor,
  windowStride,
  type SweepCandidate,
} from "./yolo";

const modelPath = process.env.DETECTION_SWEEP_MODEL;
const DEFAULT_THRESHOLDS = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6];
const THRESHOLDS = (process.env.DETECTION_SWEEP_THRESHOLDS ?? "")
  .split(",")
  .map((t) => Number(t.trim()))
  .filter((t) => t > 0 && t < 1);
if (THRESHOLDS.length === 0) THRESHOLDS.push(...DEFAULT_THRESHOLDS);
const SPLIT = process.env.DETECTION_SWEEP_SPLIT === "test" ? "test" : "val";
const TEST_OPENED = process.env.DETECTION_SWEEP_OPEN_TEST === "1";

/** Ground resolution of the training tiles (`TARGET_GSD_M`, training/common.py). */
const TILE_GSD_M = 0.1;

describe.skipIf(!modelPath)("detection threshold sweep (local data)", () => {
  it(
    "counts vehicles per held-out site at each base confidence",
    async () => {
      if (SPLIT === "test" && !TEST_OPENED) {
        throw new Error(
          "the test sites are sealed: score them with training/release_candidate.py",
        );
      }
      const ort = await import("onnxruntime-node");
      const sharp = (await import("sharp")).default;
      const model = resolve(modelPath!);
      const manifest = parseVehicleModelManifest(
        JSON.parse(readFileSync(model.replace(/\.onnx$/, ".json"), "utf8")),
      );
      if (!manifest) throw new Error(`no valid manifest next to ${model}`);
      // Like the detector, bring the 0.10 m/px tiles to the model's resolution.
      const factor = resampleFactor(TILE_GSD_M, manifest.gsdM);
      const metersPerPixel = TILE_GSD_M / factor;
      const session = await ort.InferenceSession.create(model, {
        executionProviders: ["cpu"],
      });
      const dataset = resolve(
        process.env.DETECTION_SWEEP_TILES ?? "../training/data/dataset",
      );
      const imageDir = join(dataset, "images", SPLIT);
      const labelDir = join(dataset, "labels", SPLIT);
      const tiles = readdirSync(imageDir)
        .filter((f) => f.endsWith(".jpg"))
        .sort();
      expect(tiles.length).toBeGreaterThan(0);

      const expected = new Map<string, number>();
      const predicted = new Map<number, Map<string, number>>(
        THRESHOLDS.map((t) => [t, new Map()]),
      );
      const siteTiles = new Map<
        string,
        Array<{ row: number; col: number; file: string }>
      >();
      const siteLabels = new Map<string, TileLabel[]>();
      for (const file of tiles) {
        const stem = file.replace(/\.jpg$/, "");
        const site = stem.split("__")[0];
        if (/neg/.test(site)) continue; // hard negatives: no count metric
        const lines = readFileSync(join(labelDir, `${stem}.txt`), "utf8")
          .split("\n")
          .filter((l) => l.trim());
        expected.set(site, (expected.get(site) ?? 0) + lines.length);
        const cell = /__(\d+)_(\d+)$/.exec(stem);
        if (cell) {
          const row = Number(cell[1]);
          const col = Number(cell[2]);
          siteTiles.set(site, [
            ...(siteTiles.get(site) ?? []),
            { row, col, file },
          ]);
          siteLabels.set(site, [
            ...(siteLabels.get(site) ?? []),
            ...lines.map((line) => ({
              row,
              col,
              corners: line.trim().split(/\s+/).slice(1).map(Number),
            })),
          ]);
        }

        const tile = sharp(join(imageDir, file));
        if (factor !== 1) {
          const size = Math.round(640 * factor);
          tile.resize(size, size, { fit: "fill", kernel: "lanczos3" });
        }
        const { data, info } = await tile
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        const detections = await inferWindowSweep(
          ort,
          session,
          manifest,
          {
            pixels: new Uint8ClampedArray(data),
            width: info.width,
            height: info.height,
            confidenceThreshold: 0, // unused in a sweep
            metersPerPixel,
          },
          THRESHOLDS,
        );
        THRESHOLDS.forEach((threshold, i) => {
          const counts = predicted.get(threshold)!;
          const found = detections.filter((d) => keptAt(d, i)).length;
          counts.set(site, (counts.get(site) ?? 0) + found);
        });
      }

      // The app's path: one mosaic per site, sliced and merged like the
      // detector does it. Only complete n×n grids qualify.
      const mosaicExpected = new Map<string, number>();
      const mosaicPredicted = new Map<number, Map<string, number>>(
        THRESHOLDS.map((t) => [t, new Map()]),
      );
      const tilePx = 640;
      for (const [site, tiles] of siteTiles) {
        const n = Math.max(...tiles.map((t) => Math.max(t.row, t.col))) + 1;
        if (tiles.length !== n * n) continue;
        mosaicExpected.set(site, countMosaicLabels(siteLabels.get(site) ?? []));
        const fullWidth = n * tilePx;
        const width = Math.round(fullWidth * factor);
        const { data: stitched } = await sharp({
          create: {
            width: fullWidth,
            height: fullWidth,
            channels: 4,
            background: { r: 128, g: 128, b: 128, alpha: 1 },
          },
        })
          .composite(
            tiles.map((t) => ({
              input: join(imageDir, t.file),
              left: t.col * tilePx,
              top: t.row * tilePx,
            })),
          )
          .raw()
          .toBuffer({ resolveWithObject: true });
        const mosaic =
          factor === 1
            ? stitched
            : await sharp(stitched, {
                raw: { width: fullWidth, height: fullWidth, channels: 4 },
              })
                .resize(width, width, { fit: "fill", kernel: "lanczos3" })
                .raw()
                .toBuffer();
        const window = manifest.imgsz;
        const crops = planCrops(
          width,
          width,
          window,
          windowStride(window, metersPerPixel),
        );
        const candidates: SweepCandidate[] = [];
        for (const c of crops) {
          const crop = new Uint8ClampedArray(c.w * c.h * 4);
          for (let y = 0; y < c.h; y++) {
            const from = ((c.cropY + y) * width + c.cropX) * 4;
            crop.set(mosaic.subarray(from, from + c.w * 4), y * c.w * 4);
          }
          const detections = await inferWindowSweep(
            ort,
            session,
            manifest,
            {
              pixels: crop,
              width: c.w,
              height: c.h,
              confidenceThreshold: 0, // unused in a sweep
              metersPerPixel,
            },
            THRESHOLDS,
          );
          for (const d of detections) {
            candidates.push({ ...d, cx: d.cx + c.cropX, cy: d.cy + c.cropY });
          }
        }
        const kept = nmsSweep(candidates, nmsOptionsFor(manifest.task));
        THRESHOLDS.forEach((threshold, i) => {
          mosaicPredicted
            .get(threshold)!
            .set(site, kept.filter((d) => keptAt(d, i)).length);
        });
      }

      const score = (
        truth: Map<string, number>,
        counted: Map<number, Map<string, number>>,
      ): Array<{
        conf: number;
        mae: number;
        wape: number;
        maeInterval: { low: number; high: number };
        bias: number;
        within10: number;
      }> => {
        const ids = [...truth.keys()].sort();
        const vehicles = ids.reduce((sum, s) => sum + truth.get(s)!, 0);
        return THRESHOLDS.map((threshold) => {
          const counts = counted.get(threshold)!;
          const samples: DetectionBenchmarkSample[] = ids.map((id) => ({
            id,
            expectedCount: truth.get(id)!,
            predictedCount: counts.get(id) ?? 0,
          }));
          const result = evaluateDetectionBenchmark(
            samples,
            `training-${SPLIT}`,
          );
          const bias =
            samples.reduce(
              (s, x) => s + x.predictedCount - x.expectedCount,
              0,
            ) / (vehicles || 1);
          const absolute = samples.reduce(
            (s, x) => s + Math.abs(x.predictedCount - x.expectedCount),
            0,
          );
          return {
            conf: threshold,
            mae: result.countMae,
            wape: Math.round((absolute / (vehicles || 1)) * 10_000) / 10_000,
            maeInterval: bootstrapMaeInterval(samples),
            bias: Math.round(bias * 10_000) / 10_000,
            within10: result.within10PctRate,
          };
        });
      };
      const sites = [...expected.keys()].sort();
      const total = sites.reduce((sum, s) => sum + expected.get(s)!, 0);
      const rows = score(expected, predicted);
      const mosaicRows = score(mosaicExpected, mosaicPredicted);
      const mosaicVehicles = [...mosaicExpected.values()].reduce(
        (a, b) => a + b,
        0,
      );

      const perSite = (
        truth: Map<string, number>,
        counted: Map<number, Map<string, number>>,
      ): Record<
        string,
        { expected: number; predicted: Record<string, number> }
      > =>
        Object.fromEntries(
          [...truth.keys()].sort().map((id) => [
            id,
            {
              expected: truth.get(id)!,
              predicted: Object.fromEntries(
                THRESHOLDS.map((t) => [
                  String(t),
                  counted.get(t)!.get(id) ?? 0,
                ]),
              ),
            },
          ]),
        );

      const show = (title: string, table: typeof rows): void => {
        console.log(title);
        console.table(
          table.map((r) => ({
            conf: r.conf.toFixed(2),
            MAE: r.mae.toFixed(1),
            "90 % interval": `${r.maeInterval.low.toFixed(1)}–${r.maeInterval.high.toFixed(1)}`,
            WAPE: `${(r.wape * 100).toFixed(1)} %`,
            bias: `${(r.bias * 100).toFixed(1)} %`,
            "within 10 %": `${Math.round(r.within10 * 100)} %`,
          })),
        );
      };
      show(
        `mosaic (app pipeline): ${mosaicExpected.size} sites, ${mosaicVehicles} vehicles`,
        mosaicRows,
      );
      show(
        `single tiles (diagnostic only): ${sites.length} sites, ${total} labelled boxes`,
        rows,
      );
      const mosaic = {
        sites: mosaicExpected.size,
        vehicles: mosaicVehicles,
        thresholds: mosaicRows,
        perSite: perSite(mosaicExpected, mosaicPredicted),
      };
      if (process.env.DETECTION_SWEEP_JSON) {
        writeFileSync(
          process.env.DETECTION_SWEEP_JSON,
          JSON.stringify(
            {
              pipeline: "app-inferWindow",
              metric: "app-mosaic",
              split: SPLIT,
              run: process.env.DETECTION_SWEEP_RUN ?? null,
              model: manifest.name,
              version: manifest.version,
              sha256: manifest.sha256 ?? null,
              date: new Date().toISOString(),
              ...mosaic,
              mosaic: { pipeline: "app-mosaic-windows-nms", ...mosaic },
              tiles: {
                pipeline: "app-single-tiles",
                sites: sites.length,
                vehicles: total,
                thresholds: rows,
                perSite: perSite(expected, predicted),
              },
            },
            null,
            1,
          ),
        );
      }
      expect(rows).toHaveLength(THRESHOLDS.length);
      expect(mosaicExpected.size).toBeGreaterThan(0);
    },
    30 * 60 * 1000,
  );
});
