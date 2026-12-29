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
import { hailFrequency, severityForLot } from "@shared/hail-engine/frequency";
import { limitedSeverity, type SiteTerms } from "@shared/hail-engine/loss";
import type { HailGridModel } from "@shared/hail-engine/model";
import { prepareSite, type HailSiteInput } from "@shared/hail-engine/sites";
import {
  hailModelDiskFiles,
  loadHailGrid,
  loadHailModel,
  readHailManifest,
} from "./load";
import { workerHeapArgs } from "../../core/worker-heap";
import { DomainError } from "@shared/domain-errors";
import type { HailModelLookup } from "../../analysis/risk/financial-loss";

/**
 * The hail model (methods: docs/risk-model.md, "Hail engine"). Its files
 * can be calibrated on confidential data and are never shipped with the app; a user
 * installs them from a folder into `userData/hail-model`, and replaces or
 * removes them there. The main process
 * keeps only the cell table for the λ/p lookup in the EAL; the storm
 * simulation for accumulation runs in the hail engine utilityProcess.
 */

export function hailModelDir(): string {
  return join(app.getPath("userData"), "hail-model");
}

function hailCacheDir(): string {
  return join(app.getPath("userData"), "hail-model-cache");
}

/** Copies of a new model until they are checked. */
function stagingDir(): string {
  return `${hailModelDir()}.staging`;
}

