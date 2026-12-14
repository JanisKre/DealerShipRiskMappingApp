import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import {
  Building2,
  Crosshair,
  Dices,
  FileUp,
  Loader2,
  PenLine,
  RefreshCw,
  Shuffle,
  Target,
  Trash2,
} from "lucide-react";
import {
  classDamageFromParameters,
  type HailEventSummary,
} from "@shared/hail-events";
import {
  compassOf,
  SIM_STRENGTHS,
  trackLengthKm,
  type SimStrength,
} from "@shared/hail-sim";
import type { HailstormScenario } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Alert, AlertDescription } from "@renderer/components/ui/alert";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Checkbox } from "@renderer/components/ui/checkbox";
import { DatePicker } from "@renderer/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Label } from "@renderer/components/ui/label";
import { Slider } from "@renderer/components/ui/slider";
import { Toggle } from "@renderer/components/ui/toggle";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@renderer/components/ui/tabs";
import { isoDate, num, pct } from "@renderer/lib/format";
import { usePortfolioTargets } from "@renderer/lib/useHailEventImpact";
import { useHailSimActions } from "@renderer/lib/useHailSimActions";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import { useAppStore } from "@renderer/store/appStore";
import {
  useHailReplayStore,
  type CorridorSettings,
  type HailPanelTab,
  type StormPath,
} from "@renderer/store/hailReplayStore";
import { HAIL_CLASS_COLOR } from "./HailEventReplayLayer";
import { INTENSITY_LEVELS } from "./HailstormScenarioLayer";
import { ScenarioFromSentence } from "./ScenarioFromSentence";
import { replayClockLabel, replayDateLabel } from "@renderer/lib/hailTime";
import {
  PANEL_ACTION_CLASS,
  PANEL_HINT_CLASS,
  PANEL_LABEL_CLASS,
} from "./panelStyles";

/**
 * Storm days worth a first look (checked in the data). Each is offered in
 * the list of events until it has been loaded, and keeps its name after.
 */
const KNOWN_DAYS = [
  { day: "2013-07-28", labelKey: "hailReplay.presetAndreas" },
] as const;
const MODES: HailPanelTab[] = ["create", "open"];
const PATHS: StormPath[] = ["auto", "start", "line"];
const RETURN_PERIODS = [10, 50, 100] as const;

/** Id under which the main process stores a loaded historic day. */
function storedDayId(day: string): string {
  return `radklim-${day.replaceAll("-", "")}`;
}

