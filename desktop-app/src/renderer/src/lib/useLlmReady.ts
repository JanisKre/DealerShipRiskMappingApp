import { useEffect, useState } from "react";
import { isLlmConfigured } from "@shared/llm-config";
import {
  capabilitiesFor,
  modelServes,
  type ModelNeed,
} from "@shared/llm-capabilities";

/**
 * Whether an AI provider is set up. `null` while the settings are loading, so
 * callers do not flash the setup prompt. Read once on mount: the AI settings
 * live on their own route, so every AI surface remounts after a change.
 * With `need`, also false when the capability probe ("Test connection")
 * found that the configured model cannot serve it (images, JSON answers);
 * the AI settings say why. Without a probe result the feature stays.
 */
export function useLlmReady(need?: ModelNeed): boolean | null {
  const [ready, setReady] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.api
      .getSettings()
      .then((s) => {
        if (cancelled) return;
        const served =
          !need || modelServes(capabilitiesFor(s.llmCapabilities, s.llm), need);
        setReady(isLlmConfigured(s.llm) && served);
      })
      .catch(() => {
        // Settings not loadable → let the request report the actual error.
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [need]);

  return ready;
}
