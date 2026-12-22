import { useEffect, useMemo, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  Crosshair,
  Loader2,
  Move,
  Pause,
  PenLine,
  Play,
  RotateCcw,
  Save,
  SkipForward,
  X,
} from "lucide-react";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Label } from "@renderer/components/ui/label";
import { Slider } from "@renderer/components/ui/slider";
import { Switch } from "@renderer/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import {
  eur,
  eurCompact,
  exportLocale,
  num,
  uiLocale,
} from "@renderer/lib/format";
import { exportedEventOf } from "@renderer/lib/eventExportRequest";
import { errorReason, notify } from "@renderer/lib/notify";
import { savedPortfolioId } from "@renderer/lib/savedPortfolio";
import { ExportFormatMenu } from "@renderer/components/common/ExportFormatMenu";
import {
  useHailEventImpact,
  useLeftOutHits,
  useNearestMiss,
} from "@renderer/lib/useHailEventImpact";
import { useHailSimActions } from "@renderer/lib/useHailSimActions";
import { useAppStore } from "@renderer/store/appStore";
import {
  REPLAY_SPEEDS,
  useHailReplayStore,
  type ReplaySpeed,
} from "@renderer/store/hailReplayStore";
import { HAIL_EVENT_GONE } from "@shared/event-export";
import { computeScenarioImpact } from "@shared/risk-math";
import { estimatedExposure } from "@shared/estimates";
import { radarHailRank, type RadarHailClass } from "@shared/radar-hail";
import type { AnalyzedDealership } from "@shared/types";
import { EventNotice } from "./EventNotice";
import { HAIL_CLASS_COLOR } from "./HailEventReplayLayer";
import { INTENSITY_COLOR } from "./HailstormScenarioLayer";
import {
  replayClockLabel,
  replayDateLabel,
  spansLocalDays,
} from "@renderer/lib/hailTime";
import { MapCard } from "./MapCard";

/**
 * The reached locations of a card: all of them, in a list that scrolls on
 * its own so the settings below it stay in reach.
 */
const HIT_LIST_CLASS = "max-h-44 space-y-0.5 overflow-y-auto";

/** Order of a storm's reached locations. */
type HitOrder = "time" | "loss";

/** The coloured dot of a storm's or corridor's strength, as the card icon. */
function StrengthDot({
  color,
}: Readonly<{ color: string }>): React.JSX.Element {
  return (
    <span
      aria-hidden
      className="mt-0.5 size-2.5 shrink-0 rounded-full"
      style={{ background: color }}
    />
  );
}

/** One reached location in a card's details: select it on the map. */
function HitRow({
  color,
  name,
  detail,
  dimmed = false,
  onSelect,
}: Readonly<{
  color: string;
  name: string;
  detail?: string;
  dimmed?: boolean;
  onSelect: () => void;
}>): React.JSX.Element {
  return (
    <li>
      <Button
        variant="ghost"
        size="xs"
        className={`w-full justify-start gap-2 px-1.5 font-normal ${dimmed ? "opacity-50" : ""}`}
        onClick={onSelect}
      >
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ background: color }}
        />
        <span className="min-w-0 flex-1 truncate text-left">{name}</span>
        {detail && (
          <span className="shrink-0 tabular-nums text-muted-foreground">
            {detail}
          </span>
        )}
      </Button>
    </li>
  );
}

/**
 * A figure: so far (large) and in total (small) while the storm plays; a
 * static corridor has only the value.
 */
