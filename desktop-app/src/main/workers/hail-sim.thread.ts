import { parentPort, workerData } from "node:worker_threads";
import type { HailModel } from "@shared/hail-engine/model";
import { simulateBatch } from "@shared/hail-engine/simulate";
import type { PreparedSite } from "@shared/hail-engine/sites";

/**
 * One simulation thread of the hail engine worker (hail-engine.worker.ts).
 * The model arrives once, in shared memory (workerData); each message is a
 * batch of prepared sites:
 *   → { id, sites }
 *   ← { id, results } | { id, error }
 */
const model = (workerData as { model: HailModel }).model;
const port = parentPort!;

port.on("message", (msg: { id: number; sites: PreparedSite[] }) => {
  try {
    const results = simulateBatch(model, msg.sites);
    const transfer = results.flatMap(
      (r) =>
        [
          r.eventStorm.buffer,
          r.eventCls.buffer,
          r.exposedStorms.buffer,
          r.backgroundSeason.buffer,
          r.backgroundCount.buffer,
        ] as ArrayBuffer[],
    );
    port.postMessage({ id: msg.id, results }, transfer);
  } catch (err) {
    port.postMessage({
      id: msg.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
