import { z } from "zod";

/**
 * The hail model files (format "hail-model"): storm catalogue,
 * per-cell frequency table and parameters, exported from the thesis engine.
 * A model can be calibrated on confidential claims, so model files are never
 * committed; the app loads them from the user data folder. Methodology:
 * docs/risk-model.md, "Hail engine".
 */

const ClassMap = z.object({ S: z.number(), M: z.number(), L: z.number() });
const LotTable = z.object({
  "0": z.number(),
  "1-10": z.number(),
  "11-50": z.number(),
  ">50": z.number(),
  /** A new site without a car count: the pooled factor. */
  missing: z.number(),
  /** A portfolio site without a car count. */
  unknown_book: z.number(),
});

/** Relative size of each storm; only in models with `outside_storms`. */
export const STORM_WEIGHT_FILE = "storm_weight.f32";

const LossScatterSchema = z
  .object({
    ratio: z.array(z.number().nonnegative()).min(1).max(5_000),
    weight: z.array(z.number().nonnegative()).min(1).max(5_000),
  })
  .refine((v) => v.ratio.length === v.weight.length, "unequal lengths")
  .refine(
    (v) => v.ratio.every((r, k) => k === 0 || r >= v.ratio[k - 1]),
    "ratio must ascend",
  )
  .refine((v) => {
    const total = v.weight.reduce((a, b) => a + b, 0);
    const mean = v.ratio.reduce((a, r, k) => a + r * v.weight[k], 0);
    return Math.abs(total - 1) < 1e-6 && Math.abs(mean - 1) < 1e-3;
  }, "weights must sum to 1 and the mean ratio must be 1");
export type LossScatter = z.infer<typeof LossScatterSchema>;

export const HailModelManifestSchema = z
  .object({
    format: z.literal("hail-model"),
    /**
     * 2: the model has `severity_lot_size`. 3: it also has `loss_scatter` (and
     * may have `outside_storms`); its severities hold before deductible and
     * maximum payout. A version of the app that does not know a format refuses
     * the model instead of leaving a setting out.
     */
    formatVersion: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    modelVersion: z.string().max(80),
    created: z.string().max(40),
    provenance: z.string().max(2_000).nullable().optional(),
    grid: z.object({
      x0: z.number(),
      y0: z.number(),
      nx: z.number().int().positive().max(5_000),
      ny: z.number().int().positive().max(5_000),
      cell_m: z.number().positive(),
    }),
    counts: z.object({
      templates: z.number().int().positive().max(65_535),
      storms: z.number().int().positive().max(5_000_000),
      seasons: z.number().int().positive().max(65_535),
    }),
    storms_per_season: z.number().positive(),
    shift_sigma_km: z.number().positive(),
    event_rate_per_site_storm: ClassMap,
    background: z.object({
      rate_per_site_day: z.number().nonnegative(),
      season_days: z.number().positive(),
      hazard_exponent: z.number(),
      norm: z.number().positive(),
    }),
    lot_size: z.object({
      bounds: z.tuple([z.number(), z.number(), z.number()]),
      factor: LotTable,
    }),
    f_table: z.object({ S: LotTable, M: LotTable, L: LotTable }),
    severity_eur_per_car_and_event: ClassMap,
    /**
     * How the loss per vehicle changes with the number of vehicles on the lot:
     * × (N / reference_vehicles) ^ exponent, N limited to min..max. The
     * severities above hold at `reference_vehicles`. Absent: the same loss per
     * vehicle for every lot.
     */
    severity_lot_size: z
      .object({
        reference_vehicles: z.number().positive(),
        exponent: z.number().min(-1).max(1),
        min_vehicles: z.number().positive(),
        max_vehicles: z.number().positive(),
      })
      .refine((v) => v.max_vehicles >= v.min_vehicles)
      .optional(),
    /**
     * Scatter of the loss of one hit around its mean: factors `ratio`
     * (ascending, mean 1) with their probabilities `weight`.
     */
    loss_scatter: LossScatterSchema.optional(),
    /**
     * Share of the hits outside every footprint that belongs to a storm of the
     * season; which one is drawn in proportion to `storm_weight.f32`.
     */
    outside_storms: z.object({ share: z.number().min(0).max(1) }).optional(),
    field: z.object({
      sigma2: z.number().nonnegative(),
      range_km: z.number().positive(),
      features: z.number().int().positive().max(1_024),
      log_norm: z.number(),
    }),
    seeds: z.object({
      field: z.number().int().nonnegative(),
      event: z.number().int().nonnegative(),
      background: z.number().int().nonnegative(),
      scatter: z.number().int().nonnegative().optional(),
      outside_storm: z.number().int().nonnegative().optional(),
    }),
    accumulation: z.object({
      exposed_min_bin: z.number().int().min(1).max(6),
      coexposure_cut: z.number().gt(0).lt(1),
      coexposure_max_km: z.number().positive(),
      class_thresholds: z.object({ mid: z.number(), high: z.number() }),
      tail_share_of_seasons: z.number().gt(0).lte(1),
    }),
    defaults: z.object({
      deductible_eur: z.number().nonnegative(),
      max_payout_eur: z.number().positive(),
      hazard_flag_index: z.number().positive(),
    }),
    files: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)),
  })
  .superRefine((m, ctx) => {
    const issue = (message: string): void =>
      ctx.addIssue({ code: "custom", message });
    if ((m.formatVersion === 3) !== (m.loss_scatter != null))
      issue("loss_scatter goes with format version 3, and only with it");
    if (m.loss_scatter && m.seeds.scatter == null)
      issue("loss_scatter needs seeds.scatter");
    if (m.outside_storms && (!m.loss_scatter || m.seeds.outside_storm == null))
      issue("outside_storms needs format version 3 and seeds.outside_storm");
    if (m.outside_storms && !(STORM_WEIGHT_FILE in m.files))
      issue(`outside_storms needs ${STORM_WEIGHT_FILE}`);
  });
