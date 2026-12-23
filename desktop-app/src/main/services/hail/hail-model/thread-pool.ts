import type { Worker } from "node:worker_threads";

/**
 * The simulation threads of the hail engine (workers/hail-engine.worker.ts).
 * Each thread takes one batch at a time as `{ id, sites }` and answers
 * `{ id, results }` or `{ id, error }`.
 *
 * A thread that crashes (out of memory, an uncaught error) never answers
 * again. Its batch fails, and with it the run, and the next run starts a new
 * thread in its place. Threads start on first use, so one that cannot start
 * at all fails every run instead of being restarted forever.
 */
export class ThreadPool<Site, Result> {
  private readonly slots: Slot<Site, Result>[];

  constructor(size: number, start: () => Worker) {
    this.slots = Array.from({ length: size }, () => new Slot(start));
  }

  get size(): number {
    return this.slots.length;
  }

  /**
   * Spreads `batches` over the threads and reports each one when it is done.
   * After a failure no further batch starts, and the promise rejects once
   * every thread is idle, so the next run never meets one still at work.
   */
  async run(
    batches: readonly Site[][],
    onDone: (batch: number, results: Result[]) => void,
  ): Promise<void> {
    let next = 0;
    let failure: { error: unknown } | null = null;
    await Promise.all(
      this.slots.map(async (slot) => {
        while (!failure && next < batches.length) {
          const batch = next++;
          try {
            onDone(batch, await slot.run(batches[batch]));
          } catch (error) {
            failure ??= { error };
          }
        }
      }),
    );
    // Assigned in the callbacks above, which the compiler does not follow.
    const failed = failure as { error: unknown } | null;
    if (failed) throw failed.error;
  }
}

interface Answer<Result> {
  id: number;
  results?: Result[];
  error?: string;
}

class Slot<Site, Result> {
  private worker: Worker | null = null;
  private seq = 0;
  private open: {
    id: number;
    resolve: (results: Result[]) => void;
    reject: (error: Error) => void;
  } | null = null;

  constructor(private readonly start: () => Worker) {}

  run(sites: Site[]): Promise<Result[]> {
    return new Promise((resolve, reject) => {
      this.worker ??= this.startWorker();
      const id = this.seq++;
      this.open = { id, resolve, reject };
      this.worker.postMessage({ id, sites });
    });
  }

  private startWorker(): Worker {
    const worker = this.start();
    // "error" comes before "exit"; a thread that ends itself only exits.
    const ended = (error: Error): void => {
      if (this.worker !== worker) return;
      this.worker = null;
      const open = this.open;
      this.open = null;
      open?.reject(error);
    };
    worker.on("message", (answer: Answer<Result>) => {
      const open = this.open;
      if (this.worker !== worker || open?.id !== answer.id) return;
      this.open = null;
      if (answer.results) open.resolve(answer.results);
      else open.reject(new Error(answer.error ?? "simulation failed"));
    });
    worker.on("error", ended);
    worker.on("exit", (code) =>
      ended(new Error(`Hail simulation thread exited (${code})`)),
    );
    return worker;
  }
}
