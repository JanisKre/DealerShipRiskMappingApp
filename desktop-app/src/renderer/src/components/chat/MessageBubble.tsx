import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { notify } from "@renderer/lib/notify";
import type { ChatMessage } from "@shared/types";
import { stripLocationLinks } from "@renderer/lib/chatAssist";
import { cn } from "@renderer/lib/utils";
import { Markdown } from "@renderer/components/ai/Markdown";
import { HintButton } from "@renderer/components/ui/hint-button";

/** Which figures of an answer the app's data does not contain. */
function NumberCheckNote({
  check,
}: Readonly<{
  check: NonNullable<ChatMessage["numberCheck"]>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const keys = check.basis === "result" ? "portfolioQuery" : "chat.numberCheck";
  if (check.unsupported.length === 0)
    return (
      <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {t(`${keys}.checked`)}
      </p>
    );
  return (
    <p className="mt-2 flex items-start gap-1.5 text-xs text-warning">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      {t(`${keys}.unsupported`, { numbers: check.unsupported.join(", ") })}
    </p>
  );
}

/**
 * One chat message. Questions sit right in a compact bubble; answers run
 * full width as Markdown, without avatars, so the narrow dock keeps its
 * width for text. Copy (and regenerate on the latest answer) appear on
 * hover or keyboard focus, and stay visible on the latest answer.
 */
export function MessageBubble({
  role,
  content,
  pending,
  pendingLabel,
  numberCheck,
  latest,
  onRegenerate,
}: Readonly<{
  role: ChatMessage["role"];
  content: string;
  pending?: boolean;
  /** Shown next to the spinner while an app action runs. */
  pendingLabel?: React.ReactNode;
  /** Check of the answer's figures, stored with the message. */
  numberCheck?: ChatMessage["numberCheck"];
  /** Latest answer: its actions stay visible instead of hover-only. */
  latest?: boolean;
  onRegenerate?: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const isUser = role === "user";

  async function copy(): Promise<void> {
    // The displayed answer carries in-app location links; copy plain text.
    await notify.copy(stripLocationLinks(content), t("chat.copied"));
  }

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary px-3 py-2 text-sm text-primary-foreground">
          {content}
        </div>
      </div>
    );
  }

  const finished = !pending && content !== "";
  return (
    // A long unbroken word (a URL, a path) wraps instead of being cut off
    // at the panel edge.
    <div className="group/message min-w-0 break-words text-sm [overflow-wrap:anywhere]">
      {content === "" && pending ? (
        <span
          // A label that is an element announces itself.
          role={
            pendingLabel == null || typeof pendingLabel === "string"
              ? "status"
              : undefined
          }
          className="flex items-center gap-2 text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {pendingLabel ?? (
            <span className="sr-only">{t("common.loading")}</span>
          )}
        </span>
      ) : (
        <Markdown text={content} />
      )}
      {finished && numberCheck && <NumberCheckNote check={numberCheck} />}
      {finished && (
        <div
          className={cn(
            "mt-1 flex items-center gap-0.5 transition-opacity",
            !latest &&
              "opacity-0 group-hover/message:opacity-100 focus-within:opacity-100",
          )}
        >
          <HintButton
            type="button"
            variant="ghost"
            size="icon-xs"
            side="top"
            className="text-muted-foreground"
            onClick={() => void copy()}
            aria-label={t("chat.copy")}
          >
            <Copy />
          </HintButton>
          {onRegenerate && (
            <HintButton
              type="button"
              variant="ghost"
              size="icon-xs"
              side="top"
              className="text-muted-foreground"
              onClick={onRegenerate}
              aria-label={t("chat.regenerate")}
            >
              <RotateCcw />
            </HintButton>
          )}
        </div>
      )}
    </div>
  );
}
