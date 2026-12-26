import { savedPortfolioId } from "@renderer/lib/savedPortfolio";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FileSpreadsheet, Loader2, Save } from "lucide-react";
import { notify } from "@renderer/lib/notify";
import type { AnalyzedDealership, Session } from "@shared/types";
import {
  diffPortfolios,
  portfolioDiffFacts,
  type DiffSideTotals,
  type NumberDiff,
} from "@shared/portfolio-diff";
import { sessionParameters } from "@shared/parameters";
import { AiExplanation } from "@renderer/components/ai/AiExplanation";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Skeleton } from "@renderer/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { eur, exportLocale, isoDate, num } from "@renderer/lib/format";
import { saveComparisonSnapshot } from "@renderer/lib/comparisonSnapshot";
import { useAppStore } from "@renderer/store/appStore";
import { portfolioName } from "@renderer/lib/portfolioName";

/** "Stand speichern" with its toasts; shared by the header and the dialog. */
export function useSaveSnapshot(onSaved?: () => void): {
  saving: boolean;
  save: () => Promise<void>;
} {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  async function save(): Promise<void> {
    setSaving(true);
    try {
      const { name } = await saveComparisonSnapshot(t);
      notify.success(t("ui.snapshotSaved", { name }), {
        description: t("ui.snapshotSavedHint"),
      });
      onSaved?.();
    } catch (err) {
      notify.error(t("ui.snapshotFailed"), { cause: err });
    } finally {
      setSaving(false);
    }
  }
  return { saving, save };
}

/**
 * Compares the active portfolio against a saved snapshot or portfolio (last
 * year's state, for a renewal): per location the change in vehicles,
 * exposure, EAL, zone, declared value, limit, deductible and accumulation
 * (matched by contract number, id, address, then name), the portfolio totals before and
 * after, and an Excel export of the whole comparison.
 */
