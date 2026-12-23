import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  summarizeAssessment,
  summarizePortfolio,
  type HailAssessmentResult,
  type HailPortfolioSummary,
} from "@shared/hail-engine/contract";
import { shareHailModel, type HailModel } from "@shared/hail-engine/model";
import {
  assessCandidates,
  clusterTable,
  portfolioFromSimulations,
  type ClusterRow,
  type HailPortfolio,
} from "@shared/hail-engine/portfolio";
import {
  decodeSiteSimulation,
  encodeSiteSimulation,
  siteSimulationKey,
} from "@shared/hail-engine/site-cache";
import type { SiteSimulation } from "@shared/hail-engine/simulate";
import {
  prepareSite,
  type HailSiteInput,
  type PreparedSite,
} from "@shared/hail-engine/sites";
import { loadHailModel } from "../services/hail/hail-model/load";

/**
 * The hail engine in an Electron utilityProcess. It holds the model,
 * simulates sites on a pool of threads (hail-sim.thread.ts), keeps every
 * site's result in memory and in `cacheDir` (one file per site and model),
 * and answers portfolio and candidate requests one at a time. A book of
 * some thousand sites takes minutes the first time; afterwards only new or
 * moved sites are simulated.
 *
 *   → { type: 'init', modelDir, cacheDir }
 *   ← { type: 'ready', modelVersion } | { type: 'error', error }
 *   → { type: 'portfolio', id, book } | { type: 'assess', id, book, candidates }
 *   ← { type: 'progress', id, done, total }…, then
 *     { type: 'result', id, result } | { type: 'result', id, error }
 */

type Incoming =
  | { type: "init"; modelDir: string; cacheDir: string }
  | { type: "portfolio"; id: string; book: HailSiteInput[] }
  | {
      type: "assess";
      id: string;
      book: HailSiteInput[];
      candidates: HailSiteInput[];
    };

const port = process.parentPort;

let model: HailModel | null = null;
let siteCacheDir = "";
let threads: Thread[] = [];
const memory = new Map<string, SiteSimulation>();
let lastPortfolio: {
  key: string;
  pf: HailPortfolio;
  rows: ClusterRow[];
  offGridIds: string[];
} | null = null;
let queue: Promise<unknown> = Promise.resolve();

interface Thread {
  worker: Worker;
  busy: boolean;
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

async function init(modelDir: string, cacheDir: string): Promise<void> {
  const loaded = await loadHailModel(modelDir);
  model = shareHailModel(loaded);
  // One cache folder per model: a new model never reads old results.
  siteCacheDir = join(
    cacheDir,
    sha256(JSON.stringify(model.manifest)).slice(0, 16),
  );
  await mkdir(siteCacheDir, { recursive: true });
  const size = Math.max(1, Math.min(8, cpus().length - 1));
  threads = Array.from({ length: size }, () => ({
    worker: new Worker(join(__dirname, "hail-sim.thread.cjs"), {
      workerData: { model },
    }),
    busy: false,
  }));
}

function cachePath(key: string): string {
  return join(siteCacheDir, `${sha256(key).slice(0, 32)}.bin`);
}

async function fromDisk(key: string): Promise<SiteSimulation | null> {
  try {
    return decodeSiteSimulation(new Uint8Array(await readFile(cachePath(key))));
  } catch {
    return null;
  }
}

async function toDisk(key: string, r: SiteSimulation): Promise<void> {
  const path = cachePath(key);
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, encodeSiteSimulation(r));
    await rename(tmp, path);
  } catch (err) {
    console.warn("hail engine: cache write failed", err);
  }
}

let batchSeq = 0;

function runBatch(
  thread: Thread,
  sites: PreparedSite[],
): Promise<SiteSimulation[]> {
  return new Promise((resolve, reject) => {
    const id = batchSeq++;
    const onMessage = (msg: {
      id: number;
      results?: SiteSimulation[];
      error?: string;
    }): void => {
      if (msg.id !== id) return;
      thread.worker.off("message", onMessage);
      thread.worker.off("error", onError);
      if (msg.results) resolve(msg.results);
      else reject(new Error(msg.error ?? "simulation failed"));
    };
    const onError = (err: Error): void => {
      thread.worker.off("message", onMessage);
      reject(err);
    };
    thread.worker.on("message", onMessage);
    thread.worker.once("error", onError);
    thread.worker.postMessage({ id, sites });
  });
}