/** The replaced model until the new one is in place. */
function previousDir(): string {
  return `${hailModelDir()}.previous`;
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
 * `vehicles` cars (null: unknown). Null without an installed model. The model
 * holds for Germany only, but its grid is a rectangle that also covers
 * neighbouring countries: a site that is not known to be in Germany
 * (`knownInGermany`) gets no values from it. `terms`: the site's deductible
 * and maximum payout; only models with a scatter of the loss use them.
 */
export async function hailModelLookup(
  lat: number,
  lon: number,
  vehicles: number | null,
  inGermany: boolean,
  terms: SiteTerms = {},
): Promise<HailModelLookup | null> {
  const g = await getGrid();
  if (!g) return null;
  if (!inGermany) return { modelVersion: g.manifest.modelVersion, site: null };
  const at = (n: number | null): HailModelLookup["site"] => {
    const f = hailFrequency(
      g,
      prepareSite(g, { id: "lookup", lat, lon, outdoorVehicles: n }, "new"),
    );
    if (!f) return null;
    const limited = limitedSeverity(g.manifest, n, terms);
    if (!limited) return { ...f, severityEur: severityForLot(g.manifest, n) };
    return {
      ...f,
      severityEur: limited.gross,
      severityNetEur: limited.net,
      terms: {
        deductibleEur: limited.deductibleEur,
        limitEur: limited.limitEur,
        ownLimit: (terms.maxPayoutEur ?? 0) > 0,
      },
    };
  };
  return {
    modelVersion: g.manifest.modelVersion,
    site: at(vehicles),
    forVehicles: at,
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
  const { manifest } = await loadHailModel(source).catch((err: unknown) => {
    throw invalidModel(err);
  });
  const target = hailModelDir();
  const staging = stagingDir();
  const previous = previousDir();
  await rm(staging, { recursive: true, force: true });
  try {
    await mkdir(staging, { recursive: true });
    for (const name of hailModelDiskFiles(manifest))
      await copyFile(join(source, name), join(staging, name));
    // The copies are checked again before they replace the installed model.
    await loadHailModel(staging);
    const sameModel = await isInstalledModel(staging);
    await stopHailEngine();
    await rm(previous, { recursive: true, force: true });
    await rename(target, previous).catch((err: unknown) => {
      if (!isMissing(err)) throw err;
    });
    try {
      await rename(staging, target);
    } catch (err) {
      // The model that worked until now stays installed.
      await rename(previous, target).catch(() => undefined);
      throw err;
    }
    await rm(previous, { recursive: true, force: true });
    // Results per site belong to one model; the same model keeps its own.
    if (!sameModel) await rm(hailCacheDir(), { recursive: true, force: true });
  } finally {
    await rm(staging, { recursive: true, force: true });
    // Also drops what a request read while the folders were swapped.
    await stopHailEngine();
  }
  return hailModelStatus();
}

/** Whether the model in `dir` is the one installed now. */
async function isInstalledModel(dir: string): Promise<boolean> {
  try {
    const [a, b] = await Promise.all([
      readHailManifest(dir),
      readHailManifest(hailModelDir()),
    ]);
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    // None installed, or a damaged one.
    return false;
  }
}

/**
 * Removes the installed model and its results per site. The app then takes
 * the hail EAL from its own values again; stored results change only when
 * they are recalculated.
 */
export async function removeHailModel(): Promise<HailModelStatus> {
  await stopHailEngine();
  try {
    for (const dir of [
      hailModelDir(),
      stagingDir(),
      previousDir(),
      hailCacheDir(),
    ])
      await rm(dir, { recursive: true, force: true });
  } finally {
    await stopHailEngine();
  }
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

/** How long a stopped engine may take to end before the app goes on. */
const ENGINE_EXIT_TIMEOUT_MS = 5_000;

/**
 * One engine process with its own requests. A process that ends late (after
 * its model was replaced) can only reject what was sent to itself.
 */
interface Engine {
  proc: UtilityProcess;
  ready: Promise<void>;
  exited: Promise<void>;
  pending: Map<string, Pending>;
  /** Rejects the start and every open request. */
  fail: (err: Error) => void;
}

let engine: Engine | null = null;
let seq = 0;

function startEngine(): Engine {
  if (engine) return engine;
  const proc = utilityProcess.fork(
    join(__dirname, "hail-engine.worker.cjs"),
    [],
    {
      serviceName: "Hail engine",
      execArgv: workerHeapArgs(HAIL_ENGINE_HEAP_MB),
    },
  );
  const pending = new Map<string, Pending>();
  const start = Promise.withResolvers<void>();
  const exit = Promise.withResolvers<void>();
  const started: Engine = {
    proc,
    ready: start.promise,
    exited: exit.promise,
    pending,
    fail: (err) => {
      // A failed start is retried on the next request, not cached.
      if (engine === started) engine = null;
      start.reject(err);
      for (const entry of pending.values()) entry.reject(err);
      pending.clear();
    },
  };
  engine = started;
  // Every request awaits `ready`; this one only keeps a start nobody waits
  // for any more from counting as unhandled.
  start.promise.catch(() => undefined);
  let initialized = false;
  proc.on("message", (msg: WorkerMessage) => {
    if (msg.type === "ready") {
      initialized = true;
      start.resolve();
    } else if (msg.type === "error") {
      if (initialized) return;
      started.fail(invalidModel(msg.error));
      proc.kill();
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
  proc.on("exit", (code) => {
    exit.resolve();
    started.fail(
      engineStopped(
        initialized
          ? `Hail engine exited (${code})`
          : `Hail engine exited (${code}) before it was ready`,
      ),
    );
  });
  proc.postMessage({
    type: "init",
    modelDir: hailModelDir(),
    cacheDir: hailCacheDir(),
  });
  return started;
}

async function request(
  msg: { type: "portfolio" | "assess" } & Record<string, unknown>,
  onProgress?: (p: HailProgress) => void,
): Promise<unknown> {
  if (!(await getGrid()))
    throw gridError
      ? invalidModel(gridError)
      : new DomainError("HAIL_MODEL_MISSING", "No hail model is installed");
  const current = startEngine();
  await current.ready;
  const id = `${seq++}`;
  return new Promise((resolve, reject) => {
    // Stopped between "ready" and here: nobody would answer.
    if (engine !== current) {
      reject(engineStopped("Hail engine was stopped"));
      return;
    }
    current.pending.set(id, { resolve, reject, onProgress });
    current.proc.postMessage({ ...msg, id });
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

/**
 * Drops the loaded model and stops the engine: open requests fail at once,
 * and the process has ended (it writes no more results) when this resolves.
 */
async function stopHailEngine(): Promise<void> {
  grid = null;
  gridError = null;
  const current = engine;
  if (!current) return;
  current.fail(engineStopped("Hail engine was stopped"));
  current.proc.kill();
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    current.exited,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ENGINE_EXIT_TIMEOUT_MS);
    }),
  ]);
  clearTimeout(timer);
}
