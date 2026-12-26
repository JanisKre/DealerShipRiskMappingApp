import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ListFilter, RotateCcw, Sparkles, X } from "lucide-react";
import { filterValues, townValues } from "@shared/a2ui-data";
import { localDay } from "@shared/event-notice";
import {
  GOAL_PLAN_SCORES,
  GOAL_SENTENCE_MAX,
  GOAL_STEPS,
  goalModelState,
  type GoalStep,
} from "@shared/goal-plan";
import { goalScope, goalWork } from "@shared/goal-work";
import { portfolioQueryChips } from "@shared/portfolio-query";
import type { PortfolioWork } from "@shared/readiness";
import type { AnalyzedDealership, LlmSettings } from "@shared/types";
import { AiWaiting } from "@renderer/components/ai/AiWaiting";
import {
  LlmErrorMessage,
  LlmSetupNotice,
} from "@renderer/components/ai/LlmSetupNotice";
import {
  AI_REQUEST_CANCELLED,
  useCancellableAiRequest,
} from "@renderer/components/ai/useCancellableAiRequest";
import { TileInfo } from "@renderer/components/dashboard/TileInfo";
import { Alert } from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Input } from "@renderer/components/ui/input";
import { notify } from "@renderer/lib/notify";
import { useFilteredDealerships } from "@renderer/lib/useFilteredDealerships";
import { useUnlocatedRows } from "@renderer/lib/useUnlocatedRows";
import { useAppStore } from "@renderer/store/appStore";
import { useGoalStore, type WorkGoal } from "@renderer/store/goalStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";
import { Step } from "./RenewalDialog";

const K = "work.goal";

/**
 * "Set a goal": a part of the portfolio and the steps to do there, from the
 * dashboard filter or, with a measured AI model, from one sentence. The app
 * shows what it understood and how much is open; nothing starts until the
 * user starts a step.
 */
export function GoalDialog({
  work,
  onReview,
  onClose,
}: Readonly<{
  work: PortfolioWork;
  /** Starts the review run on these locations. */
  onReview: (ids: string[]) => void;
  onClose: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const goal = useGoalStore((s) => s.goal);
  const best = GOAL_PLAN_SCORES[0];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1">
            {t(`${K}.title`)}
            <TileInfo
              topic="workGoal"
              label={t(`${K}.title`)}
              values={{
                label: best.label,
                right: best.right,
                cases: best.cases,
              }}
            />
          </DialogTitle>
          <DialogDescription>{t(`${K}.description`)}</DialogDescription>
        </DialogHeader>
        {goal ? (
          <GoalSteps goal={goal} work={work} onReview={onReview} />
        ) : (
          <GoalForm />
        )}
      </DialogContent>
    </Dialog>
  );
}

