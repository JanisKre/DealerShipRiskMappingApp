import { CircleCheck, ClipboardCheck, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { EmptyState } from "@renderer/components/common/EmptyState";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { ScrollArea } from "@renderer/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@renderer/components/ui/tabs";
import { api, type CheckOverview } from "@studio/api";
import {
  currentStep,
  leavesQuestions,
  openSite,
  passSites,
  type CheckStep,
} from "@studio/editor/checkSteps";
import { SECTIONS, type PassName } from "@studio/editor/site";
import { SitePass } from "@studio/editor/SitePass";
import { SiteQuestions } from "@studio/editor/SiteQuestions";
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
const STEPS: CheckStep[] = ["blind", "search", "questions"];

/**
 * Validierung: the owner checks the labels the thresholds are chosen on, in
 * three steps (training/site_check.py). Nothing here changes a label; the
 * answers are applied afterwards.
 */
export function CheckView(): React.JSX.Element {
  const { t } = useTranslation();
  const [data, setData] = useState<CheckOverview | null>(null);
  const [step, setStep] = useState<CheckStep | null>(null);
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

  /** Shows what comes next; stays on the step you are in while it has work. */
  const goOn = useCallback((o: CheckOverview | null, s?: CheckStep): void => {
    if (!o?.ready) return;
    const due = currentStep(o);
    const now = s && s !== "questions" && openSite(o, s) ? s : due;
    const to = o.control.state === "confirm" ? due : now;
    setStep(to);
    setSite(to === "questions" ? null : openSite(o, to));
  }, []);

  useEffect(() => {
    void load().then((o) => goOn(o));
  }, [load, goOn]);

  if (!data)
    return (
      <div className="text-muted-foreground grid h-full place-items-center">
        <LoaderCircle className="size-6 animate-spin" />
      </div>
    );
  if (!data.ready)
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

  if (!data.rulesApproved)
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

  const active = step ?? "blind";
  const siteDone = async (): Promise<void> => {
    const o = await load();
    toast.success(t("check.siteSaved"));
    goOn(o, active);
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-[248px_minmax(0,1fr)] lg:grid-cols-[300px_minmax(0,1fr)]">
      <h1 className="sr-only">{t("app.nav.check")}</h1>
      <aside
        className="bg-sidebar flex min-h-0 flex-col border-r"
        aria-label={t("label.sites")}
      >
        <div className="space-y-3 border-b p-3">
          <Tabs
            value={active}
            onValueChange={(v) => {
              const to = v as CheckStep;
              setStep(to);
              setSite(
                to === "questions"
                  ? null
                  : (openSite(data, to) ??
                      passSites(data, to)[0]?.site ??
                      null),
              );
            }}
          >
            <TabsList className="grid w-full grid-cols-3">
              {STEPS.map((s) => (
                <TabsTrigger key={s} value={s} className="px-1.5 text-xs">
                  {t(`check.step.${s}`)}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <p className="text-muted-foreground text-xs">
            {t(`check.stepHint.${active}`)}
          </p>
          <ControlResult control={data.control} />
          <Disclosure title={t("check.rules")}>
            <Rules />
          </Disclosure>
        </div>
        {active === "questions" ? (
          <p className="text-muted-foreground p-3 text-sm">
            {t("label.openQuestions", { count: data.questions.open })}
          </p>
        ) : (
          <SiteList
            data={data}
            pass={active}
            selected={site}
            onSelect={setSite}
          />
        )}
      </aside>
      <section className="min-h-0">
        {active === "questions" ? (
          <SiteQuestions
            onAnswered={() =>
              void load().then((o) => {
                // The control's answers may send you back to a pass.
                if (o?.ready && leavesQuestions(data.control.state, o)) goOn(o);
              })
            }
          />
        ) : site ? (
          <SitePass
            key={`${active}:${site}`}
            site={site}
            pass={active}
            onSaved={() => void load()}
            onDone={() => void siteDone()}
          />
        ) : (
          <div className="grid h-full place-items-center p-6">
            <EmptyState icon={CircleCheck} title={t("check.noSite")} />
          </div>
        )}
      </section>
    </div>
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
  data,
  pass,
  selected,
  onSelect,
}: {
  data: Ready;
  pass: PassName;
  selected: string | null;
  onSelect: (site: string) => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const sites = passSites(data, pass);
  return (
    <ScrollArea className="min-h-0 flex-1">
      <p className="text-muted-foreground px-3 pt-3 text-xs">
        {t("check.sitesDone", {
          done: sites.filter((s) => s[pass].done).length,
          total: sites.length,
        })}
      </p>
      <div className="space-y-1 p-2">
        {sites.map((s) => {
          const waits = pass === "search" && s.control && !s.blind.done;
          return (
            <Button
              key={s.site}
              variant={s.site === selected ? "secondary" : "ghost"}
              size="sm"
              className="w-full justify-start"
              disabled={waits}
              aria-current={s.site === selected ? "true" : undefined}
              onClick={() => onSelect(s.site)}
            >
              <Badge variant="outline" className="font-mono">
                {s.site.split("-", 1)[0]}
              </Badge>
              <span className="truncate font-mono text-xs">
                {s.site.replace(/^[A-Z]{2}-/, "")}
              </span>
              <span className="flex-1" />
              {s[pass].done ? (
                <CircleCheck
                  className="text-[var(--box-car)]"
                  aria-label={t("label.siteDone")}
                />
              ) : (
                <span className="text-muted-foreground text-xs tabular-nums">
                  {waits
                    ? t("check.waitsForControl")
                    : `${s[pass].sections} / ${SECTIONS}`}
                </span>
              )}
            </Button>
          );
        })}
      </div>
    </ScrollArea>
  );
}
