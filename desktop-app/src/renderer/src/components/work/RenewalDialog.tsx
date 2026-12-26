import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Check, Circle } from "lucide-react";
import type { RunRecord } from "@shared/agent-runs";
import { decisionSites } from "@shared/decision-list";
import { WORK_STEPS, type WorkStep } from "@shared/readiness";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { formatDateTime } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { usePortfolioWork } from "@renderer/lib/usePortfolioWork";
import { useAppStore } from "@renderer/store/appStore";
import { useWorkDialogStore } from "@renderer/store/workDialogStore";

/**
 * The work after a renewal file, step by step: clear what is open, look at
 * what the file did not name, compare with last year's state, decide again.
 * The state of each step is read from the portfolio, so it is right after a
 * restart too. The app removes no location and renews no decision.
 */
export function RenewalDialog({
  run,
  actions,
  onClose,
}: Readonly<{
  run: RunRecord;
  /** The dashboard's way into each work step. */
  actions: Record<WorkStep, () => void>;
  onClose: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "work.renewal";
  const work = usePortfolioWork();
  const dealerships = useAppStore((s) => s.dealerships);
  const dismiss = useAppStore((s) => s.dismissRun);
  const show = useWorkDialogStore((s) => s.show);
  const changed = useMemo(
    () =>
      dealerships.filter((d) =>
        d.history?.some(
          (h) =>
            h.kind === "contractChanged" &&
            h.value === "renewal" &&
            // The entries are written while the import runs, just before.
            Date.parse(h.at) >= Date.parse(run.startedAt) - 10 * 60_000,
        ),
      ).length,
    [dealerships, run.startedAt],
  );
  const missing = dealerships.filter((d) =>
    run.renewal?.missing.includes(d.id),
  );
  const undecided = work ? decisionSites(work.ready, dealerships).length : 0;
  const go = (action: () => void) => (): void => {
    onClose();
    action();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t(`${k}.title`)}</DialogTitle>
          <DialogDescription>{t(`${k}.description`)}</DialogDescription>
        </DialogHeader>
        <ol className="space-y-2 text-sm">
          <Step
            done
            label={t(`${k}.imported`, {
              count: changed,
              at: formatDateTime(run.startedAt),
            })}
          />
          {WORK_STEPS.map((step) => {
            const count = work?.open[step].length ?? 0;
            return (
              <Step
                key={step}
                done={work != null && count === 0}
                label={
                  work == null
                    ? t(`${k}.analysing`)
                    : count === 0
                      ? t(`${k}.stepDone.${step}`)
                      : t(`work.status.step.${step}`, { count })
                }
                action={count > 0 ? go(actions[step]) : undefined}
              />
            );
          })}
          <Step
            label={t(`${k}.compare`)}
            action={
              run.renewal
                ? go(() =>
                    show("comparison", { baselineId: run.renewal?.baselineId }),
                  )
                : undefined
            }
          />
          <Step
            done={work != null && undecided === 0}
            label={
              undecided === 0
                ? t(`${k}.stepDone.decisions`)
                : t("work.status.decisions", { count: undecided })
            }
            action={undecided > 0 ? go(() => show("decisions")) : undefined}
          />
        </ol>
        {missing.length > 0 && (
          <Disclosure
            title={t(`${k}.missing`, { count: missing.length })}
            contentClassName="space-y-2"
          >
            <p className="text-xs text-muted-foreground">
              {t(`${k}.missingHint`)}
            </p>
            <ul className="space-y-1 text-sm">
              {missing.map((d) => (
                <li key={d.id} className="truncate">
                  {d.name}
                </li>
              ))}
            </ul>
          </Disclosure>
        )}
        <div className="flex justify-end border-t pt-3">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              onClose();
              void dismiss(run.id).catch((error: unknown) =>
                notify.failed(error, t("common.saveFailed")),
              );
            }}
          >
            <Check />
            {t(`${k}.finish`)}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One step of a work list, with its way in (renewal, goal). */
export function Step({
  label,
  done = false,
  action,
  actionLabel,
}: Readonly<{
  label: string;
  done?: boolean;
  action?: () => void;
  /** Where "Open" does not say what happens. */
  actionLabel?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const Icon = done ? Check : Circle;
  const go = actionLabel ?? t("work.renewal.go");
  return (
    <li className="flex items-center gap-2">
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className={done ? "flex-1 text-muted-foreground" : "flex-1"}>
        {label}
      </span>
      {action && (
        <Button
          size="xs"
          variant="outline"
          aria-label={`${go}: ${label}`}
          onClick={action}
        >
          {go}
        </Button>
      )}
    </li>
  );
}
