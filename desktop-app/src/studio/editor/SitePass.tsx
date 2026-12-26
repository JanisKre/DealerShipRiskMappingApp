import {
  Check,
  ChevronLeft,
  CircleHelp,
  Eye,
  EyeOff,
  LoaderCircle,
  MousePointerClick,
  Sun,
  Undo2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Toggle } from "@renderer/components/ui/toggle";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@renderer/components/ui/toggle-group";
import { api, preload, type SiteView } from "@studio/api";
import { showError } from "@studio/lib";
import type { Pt } from "./geometry";
import {
  clickAt,
  LatestSaver,
  nextSection,
  section,
  sectionView,
  SITE_PX,
  tilesOf,
  type PassName,
  type PointKind,
  type Rect,
  type SitePoint,
} from "./site";
import { polygonPoints, SiteCanvas } from "./SiteCanvas";
import { Kbd, TEXT_ENTRY } from "./TileEditor";

interface PassState {
  points: SitePoint[];
  sections: number[];
  done: boolean;
}

const NO_MASKS: Pt[][] = [];
const NO_SECTIONS: number[] = [];

/**
 * One pass over a site, section by section. Search: every labelled vehicle is
 * covered, a click marks one that is left. Every other pass: the bare image, a
 * click on every vehicle. Points are saved as you click.
 */
