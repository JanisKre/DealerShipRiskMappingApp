import {
  Check,
  CircleCheck,
  Clock,
  LoaderCircle,
  SquareArrowOutUpRight,
  Undo2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Toggle } from "@renderer/components/ui/toggle";
import { cn } from "@renderer/lib/utils";
import {
  api,
  type LabelMode,
  type QuickQuestions,
  type SaveResult,
} from "@studio/api";
import { showError } from "@studio/lib";
import { TILE_PX, type Pt } from "./geometry";
import { atEdge, cropAround, tilesInCrop } from "./mosaic";
import {
  nextPage,
  pageAnswers,
  questionKey,
  type Answer,
  type Question,
} from "./quick";
import { Kbd, saveQueue, TEXT_ENTRY } from "./TileEditor";

export interface QuickCheckProps {
  mode: LabelMode;
  /** Tiles of the list: only their images can be shown beside a crop. */
  stems: ReadonlySet<string>;
  locked: boolean;
  /** Tiles whose questions are all answered (audit): ready to be finished together. */
  answeredTiles: number;
  onFinishAnswered: () => void;
  /** Opens the tile editor, where there is one. */
  onOpenTile?: (stem: string) => void;
  onSaved: (stem: string, result: SaveResult) => void;
}

const NONE: ReadonlySet<string> = new Set();

function toggled(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
}

/** Resolves when an image is there, or failed: a missing one must not block the page. */
const loaded = (url: string): Promise<void> =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = () => resolve();
    img.src = url;
  });

/** Every image a page of crops shows, each once. */
function imagesOf(page: Question[], stems: ReadonlySet<string>): string[] {
  return [
    ...new Set(
      page.flatMap((q) =>
        tilesInCrop(q.stem, cropAround(q.corners), stems).map((x) =>
          api.imageUrl(x.stem),
        ),
      ),
    ),
  ];
}

/**
 * Open questions of all tiles, eight crops at a time and one kind per page:
 * mark the exceptions, then one key answers the others. A crop shows the
 * neighbouring tile too, so a vehicle cut at the tile edge is seen whole.
 */
