import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  SCENE_EXCLUSION_REASONS,
  sceneCountAt,
  type SceneExclusionReason,
  type StockSceneReview,
  type StockSeriesScene,
} from "@shared/stock-series";
import { Input } from "@renderer/components/ui/input";
import { Label } from "@renderer/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@renderer/components/ui/select";
import { markAutosaved } from "@renderer/lib/autosave";
import { isoDate, num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { reviewStockScene } from "@renderer/lib/useStockSeries";

const IN_FIGURES = "in";

/**
 * The user's review of one image of the series: leave it out of the
 * figures with a reason, count it by hand, add a note. Saves on its own
 * (no toast) and is kept when the image is counted again. The site's count
 * and the stock range of the risk model do not read it.
 */
export function SceneReviewForm({
  siteId,
  scene,
  threshold,
}: Readonly<{
  siteId: string;
  scene: StockSeriesScene;
  threshold: number | null;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const review = scene.review;
  const [count, setCount] = useState(
    review?.correctedCount != null ? String(review.correctedCount) : "",
  );
  const [note, setNote] = useState(review?.note ?? "");
  const [invalid, setInvalid] = useState(false);
  // Another image selected, or the series read again.
  useEffect(() => {
    setCount(
      review?.correctedCount != null ? String(review.correctedCount) : "",
    );
    setNote(review?.note ?? "");
    setInvalid(false);
  }, [scene.key, review?.correctedCount, review?.note]);

  const detected = sceneCountAt({ ...scene, review: undefined }, threshold);

  async function save(patch: Partial<StockSceneReview>): Promise<void> {
    const next: StockSceneReview = {
      ...(review ?? {}),
      ...patch,
      reviewedAt: new Date().toISOString(),
    };
    for (const key of ["excluded", "correctedCount", "note"] as const) {
      if (next[key] === undefined || next[key] === "") delete next[key];
    }
    try {
      await reviewStockScene(siteId, scene.key, next);
      markAutosaved();
    } catch (error) {
      notify.error(t("dashboard.detailDialog.stockSeries.review.failed"), {
        cause: error,
      });
    }
  }

  function commitCount(): void {
    const text = count.trim();
    if (text === "") {
      setInvalid(false);
      if (review?.correctedCount != null)
        void save({ correctedCount: undefined });
      return;
    }
    const value = Number(text);
    if (!Number.isInteger(value) || value < 0 || value > 100_000) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (value !== review?.correctedCount) void save({ correctedCount: value });
  }

  function commitNote(): void {
    const text = note.trim();
    if (text !== (review?.note ?? "")) void save({ note: text || undefined });
  }

  const base = "dashboard.detailDialog.stockSeries.review";
  const date = scene.image.capturedAt
    ? isoDate(scene.image.capturedAt)
    : t("map.legend.imageryUnknown");
  return (
    <section
      className="space-y-2 rounded-lg border p-2.5"
      aria-label={t(`${base}.title`, { date })}
    >
      <p className="text-xs font-medium">{t(`${base}.title`, { date })}</p>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-1">
          <Label htmlFor="scene-review-use" className="text-xs">
            {t(`${base}.useLabel`)}
          </Label>
          <Select
            value={review?.excluded ?? IN_FIGURES}
            onValueChange={(v) =>
              void save({
                excluded:
                  v === IN_FIGURES ? undefined : (v as SceneExclusionReason),
              })
            }
          >
            <SelectTrigger id="scene-review-use">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={IN_FIGURES}>
                {t(`${base}.inFigures`)}
              </SelectItem>
              {SCENE_EXCLUSION_REASONS.map((reason) => (
                <SelectItem key={reason} value={reason}>
                  {t(`${base}.excludedAs`, {
                    reason: t(`${base}.reason.${reason}`),
                  })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="scene-review-count" className="text-xs">
            {t(`${base}.manualCount`)}
          </Label>
          <Input
            id="scene-review-count"
            inputMode="numeric"
            value={count}
            placeholder={
              detected != null
                ? t(`${base}.manualPlaceholder`, { count: num(detected) })
                : undefined
            }
            aria-invalid={invalid || undefined}
            onChange={(event) => {
              setCount(event.target.value);
              setInvalid(false);
            }}
            onBlur={commitCount}
            onKeyDown={(event) => {
              if (event.key === "Enter") commitCount();
            }}
          />
          {invalid && (
            <p className="text-sm text-destructive">
              {t(`${base}.manualInvalid`)}
            </p>
          )}
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="scene-review-note" className="text-xs">
          {t(`${base}.note`)}
        </Label>
        <Input
          id="scene-review-note"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          onBlur={commitNote}
          onKeyDown={(event) => {
            if (event.key === "Enter") commitNote();
          }}
        />
      </div>
      <p className="text-xs leading-snug text-muted-foreground">
        {t(`${base}.hint`)}
      </p>
    </section>
  );
}
