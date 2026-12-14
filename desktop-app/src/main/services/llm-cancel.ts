/**
 * Cancel buttons for AI requests that run over `invoke` (memo, dealership
 * reply, column suggestion, portfolio query). The renderer names the
 * request with a random id; `llm:cancel` with that id aborts its
 * AbortController, which every provider call takes (llm-client.ts). The
 * aborted call is filed as "aborted" in the AI record book and the invoke
 * rejects; the window has already let go of it.
 *
 * Streams (chat, explanations) have their own cancel channel.
 */

/** Requests that can be cancelled at once; more run without a handle. */
export const LLM_CANCELLABLE_MAX = 32;

const running = new Map<string, AbortController>();

/**
 * Runs `fn` with a signal the request id can abort. Without an id (an
 * older caller) the request runs without one.
 */
export async function withCancellable<T>(
  requestId: string | undefined,
  fn: (signal: AbortSignal | undefined) => Promise<T>,
): Promise<T> {
  if (
    !requestId ||
    running.has(requestId) ||
    running.size >= LLM_CANCELLABLE_MAX
  ) {
    return fn(undefined);
  }
  const controller = new AbortController();
  running.set(requestId, controller);
  try {
    return await fn(controller.signal);
  } finally {
    if (running.get(requestId) === controller) running.delete(requestId);
  }
}

/** Aborts the running request with this id; false when none runs. */
export function cancelLlmRequest(requestId: string): boolean {
  const controller = running.get(requestId);
  if (!controller) return false;
  running.delete(requestId);
  controller.abort();
  return true;
}

/** For tests: how many requests can be cancelled right now. */
export function cancellableCount(): number {
  return running.size;
}
