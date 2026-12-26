import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { localModelMemory } from "@shared/decision-engines";
import { AI_SETTINGS_PATH } from "@renderer/components/ai/LlmSetupNotice";
import { errorReason, notify } from "@renderer/lib/notify";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import { useAppStore } from "@renderer/store/appStore";
import {
  ensureDecisionState,
  useDecisionStore,
} from "@renderer/store/decisionStore";
import { SITE_RUN_MAX, siteRunCandidates } from "./siteQuestionsRun";

/**
 * Asks the site-question engine about every analysed location it has not
 * answered yet, one after another, with a progress toast that can stop the
 * run between locations. Each answer is saved as it arrives.
 */
export function useSiteQuestionsRun(): {
  running: boolean;
  /** The engine; null when none is set up (the action is unavailable). */
  engine: ReturnType<typeof useDecisionStore.getState>["engine"];
  local: boolean;
  /**
   * The engine is the AI from the settings and that AI has no provider,
   * model or key yet (the same check as every other AI feature): the
   * action says "not set up" instead of failing on every location.
   */
  aiMissing: boolean;
  start: () => void;
} {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const engine = useDecisionStore((s) => s.engine);
  const local = useDecisionStore((s) => s.local);
  const llmReady = useLlmReady();
  const aiMissing = engine === "llm" && llmReady === false;
  const [running, setRunning] = useState(false);
  const stopRef = useRef(false);
  useEffect(ensureDecisionState, []);

  async function run(): Promise<void> {
    if (!engine) return;
    if (aiMissing) {
      notify.info(t("aiSetup.missingTitle"), {
        description: t("common.aiNotConfigured"),
        action: {
          label: t("aiSetup.openSettings"),
          onClick: () => void navigate(AI_SETTINGS_PATH),
        },
      });
      return;
    }
    const open = siteRunCandidates(useAppStore.getState().dealerships, engine);
    const ids = open.slice(0, SITE_RUN_MAX);
    if (ids.length === 0) {
      notify.info(t("siteQuestions.run.nothing"));
      return;
    }
    stopRef.current = false;
    setRunning(true);
    const progress = (done: number): string =>
      t("siteQuestions.run.progress", { done, total: ids.length });
    const toastId = notify.progress(progress(0), {
      action: {
        label: t("siteQuestions.run.stop"),
        onClick: () => {
          stopRef.current = true;
        },
      },
    });
    let answered = 0;
    let failed = 0;
    let lastError: unknown = null;
    try {
      for (const [index, id] of ids.entries()) {
        if (stopRef.current) break;
        const d = useAppStore.getState().dealerships.find((x) => x.id === id);
        if (!d) continue;
        try {
          const result = await window.api.answerSiteQuestions({
            siteId: id,
            lat: d.lat,
            lon: d.lon,
            boundary: d.boundary,
          });
          await useAppStore.getState().recordSiteAnswers(id, result.answers);
          answered++;
        } catch (error) {
          failed++;
          lastError = error;
          // A missing key or a refused request fails every location alike.
          if (failed >= 3 && answered === 0) break;
        }
        notify.progress(progress(index + 1), { id: toastId });
      }
      if (answered === 0 && lastError) {
        const memory = localModelMemory(errorReason(lastError));
        notify.error(t("siteQuestions.run.failed"), {
          id: toastId,
          cause: lastError,
          ...(memory
            ? { description: t("siteQuestions.tooLarge", memory) }
            : {}),
        });
      } else {
        notify.success(
          t("siteQuestions.run.done", { count: answered, failed }),
          {
            id: toastId,
            description: [
              t("siteQuestions.run.doneHint"),
              open.length > ids.length
                ? t("siteQuestions.run.left", {
                    count: open.length - ids.length,
                  })
                : null,
            ]
              .filter(Boolean)
              .join(" "),
          },
        );
      }
    } finally {
      setRunning(false);
    }
  }

  return {
    running,
    engine,
    local,
    aiMissing,
    start: () => {
      if (!running) void run();
    },
  };
}
