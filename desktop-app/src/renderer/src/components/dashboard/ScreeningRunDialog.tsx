import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { REVIEW_REASONS } from "@shared/review-plan";
import {
  effectiveScreeningBudget,
  type ScreeningBudgetSettings,
} from "@shared/screening-budget";
import {
  screeningTodos,
  type ScreeningReport,
  type ScreeningTodo,
} from "@shared/screening-run";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Progress } from "@renderer/components/ui/progress";
import { useManagedPolicy } from "@renderer/components/settings/ManagedPolicy";
import { notify } from "@renderer/lib/notify";
import {
  startScreeningRun,
  stopScreeningRun,
  useScreeningRunStore,
} from "@renderer/lib/screeningRun";
import { useAppStore } from "@renderer/store/appStore";
import { useDecisionStore } from "@renderer/store/decisionStore";

/**
 * "Screening bis zur Prüfung": start, progress and summary of the fixed
 * pipeline (lib/screeningRun.ts). The summary lists what needs a human and
 * starts the review run on the queue the pipeline built.
 */
export function ScreeningRunDialog({
  open,
  onOpenChange,
  aiEngine,
  onStartReview,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Name of the site-question engine; null when none is set up. */
  aiEngine: string | null;
  onStartReview: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const run = useScreeningRunStore();
  const analyzing = useAppStore((s) => s.analyzing);
  const empty = useAppStore((s) => s.dealerships.length === 0);
  const [withAi, setWithAi] = useState(true);
  const policy = useManagedPolicy();
  const [userBudget, setUserBudget] = useState<ScreeningBudgetSettings>();
  // The budget the run will use: the settings, lowered by the policy.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    window.api
      .getSettings()
      .then((s) => {
        if (!cancelled) setUserBudget(s.screeningBudget);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);
  const { budget } = effectiveScreeningBudget(userBudget, policy.screeningRun);
  // The AI setup may have changed since the engine was loaded: ask again,
  // so the AI step is only offered when it can run.
  useEffect(() => {
    if (open) void useDecisionStore.getState().load();
  }, [open]);

  function close(next: boolean): void {
    if (!next && run.report) useScreeningRunStore.setState({ unseen: false });
    onOpenChange(next);
  }

  function start(): void {
    if (!startScreeningRun({ ai: aiEngine != null && withAi }))
      notify.info(t("screeningRun.busy"));
  }

  const progressValue =
    run.total > 0 ? Math.round((run.done / run.total) * 100) : undefined;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("screeningRun.title")}</DialogTitle>
          <DialogDescription>{t("screeningRun.description")}</DialogDescription>
        </DialogHeader>

        {run.running ? (
          <div className="space-y-2 text-sm" role="status">
            <p className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {t(`screeningRun.phase.${run.phase ?? "analysis"}`)}
              {run.total > 0 &&
                ` · ${t("screeningRun.progress", { done: run.done, total: run.total })}`}
            </p>
            {progressValue != null && <Progress value={progressValue} />}
          </div>
        ) : run.report ? (
          <ScreeningSummary report={run.report} />
        ) : (
          <div className="space-y-3 text-sm">
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>{t("screeningRun.step.analysis")}</li>
              <li>{t("screeningRun.step.ai")}</li>
              <li>{t("screeningRun.step.review")}</li>
            </ol>
            {/* Off and disabled unless an engine is usable (key present or
                a local provider); the hint says why. */}
            <label className="flex items-start gap-2">
              <Checkbox
                className="mt-0.5"
                checked={aiEngine != null && withAi}
                disabled={aiEngine == null}
                onCheckedChange={(v) => setWithAi(v === true)}
              />
              <span className={aiEngine ? undefined : "text-muted-foreground"}>
                {aiEngine
                  ? t("screeningRun.withAi", { engine: aiEngine })
                  : t("screeningRun.withAiOff")}
                <span className="block text-xs text-muted-foreground">
                  {aiEngine
                    ? t("screeningRun.budget", {
                        calls: budget.maxAiCalls,
                        images: budget.maxImages,
                        failures: budget.maxConsecutiveFailures,
                      })
                    : t("screeningRun.noAi")}
                </span>
              </span>
            </label>
          </div>
        )}

        <DialogFooter>
          {run.running ? (
            <Button
              variant="outline"
              disabled={run.stopRequested}
              onClick={stopScreeningRun}
            >
              {t("screeningRun.stop")}
            </Button>
          ) : run.report ? (
            <>
              <Button
                variant="outline"
                onClick={() =>
                  useScreeningRunStore.setState({ report: null, unseen: false })
                }
              >
                {t("screeningRun.again")}
              </Button>
              <Button
                disabled={run.report.review.ids.length === 0}
                onClick={() => {
                  close(false);
                  onStartReview();
                }}
              >
                {t("screeningRun.startReview")}
              </Button>
            </>
          ) : (
            <Button disabled={analyzing || empty} onClick={start}>
              {t("screeningRun.start")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function todoText(
  t: ReturnType<typeof useTranslation>["t"],
  todo: ScreeningTodo,
): string {
  switch (todo.kind) {
    case "aiPolicy":
      return t("screeningRun.todo.aiPolicy");
    case "aiNotAsked":
      return t("screeningRun.todo.aiNotAsked", {
        count: todo.count,
        reason: t(`screeningRun.aiStop.${todo.reason}`),
      });
    default:
      return t(`screeningRun.todo.${todo.kind}`, { count: todo.count });
  }
}

/** What the run did and what needs a human. Every number is counted by the app. */
export function ScreeningSummary({
  report,
}: Readonly<{ report: ScreeningReport }>): React.JSX.Element {
  const { t } = useTranslation();
  const todos = screeningTodos(report);
  const ai = report.ai;
  return (
    <div className="space-y-3 text-sm">
      {report.stopped && (
        <p className="text-muted-foreground">{t("screeningRun.stopped")}</p>
      )}
      <ul className="space-y-1">
        <li>
          {t("screeningRun.result.analysis", {
            analysed: report.analysis.analysed,
            total: report.analysis.total,
            started: report.analysis.started,
          })}
        </li>
        <li>
          {ai.ran
            ? t("screeningRun.result.ai", {
                answered: ai.answered,
                asked: ai.asked,
                calls: ai.calls,
                images: ai.images,
              })
            : t(`screeningRun.aiSkip.${ai.skipReason}`)}
        </li>
      </ul>
      <div>
        <p className="font-medium">{t("screeningRun.todoTitle")}</p>
        {todos.length === 0 ? (
          <p className="text-muted-foreground">{t("screeningRun.todoNone")}</p>
        ) : (
          <ul className="list-disc space-y-0.5 pl-5">
            {todos.map((todo) => (
              <li key={todo.kind}>
                {todoText(t, todo)}
                {todo.kind === "review" && (
                  <ul className="list-[circle] pl-5 text-xs text-muted-foreground">
                    {REVIEW_REASONS.filter(
                      (r) => report.review.byReason[r] > 0,
                    ).map((r) => (
                      <li key={r}>
                        {t(`review.reason.${r}`)}: {report.review.byReason[r]}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("screeningRun.disclaimer")}
      </p>
    </div>
  );
}
