/**
 * `execArgv` that limits the V8 heap of an Electron utility process.
 *
 * `--max-old-space-size` on its own is a Node option: a utility process
 * accepts and ignores it, and the heap keeps V8's default of about 4 GB.
 * Only as a `--js-flags` switch does it reach V8 (measured with
 * `v8.getHeapStatistics()` on Electron 45). Buffers live outside this heap;
 * whoever unpacks foreign data has to limit those separately.
 */
export function workerHeapArgs(megabytes: number): string[] {
  return [`--js-flags=--max-old-space-size=${megabytes}`];
}
