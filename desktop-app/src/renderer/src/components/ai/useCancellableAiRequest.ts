import { useCallback, useEffect, useRef, useState } from "react";

/** What `run` returns when the user cancelled the request. */
export const AI_REQUEST_CANCELLED = Symbol("ai-request-cancelled");

/**
 * One AI request over `invoke` that the user can cancel (memo, dealership
 * reply, column suggestion, portfolio query). `run` gives the call a fresh
 * request id; `cancel` sends `llm:cancel` with it, which aborts the
 * provider request in the main process (filed as "aborted" in the record
 * book), and lets go of the answer at once. A request still running when
 * the component unmounts is cancelled too.
 */
export function useCancellableAiRequest(): {
  busy: boolean;
  run: <T>(
    call: (requestId: string) => Promise<T>,
  ) => Promise<T | typeof AI_REQUEST_CANCELLED>;
  cancel: () => void;
} {
  const current = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cancel = useCallback(() => {
    const id = current.current;
    if (!id) return;
    current.current = null;
    setBusy(false);
    void window.api.cancelLlmRequest(id).catch(() => undefined);
  }, []);

  const run = useCallback(
    async <T>(
      call: (requestId: string) => Promise<T>,
    ): Promise<T | typeof AI_REQUEST_CANCELLED> => {
      const id = crypto.randomUUID();
      current.current = id;
      setBusy(true);
      try {
        const value = await call(id);
        return current.current === id ? value : AI_REQUEST_CANCELLED;
      } catch (error) {
        // The abort of a cancelled request is not an error to show.
        if (current.current !== id) return AI_REQUEST_CANCELLED;
        throw error;
      } finally {
        if (current.current === id) {
          current.current = null;
          setBusy(false);
        }
      }
    },
    [],
  );

  useEffect(() => cancel, [cancel]);

  return { busy, run, cancel };
}
