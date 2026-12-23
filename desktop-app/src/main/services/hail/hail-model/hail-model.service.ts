import {
  app,
  dialog,
  utilityProcess,
  type BrowserWindow,
  type OpenDialogOptions,
  type UtilityProcess,
} from "electron";
import { copyFile, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  HailAssessmentResultSchema,
  HailPortfolioSummarySchema,
  type HailAssessmentResult,
  type HailModelStatus,
  type HailPortfolioSummary,
  type HailProgress,
} from "@shared/hail-engine/contract";
import { hailFrequency } from "@shared/hail-engine/frequency";
import type { HailGridModel } from "@shared/hail-engine/model";
import { prepareSite, type HailSiteInput } from "@shared/hail-engine/sites";
import { HAIL_MODEL_DISK_FILES, loadHailGrid, loadHailModel } from "./load";
import { DomainError } from "@shared/domain-errors";
import type { HailModelLookup } from "../../analysis/risk/financial-loss";

/**
 * The hail model (methods: docs/risk-model.md, "Hail engine"). Its files
 * can be calibrated on confidential data and are never shipped with the app; a user
 * installs them from a folder into `userData/hail-model`. The main process
 * keeps only the cell table for the λ/p lookup in the EAL; the storm
 * simulation for accumulation runs in the hail engine utilityProcess.
 */

export function hailModelDir(): string {
  return join(app.getPath("userData"), "hail-model");
}

function hailCacheDir(): string {
  return join(app.getPath("userData"), "hail-model-cache");
}

let grid: Promise<HailGridModel | null> | null = null;
let gridError: string | null = null;

function isMissing(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The reason stays in the English sentence, for the log. */
function invalidModel(cause: unknown): DomainError {
  return new DomainError("HAIL_MODEL_INVALID", message(cause));
}

function engineStopped(sentence: string): DomainError {
  return new DomainError("HAIL_ENGINE_STOPPED", sentence);
}

function getGrid(): Promise<HailGridModel | null> {
  grid ??= Promise.resolve()
    .then(() => loadHailGrid(hailModelDir()))
    .then((g) => {
      gridError = null;
      return g;
    })
    .catch((err: unknown) => {
      // No model installed is the normal case, not an error.
      gridError = isMissing(err) ? null : message(err);
      if (gridError) console.warn("Hail model could not be loaded:", err);
      return null;
    });
  return grid;
}

export async function hailModelStatus(): Promise<HailModelStatus> {
  const g = await getGrid();
  const m = g?.manifest;
  return {
    installed: g != null,
    directory: hailModelDir(),
    modelVersion: m?.modelVersion ?? null,
    created: m?.created ?? null,
    provenance: m?.provenance ?? null,
    storms: m?.counts.storms ?? null,
    seasons: m?.counts.seasons ?? null,
    error: gridError,
  };
}

/**
 * λ_z, the class shares p and the severities S at a location for a lot with
 * `vehicles` cars (null: unknown). Null without an installed model.
 */
export async function hailModelLookup(
  lat: number,
  lon: number,
  vehicles: number | null,
): Promise<HailModelLookup | null> {
  const g = await getGrid();
  if (!g) return null;
  const site = prepareSite(
    g,
    { id: "lookup", lat, lon, outdoorVehicles: vehicles },
    "new",
  );
  const f = hailFrequency(g, site);
  return {
    modelVersion: g.manifest.modelVersion,
    site: f
      ? { ...f, severityEur: g.manifest.severity_eur_per_car_and_event }
      : null,
  };
}

/**
 * Asks for a model folder, verifies every file against the manifest's
 * checksums and replaces the installed model. Null when cancelled; throws
 * when the folder is not a valid model.
 */
export async function installHailModel(
  win: BrowserWindow | null,
): Promise<HailModelStatus | null> {
  const options: OpenDialogOptions = {
    properties: ["openDirectory"],
  };
  const { canceled, filePaths } = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options);
  if (canceled || filePaths.length === 0) return null;
  const source = filePaths[0];
  await loadHailModel(source).catch((err: unknown) => {
    throw invalidModel(err);
  });
  const target = hailModelDir();
  const staging = `${target}.staging`;
  const previous = `${target}.previous`;
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  for (const name of HAIL_MODEL_DISK_FILES)
    await copyFile(join(source, name), join(staging, name));
  // The copies are checked again before they replace the installed model.
  await loadHailModel(staging);
  await rm(previous, { recursive: true, force: true });
  await rename(target, previous).catch((err: unknown) => {
    if (!isMissing(err)) throw err;
  });
  await rename(staging, target);
  await rm(previous, { recursive: true, force: true });
  resetHailEngine();
  return hailModelStatus();
}