/**
 * Results for `sites` (same order): from memory, then from disk, the rest
 * simulated on the thread pool in batches.
 */
async function simulateMany(
  sites: PreparedSite[],
  onProgress: (done: number, total: number) => void,
): Promise<SiteSimulation[]> {
  const out: (SiteSimulation | undefined)[] = new Array(sites.length);
  const keys = sites.map(siteSimulationKey);
  const missing: number[] = [];
  for (let i = 0; i < sites.length; i++) {
    let r = memory.get(keys[i]);
    if (!r) {
      r = (await fromDisk(keys[i])) ?? undefined;
      if (r) memory.set(keys[i], r);
    }
    if (r) out[i] = r;
    else missing.push(i);
  }
  const total = sites.length;
  let done = total - missing.length;
  onProgress(done, total);
  if (missing.length) {
    // Small enough batches to spread over the threads, large enough that a
    // storm's field features are computed once for many sites.
    const size = Math.max(
      8,
      Math.min(200, Math.ceil(missing.length / (threads.length * 4))),
    );
    const batches: number[][] = [];
    for (let k = 0; k < missing.length; k += size)
      batches.push(missing.slice(k, k + size));
    let next = 0;
    await Promise.all(
      threads.map(async (thread) => {
        while (next < batches.length) {
          const batch = batches[next++];
          const results = await runBatch(
            thread,
            batch.map((i) => sites[i]),
          );
          batch.forEach((i, q) => {
            out[i] = results[q];
            memory.set(keys[i], results[q]);
            void toDisk(keys[i], results[q]);
          });
          done += batch.length;
          onProgress(done, total);
        }
      }),
    );
  }
  return out as SiteSimulation[];
}

async function portfolio(
  book: HailSiteInput[],
  onProgress: (done: number, total: number) => void,
): Promise<NonNullable<typeof lastPortfolio>> {
  const key = sha256(JSON.stringify(book));
  if (lastPortfolio?.key === key) {
    onProgress(book.length, book.length);
    return lastPortfolio;
  }
  const m = model!;
  const prepared = book.map((s) => prepareSite(m, s, "book"));
  const sites = prepared.filter((s) => s.onGrid);
  const offGridIds = prepared.filter((s) => !s.onGrid).map((s) => s.id);
  const perSite = await simulateMany(sites, onProgress);
  const pf = portfolioFromSimulations(m, sites, perSite);
  lastPortfolio = { key, pf, rows: clusterTable(pf), offGridIds };
  return lastPortfolio;
}

async function handle(msg: Exclude<Incoming, { type: "init" }>): Promise<void> {
  const progress = (done: number, total: number): void =>
    port.postMessage({ type: "progress", id: msg.id, done, total });
  try {
    if (!model) throw new Error("The hail model is not loaded.");
    const p = await portfolio(msg.book, progress);
    if (msg.type === "portfolio") {
      const result: HailPortfolioSummary = summarizePortfolio(
        p.pf,
        p.rows,
        p.offGridIds,
      );
      port.postMessage({ type: "result", id: msg.id, result });
      return;
    }
    const m = model;
    const cands = msg.candidates.map((c) => prepareSite(m, c, "new"));
    const onGrid = cands.filter((s) => s.onGrid);
    const sims = await simulateMany(onGrid, () => undefined);
    let q = 0;
    const aligned = cands.map((s) => (s.onGrid ? sims[q++] : undefined));
    const result: HailAssessmentResult = {
      modelVersion: m.manifest.modelVersion,
      assessments: assessCandidates(p.pf, msg.candidates, p.rows, aligned).map(
        summarizeAssessment,
      ),
    };
    port.postMessage({ type: "result", id: msg.id, result });
  } catch (err) {
    port.postMessage({
      type: "result",
      id: msg.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

port.on("message", (event: { data: Incoming }) => {
  const msg = event.data;
  if (msg.type === "init") {
    init(msg.modelDir, msg.cacheDir)
      .then(() =>
        port.postMessage({
          type: "ready",
          modelVersion: model!.manifest.modelVersion,
        }),
      )
      .catch((err: unknown) =>
        port.postMessage({
          type: "error",
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    return;
  }
  if (msg.type === "portfolio" || msg.type === "assess") {
    queue = queue.then(() => handle(msg));
  }
});
