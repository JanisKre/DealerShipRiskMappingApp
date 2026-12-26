import type { TFunction } from "i18next";
import type { DealerCase } from "@shared/dealer-case";
import {
  buildQuestionnaire,
  type Question,
} from "@shared/dealer-questionnaire";
import type { AnalyzedDealership } from "@shared/types";
import { isoDate } from "./format";

/** Plain text of the questionnaire: a greeting line and numbered questions. */
export function questionnaireText(
  t: TFunction,
  name: string,
  questions: Question[],
): string {
  return [
    t("questionnaire.intro", { name }),
    "",
    ...questions.map(
      (q, i) => `${i + 1}. ${t(`questionnaire.q.${q.id}`, q.values ?? {})}`,
    ),
  ].join("\n");
}

/**
 * Subject and text of the message a case stands for, by fixed rules. Once it
 * has been sent, the same message comes as a reminder.
 */
export function dealerMessage(
  t: TFunction,
  d: AnalyzedDealership,
  c: DealerCase,
): { subject: string; body: string } {
  const message =
    c.topic === "hail" && c.event
      ? {
          subject: t("dealerCase.hail.subject", {
            name: d.name,
            date: isoDate(c.event.date),
          }),
          body: t("dealerCase.hail.body", {
            name: d.name,
            date: isoDate(c.event.date),
          }),
        }
      : {
          subject: t("dealerCase.questionnaire.subject", { name: d.name }),
          body: questionnaireText(t, d.name, buildQuestionnaire(d)),
        };
  if (!c.sentAt) return message;
  return {
    subject: t("dealerCase.reminder.subject", { subject: message.subject }),
    body: `${t("dealerCase.reminder.intro", { date: isoDate(c.sentAt) })}\n\n${message.body}`,
  };
}
