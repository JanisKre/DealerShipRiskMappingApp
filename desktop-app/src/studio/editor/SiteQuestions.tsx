import {
  Check,
  CircleCheck,
  CircleHelp,
  LoaderCircle,
  Sun,
  Undo2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Button } from "@renderer/components/ui/button";
import { Toggle } from "@renderer/components/ui/toggle";
import {
  api,
  preload,
  type CheckAnswer,
  type CheckQuestion,
  type CheckQuestions,
} from "@studio/api";
import { showError } from "@studio/lib";
import { questionView, tilesOf } from "./site";
import { polygonPoints, SiteCanvas } from "./SiteCanvas";
import { PointMark } from "./SitePass";
import { Kbd, TEXT_ENTRY } from "./TileEditor";

/** Questions whose sites are loaded ahead. */
const AHEAD = 4;

/**
 * The questions about the validation sites or a scored test set, one at a time
 * and never a page at once: each answer decides what counts as true. No scores
 * are shown, so the image decides and not the model.
 */
export function SiteQuestions({
  set,
  onAnswered,
}: {
  /** A set of its own (training/site_tasks.py); none: the validation sites. */
  set?: string;
  onAnswered: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const [data, setData] = useState<CheckQuestions | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [brighten, setBrighten] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const sending = useRef(false);

  const load = useCallback(async (): Promise<void> => {
    try {
      const next = await api.checkQuestions(set);
      setData(next);
      setCurrent(keyOf(next.questions.find((q) => !q.answer)));
    } catch (e) {
      showError(e);
    }
  }, [set]);
  useEffect(() => {
    void load();
  }, [load]);

  const question = data?.questions.find((q) => keyOf(q) === current) ?? null;
  const open = data?.questions.filter((q) => !q.answer).length ?? 0;

  // Questions of one kind jump between sites: have the next images ready.
  useEffect(() => {
    const next = data?.questions
      .filter((q) => !q.answer && keyOf(q) !== current)
      .slice(0, AHEAD);
    preload(
      [...new Set(next?.map((q) => q.site))]
        .flatMap(tilesOf)
        .map((s) => api.imageUrl(s, set)),
    );
  }, [data, current, set]);

  const answer = async (value: CheckAnswer): Promise<void> => {
    if (!question || !data || sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      await api.answerCheck(question.site, question.id, value, set);
      const questions = data.questions.map((q) =>
        q === question ? { ...q, answer: value } : q,
      );
      setData({ ...data, questions });
      setHistory((h) => [...h, keyOf(question)!]);
      setCurrent(keyOf(questions.find((q) => !q.answer)));
      onAnswered();
    } catch (e) {
      showError(e);
      const code = (e as { code?: string }).code;
      if (code === "check_question_gone" || code === "check_pass_open")
        await load();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const back = (): void => {
    const last = history[history.length - 1];
    if (!last || sending.current) return;
    setHistory((h) => h.slice(0, -1));
    setCurrent(last);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(TEXT_ENTRY) || e.repeat || e.altKey) return;
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (key !== "z" || e.shiftKey) return;
        back();
      } else if (key === "j") void answer("vehicle");
      else if (key === "n") void answer("no");
      else if (key === "k") void answer("unsure");
      else if (key === "u") back();
      else if (key === "h") setBrighten((b) => !b);
      else if (key === "m") setShowLabels((s) => !s);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const focus = useMemo(
    () => (question ? questionView(question.corners) : null),
    [question],
  );

  if (!data)
    return (
      <div className="text-muted-foreground grid h-full place-items-center">
        <LoaderCircle className="size-5 animate-spin" />
      </div>
    );

  const backButton = (
    <Button
      size="sm"
      variant="ghost"
      disabled={!history.length || busy}
      onClick={back}
    >
      <Undo2 /> {t("check.back")}
      <Kbd>U</Kbd>
    </Button>
  );

  if (!question || !focus)
    return (
      <div className="grid h-full place-items-center p-6">
        <EmptyState
          icon={CircleCheck}
          title={t(data.questions.length ? "check.allAnswered" : "check.none")}
          description={t(
            data.questions.length ? "check.allAnsweredHint" : "check.noneHint",
          )}
          action={backButton}
        />
      </div>
    );

  const twin = question.kind === "duplicate" || question.kind === "seam";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="bg-card flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2">
        <h2 className="text-sm font-semibold">
          {t(twin ? "check.askTwin" : "check.ask")}
        </h2>
        <span className="text-muted-foreground min-w-0 text-sm">
          {t(`check.why.${question.kind}`)}
        </span>
        <span className="flex-1" />
        <span className="text-muted-foreground text-xs tabular-nums">
          {t("label.openQuestions", { count: open })}
        </span>
        <Toggle
          variant="outline"
          size="sm"
          pressed={brighten}
          onPressedChange={setBrighten}
        >
          <Sun /> {t("check.brighten")}
          <Kbd>H</Kbd>
        </Toggle>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <SiteCanvas
          set={set}
          tiles={tilesOf(question.site)}
          focus={focus}
          brighten={brighten}
          label={t("check.canvasQuestion", { site: question.site })}
        >
          {(z) => (
            <>
              {showLabels &&
                (data.vehicles[question.site] ?? []).map((corners, i) => (
                  <polygon
                    key={i}
                    points={polygonPoints(corners)}
                    fill="none"
                    stroke="var(--box-existing)"
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                    opacity={0.7}
                  />
                ))}
              {showLabels && question.other && (
                <polygon
                  points={polygonPoints(question.other)}
                  fill="none"
                  stroke="var(--box-large)"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {showLabels && !question.point && (
                <polygon
                  points={polygonPoints(question.corners)}
                  fill="none"
                  stroke="var(--box-open)"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {showLabels && question.point && (
                <PointMark
                  point={{
                    x: question.point[0],
                    y: question.point[1],
                    kind: "vehicle",
                  }}
                  zoom={z}
                />
              )}
            </>
          )}
        </SiteCanvas>
      </div>
      <div className="bg-card flex min-w-0 items-center gap-2 border-t px-3 py-2">
        {backButton}
        <span
          className="text-muted-foreground min-w-0 flex-1 truncate text-xs"
          title={t("check.questionKeys")}
        >
          {t("check.questionKeys")}
        </span>
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void answer("vehicle")}
        >
          <Check /> {t(twin ? "check.twinYes" : "check.vehicle")}
          <Kbd>J</Kbd>
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void answer("no")}
        >
          <X /> {t(twin ? "check.twinNo" : "check.noVehicle")}
          <Kbd>N</Kbd>
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void answer("unsure")}
        >
          <CircleHelp /> {t("check.unsure")}
          <Kbd>K</Kbd>
        </Button>
      </div>
    </div>
  );
}

const keyOf = (q: CheckQuestion | undefined): string | null =>
  q ? `${q.site}#${q.id}` : null;
