import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import {
  PROTECTION_QUESTIONS,
  type ExampleQuestionId,
  type SiteQuestionExample,
} from "@shared/site-questions";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { TileInfo } from "@renderer/components/dashboard/TileInfo";
import { HintButton } from "@renderer/components/ui/hint-button";
import { isoDate } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";

/**
 * The example images sent along with the protection questions. They are
 * added at a location (SiteQuestionsSection); here they are seen and removed.
 */
export function SiteQuestionExamples(): React.JSX.Element {
  const { t } = useTranslation();
  const [examples, setExamples] = useState<SiteQuestionExample[]>([]);

  useEffect(() => {
    void window.api
      .siteQuestionExamples()
      .then(setExamples)
      .catch(() => undefined);
  }, []);

  function remove(question: ExampleQuestionId): void {
    window.api
      .removeSiteQuestionExample(question)
      .then(setExamples)
      .catch((error: unknown) => notify.failed(error, t("common.saveFailed")));
  }

  return (
    <Disclosure
      title={t("siteQuestions.settings.examplesTitle")}
      titleExtra={
        <TileInfo
          label={t("siteQuestions.settings.examplesTitle")}
          text={t("siteQuestions.settings.examplesHint")}
        />
      }
      summary={t("siteQuestions.settings.examplesSummary", {
        count: examples.length,
        total: PROTECTION_QUESTIONS.length,
      })}
    >
      <ul className="space-y-2">
        {PROTECTION_QUESTIONS.map((question) => {
          const example = examples.find((e) => e.question === question);
          const label = t(`siteQuestions.short.${question}`);
          return (
            <li key={question} className="flex items-center gap-3">
              {example && (
                <img
                  src={example.thumbnail}
                  alt={t("siteQuestions.settings.exampleAlt", {
                    question: label,
                  })}
                  className="size-16 shrink-0 rounded-md border object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium">{label}</p>
                <p className="text-xs text-muted-foreground">
                  {example
                    ? t("siteQuestions.settings.exampleFrom", {
                        name: example.name,
                        date: example.imageCapturedAt
                          ? isoDate(example.imageCapturedAt)
                          : t("siteCheck.dateUnknown"),
                      })
                    : t("siteQuestions.settings.exampleNone")}
                </p>
              </div>
              {example && (
                <HintButton
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("siteQuestions.settings.exampleRemove", {
                    question: label,
                  })}
                  onClick={() => remove(question)}
                >
                  <Trash2 />
                </HintButton>
              )}
            </li>
          );
        })}
      </ul>
    </Disclosure>
  );
}
