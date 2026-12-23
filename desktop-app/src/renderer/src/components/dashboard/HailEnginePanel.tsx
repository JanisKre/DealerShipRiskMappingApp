import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronRight,
  CircleCheck,
  CloudHail,
  FolderInput,
  Loader2,
  MapPin,
  MoreHorizontal,
  OctagonAlert,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import type {
  HailCandidateAssessment,
  HailClusterSummary,
  HailPortfolioSummary,
  HailProgress,
} from "@shared/hail-engine/contract";
import type { AnalyzedDealership } from "@shared/types";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@renderer/components/ui/card";
import { Progress } from "@renderer/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@renderer/components/ui/table";
import { eur, num, pct } from "@renderer/lib/format";
import { hailEngineInputKey, hailEngineSplit } from "@renderer/lib/hailEngine";
import { notify } from "@renderer/lib/notify";
import { useAppStore } from "@renderer/store/appStore";
import { useHailModelStore } from "@renderer/store/hailModelStore";
import { largestAccumulations } from "./AccumulationClusterTable";
import { Figure } from "./Figure";
import { TileInfo } from "./TileInfo";

/** Clusters shown before "show all". */
const INITIAL_ROWS = 10;
/** New-business sites per request, so the progress moves. */
const CANDIDATES_PER_REQUEST = 10;

type AccumulationClass = HailClusterSummary["accumulationClass"];

const CLASS_VARIANT = {
  low: "outline",
  mid: "warning",
  high: "destructive",
} as const;

function ClassBadge({
  value,
}: Readonly<{ value: AccumulationClass }>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Badge variant={CLASS_VARIANT[value]}>
      {t(`dashboard.hailEngine.class.${value}`)}
    </Badge>
  );
}

const LIGHT = {
  green: { variant: "outline", icon: CircleCheck },
  amber: { variant: "warning", icon: TriangleAlert },
  red: { variant: "destructive", icon: OctagonAlert },
} as const;

function LightBadge({
  value,
}: Readonly<{ value: HailCandidateAssessment["light"] }>): React.JSX.Element {
  const { t } = useTranslation();
  const { variant, icon: Icon } = LIGHT[value];
  return (
    <Badge variant={variant} className="gap-1">
      <Icon className="size-3.5" aria-hidden />
      {t(`dashboard.hailEngine.light.${value}`)}
    </Badge>
  );
}

interface EngineResult {
  /** The inputs it was calculated from (`hailEngineInputKey`). */
  key: string;
  portfolio: HailPortfolioSummary;
  assessments: HailCandidateAssessment[];
}

/**
 * Storm-based hail accumulation (docs/risk-model.md, "Hail engine"): the
 * existing business simulated over the storm catalogue of the installed
 * hail model, its loss levels and the clusters the same storms hit; the
 * new-business sites one by one against it. The accumulations by distance
 * stay as the comparison. Runs on request: the first run of a large book
 * takes minutes, later runs reuse the results per site.
 */
