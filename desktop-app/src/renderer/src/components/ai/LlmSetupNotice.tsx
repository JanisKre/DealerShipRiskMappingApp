import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { KeyRound, Settings } from "lucide-react";
import {
  LLM_EMPTY_ANSWER,
  LLM_MODEL_RETIRED,
  LLM_NOT_CONFIGURED,
  isLlmSetupError,
} from "@shared/llm-config";
import { localModelMemory } from "@shared/decision-engines";
import { errorReason } from "@renderer/lib/notify";
import { Button } from "@renderer/components/ui/button";
import { Alert } from "@renderer/components/ui/alert";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { cn } from "@renderer/lib/utils";

/** Route to the AI section of the settings page. */
export const AI_SETTINGS_PATH = "/settings?section=ai";

/**
 * Prompt shown in place of an AI feature until a provider is set up.
 * `reason="rejected"` is used when the endpoint refused the stored
 * credentials (HTTP 401/403), `reason="retired"` when the vendor has
 * switched the chosen model off.
 */
export function LlmSetupNotice({
  reason = "missing",
  className,
}: Readonly<{
  reason?: "missing" | "rejected" | "retired";
  className?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // The app's one empty state, in a frame: it stands in for the AI feature
  // and reads like every other "nothing here yet" (R-SHELL-10).
  return (
    <EmptyState
      compact
      icon={KeyRound}
      title={t(`aiSetup.${reason}Title`)}
      description={t(`aiSetup.${reason}Description`)}
      action={
        <Button size="sm" onClick={() => navigate(AI_SETTINGS_PATH)}>
          <Settings />
          {t("aiSetup.openSettings")}
        </Button>
      }
      className={cn("rounded-lg border border-dashed", className)}
    />
  );
}

/**
 * Renders an AI error: setup/auth failures become the setup prompt, anything
 * else is shown as text (formatted by `format`, default `ui.error`).
 */
export function LlmErrorMessage({
  error,
  format,
  className,
}: Readonly<{
  error: string;
  format?: (error: string) => string;
  className?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  if (isLlmSetupError(error)) {
    return (
      <LlmSetupNotice
        className={className}
        reason={
          error.includes(LLM_NOT_CONFIGURED)
            ? "missing"
            : error.includes(LLM_MODEL_RETIRED)
              ? "retired"
              : "rejected"
        }
      />
    );
  }
  // The technical wrapper of a failed request ("Error invoking remote
  // method '…': Error: ") is for the log; the reason is what is shown.
  const memory = localModelMemory(error);
  const reason = error.includes(LLM_EMPTY_ANSWER)
    ? t("ai.emptyAnswer")
    : memory
      ? t("siteQuestions.tooLarge", memory)
      : errorReason(error);
  return (
    <Alert variant="destructive" className={className}>
      <p>
        {error.includes(LLM_EMPTY_ANSWER)
          ? reason
          : format
            ? format(reason)
            : t("ui.error", { error: reason })}
      </p>
    </Alert>
  );
}
