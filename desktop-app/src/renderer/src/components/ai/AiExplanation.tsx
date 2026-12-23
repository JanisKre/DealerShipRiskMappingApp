import { useEffect, useMemo } from "react";
import { keepSupportedSentences } from "@shared/number-check";
import { useTranslation } from "react-i18next";
import { Loader2, Sparkles, Square } from "lucide-react";
import type { LlmStreamRequest } from "@shared/ipc-schema";
import { Button } from "@renderer/components/ui/button";
import { Alert } from "@renderer/components/ui/alert";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import { useLlmStream } from "@renderer/lib/useLlmStream";
import { AiWaiting } from "./AiWaiting";
import { LlmErrorMessage } from "./LlmSetupNotice";
import { Markdown } from "./Markdown";

type ExplainTopic = Extract<LlmStreamRequest, { kind: "explain" }>["topic"];

/**
 * Optional AI explanation under a result the app computed. Without an AI
 * provider nothing is rendered: the result above stands on its own. The
 * explanation is cleared whenever the facts change, so it never describes
 * an older result.
 */
export function AiExplanation({
  topic,
  facts,
  label,
  className,
  siteId,
}: Readonly<{
  topic: ExplainTopic;
  /** The location the facts are about, for the AI record book. */
  siteId?: string;
  /** Facts computed by the app; null while there is nothing to explain. */
  facts: string | null;
  label: string;
  className?: string;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const ready = useLlmReady();
  const { text, streaming, thinking, error, start, cancel, reset } =
    useLlmStream();

  useEffect(() => reset(), [facts, reset]);

  // The explanation may only quote figures the app handed over. Sentences
  // with any other amount, percentage or count are left out, so the line
  // "the values do not come from the AI" holds.
  const checked = useMemo(
    () => (text && facts ? keepSupportedSentences(text, facts) : null),
    [text, facts],
  );

  if (!ready || !facts) return null;
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={streaming}
          onClick={() =>
            start({
              kind: "explain",
              topic,
              facts,
              ...(siteId ? { siteId } : {}),
            })
          }
        >
          {streaming ? <Loader2 className="animate-spin" /> : <Sparkles />}
          {label}
        </Button>
        {streaming && (
          <Button variant="ghost" size="sm" onClick={cancel}>
            <Square /> {t("ai.explain.stop")}
          </Button>
        )}
        {streaming && !text && <AiWaiting thinking={thinking} />}
      </div>
      {error && <LlmErrorMessage error={error} className="mt-2" />}
      {checked && (
        <Alert icon={Sparkles} className="mt-2" announce={false}>
          {checked.text.trim() && <Markdown text={checked.text} />}
          {!streaming && checked.removed > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              {t("ai.explain.removed", { count: checked.removed })}
            </p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            {t("ai.explain.disclaimer")}
          </p>
        </Alert>
      )}
    </div>
  );
}