function Figure({
  label,
  now,
  total,
  tone,
  estimatedShare = 0,
}: Readonly<{
  label: string;
  now: string;
  total?: string;
  /** `loss` colours the figure red, but only when `lossEur` > 0 (UX-12). */
  tone?: { kind: "loss"; lossEur: number };
  /** Share of the exposure behind the figure that is estimated (≈). */
  estimatedShare?: number;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const approx = estimatedShare > 0 ? "≈" : "";
  const red = tone?.kind === "loss" && tone.lossEur > 0;
  return (
    <div className="min-w-0">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div
        className={`truncate text-base font-semibold tabular-nums ${red ? "text-destructive" : ""}`}
      >
        {approx}
        {now}
      </div>
      {total !== undefined && (
        <div className="truncate text-xs tabular-nums text-muted-foreground">
          {t("hailReplay.ofTotal", { total: `${approx}${total}` })}
        </div>
      )}
      {estimatedShare > 0 && (
        <div className="truncate text-xs tabular-nums text-muted-foreground">
          {t("dashboard.estimatedShare", {
            share: Math.round(estimatedShare * 100),
          })}
        </div>
      )}
    </div>
  );
}

/** Share of the reached sites' exposure that is an estimate. */
function estimatedShareOf(
  ids: readonly string[],
  dealerships: readonly AnalyzedDealership[],
): number {
  const wanted = new Set(ids);
  return estimatedExposure(dealerships.filter((d) => wanted.has(d.id))).share;
}

/** Money as a short figure: 0,6 Mio. € instead of a cut-off 600.000 €. */
function moneyLabel(v: number, t: TFunction): string {
  if (v >= 100_000 && v < 1_000_000)
    return t("hailReplay.millions", {
      value: (v / 1e6).toLocaleString(uiLocale(), {
        maximumFractionDigits: 2,
      }),
    });
  return eurCompact(v);
}

/**
 * The drawn hail corridor and what it does to the portfolio: the same card
 * as a played storm, without the player. A static screening of everything
 * inside the corridor at one intensity (computeScenarioImpact).
 */
function CorridorCard(): React.JSX.Element | null {
  const { t } = useTranslation();
  const scenario = useAppStore((st) => st.scenario);
  const setScenario = useAppStore((st) => st.setScenario);
  const dealerships = useAppStore((st) => st.dealerships);
  const parameters = useAppStore((st) => st.parameters);
  const select = useAppStore((st) => st.select);
  const [open, setOpen] = useState(false);
  const impact = useMemo(
    () =>
      scenario
        ? computeScenarioImpact(scenario, dealerships, parameters)
        : null,
    [scenario, dealerships, parameters],
  );
  if (!scenario || !impact) return null;

  const byId = new Map(dealerships.map((d) => [d.id, d]));
  const affected = impact.affectedDealershipIds;
  const estimatedShare = estimatedShareOf(affected, dealerships);
  const multiplier = scenario.exposureMultiplier ?? 1;
  return (
    <MapCard
      data-testid="hail-corridor"
      icon={<StrengthDot color={INTENSITY_COLOR[scenario.intensityLevel]} />}
      title={scenario.name}
      subtitle={t("hailReplay.corridorSubtitle", {
        intensity: t(`risk.${scenario.intensityLevel}`),
        width: num(scenario.widthKm),
        years: scenario.returnPeriodYears ?? 100,
      })}
      toggleLabel={t("hailReplay.details")}
      actions={
        <HintButton
          variant="ghost"
          size="icon-xs"
          aria-label={t("hailReplay.corridorRemove")}
          onClick={() => setScenario(null)}
        >
          <X />
        </HintButton>
      }
      open={open}
      onOpenChange={setOpen}
      detailsClassName="space-y-2.5"
      details={
        <>
          {affected.length > 0 && (
            <ul
              aria-label={t("hailReplay.corridorHitsList")}
              className={HIT_LIST_CLASS}
            >
              {affected.map((id) => (
                <HitRow
                  key={id}
                  color={INTENSITY_COLOR[scenario.intensityLevel]}
                  name={byId.get(id)?.name ?? id}
                  onSelect={() => select(id)}
                />
              ))}
            </ul>
          )}
          <p className="text-xs leading-snug text-muted-foreground">
            {t("hailReplay.corridorNote", {
              model: impact.modelVersion,
              // "× 1,5", not "× 2": the factor is set in half steps.
              multiplier: num(multiplier, 2),
            })}
          </p>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-3">
        <Figure
          label={t("hailReplay.figureReached")}
          now={num(affected.length)}
        />
        <Figure
          label={t("hailReplay.figureExposure")}
          now={moneyLabel(impact.totalExposureEur, t)}
          estimatedShare={estimatedShare}
        />
        <Figure
          label={t("hailReplay.stressLoss")}
          now={moneyLabel(impact.estimatedLossEur, t)}
          tone={{ kind: "loss", lossEur: impact.estimatedLossEur }}
          estimatedShare={estimatedShare}
        />
      </div>
    </MapCard>
  );
}

/**
 * The hail cards on the map: the played storm (or what a map click will
 * do) and the drawn corridor.
 */
export function HailEventCard(): React.JSX.Element {
  return (
    <>
      <EventCard />
      <CorridorCard />
    </>
  );
}

/**
 * The hail event on the map, at the top of the map: what is playing, the
 * player, and what the storm has done to the portfolio so far — with the
 * reached locations, the reach and the shift behind "details". While the
 * map waits for a click (start point, track), the card says what to do.
 */
function EventCard(): React.JSX.Element | null {
  const { t } = useTranslation();
  const s = useHailReplayStore();
  const actions = useHailSimActions();
  const impact = useHailEventImpact();
  const nearest = useNearestMiss();
  // New business the event reached but does not count (CL-8).
  const leftOut = useLeftOutHits();
  const dealerships = useAppStore((st) => st.dealerships);
  const hasNewBusiness = useMemo(
    () => dealerships.some((d) => d.insured !== true),
    [dealerships],
  );
  const select = useAppStore((st) => st.select);
  const byId = useMemo(
    () => new Map(dealerships.map((d) => [d.id, d])),
    [dealerships],
  );

  /** "14 km south, 5 km east": the shift in words, zero parts left out. */
  function shiftLabel(northKm: number, eastKm: number): string {
    const part = (km: number, plus: string, minus: string): string | null => {
      const r = Math.round(Math.abs(km));
      return r === 0
        ? null
        : t("hailReplay.kmDir", { km: num(r), dir: t(km > 0 ? plus : minus) });
    };
    return (
      [
        part(northKm, "hailReplay.dirN", "hailReplay.dirS"),
        part(eastKm, "hailReplay.dirE", "hailReplay.dirW"),
      ]
        .filter(Boolean)
        .join(", ") || t("hailReplay.kmDir", { km: "0", dir: "" }).trim()
    );
  }

  const money = (v: number): string => moneyLabel(v, t);

  const detail = s.detail;
  const start = detail?.summary.start ?? 0;
  const end = detail?.summary.end ?? 0;
  // The clock runs a few minutes past the last step so the storm fades.
  const stop = end + 5 * 60 * 1000;
  // A storm across local midnight shows dates with its times.
  const withDate = spansLocalDays(start, end);

  // Clock: advances the replay time on animation frames while playing.
  const timeRef = useRef(s.time);
  timeRef.current = s.time;
  const { playing, speed, setTime, setPlaying } = s;
  useEffect(() => {
    if (!playing) return undefined;
    const msPerSecond =
      REPLAY_SPEEDS.find((x) => x.id === speed)?.msPerSecond ?? 480_000;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      const next = timeRef.current + ((now - last) / 1000) * msPerSecond;
      last = now;
      if (next >= stop) {
        setTime(stop);
        setPlaying(false);
        return;
      }
      setTime(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, stop, setTime, setPlaying]);

  const sofar = useMemo(() => {
    const timed = detail?.summary.timed ?? false;
    const hits = (impact?.hits ?? []).filter(
      (h) => !timed || h.firstAt <= s.time,
    );
    return {
      count: hits.length,
      exposure: hits.reduce((x, h) => x + h.exposureEur, 0),
      loss: hits.reduce((x, h) => x + h.lossEur, 0),
    };
  }, [impact, s.time, detail]);

  const [order, setOrder] = useState<HitOrder>("time");
  // An untimed footprint has no order in time: the largest loss first.
  const byLoss = order === "loss" || detail?.summary.timed === false;
  const listed = useMemo(() => {
    const hits = impact?.hits ?? [];
    return byLoss
      ? [...hits].sort((a, b) => b.lossEur - a.lossEur || a.firstAt - b.firstAt)
      : hits;
  }, [impact, byLoss]);

  // Where on the timeline the locations are hit: one mark per half percent
  // of its length, in the colour of the worst hail there.
  const hitMarks = useMemo(() => {
    const span = stop - start;
    if (!impact || span <= 0) return [];
    const marks = new Map<number, RadarHailClass>();
    for (const hit of impact.hits) {
      const at = Math.round(((hit.firstAt - start) / span) * 200) / 2;
      const seen = marks.get(at);
      if (!seen || radarHailRank(hit.hailClass) > radarHailRank(seen))
        marks.set(at, hit.hailClass);
    }
    return [...marks].map(([at, hailClass]) => ({ at, hailClass }));
  }, [impact, start, stop]);

  /** The replay jumps to the next location hit, from the last to the first. */
  function jumpToNextHit(): void {
    const hits = impact?.hits ?? [];
    const next = hits.find((h) => h.firstAt > s.time) ?? hits[0];
    if (next) s.setTime(next.firstAt);
  }

  /** The reached locations as a file; main computes them from the portfolio. */
  async function exportHits(format: "excel" | "csv"): Promise<void> {
    if (!detail) return;
    const event = exportedEventOf(
      detail,
      s.recipe?.kind === "through" ? s.recipe.searched : undefined,
    );
    if (!event) return;
    try {
      const { path } = await window.api.exportHailEvent({
        sessionId: await savedPortfolioId(),
        format,
        locale: exportLocale(),
        event,
        shift: s.shift,
        radiusKm: s.radiusKm,
        includeNewBusiness: s.includeNewBusiness,
      });
      if (path) notify.exported("hailReplay.hitsExported", path);
    } catch (err) {
      if (errorReason(err).includes(HAIL_EVENT_GONE))
        notify.error(t("hailReplay.eventGone"));
      else notify.error(t("ui.exportFailed"), { cause: err });
    }
  }

  // Waiting for a map click: say what to do.
  if (s.mapMode) {
    const drawing = s.mapMode === "draw";
    const corridor = drawing && s.draw.kind === "corridor";
    return (
      <MapCard
        data-testid="hail-hint"
        icon={drawing ? <PenLine /> : <Crosshair />}
        title={t(
          corridor
            ? "hailReplay.drawCorridor"
            : drawing
              ? "hailReplay.drawTrack"
              : "hailReplay.pickStart",
        )}
      >
        <p className="text-sm">
          {drawing
            ? t(
                corridor
                  ? "hailReplay.drawCorridorHint"
                  : "hailReplay.drawHint",
              )
            : t("hailReplay.pickStartHint")}
        </p>
        <div className="mt-2 flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => s.setMapMode(null)}
          >
            {t("hailReplay.drawCancel")}
          </Button>
          {drawing && (
            <Button
              size="sm"
              disabled={s.drawPoints.length < 2}
              onClick={() => actions.finishDrawing(s.drawPoints)}
            >
              {t("hailReplay.drawDone", { count: s.drawPoints.length })}
            </Button>
          )}
        </div>
      </MapCard>
    );
  }

  if (s.historicLoading || s.detailLoading) {
    return (
      <MapCard
        icon={<Loader2 className="animate-spin text-primary" />}
        title={t("hailReplay.loadingEvent")}
      >
        {s.historicLoading && (
          <p className="text-xs text-muted-foreground">
            {t("hailReplay.historicLoading")}
          </p>
        )}
      </MapCard>
    );
  }

  if (!detail || !impact) return null;

  const { summary } = detail;
  const hitsEstimatedShare = estimatedShareOf(
    impact.hits.map((h) => h.id),
    dealerships,
  );
  const canSave = summary.source === "simulation" || summary.source === "drawn";
  const searched = s.recipe?.kind === "through" ? s.recipe.searched : undefined;
  const shifted = s.shift.eastKm !== 0 || s.shift.northKm !== 0;
  const atEnd = s.time >= stop;
  const title =
    summary.source === "radar" || summary.source === "radklim"
      ? replayDateLabel(summary.start)
      : summary.name;

  return (
    <MapCard
      data-testid="hail-result"
      icon={<StrengthDot color={HAIL_CLASS_COLOR[summary.maxClass]} />}
      title={title}
      subtitle={`${t(`hailReplay.sources.${summary.source}`)} · ${t("hailReplay.tracks", { count: summary.tracks })} · ${t(`radarHail.class.${summary.maxClass}`)}`}
      toggleLabel={t("hailReplay.details")}
      actions={
        <>
          <ExportFormatMenu
            compact
            label={t("hailReplay.exportHits")}
            disabled={impact.hits.length === 0}
            onExport={exportHits}
          />
          {canSave && (
            <HintButton
              variant="ghost"
              size="icon-xs"
              aria-label={t("hailReplay.saveScenario")}
              onClick={() => void actions.saveCurrent()}
            >
              <Save />
            </HintButton>
          )}
          <HintButton
            variant="ghost"
            size="icon-xs"
            aria-label={t("hailReplay.unload")}
            onClick={() => s.setDetail(null)}
          >
            <X />
          </HintButton>
        </>
      }
      open={s.detailsOpen}
      onOpenChange={s.setDetailsOpen}
      detailsClassName="space-y-2.5"
      details={
        <>
          {/* In the order they are hit, or the largest loss first. */}
          {summary.timed && impact.hits.length > 1 && (
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              className="w-full"
              aria-label={t("hailReplay.hitOrder")}
              value={order}
              onValueChange={(next) => next && setOrder(next as HitOrder)}
            >
              <ToggleGroupItem value="time">
                {t("hailReplay.hitOrders.time")}
              </ToggleGroupItem>
              <ToggleGroupItem value="loss">
                {t("hailReplay.hitOrders.loss")}
              </ToggleGroupItem>
            </ToggleGroup>
          )}
          {listed.length > 0 && (
            <ul
              aria-label={t("hailReplay.hitsList")}
              className={HIT_LIST_CLASS}
            >
              {listed.map((hit) => (
                <HitRow
                  key={hit.id}
                  color={HAIL_CLASS_COLOR[hit.hailClass]}
                  name={byId.get(hit.id)?.name ?? hit.id}
                  detail={`${summary.timed ? `${replayClockLabel(hit.firstAt, withDate)} · ` : ""}${eur(hit.lossEur)}`}
                  dimmed={summary.timed && hit.firstAt > s.time}
                  onSelect={() => select(hit.id)}
                />
              ))}
            </ul>
          )}

          <div className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs">
            <Move className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              {shifted
                ? t("hailReplay.shiftedBy", {
                    what: shiftLabel(s.shift.northKm, s.shift.eastKm),
                  })
                : t("hailReplay.dragHint")}
            </span>
            {/* A message to dealerships only makes sense for a real event,
                and a moved one did not happen like this. */}
            {!shifted &&
              (summary.source === "radar" ||
                summary.source === "radklim" ||
                summary.source === "import") && (
                <EventNotice
                  eventName={title ?? ""}
                  timed={summary.timed}
                  // A notice to the dealerships goes to customers only, also
                  // while new business is counted (CL-8).
                  hits={impact.hits.filter(
                    (h) => byId.get(h.id)?.insured === true,
                  )}
                  radiusKm={impact.radiusKm}
                  dealerships={byId}
                />
              )}
            {shifted && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => s.setShift({ eastKm: 0, northKm: 0 })}
              >
                <RotateCcw />
                {t("hailReplay.resetShift")}
              </Button>
            )}
          </div>

          <div className="space-y-1">
            <Label
              id="hail-radius-label"
              htmlFor="hail-radius"
              className="text-xs"
            >
              {t("hailReplay.radius", { km: num(s.radiusKm, 1) })}
            </Label>
            <Slider
              id="hail-radius"
              aria-labelledby="hail-radius-label"
              min={0}
              max={10}
              step={0.5}
              value={s.radiusKm}
              onValueChange={(v) => s.setRadiusKm(v)}
            />
          </div>

          {hasNewBusiness && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Label
                  id="hail-new-business-label"
                  htmlFor="hail-new-business"
                  className="text-xs"
                >
                  {t("hailReplay.includeNewBusiness")}
                </Label>
                <Switch
                  id="hail-new-business"
                  aria-labelledby="hail-new-business-label"
                  checked={s.includeNewBusiness}
                  onCheckedChange={s.setIncludeNewBusiness}
                />
              </div>
              {s.includeNewBusiness && (
                <p className="text-xs leading-snug text-muted-foreground">
                  {t("hailReplay.newBusinessIncluded")}
                </p>
              )}
            </div>
          )}

          <p className="text-xs leading-snug text-muted-foreground">
            {searched != null &&
              `${t("hailReplay.worstNote", { tracks: num(searched) })} `}
            {t(`hailReplay.notes.${summary.source}`)} {t("hailReplay.lossNote")}
          </p>
        </>
      }
    >
      {summary.timed && (
        <div className="mb-2.5 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <HintButton
              size="icon-sm"
              className="rounded-full"
              aria-label={
                s.playing
                  ? t("hailReplay.pause")
                  : atEnd
                    ? t("hailReplay.restart")
                    : t("hailReplay.play")
              }
              onClick={() => {
                if (atEnd) s.setTime(start);
                s.setPlaying(!s.playing);
              }}
            >
              {s.playing ? <Pause /> : atEnd ? <RotateCcw /> : <Play />}
            </HintButton>
            <HintButton
              variant="ghost"
              size="icon-sm"
              aria-label={t("hailReplay.nextHit")}
              disabled={impact.hits.length === 0}
              onClick={jumpToNextHit}
            >
              <SkipForward />
            </HintButton>
            <span className="min-w-0 flex-1 truncate text-xs font-medium tabular-nums">
              {replayClockLabel(Math.min(s.time, end), withDate)}
              <span className="font-normal text-muted-foreground">
                {` / ${replayClockLabel(end, withDate)}`}
              </span>
            </span>
            <Select
              value={s.speed}
              onValueChange={(v) => s.setSpeed(v as ReplaySpeed)}
            >
              <SelectTrigger
                className="h-8 w-24 shrink-0 bg-background px-2 text-xs"
                aria-label={t("hailReplay.speed")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REPLAY_SPEEDS.map((x) => (
                  <SelectItem key={x.id} value={x.id}>
                    {t(`hailReplay.speeds.${x.id}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* The timeline across the card, the hits marked under it. The
              padding keeps the thumb clear of the buttons above. */}
          <div className="pt-1">
            <Slider
              aria-label={t("hailReplay.timeline")}
              min={start}
              max={stop}
              step={60_000}
              value={Math.min(stop, Math.max(start, s.time))}
              onValueChange={(v) => {
                s.setPlaying(false);
                s.setTime(v);
              }}
            />
            {/* Inset by half a thumb, so a mark lies under the thumb's
                centre when the clock is at its hit. */}
            <div aria-hidden className="relative mx-2 mt-1 h-1.5">
              {hitMarks.map((mark) => (
                <span
                  key={mark.at}
                  className="absolute top-0 h-1.5 w-0.5 -translate-x-1/2 rounded-full"
                  style={{
                    left: `${mark.at}%`,
                    background: HAIL_CLASS_COLOR[mark.hailClass],
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Figure
          label={t("hailReplay.figureReached")}
          now={num(sofar.count)}
          total={num(impact.hits.length)}
        />
        <Figure
          label={t("hailReplay.figureExposure")}
          now={money(sofar.exposure)}
          total={money(impact.totalExposureEur)}
          estimatedShare={hitsEstimatedShare}
        />
        <Figure
          label={t("hailReplay.stressLoss")}
          now={money(sofar.loss)}
          total={money(impact.totalLossEur)}
          tone={{ kind: "loss", lossEur: sofar.loss }}
          estimatedShare={hitsEstimatedShare}
        />
      </div>

      {leftOut > 0 && (
        <p
          className="pt-2 text-xs text-muted-foreground"
          data-testid="hail-new-business-left-out"
        >
          {t("hailReplay.newBusinessLeftOut", { count: leftOut })}
        </p>
      )}

      {impact.hits.length === 0 && nearest && (
        <p className="pt-2 text-xs text-muted-foreground">
          {t("hailReplay.nearestMiss", { name: nearest.name, km: nearest.km })}
        </p>
      )}
    </MapCard>
  );
}
