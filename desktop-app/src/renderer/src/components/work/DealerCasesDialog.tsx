import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Eye, Mails, MessageSquarePlus } from "lucide-react";
import { isOverdue, type DealerCase } from "@shared/dealer-case";
import { buildQuestionnaire } from "@shared/dealer-questionnaire";
import { localDay } from "@shared/event-notice";
import type { AnalyzedDealership } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { isoDate } from "@renderer/lib/format";
import { newCase } from "@renderer/lib/newDealerCase";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { DealerCaseEditor } from "./DealerCaseEditor";

const GROUPS = ["overdue", "answered", "draft", "sent"] as const;
type Group = (typeof GROUPS)[number];
/** Rows shown per group; the count in the heading is always the whole. */
const SHOWN = 50;

function groupOf(c: DealerCase, today: string): Group | null {
  if (c.status === "closed") return null;
  return isOverdue(c, today) ? "overdue" : c.status;
}

/** A question picked for this location, not one every dealership gets. */
function hasOwnQuestion(d: AnalyzedDealership): boolean {
  return buildQuestionnaire(d).some((q) => q.why !== "always");
}

/**
 * Every open message to a dealership in the portfolio: overdue and answered
 * ones first. New questionnaires are drafted on request, letters after hail
 * by the hail watch (lib/hailWatch.ts).
 */
export function DealerCasesDialog({
  onClose,
  onOpenSite,
}: Readonly<{
  onClose: () => void;
  onOpenSite: (id: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "dealerCase";
  const dealerships = useAppStore((s) => s.dealerships);
  const saveCases = useAppStore((s) => s.saveDealerCases);
  const [busy, setBusy] = useState(false);
  const today = localDay(Date.now());
  const groups = useMemo(() => {
    const byGroup: Record<
      Group,
      Array<{ d: AnalyzedDealership; c: DealerCase }>
    > = { overdue: [], answered: [], draft: [], sent: [] };
    for (const d of dealerships)
      for (const c of d.dealerCases ?? []) {
        const group = groupOf(c, today);
        if (group) byGroup[group].push({ d, c });
      }
    return byGroup;
  }, [dealerships, today]);
  const toAsk = useMemo(
    () =>
      dealerships.filter(
        (d) =>
          d.risk != null &&
          !d.dealerCases?.some((c) => c.topic === "questionnaire") &&
          hasOwnQuestion(d),
      ),
    [dealerships],
  );
  const total = GROUPS.reduce((n, g) => n + groups[g].length, 0);

  async function draftQuestions(): Promise<void> {
    setBusy(true);
    try {
      await saveCases(
        toAsk.map((d) => ({
          siteId: d.id,
          dealerCase: newCase("questionnaire"),
        })),
      );
    } catch (error) {
      notify.failed(error, t("common.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t(`${k}.title`)}</DialogTitle>
          <DialogDescription>{t(`${k}.description`)}</DialogDescription>
        </DialogHeader>
        {total === 0 && (
          <EmptyState compact icon={Mails} title={t(`${k}.none`)} />
        )}
        {GROUPS.map(
          (group) =>
            groups[group].length > 0 && (
              <section key={group} className="space-y-2">
                <h3 className="text-sm font-medium">
                  {t(`${k}.group.${group}`, { count: groups[group].length })}
                </h3>
                {groups[group].slice(0, SHOWN).map(({ d, c }) => (
                  <CaseRow
                    key={c.id}
                    d={d}
                    c={c}
                    overdue={group === "overdue"}
                    onOpenSite={() => onOpenSite(d.id)}
                  />
                ))}
                {groups[group].length > SHOWN && (
                  <p className="text-xs text-muted-foreground">
                    {t(`${k}.more`, { count: groups[group].length - SHOWN })}
                  </p>
                )}
              </section>
            ),
        )}
        {toAsk.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <p className="min-w-0 flex-1 text-xs text-muted-foreground">
              {t(`${k}.draftHint`)}
            </p>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void draftQuestions()}
            >
              <MessageSquarePlus />
              {t(`${k}.draftQuestions`, { count: toAsk.length })}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function CaseRow({
  d,
  c,
  overdue,
  onOpenSite,
}: Readonly<{
  d: AnalyzedDealership;
  c: DealerCase;
  overdue: boolean;
  onOpenSite: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Disclosure
      title={d.name}
      summary={
        c.event
          ? t("dealerCase.topic.hail", { date: isoDate(c.event.date) })
          : t("dealerCase.topic.questionnaire")
      }
      titleExtra={
        <span className="flex shrink-0 items-center gap-1 pr-1">
          {c.status === "sent" && c.dueAt && (
            <Badge variant={overdue ? "warning" : "outline"}>
              {t("dealerCase.dueOn", { date: isoDate(c.dueAt) })}
            </Badge>
          )}
          <HintButton
            size="icon-xs"
            variant="ghost"
            aria-label={t("work.boundaries.openSite")}
            onClick={onOpenSite}
          >
            <Eye />
          </HintButton>
        </span>
      }
    >
      <DealerCaseEditor d={d} dealerCase={c} />
    </Disclosure>
  );
}
