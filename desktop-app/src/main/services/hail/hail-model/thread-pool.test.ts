import { Worker } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import { ThreadPool } from "./thread-pool";

/** A real thread that doubles numbers and fails on the agreed words. */
const THREAD = `
const { parentPort } = require("node:worker_threads");
parentPort.on("message", ({ id, sites }) => {
  if (sites.includes("crash")) setImmediate(() => { throw new Error("thread crashed"); });
  else if (sites.includes("exit")) process.exit(3);
  else if (sites.includes("reject")) parentPort.postMessage({ id, error: "bad batch" });
  else parentPort.postMessage({ id, results: sites.map((n) => n * 2) });
});`;

const workers: Worker[] = [];
function pool(size: number, code = THREAD): ThreadPool<unknown, number> {
  return new ThreadPool(size, () => {
    const worker = new Worker(code, { eval: true });
    workers.push(worker);
    return worker;
  });
}

async function run(
  p: ThreadPool<unknown, number>,
  batches: unknown[][],
): Promise<number[][]> {
  const out: number[][] = [];
  await p.run(batches, (batch, results) => {
    out[batch] = results;
  });
  return out;
}

afterEach(async () => {
  await Promise.all(workers.splice(0).map((w) => w.terminate()));
});

describe("thread pool of the hail engine", () => {
  it("returns every batch under its own index and reuses the threads", async () => {
    const p = pool(2);
    const batches = [[1], [2, 3], [4], [5], [6]];
    const doubled = [[2], [4, 6], [8], [10], [12]];
    expect(await run(p, batches)).toEqual(doubled);
    expect(await run(p, batches)).toEqual(doubled);
    expect(workers).toHaveLength(2);
  });

  it.each([
    ["crash", "thread crashed"],
    ["exit", "exited (3)"],
  ])(
    "fails the run on a thread's %s and replaces the thread for the next one",
    async (word, message) => {
      const p = pool(1);
      await expect(run(p, [[1], [word], [2]])).rejects.toThrow(message);
      expect(await run(p, [[1], [2]])).toEqual([[2], [4]]);
      expect(workers).toHaveLength(2);
    },
  );

  it("keeps the thread when only the batch failed", async () => {
    const p = pool(1);
    await expect(run(p, [["reject"]])).rejects.toThrow("bad batch");
    expect(await run(p, [[1]])).toEqual([[2]]);
    expect(workers).toHaveLength(1);
  });

  it("starts no further batch after a failure", async () => {
    const p = pool(1);
    const done: number[] = [];
    await expect(
      p.run([[1], ["reject"], [2], [3]], (batch) => done.push(batch)),
    ).rejects.toThrow("bad batch");
    expect(done).toEqual([0]);
  });

  it("fails each run, without restarting on its own, when threads cannot start", async () => {
    const p = pool(1, "throw new Error('no start')");
    await expect(run(p, [[1]])).rejects.toThrow("no start");
    await expect(run(p, [[1]])).rejects.toThrow("no start");
    expect(workers).toHaveLength(2);
  });
});
