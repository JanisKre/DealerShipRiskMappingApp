import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Check, Loader2, RotateCcw, X } from "lucide-react";
import {
  acceptableTogether,
  canUndo,
  currentValue,
  isStale,
  type Proposal,
  type ProposalChange,
} from "@shared/proposals";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { eur, isoDate, num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { proposalTarget } from "@renderer/store/app/workActions";

const AMOUNTS: ReadonlySet<string> = new Set([
  "assetValue",
  "vehicleValueEur",
  "productLimitEur",
  "deductibleEur",
]);

/** What the change is about: "Address", "Deductible", a site question. */
function subject(t: TFunction, change: ProposalChange): string {
  if (change.kind === "contract")
    return t(`portfolioImport.field.${change.field}`);
  if (change.kind === "dealerAnswer")
    return t(`siteQuestions.short.${change.question}`);
  return t(`work.proposal.kind.${change.kind}`);
}

function valueText(
  t: TFunction,
  change: ProposalChange,
  value: string | number | boolean | null,
): string {
  if (value == null || value === "") return t("work.proposal.noValue");
  if (typeof value === "boolean")
    return t(`siteQuestions.value.${value ? "yes" : "no"}`);
  if (typeof value === "number")
    return change.kind === "contract" && AMOUNTS.has(change.field)
      ? eur(value)
      : num(value);
  if (change.kind === "dealerAnswer")
    return t(`siteQuestions.value.${value}`, { defaultValue: value });
  return value;
}

function newValue(change: ProposalChange): string | number | boolean | null {
  if (change.kind === "address") return change.address;
  return change.kind === "reanalyse" ? null : change.value;
}

/** Who proposed it and on what ground, in one line. */
function origin(t: TFunction, p: Proposal): string {
  const by = p.by ? ` (${p.by})` : "";
  const parts = [`${t(`work.proposal.source.${p.source}`)}${by}`];
  if (p.reason)
    parts.push(
      p.source === "agent"
        ? p.reason
        : t(`work.proposal.how.${p.reason}`, { defaultValue: p.reason }),
    );
  parts.push(isoDate(p.at));
  return parts.join(" · ");
}

/**
 * Proposed changes, old → new, each decided on its own. Only what a fixed
 * rule found for certain, and new analyses, can be accepted together
 * (shared/proposals.ts). Decided ones stay below with an undo.
 */
export function ProposalList({
  proposals,
  empty,
}: Readonly<{
  proposals: Proposal[];
  /** Shown when nothing is open. */
  empty?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const dealerships = useAppStore((s) => s.dealerships);
  const pendingAnalysis = useAppStore((s) => s.pendingAnalysis);
  const failedInputs = useAppStore((s) => s.failedInputs);
  const accept = useAppStore((s) => s.acceptProposals);
  const reject = useAppStore((s) => s.rejectProposals);
  const undo = useAppStore((s) => s.undoProposals);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const target = (p: Proposal): ReturnType<typeof proposalTarget> =>
    proposalTarget({ dealerships, pendingAnalysis, failedInputs }, p.siteId);
  const open = proposals.filter((p) => p.status === "open");
  const usable = open.filter((p) => !isStale(p, target(p)));
  const together = usable.filter(acceptableTogether);
  const decided = proposals
    .filter((p) => p.status !== "open")
    .sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""))
    .slice(0, 20);

  async function run(
    ids: string[],
    work: () => Promise<Record<string, string>>,
  ): Promise<void> {
    setBusy(new Set(ids));
    try {
      const failed = Object.values(await work());
      if (failed.length > 0)
        notify.warning(t("work.proposal.failed", { count: failed.length }), {
          description: t(
            failed.includes("stale")
              ? "work.proposal.failedStale"
              : failed.includes("busy")
                ? "work.proposal.failedBusy"
                : "work.proposal.failedOther",
          ),
        });
    } catch (error) {
      notify.failed(error, t("common.saveFailed"));
    } finally {
      setBusy(new Set());
    }
  }
  const acceptIds = (ids: string[]): Promise<void> =>
    run(ids, async () => (await accept(ids)).failed);

  return (
    <div className="space-y-4 text-sm">
      {open.length === 0 && empty && (
        <EmptyState compact icon={Check} title={empty} />
      )}
      {together.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {t("work.proposal.togetherHint")}
          </p>
          <Button
            size="xs"
            variant="outline"
            disabled={busy.size > 0}
            onClick={() => void acceptIds(together.map((p) => p.id))}
          >
            <Check />
            {t("work.proposal.acceptTogether", { count: together.length })}
          </Button>
        </div>
      )}
      {open.length > 0 && (
        <ul className="divide-y rounded-md border">
          {open.map((p) => {
            const site = target(p);
            const stale = isStale(p, site);
            const value = newValue(p.change);
            return (
              <li key={p.id} className="space-y-1 px-3 py-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {site?.name ?? t("work.proposal.gone")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {subject(t, p.change)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={stale || busy.size > 0}
                      onClick={() => void acceptIds([p.id])}
                    >
                      {busy.has(p.id) ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <Check />
                      )}
                      {t("work.proposal.accept")}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={busy.size > 0}
                      onClick={() =>
                        void run([p.id], async () => {
                          await reject([p.id]);
                          return {};
                        })
                      }
                    >
                      <X />
                      {t("work.proposal.reject")}
                    </Button>
                  </div>
                </div>
                {value != null && site && (
                  <p className="break-words">
                    <span className="text-muted-foreground line-through">
                      {valueText(t, p.change, currentValue(p.change, site))}
                    </span>{" "}
                    → {valueText(t, p.change, value)}
                  </p>
                )}
                {p.change.kind === "address" && !p.change.exact && (
                  <p className="text-xs text-warning-foreground">
                    {t("work.proposal.nearOnly")}
                  </p>
                )}
                {p.change.kind === "dealerAnswer" && p.change.quote && (
                  <p className="break-words text-xs text-muted-foreground">
                    {t("work.proposal.quote", { quote: p.change.quote })}
                  </p>
                )}
                {stale && (
                  <p className="text-xs text-warning-foreground">
                    {t("work.proposal.stale")}
                  </p>
                )}
                <p className="break-words text-xs text-muted-foreground">
                  {origin(t, p)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {decided.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium">{t("work.proposal.decided")}</p>
          <ul className="space-y-1 text-xs">
            {decided.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <Badge variant="outline">
                  {t(`work.proposal.status.${p.status}`)}
                </Badge>
                <span className="min-w-0 flex-1 truncate">
                  {target(p)?.name ?? t("work.proposal.gone")} ·{" "}
                  {subject(t, p.change)}
                </span>
                {canUndo(p) && (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy.size > 0}
                    onClick={() =>
                      void run([p.id], async () => (await undo([p.id])).failed)
                    }
                  >
                    <RotateCcw />
                    {t("work.proposal.undo")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
