import { Check, CircleCheck, ClipboardCheck, LoaderCircle } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { EmptyState } from "@renderer/components/common/EmptyState";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { ScrollArea } from "@renderer/components/ui/scroll-area";
import { api, type CheckOverview } from "@studio/api";
import { QuickCheck } from "@studio/editor/QuickCheck";
import { SitePass } from "@studio/editor/SitePass";
import { SiteQuestions } from "@studio/editor/SiteQuestions";
import {
  currentTask,
  followingSite,
  minutes,
  openSite,
  taskList,
  type Task,
} from "@studio/editor/tasks";
import { showError } from "@studio/lib";
import { share } from "@studio/numbers";

type Ready = Extract<CheckOverview, { ready: true }>;

const RULES = [
  "count",
  "seam",
  "border",
  "hidden",
  "moving",
  "trailer",
  "not",
] as const;

/**
 * Aufgaben: everything the owner does by hand, as one list. Validation sites
 * (training/site_check.py), questions about train sites, new test sites
 * (training/site_tasks.py). Nothing on the validation and test sites changes a
 * label; the answers are applied afterwards.
 */
export function CheckView({
  locked,
  onLabelled,
}: {
  /** Suggestions are being rewritten: no train questions meanwhile. */
  locked: boolean;
  /** Train tiles were finished: the counts of the studio changed. */
  onLabelled: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const [data, setData] = useState<CheckOverview | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [site, setSite] = useState<string | null>(null);

  const load = useCallback(async (): Promise<CheckOverview | null> => {
    try {
      const next = await api.check();
      setData(next);
      return next;
    } catch (e) {
      showError(e);
      return null;
    }
  }, []);

  const open = useCallback((task: Task | null): void => {
    setKey(task?.key ?? null);
    setSite(task ? (openSite(task) ?? task.sites[0]?.site ?? null) : null);
  }, []);

  /** Shows what comes next; stays in the task you are in while it has work. */
  const goOn = useCallback(
    (o: CheckOverview | null, stay?: string): void => {
      if (!o) return;
      const tasks = taskList(o);
      const same = tasks.find((x) => x.key === stay && x.open && !x.waits);
      open(same ?? currentTask(tasks));
    },
    [open],
  );

  useEffect(() => {
    void load().then((o) => goOn(o));
  }, [load, goOn]);

  const tasks = useMemo(() => (data ? taskList(data) : []), [data]);

  if (!data)
    return (
      <div className="text-muted-foreground grid h-full place-items-center">
        <LoaderCircle className="size-6 animate-spin" />
      </div>
    );
  if (!data.ready && !tasks.length)
    return (
      <div className="grid h-full place-items-center p-6">
        <EmptyState
          icon={ClipboardCheck}
          title={t("check.notReady")}
          description={t("check.notReadyHint", { count: data.sites })}
        />
      </div>
    );

  const approve = async (): Promise<void> => {
    try {
      await api.approveRules();
      goOn(await load());
    } catch (e) {
      showError(e);
    }
  };

  if (data.ready && !data.rulesApproved)
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6">
        <h1 className="text-lg font-semibold">{t("check.rulesTitle")}</h1>
        <p className="text-muted-foreground text-sm">{t("check.rulesIntro")}</p>
        <Rules />
        <div className="flex items-center gap-3">
          <Button onClick={() => void approve()}>
            {t("check.rulesApprove")}
          </Button>
          <span className="text-muted-foreground text-xs">
            {t("check.rulesChange")}
          </span>
        </div>
      </div>
    );

  const task = tasks.find((x) => x.key === key) ?? null;
  const siteDone = async (): Promise<void> => {
    const o = await load();
    goOn(o, task?.key);
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-[248px_minmax(0,1fr)] lg:grid-cols-[300px_minmax(0,1fr)]">
      <h1 className="sr-only">{t("app.nav.check")}</h1>
      <aside
        className="bg-sidebar flex min-h-0 flex-col border-r"
        aria-label={t("app.nav.check")}
      >
        <TaskList tasks={tasks} selected={key} onSelect={open} />
        <div className="space-y-3 border-b p-3">
          {task && task.name !== "faulty" && (
            <p className="text-muted-foreground text-xs">
              {t(`check.taskHint.${task.name}`)}
            </p>
          )}
          {task?.least !== undefined && task.open > 0 && (
            <p className="text-muted-foreground text-xs">
              {t("check.least", {
                count: task.least,
                total: task.sites.length,
              })}
            </p>
          )}
          {data.ready && task?.group === "val" && (
            <ControlResult control={data.control} />
          )}
          <Disclosure title={t("check.rules")}>
            <Rules />
          </Disclosure>
        </div>
        {task && task.sites.length > 1 && (
          <SiteList task={task} selected={site} onSelect={setSite} />
        )}
      </aside>
      <section className="min-h-0">
        {task?.name === "questions" || task?.name === "review" ? (
          <SiteQuestions
            key={task.key}
            set={task.set}
            onAnswered={() =>
              void load().then((o) => {
                if (!o) return;
                // The control's answers may send you back to a pass, and the last one onwards.
                const due = currentTask(taskList(o));
                if (due?.key !== task.key) goOn(o);
              })
            }
          />
        ) : task?.name === "train" ? (
          <TrainQuestions
            locked={locked}
            answered={data.train.answered}
            onChanged={() => void load()}
            onFinished={() => {
              onLabelled();
              void load().then((o) => goOn(o));
            }}
          />
        ) : task?.pass && site ? (
          <SitePass
            key={`${task.key}:${site}`}
            set={task.set}
            site={site}
            pass={task.pass}
            next={followingSite(task, site)}
            onSaved={() => void load()}
            onDone={() => void siteDone()}
          />
        ) : (
          <div className="grid h-full place-items-center p-6">
            <EmptyState
              icon={CircleCheck}
              title={t("check.allDone")}
              description={t("check.allDoneHint")}
            />
          </div>
        )}
      </section>
    </div>
  );
}

