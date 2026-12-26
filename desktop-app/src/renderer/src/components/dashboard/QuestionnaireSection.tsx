import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AnalyzedDealership } from "@shared/types";
import { openCase } from "@shared/dealer-case";
import { buildQuestionnaire } from "@shared/dealer-questionnaire";
import { AiExplanation } from "@renderer/components/ai/AiExplanation";
import { DealerCaseEditor } from "@renderer/components/work/DealerCaseEditor";
import { questionnaireText } from "@renderer/lib/dealerMail";
import { newCase } from "@renderer/lib/newDealerCase";
import { QuestionnaireAnswersSection } from "./AiInsightSections";
import { ReplyPhotosSection } from "./ReplyPhotosSection";

/**
 * Questions for the dealership, picked by fixed rules from what is missing
 * or uncertain here (estimated stock, high hail zone, boundary to check, old
 * image). Opened in the user's mail program or copied; the app sends nothing.
 * With an AI provider, the same questions can be reworded into a short
 * message and the reply sorted.
 */
export function QuestionnaireSection({
  d,
}: Readonly<{ d: AnalyzedDealership }>): React.JSX.Element {
  const { t } = useTranslation();
  const questions = useMemo(() => buildQuestionnaire(d), [d]);
  const text = questionnaireText(t, d.name, questions);

  // Stored with its first step, not by looking at the section. A closed case
  // makes room for a new one with an id of its own.
  const stored = openCase(d.dealerCases, "questionnaire");
  const closed = d.dealerCases?.length ?? 0;
  const [fresh, setFresh] = useState({
    closed,
    case: newCase("questionnaire"),
  });
  if (!stored && fresh.closed !== closed)
    setFresh({ closed, case: newCase("questionnaire") });
  const dealerCase = stored ?? fresh.case;

  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-muted-foreground">
        {t("questionnaire.description")}
      </p>
      <ol className="list-decimal space-y-1.5 pl-5">
        {questions.map((q) => (
          <li key={q.id}>
            {t(`questionnaire.q.${q.id}`, q.values ?? {})}
            <span className="block text-xs text-muted-foreground">
              {t(`questionnaire.why.${q.why}`)}
            </span>
          </li>
        ))}
      </ol>
      <AiExplanation
        topic="questionnaire"
        siteId={d.id}
        facts={`Dealership: ${d.name}\n\n${text}`}
        label={t("questionnaire.reword")}
      />
      <DealerCaseEditor key={dealerCase.id} d={d} dealerCase={dealerCase}>
        {(reply) => (
          <QuestionnaireAnswersSection
            d={d}
            questions={questions}
            reply={reply}
          />
        )}
      </DealerCaseEditor>
      <ReplyPhotosSection d={d} questions={questions} />
    </div>
  );
}
