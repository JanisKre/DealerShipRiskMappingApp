import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, Mail, Send } from "lucide-react";
import {
  DEALER_REPLY_MAX_CHARS,
  isMailAddress,
  lastContact,
  mailLink,
  markSent,
  type DealerCase,
} from "@shared/dealer-case";
import { localDay } from "@shared/event-notice";
import type { AnalyzedDealership } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Button } from "@renderer/components/ui/button";
import { DatePicker } from "@renderer/components/ui/date-picker";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import { Textarea } from "@renderer/components/ui/textarea";
import { dealerMessage } from "@renderer/lib/dealerMail";
import { isoDate } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";

/**
 * One message to a dealership from draft to done: open it in the user's own
 * mail program, say when it has gone out, set the due day, keep the reply.
 * The app sends nothing and reads no mailbox. Works without AI.
 */
export function DealerCaseEditor({
  d,
  dealerCase: c,
  children,
}: Readonly<{
  d: AnalyzedDealership;
  dealerCase: DealerCase;
  /** Below the reply: what is done with it (AI sorting). */
  children?: (reply: string) => React.ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "dealerCase";
  const id = useId();
  const saveCases = useAppStore((s) => s.saveDealerCases);
  const [contact, setContact] = useState(
    c.contact ?? lastContact(d.dealerCases) ?? "",
  );
  const [reply, setReply] = useState(c.reply ?? "");
  const address = contact.trim();
  const usable = isMailAddress(address);
  const { subject, body } = dealerMessage(t, d, c);
  const link = usable ? mailLink(address, subject, body) : null;
  const today = localDay(Date.now());

  async function save(next: DealerCase): Promise<void> {
    try {
      await saveCases([
        {
          siteId: d.id,
          dealerCase: { ...next, contact: usable ? address : undefined },
        },
      ]);
    } catch (error) {
      notify.failed(error, t("common.saveFailed"));
    }
  }
  const now = (): string => new Date().toISOString();

  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-1">
        <Label htmlFor={`${id}-contact`}>{t(`${k}.contact`)}</Label>
        <Input
          id={`${id}-contact`}
          type="email"
          value={contact}
          maxLength={200}
          placeholder={t(`${k}.contactPlaceholder`)}
          aria-invalid={address !== "" && !usable}
          onChange={(e) => setContact(e.target.value)}
          onBlur={() => {
            if (usable && address !== c.contact) void save(c);
          }}
        />
      </div>
      {/* What is about to be sent; the questions stand above in the detail. */}
      {(c.topic === "hail" || c.sentAt) && (
        <Disclosure title={t(`${k}.message`)} summary={subject}>
          <p className="text-sm whitespace-pre-wrap">{body}</p>
        </Disclosure>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {link ? (
          <Button asChild size="sm" variant="outline">
            <a
              href={link.href}
              target="_blank"
              rel="noreferrer"
              onClick={() => {
                if (!link.complete)
                  void notify.copy(body, t(`${k}.tooLongCopied`));
              }}
            >
              <Mail />
              {t(c.sentAt ? `${k}.openReminder` : `${k}.openMail`)}
            </a>
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled>
            <Mail />
            {t(c.sentAt ? `${k}.openReminder` : `${k}.openMail`)}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void notify.copy(body, t(`${k}.copied`))}
        >
          <Copy />
          {t(`${k}.copy`)}
        </Button>
        {(c.status === "draft" || c.status === "sent") && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void save(markSent(c, now(), today))}
          >
            <Send />
            {t(c.sentAt ? `${k}.markReminded` : `${k}.markSent`)}
          </Button>
        )}
      </div>
      {c.status === "sent" && c.sentAt && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">
            {c.remindedAt
              ? t(`${k}.remindedOn`, {
                  date: isoDate(c.sentAt),
                  reminded: isoDate(c.remindedAt),
                })
              : t(`${k}.sentOn`, { date: isoDate(c.sentAt) })}
          </span>
          <DatePicker
            value={c.dueAt}
            min={today}
            aria-label={t(`${k}.due`)}
            onChange={(dueAt) => void save({ ...c, dueAt })}
          />
        </div>
      )}
      <div className="space-y-1">
        <Label htmlFor={`${id}-reply`}>{t(`${k}.reply`)}</Label>
        <Textarea
          id={`${id}-reply`}
          value={reply}
          maxLength={DEALER_REPLY_MAX_CHARS}
          rows={4}
          placeholder={t("questionnaire.answers.placeholder")}
          onChange={(e) => setReply(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={reply.trim() === "" || reply === c.reply}
          onClick={() =>
            void save({ ...c, status: "answered", answeredAt: now(), reply })
          }
        >
          {t(`${k}.saveReply`)}
        </Button>
        {c.status !== "closed" && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void save({ ...c, status: "closed", closedAt: now() })
            }
          >
            <Check />
            {t(`${k}.close`)}
          </Button>
        )}
      </div>
      {children?.(reply)}
    </div>
  );
}