export function ComparisonView({
  open,
  onOpenChange,
  baselineId,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Compared with this state right away (the one saved before a renewal). */
  baselineId?: string;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const dealerships = useAppStore((s) => s.dealerships);
  const sessionId = useAppStore((s) => s.sessionId);
  const [sessions, setSessions] = useState<
    Array<{ id: string; name: string; updatedAt: string }>
  >([]);
  const [baseline, setBaseline] = useState<Session | null>(null);
  const [loading, setLoading] = useState(false);

  const loadSessions = useCallback(async (): Promise<void> => {
    // The active portfolio is the comparison target, not a baseline.
    const all = await window.api.listSessions();
    setSessions(all.filter((s) => s.id !== sessionId));
  }, [sessionId]);
  useEffect(() => {
    if (open) void loadSessions();
    // A reopened dialog starts without a result: the select is empty again,
    // and a result without its baseline named cannot be read.
    else setBaseline(null);
  }, [open, loadSessions]);
  useEffect(() => {
    if (!open || !baselineId) return;
    let cancelled = false;
    void window.api
      .loadSession(baselineId)
      .then((session) => {
        if (!cancelled) setBaseline(session);
      })
      .catch((err: unknown) => {
        console.error("Loading the comparison state failed:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [open, baselineId]);
  const snapshot = useSaveSnapshot(() => void loadSessions());

  async function pick(id: string): Promise<void> {
    setLoading(true);
    try {
      setBaseline(await window.api.loadSession(id));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-auto">
        <DialogHeader>
          <DialogTitle>{t("ui.portfolioComparison")}</DialogTitle>
          <DialogDescription>{t("ui.compareDescription")}</DialogDescription>
        </DialogHeader>

        {/* How to get a comparison point, so an empty list is no dead end. */}
        <div className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
          <p className="min-w-0 flex-1 text-muted-foreground">
            {sessions.length === 0 && (
              <span className="block font-medium text-foreground">
                {t("ui.noOtherSessions")}
              </span>
            )}
            {t("ui.compareHowTo")}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={snapshot.saving}
            onClick={() => void snapshot.save()}
          >
            {snapshot.saving ? <Loader2 className="animate-spin" /> : <Save />}
            {t("ui.saveSnapshot")}
          </Button>
        </div>
        {sessions.length > 0 && (
          <Select value={baseline?.id ?? ""} onValueChange={pick}>
            <SelectTrigger className="max-w-sm">
              <SelectValue placeholder={t("ui.selectBaseline")} />
            </SelectTrigger>
            <SelectContent>
              {sessions.map((s) => {
                // A saved state already names its date ("… – Stand
                // 14.12.2026, 12:33"); repeating it reads as a mistake.
                const date = isoDate(s.updatedAt);
                const name = portfolioName(s.name, t);
                return (
                  <SelectItem key={s.id} value={s.id}>
                    {name.includes(date) ? name : `${name} · ${date}`}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        )}

        {loading && <Skeleton className="h-32 w-full" />}
        {baseline && (
          <DiffResult
            current={dealerships}
            baseline={baseline}
            baselineName={portfolioName(baseline.name, t)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DiffResult({
  current,
  baseline,
  baselineName,
}: {
  current: AnalyzedDealership[];
  baseline: Session;
  baselineName: string;
}): React.JSX.Element {
  const { t } = useTranslation();
  const parameters = useAppStore((s) => s.parameters);
  const diff = useMemo(
    () =>
      diffPortfolios(current, baseline.dealerships, {
        currentParameters: parameters,
        baselineParameters: sessionParameters(baseline),
      }),
    [current, baseline, parameters],
  );
  const [exporting, setExporting] = useState(false);
  async function exportExcel(): Promise<void> {
    setExporting(true);
    try {
      const { path } = await window.api.exportComparison({
        currentId: await savedPortfolioId(),
        baselineId: baseline.id,
        locale: exportLocale(),
      });
      if (path) notify.exported("workflow.comparison.exported", path);
    } catch (err) {
      notify.error(t("ui.exportFailed"), { cause: err });
    } finally {
      setExporting(false);
    }
  }
  const facts = useMemo(
    () => portfolioDiffFacts(diff, baselineName),
    [diff, baselineName],
  );
  const { totals } = diff;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {t("ui.compareTotals", {
            added: totals.added,
            removed: totals.removed,
            changed: totals.changed,
            unchanged: totals.unchanged,
          })}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={exporting}
          onClick={() => void exportExcel()}
        >
          {exporting ? (
            <Loader2 className="animate-spin" />
          ) : (
            <FileSpreadsheet />
          )}
          {t("workflow.comparison.export")}
        </Button>
      </div>
      <TotalsTable before={diff.before} after={diff.after} />
      <AiExplanation
        topic="comparison"
        facts={
          totals.added + totals.removed + totals.changed > 0 ? facts : null
        }
        label={t("ui.compareExplain")}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("dashboard.locations")}</TableHead>
            <TableHead className="text-right">
              Δ {t("common.vehicles")}
            </TableHead>
            <TableHead className="text-right">Δ Exposure</TableHead>
            <TableHead className="text-right">Δ EAL</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {diff.rows.map((row) => (
            <TableRow key={`${row.status}:${row.id}`}>
              <TableCell className="font-medium">
                {row.name}
                {(row.status === "added" || row.status === "removed") && (
                  <Badge variant="outline" className="ml-2">
                    {t(`ui.compareStatus.${row.status}`)}
                  </Badge>
                )}
                {(row.declined.from || row.declined.to) && (
                  <Badge variant="outline" className="ml-2">
                    {t(
                      row.declined.to || row.status === "removed"
                        ? "dashboard.declinedBadge"
                        : "workflow.comparison.declinedBefore",
                    )}
                  </Badge>
                )}
                {/* A change of the hail zone alone left "0 | 0" in a row
                    counted as changed. */}
                {row.status !== "added" &&
                  row.status !== "removed" &&
                  row.hailZone.from !== row.hailZone.to && (
                    <Badge variant="outline" className="ml-2">
                      {t("ui.compareZoneChange", {
                        from: row.hailZone.from ?? "–",
                        to: row.hailZone.to ?? "–",
                      })}
                    </Badge>
                  )}
                {row.differences.length > 0 && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    {t("workflow.comparison.differences", {
                      list: row.differences
                        .map((key) =>
                          t(`workflow.comparison.difference.${key}`),
                        )
                        .join(", "),
                    })}
                  </span>
                )}
                {row.status === "changed" && (
                  <ContractBadges
                    figures={[
                      ["assetValue", row.assetValue],
                      ["limit", row.limit],
                      ["deductible", row.deductible],
                    ]}
                  />
                )}
                {row.status === "changed" &&
                  row.accumulation.from !== row.accumulation.to && (
                    <Badge variant="outline" className="ml-2">
                      {t("workflow.comparison.accumulationChange", {
                        from:
                          row.accumulation.from == null
                            ? "–"
                            : eur(row.accumulation.from),
                        to:
                          row.accumulation.to == null
                            ? "–"
                            : eur(row.accumulation.to),
                      })}
                    </Badge>
                  )}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                <Delta value={row.vehicles.delta} fmt={(n) => num(n)} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                <Delta value={row.exposure.delta} fmt={(n) => eur(n)} />
              </TableCell>
              <TableCell className="text-right tabular-nums">
                <Delta value={row.eal.delta} fmt={(n) => eur(n)} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Changed contract terms of a row, "Limit 1,0 Mio. € → 1,2 Mio. €". */
function ContractBadges({
  figures,
}: Readonly<{
  figures: Array<["assetValue" | "limit" | "deductible", NumberDiff]>;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <>
      {figures
        .filter(([, value]) => value.from !== value.to)
        .map(([key, value]) => (
          <Badge key={key} variant="outline" className="ml-2">
            {t("workflow.comparison.termChange", {
              term: t(`workflow.comparison.terms.${key}`),
              from: value.from == null ? "–" : eur(value.from),
              to: value.to == null ? "–" : eur(value.to),
            })}
          </Badge>
        ))}
    </>
  );
}

/** Portfolio totals before and after, with the change. */
function TotalsTable({
  before,
  after,
}: Readonly<{
  before: DiffSideTotals;
  after: DiffSideTotals;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const rows: Array<[keyof DiffSideTotals, (n: number) => string]> = [
    ["sites", (n) => num(n)],
    // Only when there are any: the figures below leave them out.
    ...(before.declined + after.declined > 0
      ? [
          ["declined", (n) => num(n)] as [
            keyof DiffSideTotals,
            (n: number) => string,
          ],
        ]
      : []),
    ["exposure", (n) => eur(n)],
    ["eal", (n) => eur(n)],
    ["assetValue", (n) => eur(n)],
    ["limit", (n) => eur(n)],
    ["accumulations", (n) => num(n)],
    ["largestAccumulation", (n) => eur(n)],
  ];
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("workflow.comparison.totals")}</TableHead>
          <TableHead className="text-right">
            {t("workflow.comparison.before")}
          </TableHead>
          <TableHead className="text-right">
            {t("workflow.comparison.after")}
          </TableHead>
          <TableHead className="text-right">Δ</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(([key, fmt]) => {
          const from = before[key];
          const to = after[key];
          return (
            <TableRow key={key}>
              <TableCell>{t(`workflow.comparison.figures.${key}`)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {from == null ? "–" : fmt(from)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {to == null ? "–" : fmt(to)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {from == null || to == null ? (
                  "–"
                ) : (
                  <Delta value={to - from} fmt={fmt} />
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * A change, signed and in the unit of its row. Neutral color: more sites,
 * a higher sum insured or more exposure is not "worse" by itself, and the
 * comparison judges nothing.
 */
function Delta({
  value,
  fmt,
}: {
  value: number;
  fmt: (n: number) => string;
}): React.JSX.Element {
  // A difference that rounds to nothing (0.40 €) reads as "0 €", muted.
  if (Math.abs(value) < 0.5)
    return <span className="text-muted-foreground">{fmt(0)}</span>;
  return (
    <span>
      {value > 0 ? "+" : ""}
      {fmt(value)}
    </span>
  );
}
