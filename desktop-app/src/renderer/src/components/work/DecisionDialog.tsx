import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, ClipboardCheck, Eye } from "lucide-react";
import { openCase } from "@shared/dealer-case";
import { awaitsDecision, decisionSites } from "@shared/decision-list";
import { limitTo } from "@shared/goal-work";
import { countedVehicles, dealershipHailZone } from "@shared/risk-math";
import type { AnalyzedDealership } from "@shared/types";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { ReviewDecisionSection } from "@renderer/components/dashboard/detail/ReviewDecisionSection";
import { UnderwritingMessages } from "@renderer/components/dashboard/UnderwritingMessages";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { eur, num } from "@renderer/lib/format";
import { usePortfolioWork } from "@renderer/lib/usePortfolioWork";
import { useAppStore } from "@renderer/store/appStore";

/**
 * Decision folder: the ready locations without a (current) decision, one
 * after the other with the facts the decision rests on. Nothing is
 * preselected and nothing recommended; the decision itself is the same
 * control as in the location's detail.
 */
export function DecisionDialog({
  onClose,
  onOpenSite,
  only,
}: Readonly<{
  onClose: () => void;
  onOpenSite: (id: string) => void;
  /** Only these locations (a goal); all of them without it. */
  only?: readonly string[];
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "work.decisions";
  const work = usePortfolioWork();
  const dealerships = useAppStore((s) => s.dealerships);
  // As it was on opening: a decided location stays until the user goes on.
  const [ids, setIds] = useState<string[] | null>(null);
  if (ids == null && work)
    setIds(limitTo(decisionSites(work.ready, dealerships), only));
  const [index, setIndex] = useState(0);
  const listed = (ids ?? []).flatMap((id) => {
    const d = dealerships.find((x) => x.id === id);
    return d ? [d] : [];
  });
  const d = listed[Math.min(index, listed.length - 1)];
  const left = listed.filter(awaitsDecision).length;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t(`${k}.title`)}</DialogTitle>
          <DialogDescription>{t(`${k}.description`)}</DialogDescription>
        </DialogHeader>
        {d ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold">{d.name}</h3>
                <p className="truncate text-xs text-muted-foreground">
                  {d.address}
                </p>
              </div>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onOpenSite(d.id)}
              >
                <Eye />
                {t("work.boundaries.openSite")}
              </Button>
            </div>
            <Facts d={d} />
            <UnderwritingMessages d={d} />
            <div className="border-t pt-3">
              <ReviewDecisionSection key={d.id} d={d} />
            </div>
            <div className="flex items-center justify-between gap-2 border-t pt-3">
              <p className="text-sm text-muted-foreground">
                {t(`${k}.position`, {
                  index: Math.min(index, listed.length - 1) + 1,
                  total: listed.length,
                  left,
                })}
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={index === 0}
                  onClick={() => setIndex(index - 1)}
                >
                  <ChevronLeft />
                  {t("work.boundaries.previous")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={index >= listed.length - 1}
                  onClick={() => setIndex(index + 1)}
                >
                  {t("work.boundaries.next")}
                  <ChevronRight />
                </Button>
              </div>
            </div>
          </>
        ) : (
          <EmptyState compact icon={ClipboardCheck} title={t(`${k}.none`)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The figures and contract terms, with "not stated" where one is missing. */
function Facts({ d }: Readonly<{ d: AnalyzedDealership }>): React.JSX.Element {
  const { t } = useTranslation();
  const amount = (value: number | undefined): string =>
    value == null ? t("work.proposal.noValue") : eur(value);
  const vehicles = countedVehicles(d.detection);
  const zone = dealershipHailZone(d)?.zone;
  const waiting = [
    openCase(d.dealerCases, "questionnaire"),
    openCase(d.dealerCases, "hail"),
  ].some((c) => c?.status === "sent");
  const rows: Array<[string, string]> = [
    [t("dashboard.hailEal"), amount(d.risk?.eal)],
    [t("dashboard.totalExposure"), amount(d.risk?.exposureEur)],
    [
      t("common.vehicles"),
      vehicles == null ? t("work.proposal.noValue") : num(vehicles),
    ],
    [
      t("portfolioImport.field.declaredVehicles"),
      d.declaredVehicles == null
        ? t("work.proposal.noValue")
        : num(d.declaredVehicles),
    ],
    [t("dashboard.hailZone"), zone == null ? "–" : String(zone)],
    [t("portfolioImport.field.assetValue"), amount(d.assetValue)],
    [t("portfolioImport.field.productLimitEur"), amount(d.productLimitEur)],
    [
      t("portfolioImport.field.deductibleEur"),
      d.deductibleEur == null && d.deductibleText
        ? d.deductibleText
        : amount(d.deductibleEur),
    ],
  ];
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {waiting && (
        <p className="text-xs text-warning-foreground">
          {t("work.decisions.waiting")}
        </p>
      )}
    </div>
  );
}