// --- Hail engine worker -------------------------------------------------------

type WorkerMessage =
  | { type: "ready"; modelVersion: string }
  | { type: "error"; error: string }
  | { type: "progress"; id: string; done: number; total: number }
  | { type: "result"; id: string; result?: unknown; error?: string };

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  onProgress?: (p: HailProgress) => void;
}

/** Heap of the engine process: a large book's exposure lists need room. */
const HAIL_ENGINE_HEAP_MB = 4096;

let proc: UtilityProcess | null = null;
let ready: Promise<void> | null = null;
const pending = new Map<string, Pending>();
let seq = 0;

function startEngine(): Promise<void> {
  if (ready) return ready;
  ready = new Promise<void>((resolve, reject) => {
    const child = utilityProcess.fork(
      join(__dirname, "hail-engine.worker.cjs"),
      [],
      {
        serviceName: "Hail engine",
        execArgv: [`--max-old-space-size=${HAIL_ENGINE_HEAP_MB}`],
      },
    );
    proc = child;
    let initialized = false;
    child.on("message", (msg: WorkerMessage) => {
      if (msg.type === "ready") {
        initialized = true;
        resolve();
      } else if (msg.type === "error") {
        if (!initialized) reject(invalidModel(msg.error));
      } else if (msg.type === "progress") {
        pending.get(msg.id)?.onProgress?.({ done: msg.done, total: msg.total });
      } else if (msg.type === "result") {
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        if (msg.error != null) entry.reject(new Error(msg.error));
        else entry.resolve(msg.result);
      }
    });
    child.on("exit", (code) => {
      if (proc === child) {
        proc = null;
        ready = null;
      }
      if (!initialized)
        reject(
          engineStopped(`Hail engine exited (${code}) before it was ready`),
        );
      for (const entry of pending.values())
        entry.reject(engineStopped(`Hail engine exited (${code})`));
      pending.clear();
    });
    child.postMessage({
      type: "init",
      modelDir: hailModelDir(),
      cacheDir: hailCacheDir(),
    });
  });
  // A failed start is retried on the next request, not cached.
  ready.catch(() => {
    ready = null;
    proc?.kill();
    proc = null;
  });
  return ready;
}

async function request(
  msg: { type: "portfolio" | "assess" } & Record<string, unknown>,
  onProgress?: (p: HailProgress) => void,
): Promise<unknown> {
  if (!(await getGrid()))
    throw gridError
      ? invalidModel(gridError)
      : new DomainError("HAIL_MODEL_MISSING", "No hail model is installed");
  await startEngine();
  const id = `${seq++}`;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    proc!.postMessage({ ...msg, id });
  });
}

/** Storm-based accumulation of the existing portfolio. */
export async function hailPortfolio(
  sites: HailSiteInput[],
  onProgress?: (p: HailProgress) => void,
): Promise<HailPortfolioSummary> {
  return HailPortfolioSummarySchema.parse(
    await request({ type: "portfolio", book: sites }, onProgress),
  );
}

/** Each candidate on its own against the existing portfolio. */
export async function hailAssess(
  book: HailSiteInput[],
  candidates: HailSiteInput[],
  onProgress?: (p: HailProgress) => void,
): Promise<HailAssessmentResult> {
  return HailAssessmentResultSchema.parse(
    await request({ type: "assess", book, candidates }, onProgress),
  );
}

/** Drops the loaded model and stops the engine (after an install). */
export function resetHailEngine(): void {
  grid = null;
  gridError = null;
  proc?.kill();
  proc = null;
  ready = null;
}