export type HailModelManifest = z.infer<typeof HailModelManifestSchema>;

/** File names of a model directory, besides manifest.json. */
export const HAIL_MODEL_FILES = [
  "cells.f32",
  "templates.i8",
  "storm_template.u16",
  "storm_di.i16",
  "storm_dj.i16",
  "storm_season.u16",
  "storm_Z.f64",
  "season_S.f64",
] as const;
export type HailModelFile =
  (typeof HAIL_MODEL_FILES)[number] | typeof STORM_WEIGHT_FILE;

/** The files of this model, besides manifest.json. */
export function hailModelFiles(manifest: HailModelManifest): HailModelFile[] {
  return manifest.outside_storms
    ? [...HAIL_MODEL_FILES, STORM_WEIGHT_FILE]
    : [...HAIL_MODEL_FILES];
}

/** Storms by season with their summed weights, to draw one from a season. */
export interface StormPicker {
  /** Storm indices, seasons ascending, storms ascending within a season. */
  order: Int32Array;
  /** First position of each season in `order` (one more than seasons). */
  start: Int32Array;
  /** Sum of the weights before each position. */
  cumulative: Float64Array;
}

export interface HailModel {
  manifest: HailModelManifest;
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  cellM: number;
  /** Per cell: storms per season in class S, M, L; hazard index. */
  cells: Float32Array;
  /** Hazard bin 0..6 per template and cell (row-major, j * nx + i). */
  templates: Int8Array;
  stormTemplate: Uint16Array;
  stormDi: Int16Array;
  stormDj: Int16Array;
  stormSeason: Uint16Array;
  stormZ: Float64Array;
  seasonS: Float64Array;
  /** Storm indices per template, ascending (the engine's loop order). */
  stormsByTemplate: Int32Array[];
  /** Only with `outside_storms`. */
  stormPicker?: StormPicker;
}

/**
 * The part of the model the λ/p lookup needs: manifest and cell table, no
 * storm catalogue (a few MB instead of the full model).
 */
export type HailGridModel = Pick<
  HailModel,
  "manifest" | "nx" | "ny" | "x0" | "y0" | "cellM" | "cells"
>;

/** Bin 0..6 → class 0 (none), 1 (S), 2 (M), 3 (L). */
export const BIN_TO_CLASS = [0, 1, 1, 1, 1, 2, 3] as const;

function view<T>(
  bytes: Uint8Array,
  ctor: {
    new (buffer: ArrayBuffer, offset: number, length: number): T;
    BYTES_PER_ELEMENT: number;
  },
  expected: number,
  name: string,
): T {
  const size = ctor.BYTES_PER_ELEMENT;
  if (bytes.byteLength !== expected * size)
    throw new Error(
      `hail model: ${name} has ${bytes.byteLength} bytes, expected ${expected * size}`,
    );
  // Copy into an aligned buffer (file buffers need not be aligned).
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new ctor(copy.buffer, 0, expected);
}

/** The lookup part of the model from the manifest and cells.f32. */
export function hailGridFromBuffers(
  manifest: HailModelManifest,
  cells: Uint8Array,
): HailGridModel {
  const { nx, ny } = manifest.grid;
  return {
    manifest,
    nx,
    ny,
    x0: manifest.grid.x0,
    y0: manifest.grid.y0,
    cellM: manifest.grid.cell_m,
    cells: view(cells, Float32Array, nx * ny * 4, "cells"),
  };
}