export function QuickCheck({
  mode,
  stems,
  locked,
  answeredTiles,
  onFinishAnswered,
  onOpenTile,
  onSaved,
}: QuickCheckProps): React.JSX.Element {
  const { t } = useTranslation();
  const [data, setData] = useState<QuickQuestions | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [skipped, setSkipped] = useState(NONE);
  const [marked, setMarked] = useState(NONE);
  const [later, setLater] = useState(NONE);
  const [history, setHistory] = useState<Answer[][]>([]);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Question[] | null>(null);
  const sending = useRef(false);
  const [withSkipped, setWithSkipped] = useState(false);

  const load = useCallback(
    async (alive: () => boolean = () => true): Promise<void> => {
      // Edits of the tile you just left are stored first: they come with this list.
      while (saveQueue.pending() > 0 && alive())
        await new Promise((r) => setTimeout(r, 200));
      if (!alive()) return;
      try {
        const next = await api.questions(mode, withSkipped);
        if (!alive()) return;
        setData(next);
        setQuestions(next.questions);
        setMarked(NONE);
        setLater(NONE);
      } catch (e) {
        showError(e);
      }
    },
    [mode, withSkipped],
  );

  // New suggestions change the questions: load again once they are written.
  useEffect(() => {
    if (locked) return;
    let alive = true;
    void load(() => alive);
    return () => {
      alive = false;
    };
  }, [locked, load]);

  const page = useMemo(
    () => nextPage(questions, skipped),
    [questions, skipped],
  );

  // Answering starts when every crop of the page is visible, not before.
  useEffect(() => {
    let alive = true;
    void Promise.all(imagesOf(page, stems).map(loaded)).then(() => {
      if (!alive) return;
      setShown(page);
      const following = questions.filter((q) => !page.includes(q));
      for (const url of imagesOf(nextPage(following, skipped), stems))
        void loaded(url);
    });
    return () => {
      alive = false;
    };
  }, [page, stems, questions, skipped]);
  const ready = shown === page && !locked;

  const send = async (answers: Answer[]): Promise<boolean> => {
    if (sending.current) return false;
    sending.current = true;
    setBusy(true);
    try {
      if (!answers.length) return true;
      const result = await api.saveAnswers(mode, answers);
      for (const [stem, tile] of Object.entries(result.tiles))
        onSaved(stem, { ok: true, ...tile });
      if (result.stale) {
        toast(t("quick.stale", { count: result.stale }));
        await load();
        return false;
      }
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const submit = async (rest: "car" | "no"): Promise<void> => {
    if (!ready || !page.length) return;
    const answers = pageAnswers(page, marked, later, rest);
    if (!(await send(answers))) return;
    const done = new Set(answers.map(questionKey));
    setQuestions((qs) => qs.filter((q) => !done.has(questionKey(q))));
    setSkipped((s) => new Set([...s, ...later]));
    if (answers.length) setHistory((h) => [...h, answers]);
    setMarked(NONE);
    setLater(NONE);
  };

  const undo = async (): Promise<void> => {
    const last = history[history.length - 1];
    if (!last || locked) return;
    if (!(await send(last.map((a) => ({ ...a, decision: null }))))) return;
    setHistory((h) => h.slice(0, -1));
    await load();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(TEXT_ENTRY) || e.repeat || e.altKey) return;
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (key !== "z" || e.shiftKey) return;
        e.preventDefault();
        void undo();
        return;
      }
      const digit = /^(?:Digit|Numpad)([1-8])$/.exec(e.code);
      const question = digit ? page[Number(digit[1]) - 1] : undefined;
      if (question) {
        const k = questionKey(question);
        if (e.shiftKey) setLater((s) => toggled(s, k));
        else setMarked((s) => toggled(s, k));
      } else if (key === "j") void submit("car");
      else if (key === "n") void submit("no");
      else if (key === "u") void undo();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!data)
    return (
      <div className="text-muted-foreground grid h-full place-items-center">
        <LoaderCircle className="size-5 animate-spin" />
      </div>
    );

  const undoButton = (
    <Button
      size="sm"
      variant="ghost"
      disabled={!history.length || busy || locked}
      onClick={() => void undo()}
    >
      <Undo2 /> {t("quick.undo")}
      <Kbd>U</Kbd>
    </Button>
  );
  const finishButton = mode === "audit" && answeredTiles > 0 && (
    <Button
      size="sm"
      variant="outline"
      disabled={busy || locked}
      onClick={onFinishAnswered}
    >
      <CircleCheck /> {t("quick.finishAnswered", { count: answeredTiles })}
    </Button>
  );
  const kind = page[0]?.kind;
  const left = page.filter(
    (q) => !marked.has(questionKey(q)) && !later.has(questionKey(q)),
  ).length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="bg-card flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2">
        <h2 className="text-sm font-semibold">
          {kind ? t(`quick.kind.${kind}`) : t("quick.title")}
        </h2>
        {kind && (
          <span className="text-muted-foreground min-w-0 text-sm">
            {t(`quick.why.${kind}`)}
          </span>
        )}
        <span className="flex-1" />
        <span className="text-muted-foreground text-xs tabular-nums">
          {t("label.openQuestions", {
            count: questions.filter((q) => !skipped.has(questionKey(q))).length,
          })}
        </span>
      </div>
      {(locked || (onOpenTile && data.heldOut > 0)) && (
        <p role="status" className="text-muted-foreground px-3 pt-2 text-xs">
          {locked
            ? t("editor.noticeLocked")
            : t("quick.heldOut", { count: data.heldOut })}
        </p>
      )}
      {data.left > 0 && !withSkipped && (
        <p className="text-muted-foreground flex items-center gap-2 px-3 pt-2 text-xs">
          {t("quick.left", { count: data.left })}
          <Button
            size="xs"
            variant="outline"
            onClick={() => setWithSkipped(true)}
          >
            {t("quick.askLeft")}
          </Button>
        </p>
      )}
      {page.length ? (
        <>
          <div className="min-h-0 flex-1 overflow-auto p-3">
            <p className="text-muted-foreground mb-2 text-xs">
              {t("quick.how")}{" "}
              {page.some((q) => atEdge(q.corners)) && t("quick.edge")}
            </p>
            {/* Both rows fit the window: a crop below the fold would be answered unseen. */}
            <div className="mx-auto grid max-w-[max(30rem,calc((100vh-300px)*2+2.25rem))] grid-cols-4 gap-3">
              {page.map((q, i) => {
                const k = questionKey(q);
                return (
                  <CropCard
                    key={k}
                    n={i + 1}
                    question={q}
                    stems={stems}
                    boxes={data.boxes[q.stem] ?? []}
                    marked={marked.has(k)}
                    later={later.has(k)}
                    onMark={() => setMarked((s) => toggled(s, k))}
                    onLater={() => setLater((s) => toggled(s, k))}
                    onOpen={onOpenTile && (() => onOpenTile(q.stem))}
                  />
                );
              })}
            </div>
          </div>
          <div className="bg-card flex min-w-0 flex-wrap items-center gap-2 border-t px-3 py-2">
            {undoButton}
            {finishButton}
            <span className="flex-1" />
            <Button
              size="sm"
              disabled={!ready || busy}
              onClick={() => void submit("car")}
            >
              <Check /> {t("quick.restYes", { count: left })}
              <Kbd>J</Kbd>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!ready || busy}
              onClick={() => void submit("no")}
            >
              <X /> {t("quick.restNo", { count: left })}
              <Kbd>N</Kbd>
            </Button>
          </div>
        </>
      ) : (
        <div className="grid flex-1 place-items-center p-6">
          <EmptyState
            icon={CircleCheck}
            title={
              skipped.size
                ? t("quick.doneLater", { count: skipped.size })
                : t("quick.done")
            }
            description={t(
              mode === "audit" ? "quick.doneAudit" : "quick.doneLabel",
            )}
            action={
              <>
                {undoButton}
                {skipped.size > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSkipped(NONE)}
                  >
                    {t("quick.showLater")}
                  </Button>
                )}
                {finishButton}
              </>
            }
          />
        </div>
      )}
    </div>
  );
}