function GoalForm(): React.JSX.Element {
  const { t } = useTranslation();
  const dealerships = useAppStore((s) => s.dealerships);
  const filtered = useFilteredDealerships(dealerships);
  const rows = useUnlocatedRows();
  const setGoal = useGoalStore((s) => s.setGoal);
  const [sentence, setSentence] = useState("");
  const [answer, setAnswer] = useState<"none" | { error: string } | null>(null);
  const [llm, setLlm] = useState<LlmSettings | null | undefined>();
  const { busy, run, cancel } = useCancellableAiRequest();

  useEffect(() => {
    let left = false;
    window.api
      .getSettings()
      .then((s) => !left && setLlm(s.llm ?? null))
      .catch(() => !left && setLlm(null));
    return () => {
      left = true;
    };
  }, []);

  async function translate(): Promise<void> {
    const text = sentence.trim();
    if (text.length < 3 || busy) return;
    setAnswer(null);
    const inputs = rows.all.map((r) => r.input);
    const all = [...dealerships, ...inputs] as AnalyzedDealership[];
    try {
      const result = await run((requestId) =>
        window.api.translateGoal({
          sentence: text,
          context: {
            locationCount: all.length,
            salesPartners: filterValues(all, "salesPartner"),
            subPortfolios: filterValues(all, "subPortfolio"),
            groups: filterValues(all, "group"),
            towns: townValues(all),
          },
          requestId,
        }),
      );
      if (result === AI_REQUEST_CANCELLED) return;
      if (!result.plan) {
        setAnswer("none");
        return;
      }
      setGoal({
        request: { sentence: text, plan: result.plan },
        ...goalScope(result.plan.filter, dealerships, inputs),
        steps: result.plan.steps,
      });
    } catch (error) {
      setAnswer({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const narrowed =
    filtered.length !== dealerships.length ||
    rows.filtered.length !== rows.all.length;
  const count = filtered.length + rows.filtered.length;
  const model =
    llm === undefined ? undefined : goalModelState(llm ?? undefined);

  return (
    <div className="space-y-4 text-sm">
      {model === "measured" && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void translate();
          }}
        >
          <Input
            value={sentence}
            maxLength={GOAL_SENTENCE_MAX}
            placeholder={t(`${K}.placeholder`)}
            aria-label={t(`${K}.label`)}
            onChange={(e) => {
              setSentence(e.target.value);
              setAnswer(null);
            }}
          />
          <p className="text-xs text-muted-foreground">{t(`${K}.sent`)}</p>
          <div className="flex items-center gap-2">
            {busy ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={cancel}
                >
                  <X />
                  {t("common.cancel")}
                </Button>
                <AiWaiting />
              </>
            ) : (
              <Button
                type="submit"
                size="sm"
                disabled={sentence.trim().length < 3}
              >
                <Sparkles />
                {t(`${K}.translate`)}
              </Button>
            )}
          </div>
        </form>
      )}
      {answer === "none" && (
        <Alert>
          <p>{t(`${K}.none`)}</p>
        </Alert>
      )}
      {answer != null && answer !== "none" && (
        <LlmErrorMessage error={answer.error} />
      )}
      {model === "missing" && <LlmSetupNotice />}
      {model === "unmeasured" && (
        <Alert>
          <p>
            {t(`${K}.unmeasured`, {
              model: llm?.model,
              measured: GOAL_PLAN_SCORES.map((s) => s.label).join(", "),
            })}
          </p>
        </Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">
          {t(narrowed ? `${K}.filterHint` : `${K}.filterNone`)}
        </p>
        <Button
          size="sm"
          variant="outline"
          disabled={!narrowed || count === 0}
          onClick={() =>
            setGoal({
              ids: [
                ...filtered.map((d) => d.id),
                ...rows.filtered.map((r) => r.input.id),
              ],
              steps: GOAL_STEPS,
              withoutZone: 0,
            })
          }
        >
          <ListFilter />
          {narrowed ? t(`${K}.fromFilter`, { count }) : t(`${K}.useFilter`)}
        </Button>
      </div>
    </div>
  );
}

function GoalSteps({
  goal,
  work,
  onReview,
}: Readonly<{
  goal: WorkGoal;
  work: PortfolioWork;
  onReview: (ids: string[]) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const dealerships = useAppStore((s) => s.dealerships);
  const resumeAnalysis = useAppStore((s) => s.resumeAnalysis);
  const setGoal = useGoalStore((s) => s.setGoal);
  const show = useWorkDialogStore((s) => s.show);
  const close = useWorkDialogStore((s) => s.close);
  const open = goalWork(goal.ids, work, dealerships, localDay(Date.now()));
  const start: Record<GoalStep, (only: string[]) => void> = {
    locate: (only) => show("addresses", { only }),
    analyse: (only) => {
      close();
      void resumeAnalysis(only).catch((error: unknown) => notify.failed(error));
    },
    boundaries: (only) => show("boundaries", { only }),
    review: (only) => {
      close();
      onReview(only);
    },
    dealers: (only) => show("dealers", { only }),
    decisions: (only) => show("decisions", { only }),
  };
  const row = (step: GoalStep): React.JSX.Element => {
    const ids = open[step];
    return (
      <Step
        key={step}
        done={ids.length === 0}
        label={
          ids.length === 0
            ? t(`${K}.stepDone.${step}`)
            : t(`${K}.step.${step}`, { count: ids.length })
        }
        actionLabel={step === "analyse" ? t(`${K}.start`) : undefined}
        action={ids.length > 0 ? () => start[step](ids) : undefined}
      />
    );
  };
  // Left out by the translation but open here: named, so nothing is missed.
  const other = GOAL_STEPS.filter(
    (step) => !goal.steps.includes(step) && open[step].length > 0,
  );
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-2">
        {goal.request && (
          <p className="break-words">
            {t(`${K}.quote`, { sentence: goal.request.sentence })}
          </p>
        )}
        <div className="flex flex-wrap gap-1">
          {goal.request ? (
            portfolioQueryChips({
              measure: "count",
              filter: goal.request.plan.filter,
            }).map((chip) => (
              <Badge key={chip.key} variant="outline">
                {t(`portfolioQuery.chip.${chip.key}`, chip.values ?? {})}
              </Badge>
            ))
          ) : (
            <Badge variant="outline">{t(`${K}.filterChip`)}</Badge>
          )}
          <Badge variant="secondary">
            {t(`${K}.matched`, { matched: goal.ids.length, count: work.total })}
          </Badge>
        </div>
        {goal.withoutZone > 0 && (
          <p className="text-xs text-muted-foreground">
            {t(`${K}.withoutZone`, { count: goal.withoutZone })}
          </p>
        )}
      </div>
      {goal.ids.length === 0 ? (
        <p className="text-muted-foreground">{t(`${K}.noMatch`)}</p>
      ) : (
        <>
          <ol className="space-y-2">{goal.steps.map(row)}</ol>
          {other.length > 0 && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-xs font-medium text-muted-foreground">
                {t(`${K}.other`)}
              </h3>
              <ul className="space-y-2">{other.map(row)}</ul>
            </section>
          )}
        </>
      )}
      <div className="flex justify-end border-t pt-3">
        <Button size="sm" variant="outline" onClick={() => setGoal(null)}>
          <RotateCcw />
          {t(`${K}.again`)}
        </Button>
      </div>
    </div>
  );
}