/** After a mouse click the keys belong to the image again, not to the button; keyboard users keep the focus. */
const releaseKeys = (e: React.MouseEvent<HTMLButtonElement>): void => {
  if (e.detail > 0) e.currentTarget.blur();
};

/** The tasks in their order, with what is left and roughly how long it takes. */
function TaskList({
  tasks,
  selected,
  onSelect,
}: {
  tasks: Task[];
  selected: string | null;
  onSelect: (task: Task) => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const left = minutes(tasks);
  return (
    <nav className="space-y-1 border-b p-2" aria-label={t("check.tasksLabel")}>
      {tasks.map((task, i) => {
        const heading =
          tasks[i - 1]?.group !== task.group || tasks[i - 1]?.set !== task.set;
        const done = !task.open && !task.waits;
        return (
          <Fragment key={task.key}>
            {heading && (
              <h2 className="text-muted-foreground px-2 pt-2 text-xs font-medium">
                {task.title ?? t(`check.group.${task.group}`)}
              </h2>
            )}
            <Button
              variant={task.key === selected ? "secondary" : "ghost"}
              size="sm"
              className="w-full justify-start"
              disabled={task.waits}
              aria-current={task.key === selected ? "step" : undefined}
              onClick={(e) => {
                releaseKeys(e);
                onSelect(task);
              }}
            >
              <span className="text-muted-foreground w-4 text-xs tabular-nums">
                {done ? (
                  <Check
                    className="text-[var(--box-car)]"
                    aria-label={t("check.taskDone")}
                  />
                ) : (
                  i + 1
                )}
              </span>
              <span className="truncate">{t(`check.task.${task.name}`)}</span>
              <span className="flex-1" />
              {task.open > 0 && (
                <span className="text-muted-foreground text-xs tabular-nums">
                  {t("check.taskLeft", {
                    open: task.open,
                    minutes: minutes([task]),
                  })}
                </span>
              )}
            </Button>
            {task.error && (
              <p className="text-destructive px-2 text-xs">{task.error}</p>
            )}
          </Fragment>
        );
      })}
      {left > 0 && (
        <p className="text-muted-foreground px-2 pt-1 text-xs">
          {t("check.timeLeft", { minutes: left })}
        </p>
      )}
    </nav>
  );
}

/** The quick check of the train sites, here without the tile editor. */
function TrainQuestions({
  locked,
  answered,
  onChanged,
  onFinished,
}: {
  locked: boolean;
  answered: number;
  onChanged: () => void;
  onFinished: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const [stems, setStems] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    api
      .queue("audit")
      .then((q) =>
        setStems(new Set(q.sites.flatMap((s) => s.tiles.map((x) => x.stem)))),
      )
      .catch(showError);
  }, []);
  if (!stems)
    return (
      <div className="text-muted-foreground grid h-full place-items-center">
        <LoaderCircle className="size-5 animate-spin" />
      </div>
    );
  const finish = async (): Promise<void> => {
    try {
      const { finished } = await api.finishAnswered();
      toast.success(t("quick.finished", { count: finished }));
      onFinished();
    } catch (e) {
      showError(e);
    }
  };
  return (
    <QuickCheck
      mode="audit"
      stems={stems}
      locked={locked}
      answeredTiles={answered}
      onFinishAnswered={() => void finish()}
      onSaved={onChanged}
    />
  );
}

function Rules(): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <dl className="space-y-2 text-sm">
      {RULES.map((r) => (
        <div key={r}>
          <dt className="font-medium">{t(`check.rule.${r}.title`)}</dt>
          <dd className="text-muted-foreground">{t(`check.rule.${r}.text`)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What the control says about the search, once both are done. */
function ControlResult({
  control,
}: {
  control: Ready["control"];
}): React.JSX.Element | null {
  const { t } = useTranslation();
  if (control.state === "open") return null;
  return (
    <Alert variant={control.state === "enough" ? "success" : "warning"}>
      <AlertTitle>{t(`check.control.${control.state}`)}</AlertTitle>
      <AlertDescription>
        {control.share == null
          ? t("check.controlNone")
          : t("check.controlShare", {
              found: control.found,
              gaps: control.gaps,
              share: share(control.share),
            })}
      </AlertDescription>
    </Alert>
  );
}

function SiteList({
  task,
  selected,
  onSelect,
}: {
  task: Task;
  selected: string | null;
  onSelect: (site: string) => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <ScrollArea className="min-h-0 flex-1">
      <p className="text-muted-foreground px-3 pt-3 text-xs">
        {t("check.sitesDone", {
          done: task.sites.filter((s) => s.done).length,
          total: task.sites.length,
        })}
      </p>
      <div className="space-y-1 p-2">
        {task.sites.map((s) => (
          <Button
            key={s.site}
            variant={s.site === selected ? "secondary" : "ghost"}
            size="sm"
            className="w-full justify-start"
            aria-current={s.site === selected ? "true" : undefined}
            onClick={(e) => {
              releaseKeys(e);
              onSelect(s.site);
            }}
          >
            <span className="truncate font-mono text-xs">{s.site}</span>
            <span className="flex-1" />
            {s.done ? (
              <CircleCheck
                className="text-[var(--box-car)]"
                aria-label={t("label.siteDone")}
              />
            ) : (
              <span className="text-muted-foreground text-xs tabular-nums">
                {s.sections} / {s.of}
              </span>
            )}
          </Button>
        ))}
      </div>
    </ScrollArea>
  );
}
