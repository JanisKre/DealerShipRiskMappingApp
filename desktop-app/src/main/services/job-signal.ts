import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The abort signal of the background job a piece of work belongs to.
 *
 * A batch analysis calls into a deep tree of services (geocoding, imagery,
 * cadastre, OSM, detection, weather). `analyzeDealership` takes the job's
 * `AbortSignal` explicitly and runs its work inside `withAbortSignal`, so
 * the two places that every one of those calls passes through honour it
 * without each signature in between carrying it:
 *
 * - `fetchWithResilience` (http.service.ts) adds it to every request, its
 *   wait for a host slot and its retry pauses;
 * - the detector (detection.service.ts) checks it before every window.
 *
 * Outside a job `currentAbortSignal()` is undefined and nothing changes.
 */
const storage = new AsyncLocalStorage<AbortSignal>();

/** Runs `work` with `signal` as the job signal of everything it awaits. */
export function withAbortSignal<T>(
  signal: AbortSignal | undefined,
  work: () => Promise<T>,
): Promise<T> {
  if (!signal) return work();
  // A nested job keeps the outer cancel too.
  const outer = storage.getStore();
  const combined = outer ? AbortSignal.any([outer, signal]) : signal;
  return storage.run(combined, work);
}

/** The signal of the job the caller runs in; undefined outside a job. */
export function currentAbortSignal(): AbortSignal | undefined {
  return storage.getStore();
}

/** Throws the abort reason when the caller's job was cancelled. */
export function throwIfJobAborted(): void {
  storage.getStore()?.throwIfAborted();
}

/** True for the error a cancelled job's work ends with. */
export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException || error instanceof Error) &&
    error.name === "AbortError"
  );
}