export function HailEnginePanel({
  portfolio,
  onSelect,
  onShowLocations,
}: Readonly<{
  /** The whole portfolio: a filter must not change the accumulation. */
  portfolio: AnalyzedDealership[];
  onSelect: (d: AnalyzedDealership) => void;
  onShowLocations: (ids: string[]) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const parameters = useAppStore((s) => s.parameters);
  const status = useHailModelStore((s) => s.status);
  const setStatus = useHailModelStore((s) => s.setStatus);
  const refreshStatus = useHailModelStore((s) => s.refresh);
  const [installing, setInstalling] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<HailProgress | null>(null);
  const [assessed, setAssessed] = useState<number | null>(null);
  const [result, setResult] = useState<EngineResult | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const mounted = useRef(true);

  useEffect(() => void refreshStatus(), [refreshStatus]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const split = useMemo(() => hailEngineSplit(portfolio), [portfolio]);
  const inputKey = useMemo(
    () => hailEngineInputKey(split.book, split.candidates),
    [split],
  );
  const byId = useMemo(
    () => new Map(portfolio.map((d) => [d.id, d])),
    [portfolio],
  );
  const byDistance = useMemo(
    () =>
      largestAccumulations(
        portfolio.filter((d) => d.insured === true),
        parameters,
      ).length,
    [portfolio, parameters],
  );

  async function install(): Promise<void> {
    setInstalling(true);
    try {
      const next = await window.api.hailModelInstall();
      if (!next) return;
      setStatus(next);
      setResult(null);
      notify.success(
        t("dashboard.hailEngine.installed", { version: next.modelVersion }),
      );
    } catch (error) {
      notify.failed(error, t("dashboard.hailEngine.installFailed"));
    } finally {
      setInstalling(false);
    }
  }

  async function remove(): Promise<void> {
    setRemoving(true);
    try {
      setStatus(await window.api.hailModelRemove());
      setResult(null);
      notify.success(t("dashboard.hailEngine.removed"));
    } catch (error) {
      notify.failed(error, t("dashboard.hailEngine.removeFailed"));
      await refreshStatus();
    } finally {
      setRemoving(false);
      setConfirmRemove(false);
    }
  }

  async function run(): Promise<void> {
    setRunning(true);
    setProgress(null);
    setAssessed(null);
    const unsubscribe = window.api.onHailModelProgress(setProgress);
    try {
      const summary = await window.api.hailModelPortfolio(split.book);
      const assessments: HailCandidateAssessment[] = [];
      for (
        let k = 0;
        k < split.candidates.length && mounted.current;
        k += CANDIDATES_PER_REQUEST
      ) {
        setAssessed(k);
        const part = await window.api.hailModelAssess({
          book: split.book,
          candidates: split.candidates.slice(k, k + CANDIDATES_PER_REQUEST),
        });
        assessments.push(...part.assessments);
      }
      setResult({ key: inputKey, portfolio: summary, assessments });
    } catch (error) {
      notify.failed(error, t("dashboard.hailEngine.failed"));
    } finally {
      unsubscribe();
      setRunning(false);
    }
  }

  function toggle(id: string): void {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** Members by exposure; the first one names the cluster. */
  function members(ids: string[]): AnalyzedDealership[] {
    return ids
      .map((id) => byId.get(id))
      .filter((d): d is AnalyzedDealership => d != null)
      .sort((a, b) => (b.risk?.exposureEur ?? 0) - (a.risk?.exposureEur ?? 0));
  }

  const summary = result?.portfolio;
  const clusters = summary?.clusters ?? [];
  const grouped = clusters.filter((c) => c.memberIds.length > 1);
  const visible = showAll ? grouped : grouped.slice(0, INITIAL_ROWS);
  const count = (value: AccumulationClass): number =>
    clusters.filter((c) => c.accumulationClass === value).length;
  const stale = result != null && result.key !== inputKey;
  const tail = pct(summary?.tailShareOfSeasons ?? 0.05);
  const progressText =
    assessed != null
      ? t("dashboard.hailEngine.progressNew", {
          done: num(assessed),
          total: num(split.candidates.length),
        })
      : t("dashboard.hailEngine.progress", {
          done: num(progress?.done ?? 0),
          total: num(progress?.total ?? split.book.length),
        });
  const progressValue =
    assessed != null
      ? (100 * assessed) / Math.max(1, split.candidates.length)
      : (100 * (progress?.done ?? 0)) / Math.max(1, progress?.total ?? 1);

  const title = (
    <CardTitle className="flex items-center gap-1.5">
      {t("dashboard.hailEngine.title")}
      <TileInfo
        topic="hailEngine"
        label={t("dashboard.hailEngine.title")}
        values={{
          tail,
          mid: pct(summary?.classThresholds.mid ?? 0.01),
          high: pct(summary?.classThresholds.high ?? 0.05),
          model:
            status?.installed === true
              ? [
                  t("dashboard.hailEngine.model", {
                    version: status.modelVersion,
                    storms: num(status.storms),
                    seasons: num(status.seasons),
                  }),
                  // Attribution the licences of the source data ask for.
                  status.provenance &&
                    t("dashboard.hailEngine.sources", {
                      sources: status.provenance,
                    }),
                ]
                  .filter(Boolean)
                  .join(" ")
              : "",
        }}
      />
    </CardTitle>
  );

  if (status?.installed !== true) {
    return (
      <Card>
        <CardHeader>{title}</CardHeader>
        <CardContent>
          <EmptyState
            compact
            icon={CloudHail}
            title={t(
              status?.error
                ? "dashboard.hailEngine.invalid"
                : "dashboard.hailEngine.notInstalled",
            )}
            description={t("dashboard.hailEngine.notInstalledHint")}
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => void install()}
                disabled={installing || status == null}
              >
                {installing && <Loader2 className="animate-spin" />}
                {t("dashboard.hailEngine.install")}
              </Button>
            }
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        {title}
        <CardDescription>
          {[
            t("dashboard.hailEngine.description", {
              book: num(split.book.length),
              candidates: num(split.candidateTotal),
            }),
            split.candidateTotal > split.candidates.length
              ? t("dashboard.hailEngine.capped", {
                  count: split.candidates.length,
                })
              : "",
            split.notInGermany > 0
              ? t("dashboard.hailEngine.notInGermany", {
                  count: split.notInGermany,
                })
              : "",
          ]
            .filter(Boolean)
            .join(" ")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void run()}
            disabled={running || split.book.length === 0}
          >
            {running && <Loader2 className="animate-spin" />}
            {result
              ? t("dashboard.hailEngine.recalculate")
              : t("dashboard.hailEngine.calculate")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <HintButton
                variant="ghost"
                size="icon-sm"
                aria-label={t("dashboard.hailEngine.manage")}
                disabled={running || installing || removing}
              >
                {installing ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <MoreHorizontal />
                )}
              </HintButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void install()}>
                <FolderInput /> {t("dashboard.hailEngine.replace")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => setConfirmRemove(true)}
              >
                <Trash2 /> {t("dashboard.hailEngine.remove")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {(split.book.length === 0 || (stale && !running)) && (
            <p className="text-sm text-muted-foreground">
              {t(
                split.book.length === 0
                  ? "dashboard.hailEngine.noBook"
                  : "dashboard.hailEngine.stale",
              )}
            </p>
          )}
        </div>
        {running && (
          <div className="space-y-1">
            <Progress value={progressValue} aria-label={progressText} />
            <p className="text-xs text-muted-foreground">{progressText}</p>
          </div>
        )}

        {summary && (
          <>
            <dl className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
              <Figure
                label={t("dashboard.hailEngine.kpi.annualMean")}
                value={eur(summary.annualMeanEur)}
              />
              <Figure
                label={t("dashboard.hailEngine.kpi.oep200")}
                value={eur(summary.oepEur["200"])}
              />
              <Figure
                label={t("dashboard.hailEngine.kpi.aep200")}
                value={eur(summary.aepEur["200"])}
              />
              <Figure
                label={t("dashboard.hailEngine.kpi.tail", { tail })}
                value={eur(summary.portfolioTailEur)}
              />
            </dl>
            <p className="text-sm text-muted-foreground">
              {[
                t("dashboard.hailEngine.classes", {
                  high: num(count("high")),
                  mid: num(count("mid")),
                  low: num(count("low")),
                }),
                t("dashboard.hailEngine.comparison", {
                  storm: num(grouped.length),
                  distance: num(byDistance),
                  radius: parameters.accumulationRadiusKm,
                }),
                summary.offGridIds.length > 0
                  ? t("dashboard.hailEngine.offGrid", {
                      count: summary.offGridIds.length,
                    })
                  : "",
              ]
                .filter(Boolean)
                .join(" ")}
            </p>

            {grouped.length > 0 && (
              <div className="rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8" />
                      <TableHead className="w-full min-w-48 whitespace-normal">
                        {t("dashboard.hailEngine.cluster")}
                      </TableHead>
                      <TableHead className="hidden @6xl:table-cell text-right">
                        {t("common.vehicles")}
                      </TableHead>
                      <TableHead className="hidden @4xl:table-cell text-right whitespace-normal">
                        {t("dashboard.hailEngine.stormsPerYear")}
                      </TableHead>
                      <TableHead className="text-right whitespace-normal">
                        {t("dashboard.hailEngine.oep200")}
                      </TableHead>
                      <TableHead className="hidden @4xl:table-cell text-right whitespace-normal">
                        {t("dashboard.hailEngine.share", { tail })}
                      </TableHead>
                      <TableHead>
                        {t("dashboard.hailEngine.classLabel")}
                      </TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visible.map((c, index) => {
                      const list = members(c.memberIds);
                      const open = expanded.has(c.clusterId);
                      const label = list[0]?.name ?? c.clusterId;
                      return (
                        <Fragment key={c.clusterId}>
                          <TableRow
                            className="cursor-pointer"
                            onClick={() => toggle(c.clusterId)}
                          >
                            <TableCell>
                              <HintButton
                                variant="ghost"
                                size="icon-xs"
                                aria-expanded={open}
                                aria-label={t(
                                  open
                                    ? "dashboard.accumulations.collapse"
                                    : "dashboard.accumulations.expand",
                                  { name: label },
                                )}
                                side="right"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  toggle(c.clusterId);
                                }}
                              >
                                <ChevronRight
                                  className={`size-4 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
                                />
                              </HintButton>
                            </TableCell>
                            <TableCell className="max-w-0 font-medium">
                              <span className="mr-2 text-muted-foreground tabular-nums">
                                {index + 1}.
                              </span>
                              {label}
                              <span className="font-normal text-muted-foreground">
                                {" "}
                                {t("dashboard.accumulations.more", {
                                  count: c.memberIds.length - 1,
                                })}
                              </span>
                            </TableCell>
                            <TableCell className="hidden @6xl:table-cell text-right tabular-nums">
                              {num(c.vehicles)}
                            </TableCell>
                            <TableCell className="hidden @4xl:table-cell text-right tabular-nums">
                              {num(c.stormsPerYear, 2)}
                            </TableCell>
                            <TableCell className="text-right font-medium tabular-nums">
                              {eur(c.oep200Eur)}
                            </TableCell>
                            <TableCell className="hidden @4xl:table-cell text-right tabular-nums">
                              {pct(c.shareOfPortfolioTail, 1)}
                            </TableCell>
                            <TableCell>
                              <ClassBadge value={c.accumulationClass} />
                            </TableCell>
                            <TableCell className="text-right">
                              <HintButton
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t(
                                  "dashboard.accumulations.showOnMap",
                                )}
                                side="left"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onShowLocations(c.memberIds);
                                }}
                              >
                                <MapPin />
                              </HintButton>
                            </TableCell>
                          </TableRow>
                          {open &&
                            list.map((d) => (
                              <TableRow
                                key={`${c.clusterId}-${d.id}`}
                                className="bg-muted/30"
                              >
                                <TableCell />
                                <TableCell colSpan={7} className="pl-8">
                                  <SiteLink d={d} onSelect={onSelect} />
                                </TableCell>
                              </TableRow>
                            ))}
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
            {grouped.length > INITIAL_ROWS && (
              <div className="flex justify-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowAll((value) => !value)}
                >
                  {showAll
                    ? t("dashboard.showLess")
                    : t("dashboard.showAll", { count: grouped.length })}
                </Button>
              </div>
            )}

            {result.assessments.length > 0 && (
              <NewBusiness
                assessments={result.assessments}
                tail={tail}
                siteOf={(id) => byId.get(id)}
                clusterName={(ids) => members(ids)[0]?.name ?? "–"}
                onSelect={onSelect}
              />
            )}
          </>
        )}
      </CardContent>
      <Dialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dashboard.hailEngine.removeTitle")}</DialogTitle>
            <DialogDescription>
              {t("dashboard.hailEngine.removeText", {
                version: status.modelVersion,
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t("common.cancel")}</Button>
            </DialogClose>
            <Button
              variant="destructive"
              onClick={() => void remove()}
              disabled={removing}
            >
              {removing ? <Loader2 className="animate-spin" /> : <Trash2 />}
              {t("dashboard.hailEngine.removeConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function SiteLink({
  d,
  onSelect,
}: Readonly<{
  d: AnalyzedDealership;
  onSelect: (d: AnalyzedDealership) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Button
      variant="link"
      size="inline"
      className="block text-left font-normal break-words whitespace-normal text-foreground"
      aria-label={t("dashboard.table.openDetails", { name: d.name })}
      onClick={() => onSelect(d)}
    >
      {d.name}
    </Button>
  );
}

/** Each new-business site on its own against the existing business. */
function NewBusiness({
  assessments,
  tail,
  siteOf,
  clusterName,
  onSelect,
}: Readonly<{
  assessments: HailCandidateAssessment[];
  /** Tail share of the seasons, formatted ("5 %"). */
  tail: string;
  siteOf: (id: string) => AnalyzedDealership | undefined;
  clusterName: (memberIds: string[]) => string;
  onSelect: (d: AnalyzedDealership) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <section
      className="space-y-2"
      aria-label={t("dashboard.hailEngine.newBusiness")}
    >
      <h3 className="text-sm font-semibold">
        {t("dashboard.hailEngine.newBusiness")}
      </h3>
      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-40">
                {t("dashboard.hailEngine.site")}
              </TableHead>
              <TableHead className="text-right whitespace-normal">
                {t("dashboard.hailEngine.events")}
              </TableHead>
              <TableHead className="hidden @5xl:table-cell text-right whitespace-normal">
                {t("dashboard.hailEngine.mix")}
              </TableHead>
              <TableHead className="hidden @3xl:table-cell">
                {t("dashboard.hailEngine.joins")}
              </TableHead>
              <TableHead className="whitespace-normal">
                {t("dashboard.hailEngine.classChange")}
              </TableHead>
              <TableHead className="hidden @4xl:table-cell text-right whitespace-normal">
                {t("dashboard.hailEngine.tailChange", { tail })}
              </TableHead>
              <TableHead>{t("dashboard.hailEngine.check")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {assessments.map((a) => {
              const d = siteOf(a.id);
              const name = d ? <SiteLink d={d} onSelect={onSelect} /> : a.id;
              if (!a.onGrid)
                return (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{name}</TableCell>
                    <TableCell
                      colSpan={6}
                      className="text-sm text-muted-foreground"
                    >
                      {t("dashboard.hailEngine.outside")}
                    </TableCell>
                  </TableRow>
                );
              const reasons = [
                a.hazardFlag &&
                  t("dashboard.hailEngine.hazardFlag", {
                    index: num(a.hazardIndex, 1),
                  }),
                a.accumulationFlag &&
                  t("dashboard.hailEngine.accumulationFlag"),
              ].filter(Boolean);
              return (
                <TableRow key={a.id}>
                  <TableCell className="font-medium">{name}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {num(a.lambda, 3)}
                  </TableCell>
                  <TableCell className="hidden @5xl:table-cell text-right whitespace-nowrap tabular-nums">
                    {a.pS == null
                      ? "–"
                      : `${pct(a.pS)} / ${pct(a.pM)} / ${pct(a.pL)}`}
                  </TableCell>
                  <TableCell className="hidden @3xl:table-cell whitespace-normal">
                    {a.joinedClusterMemberIds.length
                      ? clusterName(a.joinedClusterMemberIds)
                      : t("dashboard.hailEngine.ownCluster")}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <span className="inline-flex items-center gap-1">
                      {a.clusterClassBefore && (
                        <>
                          <ClassBadge value={a.clusterClassBefore} />
                          <span aria-hidden>→</span>
                        </>
                      )}
                      <ClassBadge value={a.clusterClassAfter} />
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t("dashboard.hailEngine.shareAfter", {
                        share: pct(a.clusterShareOfPortfolio, 1),
                      })}
                    </span>
                  </TableCell>
                  <TableCell className="hidden @4xl:table-cell text-right tabular-nums">
                    {eur(a.portfolioTailChangeEur)}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <LightBadge value={a.light} />
                    <span className="block text-xs text-muted-foreground">
                      {reasons.length
                        ? reasons.join(" · ")
                        : t("dashboard.hailEngine.noFlag")}
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