function CropCard({
  n,
  question,
  stems,
  boxes,
  marked,
  later,
  onMark,
  onLater,
  onOpen,
}: {
  n: number;
  question: Question;
  stems: ReadonlySet<string>;
  boxes: Pt[][];
  marked: boolean;
  later: boolean;
  onMark: () => void;
  onLater: () => void;
  onOpen?: () => void;
}): React.JSX.Element {
  const { t } = useTranslation();
  const crop = cropAround(question.corners);
  const tiles = tilesInCrop(question.stem, crop, stems);
  const points = (corners: Pt[]): string =>
    corners.map((p) => p.join(",")).join(" ");
  return (
    <div className={cn("space-y-1", later && "opacity-40")}>
      <Toggle
        variant="outline"
        pressed={marked}
        disabled={later}
        onPressedChange={onMark}
        aria-label={t("quick.cropAria", { n, stem: question.stem })}
        className="relative block aspect-square h-auto w-full overflow-hidden border-2 bg-black p-0 data-[state=on]:border-[var(--box-no)]"
      >
        <svg
          aria-hidden
          viewBox={`${crop.x} ${crop.y} ${crop.size} ${crop.size}`}
          className="size-full"
        >
          {tiles.map((x) => (
            <image
              key={x.stem}
              href={api.imageUrl(x.stem)}
              x={x.dx}
              y={x.dy}
              width={TILE_PX}
              height={TILE_PX}
            />
          ))}
          {boxes.map((corners, i) => (
            <polygon
              key={i}
              points={points(corners)}
              fill="none"
              stroke="var(--box-existing)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
              opacity={0.7}
            />
          ))}
          <polygon
            points={points(question.corners)}
            fill="none"
            stroke="var(--box-open)"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <Badge variant="secondary" className="absolute top-1.5 left-1.5">
          {n}
        </Badge>
        {marked && (
          <Badge variant="destructive" className="absolute top-1.5 right-1.5">
            {t("quick.exception")}
          </Badge>
        )}
      </Toggle>
      <div className="flex items-center gap-1">
        <span
          className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-xs"
          title={question.stem}
        >
          {question.stem}
        </span>
        {question.claude && (
          <Badge variant="outline">
            {t("editor.claude", { answer: question.claude })}
          </Badge>
        )}
        <HintButton
          size="icon-xs"
          variant={later ? "secondary" : "ghost"}
          aria-label={t(later ? "quick.laterUndo" : "quick.later", { n })}
          aria-pressed={later}
          onClick={onLater}
        >
          <Clock />
        </HintButton>
        {onOpen && (
          <HintButton
            size="icon-xs"
            variant="ghost"
            aria-label={t("quick.openTile")}
            onClick={onOpen}
          >
            <SquareArrowOutUpRight />
          </HintButton>
        )}
      </div>
    </div>
  );
}