/**
 * Builds the in-memory model from the manifest and the raw (decompressed)
 * file contents. Little-endian files; checks every array length.
 */
export function hailModelFromBuffers(
  manifest: HailModelManifest,
  files: Partial<Record<HailModelFile, Uint8Array>>,
): HailModel {
  const { nx, ny } = manifest.grid;
  const { templates: nT, storms: nS, seasons } = manifest.counts;
  const nCells = nx * ny;
  const file = (name: HailModelFile): Uint8Array => {
    const bytes = files[name];
    if (!bytes) throw new Error(`hail model: ${name} is missing`);
    return bytes;
  };
  const stormTemplate = view(
    file("storm_template.u16"),
    Uint16Array,
    nS,
    "storm_template",
  );
  const byTemplate: number[][] = Array.from({ length: nT }, () => []);
  for (let e = 0; e < nS; e++) {
    const t = stormTemplate[e];
    if (t >= nT) throw new Error(`hail model: storm ${e} has template ${t}`);
    byTemplate[t].push(e);
  }
  const stormSeason = view(
    file("storm_season.u16"),
    Uint16Array,
    nS,
    "storm_season",
  );
  return {
    manifest,
    nx,
    ny,
    x0: manifest.grid.x0,
    y0: manifest.grid.y0,
    cellM: manifest.grid.cell_m,
    cells: view(file("cells.f32"), Float32Array, nCells * 4, "cells"),
    templates: view(file("templates.i8"), Int8Array, nT * nCells, "templates"),
    stormTemplate,
    stormDi: view(file("storm_di.i16"), Int16Array, nS, "storm_di"),
    stormDj: view(file("storm_dj.i16"), Int16Array, nS, "storm_dj"),
    stormSeason,
    stormZ: view(file("storm_Z.f64"), Float64Array, nS, "storm_Z"),
    seasonS: view(file("season_S.f64"), Float64Array, seasons, "season_S"),
    stormsByTemplate: byTemplate.map((a) => Int32Array.from(a)),
    ...(manifest.outside_storms
      ? {
          stormPicker: stormPicker(
            stormSeason,
            view(file(STORM_WEIGHT_FILE), Float32Array, nS, "storm_weight"),
            seasons,
          ),
        }
      : {}),
  };
}

function stormPicker(
  stormSeason: Uint16Array,
  weight: Float32Array,
  seasons: number,
): StormPicker {
  const start = new Int32Array(seasons + 1);
  for (const s of stormSeason) {
    if (s >= seasons) throw new Error(`hail model: storm in season ${s}`);
    start[s + 1]++;
  }
  for (let s = 0; s < seasons; s++) start[s + 1] += start[s];
  const next = start.slice();
  const order = new Int32Array(stormSeason.length);
  for (let e = 0; e < stormSeason.length; e++)
    order[next[stormSeason[e]]++] = e;
  const cumulative = new Float64Array(order.length + 1);
  for (let k = 0; k < order.length; k++) {
    const w = weight[order[k]];
    if (!(w >= 0)) throw new Error("hail model: negative storm weight");
    cumulative[k + 1] = cumulative[k] + w;
  }
  return { order, start, cumulative };
}

type Typed =
  | Float32Array
  | Float64Array
  | Int8Array
  | Int16Array
  | Int32Array
  | Uint16Array;

function shared<T extends Typed>(a: T): T {
  const ctor = a.constructor as new (buffer: SharedArrayBuffer) => T;
  const out = new ctor(new SharedArrayBuffer(a.byteLength));
  out.set(a as never);
  return out;
}

/**
 * The model with every array in shared memory, so worker threads can use one
 * copy (structured clone shares SharedArrayBuffers instead of copying them).
 */
export function shareHailModel(model: HailModel): HailModel {
  return {
    ...model,
    cells: shared(model.cells),
    templates: shared(model.templates),
    stormTemplate: shared(model.stormTemplate),
    stormDi: shared(model.stormDi),
    stormDj: shared(model.stormDj),
    stormSeason: shared(model.stormSeason),
    stormZ: shared(model.stormZ),
    seasonS: shared(model.seasonS),
    stormsByTemplate: model.stormsByTemplate.map(shared),
    ...(model.stormPicker
      ? {
          stormPicker: {
            order: shared(model.stormPicker.order),
            start: shared(model.stormPicker.start),
            cumulative: shared(model.stormPicker.cumulative),
          },
        }
      : {}),
  };
}