export function SitePass({
  set,
  site,
  pass,
  next,
  onSaved,
  onDone,
}: {
  /** A set of sites (site_tasks.py); none: the validation sites. */
  set?: string;
  site: string;
  pass: PassName;
  /** The site after this one, loaded ahead. */
  next?: string | null;
  /** A section is done: the page's counts changed. */
  onSaved: () => void;
  /** The whole site is looked at. */
  onDone: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const [data, setData] = useState<SiteView | null>(null);
  const [state, setState] = useState<PassState>({
    points: [],
    sections: [],
    done: false,
  });
  const stateRef = useRef(state);
  const [history, setHistory] = useState<SitePoint[][]>([]);
  const [current, setCurrent] = useState(0);
  const [kind, setKind] = useState<PointKind>("vehicle");
  const [brighten, setBrighten] = useState(false);
  const [showMasks, setShowMasks] = useState(true);
  const [saving, setSaving] = useState<"saving" | "saved" | "failed">("saved");
  const callbacks = useRef({ onSaved, onDone });
  useEffect(() => {
    callbacks.current = { onSaved, onDone };
  });

  const saver = useMemo(
    () =>
      new LatestSaver<PassState>(
        async (s) => {
          await api.saveSitePass(site, pass, s, set);
        },
        setSaving,
        showError,
      ),
    [site, pass, set],
  );

  useEffect(() => {
    let alive = true;
    api
      .sitePass(site, pass, set)
      .then((d) => {
        if (!alive) return;
        const start = { points: d.points, sections: d.sections, done: d.done };
        stateRef.current = start;
        setState(start);
        setData(d);
        setCurrent(nextSection(d.need, d.sections, -1) ?? d.need[0]);
        if (next) preload(tilesOf(next).map((s) => api.imageUrl(s, set)));
      })
      .catch(showError);
    return () => {
      alive = false;
    };
  }, [site, pass, set, next]);

  // A failed save is tried again by itself; leaving the page warns before.
  useEffect(() => {
    if (saving !== "failed") return;
    const timer = setInterval(() => void saver.flush(), 4000);
    return () => clearInterval(timer);
  }, [saving, saver]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent): void => {
      if (saver.unsaved) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saver]);

  const change = useCallback(
    (next: PassState): Promise<void> => {
      stateRef.current = next;
      setState(next);
      return saver.set(next);
    },
    [saver],
  );

  const readOnly = data?.readOnly ?? true;
  const masks = data?.masks ?? NO_MASKS;
  const layout = data?.layout ?? "tiles";
  const need = data?.need ?? NO_SECTIONS;
  const frames = useMemo(
    () => need.map((i) => section(i, layout)),
    [need, layout],
  );

  const onClick = (p: Pt, shift: boolean): void => {
    if (readOnly) return;
    const now = stateRef.current;
    const result = clickAt(
      now.points,
      p,
      shift ? "unsure" : kind,
      masks, // outlines only or not: a labelled vehicle must not get a second label
      frames,
      crypto.randomUUID(),
    );
    if (result.type === "masked")
      toast(t("check.masked"), { id: "check-masked" });
    if (result.type === "outside")
      toast(t("check.outside"), { id: "check-masked" });
    if (result.points === now.points) return;
    setHistory((h) => [...h.slice(-99), now.points]);
    void change({ ...now, points: result.points });
  };

  const undo = (): void => {
    const last = history[history.length - 1];
    if (!last || readOnly) return;
    setHistory((h) => h.slice(0, -1));
    void change({ ...stateRef.current, points: last });
  };

  const sectionDone = async (): Promise<void> => {
    if (!data) return;
    const now = stateRef.current;
    const seen = [...new Set([...now.sections, current])];
    const following = nextSection(need, seen, current);
    if (!readOnly && (!now.sections.includes(current) || !now.done)) {
      const saved = change({ ...now, sections: seen, done: following == null });
      if (following == null) await saved;
      else void saved.then(() => callbacks.current.onSaved());
    }
    if (following != null) setCurrent(following);
    // Unsaved (offline): stay, so nothing is left behind unseen.
    else if (!saver.unsaved) callbacks.current.onDone();
  };

  const previous = (): void =>
    setCurrent((c) => need[Math.max(0, need.indexOf(c) - 1)] ?? c);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(TEXT_ENTRY) || e.repeat || e.altKey) return;
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (key !== "z" || e.shiftKey) return;
        undo();
      } else if (key === "enter") {
        // A focused button keeps its own Enter.
        if (target?.closest("button")) return;
        void sectionDone();
      } else if (key === "backspace") previous();
      else if (key === "u") undo();
      else if (key === "h") setBrighten((b) => !b);
      else if (key === "m" && masks.length) setShowMasks((m) => !m);
      else if (key === "k")
        setKind((k) => (k === "vehicle" ? "unsure" : "vehicle"));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const focus = useMemo(() => sectionView(current, layout), [current, layout]);

  if (!data)
    return (
      <div className="text-muted-foreground grid h-full place-items-center">
        <LoaderCircle className="size-5 animate-spin" />
      </div>
    );

  const frame = section(current, layout);
  const vehicles = state.points.filter((p) => p.kind === "vehicle").length;
  const last =
    nextSection(need, [...new Set([...state.sections, current])], current) ==
    null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="bg-card flex min-w-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={kind}
          onValueChange={(v) => v && setKind(v as PointKind)}
          aria-label={t("check.clickMeans")}
        >
          <ToggleGroupItem value="vehicle">
            <MousePointerClick /> {t("check.vehicle")}
          </ToggleGroupItem>
          <ToggleGroupItem value="unsure">
            <CircleHelp /> {t("check.unsure")}
            <Kbd>K</Kbd>
          </ToggleGroupItem>
        </ToggleGroup>
        <Toggle
          variant="outline"
          size="sm"
          pressed={brighten}
          onPressedChange={setBrighten}
        >
          <Sun /> {t("check.brighten")}
          <Kbd>H</Kbd>
        </Toggle>
        {masks.length > 0 && (
          <Toggle
            variant="outline"
            size="sm"
            pressed={!showMasks}
            onPressedChange={(p) => setShowMasks(!p)}
          >
            {showMasks ? <Eye /> : <EyeOff />} {t("check.outlines")}
            <Kbd>M</Kbd>
          </Toggle>
        )}
        <span className="flex-1" />
        <ToggleGroup
          type="single"
          size="sm"
          className={need.length > 1 ? "flex gap-0.5" : "hidden"}
          value={String(current)}
          onValueChange={(v) => v && setCurrent(Number(v))}
          aria-label={t("check.sections")}
        >
          {need.map((i, k) => (
            <ToggleGroupItem
              key={i}
              value={String(i)}
              className={
                state.sections.includes(i)
                  ? "text-[var(--box-car)]"
                  : "text-muted-foreground"
              }
              aria-label={t(
                state.sections.includes(i)
                  ? "check.sectionSeen"
                  : "check.section",
                { n: k + 1 },
              )}
            >
              {state.sections.includes(i) ? <Check /> : k + 1}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <p className="text-muted-foreground px-3 py-1.5 text-xs">
        {readOnly
          ? t("check.readOnly")
          : t(pass === "search" ? "check.how.search" : "check.how.blind")}
      </p>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <SiteCanvas
          tiles={data.tiles}
          set={set}
          focus={focus}
          brighten={brighten}
          label={t("check.canvas", { site, n: need.indexOf(current) + 1 })}
          cursor={readOnly ? "default" : "crosshair"}
          onClick={onClick}
        >
          {(z) => (
            <>
              {masks.map((m, i) => (
                <polygon
                  key={i}
                  points={polygonPoints(m)}
                  fill={showMasks ? "var(--box-mask)" : "none"}
                  stroke={showMasks ? "none" : "var(--box-existing)"}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {/* What is not asked here is dimmed; its vehicles must not be clicked. */}
              <path
                fill="#000"
                fillOpacity={0.55}
                fillRule="evenodd"
                d={
                  outline({ x: 0, y: 0, w: SITE_PX, h: SITE_PX }) +
                  frames.map(outline).join("")
                }
              />
              <rect
                x={frame.x}
                y={frame.y}
                width={frame.w}
                height={frame.h}
                fill="none"
                stroke="#fff"
                strokeOpacity={0.7}
                strokeDasharray="6 5"
                vectorEffect="non-scaling-stroke"
              />
              {state.points.map((p) => (
                <PointMark key={p.id} point={p} zoom={z} />
              ))}
            </>
          )}
        </SiteCanvas>
      </div>
      <div className="bg-card flex min-w-0 flex-wrap items-center gap-2 border-t px-3 py-2">
        <HintButton
          size="icon-sm"
          variant="ghost"
          aria-label={t("check.previous")}
          disabled={current === need[0]}
          onClick={previous}
        >
          <ChevronLeft />
        </HintButton>
        <Button
          size="sm"
          variant="ghost"
          disabled={!history.length || readOnly}
          onClick={undo}
        >
          <Undo2 /> {t("check.undo")}
          <Kbd>U</Kbd>
        </Button>
        <span className="text-muted-foreground text-xs tabular-nums">
          {t("check.points", { count: vehicles })}
          {state.points.length > vehicles &&
            ` · ${t("check.pointsUnsure", { count: state.points.length - vehicles })}`}
        </span>
        <span className="flex-1" />
        <span
          role="status"
          className={
            saving === "failed"
              ? "text-destructive text-xs"
              : "text-muted-foreground text-xs"
          }
        >
          {t(`check.save.${saving}`)}
        </span>
        <Button size="sm" onClick={() => void sectionDone()}>
          <Check />{" "}
          {last
            ? t("check.siteDone")
            : t("check.sectionDone", { n: need.indexOf(current) + 1 })}
          <Kbd>Enter</Kbd>
        </Button>
      </div>
    </div>
  );
}

const outline = (r: Rect): string => `M${r.x} ${r.y}h${r.w}v${r.h}h${-r.w}z`;

/** A clicked vehicle: small and hollow, so it does not hide the car next to it. */
export function PointMark({
  point,
  zoom,
}: {
  point: Pick<SitePoint, "x" | "y" | "kind">;
  zoom: number;
}): React.JSX.Element {
  const color =
    point.kind === "vehicle" ? "var(--box-car)" : "var(--box-large)";
  return (
    <g>
      <circle
        cx={point.x}
        cy={point.y}
        r={6 / zoom}
        fill="none"
        stroke="#000"
        strokeWidth={4}
        vectorEffect="non-scaling-stroke"
      />
      <circle
        cx={point.x}
        cy={point.y}
        r={6 / zoom}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeDasharray={point.kind === "vehicle" ? undefined : "3 2"}
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={point.x} cy={point.y} r={1.5 / zoom} fill={color} />
    </g>
  );
}