function yesterday(): string {
  return new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Label above a control; every field of the section looks the same. */
function Field({
  id,
  label,
  children,
}: Readonly<{
  id: string;
  label: string;
  children: React.ReactNode;
}>): React.JSX.Element {
  return (
    <div className="min-w-0 space-y-1">
      <Label
        id={`${id}-label`}
        htmlFor={id}
        className={`${PANEL_LABEL_CLASS} block truncate`}
      >
        {label}
      </Label>
      {children}
    </div>
  );
}

/**
 * One of a few short options side by side, across the panel. The group is
 * named by its field label.
 */
function OptionToggle<T extends string>({
  id,
  value,
  options,
  label,
  onChange,
}: Readonly<{
  id: string;
  value: T;
  options: readonly T[];
  label: (v: T) => string;
  onChange: (v: T) => void;
}>): React.JSX.Element {
  return (
    <ToggleGroup
      id={id}
      type="single"
      variant="outline"
      size="sm"
      className="w-full bg-background"
      aria-labelledby={`${id}-label`}
      value={value}
      // Radix sends "" when the active option is clicked again: keep it.
      onValueChange={(next) => next && onChange(next as T)}
    >
      {options.map((o) => (
        <ToggleGroupItem key={o} value={o}>
          {label(o)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Settings that are not needed for a first result, closed until asked for. */
function MoreSettings({
  forceOpen = false,
  children,
}: Readonly<{
  forceOpen?: boolean;
  children: React.ReactNode;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // The row is the last of the section: opened by hand, its settings lie
  // below the visible part of the panel, so bring them into view.
  const openedByClick = useRef(false);
  useEffect(() => {
    if (!open || !openedByClick.current) return;
    openedByClick.current = false;
    rootRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open]);
  return (
    <div ref={rootRef}>
      <Disclosure
        title={t("hailReplay.moreSettings")}
        open={open || forceOpen}
        onOpenChange={(next) => {
          openedByClick.current = next;
          setOpen(next);
        }}
        contentClassName="space-y-2.5"
      >
        {children}
      </Disclosure>
    </div>
  );
}

/**
 * Direction a generated storm moves in, free to the degree. With a
 * generated storm on the map, turning it turns that storm.
 */
function HeadingField(): React.JSX.Element {
  const { t } = useTranslation();
  const headingDeg = useHailReplayStore((st) => st.sim.headingDeg);
  const tune = useHailReplayStore((st) => st.tune);
  return (
    <Field
      id="sim-heading"
      label={t("hailReplay.headingTo", {
        dir: t(`hailReplay.compass.${compassOf(headingDeg)}`),
        deg: num(headingDeg),
      })}
    >
      <Slider
        id="sim-heading"
        aria-labelledby="sim-heading-label"
        min={0}
        max={355}
        step={5}
        value={headingDeg}
        onValueChange={(next) => tune({ headingDeg: next })}
      />
    </Field>
  );
}

/** How fast a storm moves over the ground. */
function SpeedField(): React.JSX.Element {
  const { t } = useTranslation();
  const speedKmh = useHailReplayStore((st) => st.sim.speedKmh);
  const tune = useHailReplayStore((st) => st.tune);
  return (
    <Field
      id="sim-speed"
      label={t("hailReplay.speedValue", { kmh: num(speedKmh) })}
    >
      <Slider
        id="sim-speed"
        aria-labelledby="sim-speed-label"
        min={20}
        max={90}
        step={5}
        value={speedKmh}
        onValueChange={(next) => tune({ speedKmh: next })}
      />
    </Field>
  );
}

/** How long a storm lives; with its speed, how far it gets. */
function DurationField(): React.JSX.Element {
  const { t } = useTranslation();
  const durationMin = useHailReplayStore((st) => st.sim.durationMin);
  const speedKmh = useHailReplayStore((st) => st.sim.speedKmh);
  const tune = useHailReplayStore((st) => st.tune);
  return (
    <Field
      id="sim-duration"
      label={t("hailReplay.durationValue", {
        min: num(durationMin),
        km: num(trackLengthKm(speedKmh, durationMin)),
      })}
    >
      <Slider
        id="sim-duration"
        aria-labelledby="sim-duration-label"
        min={30}
        max={240}
        step={10}
        value={durationMin}
        onValueChange={(next) => tune({ durationMin: next })}
      />
    </Field>
  );
}

/** Storms the app aims itself: at the portfolio, or anywhere in Germany. */
function AutoPath(): React.JSX.Element {
  const { t } = useTranslation();
  const storms = useHailReplayStore((st) => st.sim.storms);
  const tune = useHailReplayStore((st) => st.tune);
  // A storm day on the portfolio is on the map: the next click rolls again.
  const rolled = useHailReplayStore(
    (st) => st.recipe?.kind === "outbreak" && st.recipe.pool != null,
  );
  const actions = useHailSimActions();
  const targets = usePortfolioTargets();
  return (
    <>
      <Button
        size="sm"
        className={PANEL_ACTION_CLASS}
        disabled={targets.length === 0}
        onClick={() => actions.simulateOutbreak("portfolio")}
      >
        {rolled ? <Dices /> : <Building2 />}
        {rolled ? t("hailReplay.simAgain") : t("hailReplay.simPortfolio")}
      </Button>
      <Tooltip delayDuration={300}>
        <TooltipTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            className={PANEL_ACTION_CLASS}
            disabled={targets.length === 0}
            onClick={() => actions.simulateWorstTrack()}
          >
            <Target />
            {t("hailReplay.simWorst")}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="left" className="max-w-56">
          {t("hailReplay.simWorstHint")}
        </TooltipContent>
      </Tooltip>
      {targets.length === 0 && (
        <p className={PANEL_HINT_CLASS}>{t("hailReplay.noPortfolio")}</p>
      )}
      {/* Without a portfolio the storms over Germany are the way to a result. */}
      <MoreSettings forceOpen={targets.length === 0}>
        <SpeedField />
        <DurationField />
        <Field
          id="sim-storms"
          label={t("hailReplay.storms", { count: storms })}
        >
          <Slider
            id="sim-storms"
            aria-labelledby="sim-storms-label"
            min={1}
            max={12}
            step={1}
            value={storms}
            onValueChange={(next) => tune({ storms: next })}
          />
        </Field>
        <Button
          size="sm"
          variant="outline"
          className={PANEL_ACTION_CLASS}
          onClick={() => actions.simulateOutbreak("germany")}
        >
          <Shuffle />
          {t("hailReplay.simGermany")}
        </Button>
      </MoreSettings>
    </>
  );
}

/** One storm from a point clicked on the map. */
function StartPath(): React.JSX.Element {
  const { t } = useTranslation();
  const mapMode = useHailReplayStore((st) => st.mapMode);
  const setMapMode = useHailReplayStore((st) => st.setMapMode);
  const picking = mapMode === "pickStart";
  return (
    <>
      {/* A mode that stays on until the point is picked: the app's Toggle. */}
      <Toggle
        size="sm"
        variant="outline"
        className={PANEL_ACTION_CLASS}
        pressed={picking}
        onPressedChange={(on) => setMapMode(on ? "pickStart" : null)}
      >
        <Crosshair />
        {picking ? t("hailReplay.drawCancel") : t("hailReplay.pickStart")}
      </Toggle>
      <MoreSettings>
        <SpeedField />
        <DurationField />
      </MoreSettings>
    </>
  );
}

/**
 * Settings of the corridor: the drawn one, or the next one. A change
 * applies to the drawn corridor at once.
 */
function useCorridorSettings(): [
  CorridorSettings,
  (patch: Partial<CorridorSettings>) => void,
] {
  const defaults = useHailReplayStore((st) => st.corridor);
  const setDefaults = useHailReplayStore((st) => st.setCorridor);
  const scenario = useAppStore((st) => st.scenario);
  const setScenario = useAppStore((st) => st.setScenario);
  const settings: CorridorSettings = scenario
    ? {
        widthKm: scenario.widthKm,
        intensityLevel: scenario.intensityLevel,
        returnPeriodYears: scenario.returnPeriodYears ?? 100,
        exposureMultiplier: scenario.exposureMultiplier ?? 1,
      }
    : defaults;
  function patch(p: Partial<CorridorSettings>): void {
    setDefaults(p);
    if (scenario) setScenario({ ...scenario, ...p });
  }
  return [settings, patch];
}

/**
 * Strength of the storm, with what it stands for underneath: the hail
 * class, the width of the cell and the damage rate from the parameters. A
 * static corridor is screened at one of the risk levels instead of the
 * storm strengths, so it has its own choices.
 */
function StrengthField({
  corridor,
}: Readonly<{ corridor: boolean }>): React.JSX.Element {
  const { t } = useTranslation();
  const strength = useHailReplayStore((st) => st.sim.strength);
  const tune = useHailReplayStore((st) => st.tune);
  const parameters = useAppStore((st) => st.parameters);
  const [c, patch] = useCorridorSettings();
  if (corridor) {
    const rate = {
      LOW: parameters.scenarioDamageLow,
      MEDIUM: parameters.scenarioDamageMedium,
      HIGH: parameters.scenarioDamageHigh,
      EXTREME: parameters.scenarioDamageExtreme,
    }[c.intensityLevel];
    return (
      <Field id="corridor-intensity" label={t("hailReplay.strength")}>
        <OptionToggle
          id="corridor-intensity"
          value={c.intensityLevel}
          options={INTENSITY_LEVELS}
          label={(v) => t(`risk.${v}`)}
          onChange={(intensityLevel: HailstormScenario["intensityLevel"]) =>
            patch({ intensityLevel })
          }
        />
        <p className={PANEL_HINT_CLASS}>
          {t("hailReplay.damageRate", { rate: pct(rate) })}
        </p>
      </Field>
    );
  }
  const preset = SIM_STRENGTHS[strength];
  return (
    <Field id="storm-strength" label={t("hailReplay.strength")}>
      <OptionToggle
        id="storm-strength"
        value={strength}
        options={Object.keys(SIM_STRENGTHS) as SimStrength[]}
        label={(v) => t(`hailReplay.strengths.${v}`)}
        onChange={(next) => tune({ strength: next })}
      />
      <p className={PANEL_HINT_CLASS}>
        {t("hailReplay.strengthHint", {
          hail: t(`radarHail.class.${preset.maxClass}`),
          km: num(preset.widthKm),
          rate: pct(classDamageFromParameters(parameters)[preset.maxClass]),
        })}
      </p>
    </Field>
  );
}

/** Return period that describes a corridor; it changes no figure. */
function ReturnPeriodField(): React.JSX.Element {
  const { t } = useTranslation();
  const [c, patch] = useCorridorSettings();
  return (
    <Field id="corridor-return-period" label={t("ui.returnPeriod")}>
      <OptionToggle
        id="corridor-return-period"
        value={String(c.returnPeriodYears)}
        options={RETURN_PERIODS.map(String)}
        label={(v) => `${v} ${t("ui.years")}`}
        onChange={(v) =>
          patch({ returnPeriodYears: Number(v) as 10 | 50 | 100 })
        }
      />
    </Field>
  );
}

/** What a drawn line becomes: a moving storm, or a static corridor. */
function LinePathKind(): React.JSX.Element {
  const { t } = useTranslation();
  const corridor = useHailReplayStore((st) => st.draw.kind === "corridor");
  const setDraw = useHailReplayStore((st) => st.setDraw);
  const setMapMode = useHailReplayStore((st) => st.setMapMode);
  return (
    // Long labels wrap in a narrow panel instead of being clipped.
    <label className="flex cursor-pointer items-start gap-2 text-sm leading-snug">
      <Checkbox
        checked={corridor}
        onCheckedChange={(checked) => {
          setDraw({ kind: checked === true ? "corridor" : "track" });
          setMapMode(null);
        }}
        className="mt-px shrink-0"
      />
      <span className="min-w-0">
        {t("hailReplay.staticCorridor")}
        <span className="block text-xs leading-snug text-muted-foreground">
          {corridor
            ? t("hailReplay.corridorIntro")
            : t("hailReplay.trackIntro")}
        </span>
      </span>
    </label>
  );
}

/** A line drawn on the map: its own setting and the drawing itself. */
function LinePath(): React.JSX.Element {
  const { t } = useTranslation();
  const drawing = useHailReplayStore((st) => st.mapMode === "draw");
  const corridor = useHailReplayStore((st) => st.draw.kind === "corridor");
  const setMapMode = useHailReplayStore((st) => st.setMapMode);
  const hasCorridor = useAppStore((st) => st.scenario != null);
  const llmReady = useLlmReady();
  const [c, patch] = useCorridorSettings();
  const startLabel = corridor
    ? hasCorridor
      ? t("hailReplay.redrawCorridor")
      : t("hailReplay.drawCorridor")
    : t("hailReplay.drawTrack");
  return (
    <>
      {corridor ? (
        <Field
          id="corridor-width"
          label={t("hailReplay.corridorWidth", { km: num(c.widthKm) })}
        >
          <Slider
            id="corridor-width"
            aria-labelledby="corridor-width-label"
            min={1}
            max={100}
            step={1}
            value={c.widthKm}
            onValueChange={(widthKm) => patch({ widthKm })}
          />
        </Field>
      ) : (
        <SpeedField />
      )}

      <Toggle
        size="sm"
        variant="outline"
        className={PANEL_ACTION_CLASS}
        pressed={drawing}
        onPressedChange={(on) => setMapMode(on ? "draw" : null)}
      >
        <PenLine />
        {drawing ? t("hailReplay.drawCancel") : startLabel}
      </Toggle>

      {corridor && (
        <MoreSettings>
          <ReturnPeriodField />
          <Field
            id="corridor-exposure"
            label={t("hailReplay.corridorExposure", {
              value: num(c.exposureMultiplier, 1),
            })}
          >
            <Slider
              id="corridor-exposure"
              aria-labelledby="corridor-exposure-label"
              min={0.1}
              max={5}
              step={0.1}
              value={c.exposureMultiplier}
              onValueChange={(exposureMultiplier) =>
                patch({ exposureMultiplier })
              }
            />
          </Field>
        </MoreSettings>
      )}

      {corridor && llmReady && !drawing && <ScenarioFromSentence />}
    </>
  );
}

/**
 * A new storm: where its path comes from, its strength, the path's own
 * setting and the path's actions; everything else is behind "more
 * settings". The settings are not a form to send off: with a generated
 * storm or a corridor on the map they change it at once.
 */
function CreateMode(): React.JSX.Element {
  const { t } = useTranslation();
  const path = useHailReplayStore((st) => st.path);
  const setPath = useHailReplayStore((st) => st.setPath);
  const kind = useHailReplayStore((st) => st.draw.kind);
  const corridor = path === "line" && kind === "corridor";
  return (
    <>
      <Field id="storm-path" label={t("hailReplay.path")}>
        <OptionToggle
          id="storm-path"
          value={path}
          options={PATHS}
          label={(v) => t(`hailReplay.paths.${v}`)}
          onChange={setPath}
        />
        {path !== "line" && (
          <p className={PANEL_HINT_CLASS}>
            {t(`hailReplay.pathHints.${path}`)}
          </p>
        )}
      </Field>
      {path === "line" && <LinePathKind />}
      <StrengthField corridor={corridor} />
      {path !== "line" && <HeadingField />}
      {path === "auto" && <AutoPath />}
      {path === "start" && <StartPath />}
      {path === "line" && <LinePath />}
    </>
  );
}

/**
 * Real and saved storms in one list: historic days from the DWD radar
 * climatology, the radar archive, saved scenarios and imported footprints.
 */
function OpenMode(): React.JSX.Element {
  const { t } = useTranslation();
  // Field by field: the replay clock ticks many times a second while a
  // storm plays, and the list has no part in that.
  const s = useHailReplayStore(
    useShallow((st) => ({
      list: st.list,
      listLoading: st.listLoading,
      listError: st.listError,
      activeId: st.detail?.summary.id,
      historicDay: st.historicDay,
      historicLoading: st.historicLoading,
      setHistoricDay: st.setHistoricDay,
    })),
  );
  const actions = useHailSimActions();
  const fileRef = useRef<HTMLInputElement>(null);
  const { refresh } = actions;
  const events = s.list?.events ?? [];
  const storedIds = new Set(events.map((e) => e.id));
  // Known days that are not in the list yet; shown once the list is there,
  // so a day never appears twice.
  const offered = s.list
    ? KNOWN_DAYS.filter((k) => !storedIds.has(storedDayId(k.day)))
    : [];

  // The list is loaded when the mode is first shown.
  useEffect(() => {
    const st = useHailReplayStore.getState();
    if (!st.list && !st.listLoading) void refresh();
  }, [refresh]);

  const [pendingDelete, setPendingDelete] = useState<{
    id: string;
    label: string;
  } | null>(null);

  function knownDayRow(known: (typeof KNOWN_DAYS)[number]): React.JSX.Element {
    const loading = s.historicLoading && s.historicDay === known.day;
    return (
      <li key={known.day} className="flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="sm"
          className="h-auto min-w-0 flex-1 justify-start gap-2 px-1.5 py-1 text-left font-normal"
          disabled={s.historicLoading}
          onClick={() => {
            s.setHistoricDay(known.day);
            void actions.loadHistoric(known.day);
          }}
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <span className="size-2.5 shrink-0 rounded-full border border-muted-foreground" />
          )}
          <span className="min-w-0 flex-1 whitespace-normal break-words text-xs">
            {t(known.labelKey, { date: isoDate(known.day) })}
          </span>
          <Badge variant="outline">{t("hailReplay.historicLoad")}</Badge>
        </Button>
        {/* Same width as a delete button, so the rows line up. */}
        <span className="size-7 shrink-0" aria-hidden />
      </li>
    );
  }

  // Radar days are named by their date; two events of one day would read
  // alike, so radar rows carry the start time too.
  function eventLabel(e: HailEventSummary): string {
    const known = KNOWN_DAYS.find((k) => storedDayId(k.day) === e.id);
    if (known) return t(known.labelKey, { date: isoDate(known.day) });
    if (e.source === "radar")
      return `${replayDateLabel(e.start)} · ${replayClockLabel(e.start)}`;
    if (e.source === "radklim") return replayDateLabel(e.start);
    return e.name ?? t("hailReplay.importDefaultName");
  }

  function eventRow(e: HailEventSummary): React.JSX.Element {
    const active = s.activeId === e.id;
    const label = eventLabel(e);
    return (
      <li key={e.id} className="flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="sm"
          className={`h-auto min-w-0 flex-1 justify-start gap-2 px-1.5 py-1 text-left font-normal ${active ? "bg-accent" : ""}`}
          aria-current={active || undefined}
          onClick={() => void actions.open(e.id)}
        >
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ background: HAIL_CLASS_COLOR[e.maxClass] }}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span
              className={`whitespace-normal break-words text-xs ${active ? "font-medium" : ""}`}
            >
              {label}
            </span>
            {(e.source === "radar" || e.source === "radklim") && (
              <span className="text-xs text-muted-foreground">
                {t("hailReplay.peakClass", {
                  hail: t(`radarHail.class.${e.maxClass}`),
                })}
              </span>
            )}
          </span>
          <Badge variant="secondary">
            {t(`hailReplay.sources.${e.source}`)}
          </Badge>
        </Button>
        {e.source === "radar" ? (
          // Same width as the delete button, so the rows line up.
          <span className="size-7 shrink-0" aria-hidden />
        ) : (
          <HintButton
            variant="ghost"
            size="icon-xs"
            aria-label={t("hailReplay.deleteEventNamed", { name: label })}
            onClick={() => setPendingDelete({ id: e.id, label })}
          >
            <Trash2 />
          </HintButton>
        )}
      </li>
    );
  }

  const status = s.list?.archiveFrom
    ? t("hailReplay.archive", {
        from: replayDateLabel(Date.parse(s.list.archiveFrom)),
        to: replayDateLabel(Date.parse(s.list.archiveTo ?? s.list.archiveFrom)),
        steps: num(s.list.steps),
      })
    : s.list
      ? t("hailReplay.archiveEmpty")
      : t("hailReplay.listLoading");

  return (
    <>
      <div>
        <div className="flex items-end gap-1.5">
          <div className="min-w-0 flex-1">
            <Field id="historic-day" label={t("hailReplay.historicDay")}>
              <DatePicker
                id="historic-day"
                className="h-8"
                min="2001-01-01"
                max={yesterday()}
                value={s.historicDay || undefined}
                onChange={s.setHistoricDay}
              />
            </Field>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            disabled={s.historicLoading || !s.historicDay}
            onClick={() => void actions.loadHistoric(s.historicDay)}
          >
            {s.historicLoading && <Loader2 className="animate-spin" />}
            {t("hailReplay.historicLoad")}
          </Button>
        </div>
        <p className={PANEL_HINT_CLASS}>{t("hailReplay.historicIntro")}</p>
      </div>

      <div className="space-y-1 border-t pt-2.5">
        <div className="flex items-start justify-between gap-1">
          <p className="min-w-0 text-xs leading-snug text-muted-foreground">
            {status}
          </p>
          <HintButton
            variant="ghost"
            size="icon-xs"
            aria-label={t("hailReplay.refresh")}
            onClick={() => void refresh()}
            disabled={s.listLoading}
          >
            {s.listLoading ? (
              <Loader2 className="animate-spin" />
            ) : (
              <RefreshCw />
            )}
          </HintButton>
        </div>
        {offered.length + events.length > 0 && (
          <ul
            className="max-h-56 space-y-0.5 overflow-y-auto"
            aria-label={t("hailReplay.libraryList")}
          >
            {offered.map(knownDayRow)}
            {events.map(eventRow)}
          </ul>
        )}
        {s.list && events.length === 0 && (
          <EmptyState
            compact
            title={t("hailReplay.libraryEmptyTitle")}
            description={t("hailReplay.libraryEmpty")}
            className="py-3"
          />
        )}
        {s.listError && (
          <Alert variant="destructive" className="px-2.5 py-2">
            <AlertDescription className="text-foreground">
              {s.listError}
            </AlertDescription>
          </Alert>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".geojson,.json,application/geo+json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void actions.importFile(file);
        }}
      />
      <Button
        variant="outline"
        size="sm"
        className={PANEL_ACTION_CLASS}
        onClick={() => fileRef.current?.click()}
      >
        <FileUp />
        {t("hailReplay.importFootprint")}
      </Button>
      <Dialog
        open={pendingDelete != null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("hailReplay.deleteConfirmTitle", {
                name: pendingDelete?.label ?? "",
              })}
            </DialogTitle>
            <DialogDescription>
              {t("hailReplay.deleteConfirmBody")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (pendingDelete) void actions.remove(pendingDelete.id);
                setPendingDelete(null);
              }}
            >
              <Trash2 />
              {t("map.page.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * The layer panel's "Hail scenarios" section, one place for every storm,
 * in two modes: a new storm (aimed by the app, from a start point, or
 * along a drawn line as a track or a corridor), or a real or saved one
 * (historic day, radar archive, saved scenario, imported footprint). What
 * a storm or corridor does to the portfolio is shown in the cards on the
 * map (HailEventCard).
 */
export function HailSimSection(): React.JSX.Element {
  const { t } = useTranslation();
  const tab = useHailReplayStore((st) => st.tab);
  const setTab = useHailReplayStore((st) => st.setTab);
  // What the settings on show act on: the drawn corridor while the
  // corridor's settings are shown, else the generated storm on the map.
  const corridorSettings = useHailReplayStore(
    (st) => st.path === "line" && st.draw.kind === "corridor",
  );
  const tuned = useHailReplayStore((st) =>
    st.recipe ? (st.detail?.summary.name ?? null) : null,
  );
  const corridorName = useAppStore((st) => st.scenario?.name ?? null);
  const acted = corridorSettings ? corridorName : tuned;
  const live = tab === "create" ? acted : null;
  return (
    <div className="w-full space-y-2.5" data-testid="hail-section">
      {/* One line: what the section is for, or what its settings act on. */}
      <p
        className="text-xs leading-snug text-muted-foreground"
        data-testid="hail-section-note"
      >
        {live
          ? t("hailReplay.liveNote", { name: live })
          : t("hailReplay.intro")}
      </p>
      <Tabs value={tab} onValueChange={(v) => setTab(v as HailPanelTab)}>
        <TabsList
          className="grid h-auto w-full grid-cols-2"
          aria-label={t("hailReplay.title")}
        >
          {MODES.map((mode) => (
            <TabsTrigger key={mode} value={mode}>
              {t(`hailReplay.tabs.${mode}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="create" className="space-y-2.5">
          <CreateMode />
        </TabsContent>
        <TabsContent value="open" className="space-y-2.5">
          <OpenMode />
        </TabsContent>
      </Tabs>
    </div>
  );
}
