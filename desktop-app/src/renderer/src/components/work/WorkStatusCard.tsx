import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Play, Target } from "lucide-react";
import type { RunRecord } from "@shared/agent-runs";
import { needsAction } from "@shared/dealer-case";
import { decisionSites } from "@shared/decision-list";
import { localDay } from "@shared/event-notice";
import { WORK_STEPS, type WorkStep } from "@shared/readiness";
import { Button } from "@renderer/components/ui/button";
import { Card } from "@renderer/components/ui/card";
import { Progress } from "@renderer/components/ui/progress";
import { TileInfo } from "@renderer/components/dashboard/TileInfo";
import { formatDateTime } from "@renderer/lib/format";
import { startLocateRun } from "@renderer/lib/locateRun";
import { notify } from "@renderer/lib/notify";
import { startScreeningRun } from "@renderer/lib/screeningRun";
import { usePortfolioWork } from "@renderer/lib/usePortfolioWork";
import { useAppStore } from "@renderer/store/appStore";
import {
  useWorkDialogStore,
  type WorkDialog,
} from "@renderer/store/workDialogStore";
import { useGoalStore } from "@renderer/store/goalStore";
import { GoalDialog } from "./GoalDialog";
import { RenewalDialog } from "./RenewalDialog";

/**
 * Where the portfolio stands on its way to the underwriter's decision and
 * the next steps, each leading to the place it is done
 * (shared/readiness.ts). Counts the whole portfolio, like the review button.
 */
export function WorkStatusCard({
  onAnalyse,
  onReview,
}: Readonly<{
  /** Opens the screening run. */
  onAnalyse: () => void;
  /** Starts the review run on these locations. */
  onReview: (ids: string[]) => void;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const work = usePortfolioWork();
  const show = useWorkDialogStore((s) => s.show);
  const goalOpen = useWorkDialogStore((s) => s.open === "goal");
  const closeDialog = useWorkDialogStore((s) => s.close);
  const goal = useGoalStore((s) => s.goal);
  const proposals = useAppStore(
    (s) => s.proposals.filter((p) => p.status === "open").length,
  );
  const dealers = useAppStore((s) => {
    const today = localDay(Date.now());
    return s.dealerships.reduce(
      (n, d) =>
        n + (d.dealerCases ?? []).filter((c) => needsAction(c, today)).length,
      0,
    );
  });
  const runs = useAppStore((s) => s.runs);
  const dealerships = useAppStore((s) => s.dealerships);
  const [renewalId, setRenewalId] = useState<string | null>(null);
  const paused = runs.filter((r) => r.status === "paused");
  const renewal = paused.find((r) => r.id === renewalId);
  if (!work || work.total === 0) return null;
  const action: Record<WorkStep, () => void> = {
    locate: () => show("addresses"),
    analyse: onAnalyse,
    boundaries: () => show("boundaries"),
    review: () => onReview(work.open.review),
  };
  const extra: Array<{ dialog: WorkDialog; count: number }> = [
    {
      dialog: "decisions",
      count: decisionSites(work.ready, dealerships).length,
    },
    { dialog: "proposals", count: proposals },
    { dialog: "dealers", count: dealers },
  ];
  const steps = WORK_STEPS.filter((step) => work.open[step].length > 0);
  return (
    <Card className="gap-3 p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="flex items-center gap-1 text-sm font-medium">
          {t("work.status.ready", {
            count: work.total,
            ready: work.ready.length,
          })}
          <TileInfo topic="workStatus" label={t("work.status.title")} />
        </h3>
        <Progress
          value={(work.ready.length / work.total) * 100}
          className="h-1.5 min-w-24 max-w-64 flex-1"
          aria-label={t("work.status.title")}
        />
        <Button
          size="xs"
          variant="ghost"
          className="ml-auto"
          onClick={() => show("goal")}
        >
          <Target />
          {t(goal ? "work.goal.continue" : "work.goal.set")}
        </Button>
      </div>
      {(steps.length > 0 || extra.some((e) => e.count > 0)) && (
        <div className="flex flex-wrap gap-2">
          {steps.map((step) => (
            <Button
              key={step}
              size="xs"
              variant="outline"
              onClick={action[step]}
            >
              {t(`work.status.step.${step}`, {
                count: work.open[step].length,
              })}
            </Button>
          ))}
          {extra.map(
            ({ dialog, count }) =>
              count > 0 && (
                <Button
                  key={dialog}
                  size="xs"
                  variant="outline"
                  onClick={() => show(dialog)}
                >
                  {t(`work.status.${dialog}`, { count })}
                </Button>
              ),
          )}
        </div>
      )}
      {work.contractDataMissing.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("work.status.contractData", {
            count: work.contractDataMissing.length,
          })}
        </p>
      )}
      {paused.map((run) => (
        <PausedRun
          key={run.id}
          run={run}
          onRenewal={() => setRenewalId(run.id)}
        />
      ))}
      {goalOpen && (
        <GoalDialog work={work} onReview={onReview} onClose={closeDialog} />
      )}
      {renewal && (
        <RenewalDialog
          run={renewal}
          actions={action}
          onClose={() => setRenewalId(null)}
        />
      )}
    </Card>
  );
}

/** A run that was stopped or cut off: resumed only when the user says so. */
function PausedRun({
  run,
  onRenewal,
}: Readonly<{ run: RunRecord; onRenewal: () => void }>): React.JSX.Element {
  const { t } = useTranslation();
  const dismiss = useAppStore((s) => s.dismissRun);
  const show = useWorkDialogStore((s) => s.show);
  function resume(): void {
    if (run.kind === "renewal") onRenewal();
    else if (run.kind === "locate") {
      show("addresses");
      void startLocateRun(run).catch((error: unknown) => notify.failed(error));
    } else if (!startScreeningRun({ ai: run.ai, resume: run }))
      notify.info(t("screeningRun.busy"));
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted-foreground">
        {t(`work.paused.${run.kind}`, {
          at: formatDateTime(
            run.kind === "renewal" ? run.startedAt : run.updatedAt,
          ),
        })}
        {run.usage.requests > 0 &&
          ` · ${t("work.paused.usage", { count: run.usage.requests })}`}
      </span>
      <Button size="xs" variant="outline" onClick={resume}>
        <Play />
        {t(
          run.kind === "renewal"
            ? "work.paused.showSteps"
            : "work.paused.resume",
        )}
      </Button>
      <Button
        size="xs"
        variant="ghost"
        onClick={() =>
          void dismiss(run.id).catch((error: unknown) =>
            notify.failed(error, t("common.saveFailed")),
          )
        }
      >
        {t(
          run.kind === "renewal"
            ? "work.renewal.finish"
            : "work.paused.dismiss",
        )}
      </Button>
    </div>
  );
}
