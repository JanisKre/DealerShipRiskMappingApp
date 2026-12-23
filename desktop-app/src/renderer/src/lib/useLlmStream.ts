import { useCallback, useEffect, useRef, useState } from "react";
import type { LlmStreamChunk, LlmStreamRequest } from "@shared/ipc-schema";
import { LLM_EMPTY_ANSWER } from "@shared/llm-config";

interface StreamState {
  text: string;
  streaming: boolean;
  /** The provider reported that the model is reasoning before it answers. */
  thinking: boolean;
  error: string | null;
  /** The model that answered, as the provider reported it (when done). */
  model: string | null;
}

/**
 * Wraps an LLM stream over `window.api.llmStream`. `start(req)` begins a
 * new stream (aborting a running one); tokens are accumulated. Cleans up
 * automatically on unmount.
 */
export function useLlmStream(): StreamState & {
  start: (req: LlmStreamRequest) => void;
  cancel: () => void;
  reset: () => void;
} {
  const [state, setState] = useState<StreamState>({
    text: "",
    streaming: false,
    thinking: false,
    error: null,
    model: null,
  });
  const stopRef = useRef<(() => void) | null>(null);

  const cancel = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
    setState((s) => ({ ...s, streaming: false }));
  }, []);

  const reset = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
    setState({
      text: "",
      streaming: false,
      thinking: false,
      error: null,
      model: null,
    });
  }, []);

  const start = useCallback((req: LlmStreamRequest) => {
    stopRef.current?.();
    setState({
      text: "",
      streaming: true,
      thinking: false,
      error: null,
      model: null,
    });

    stopRef.current = window.api.llmStream(req, (chunk: LlmStreamChunk) => {
      setState((s) => {
        switch (chunk.type) {
          case "token":
            return { ...s, text: s.text + chunk.token };
          case "thinking":
            return { ...s, thinking: true };
          case "done":
            // Finished without a single character: say so, instead of a
            // spinner that just disappears.
            return s.text === ""
              ? { ...s, streaming: false, error: LLM_EMPTY_ANSWER }
              : { ...s, streaming: false, model: chunk.model ?? null };
          case "error":
            return { ...s, streaming: false, error: chunk.message };
          default:
            return s;
        }
      });
    });
  }, []);

  useEffect(() => () => stopRef.current?.(), []);

  return { ...state, start, cancel, reset };
}
