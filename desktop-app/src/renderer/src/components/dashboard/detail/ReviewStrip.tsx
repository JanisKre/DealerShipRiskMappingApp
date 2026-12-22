import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { notify } from "@renderer/lib/notify";
import { notifyReviewed } from "@renderer/lib/reviewUndo";
import { Check, Eye, Loader2, Pencil, RefreshCw, Sparkles } from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import { Progress } from "@renderer/components/ui/progress";
import { useAppStore } from "@renderer/store/appStore";
import {
  isReviewCurrent,
  nextInReview,
  recommendedActions,
  reviewReasonTitle,
  reviewReasons,
  type ReviewReason,
} from "../reviewQueue";

/** A review run: the queue snapshot taken when it started. */
export interface ReviewRun {
  ids: string[];
  /** Optional AI notes per location (an AI-ordered run only). */
  notes?: Record<string, string>;
  /** Called after the last open location; the page closes the dialog. */
  onFinish: () => void;
  /**
   * Pauses the run while the boundary of `id` is corrected on the map; the
   * map offers to come back, and the run resumes at that location.
   */
  onPause?: (id: string) => void;
}

/** What is open at a location, with the sentence that explains it. */
export interface ReviewNotice {
  key: string;
  title: string;
  detail?: string;
  /** Where the point is looked at (the image history for an old image). */
  action?: { label: string; run: () => void };
}

/** Inputs, text areas and editable fields keep their own keys. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  );
}

/**
 * Whether ←/→ belong to the focused control: a text field, or a widget
 * that moves with the arrow keys itself (tab list, toggle group, slider,
 * menu, list). Paging the dialog from there would take a keyboard user to
 * another location instead of the next tab.
 */
export function ownsArrowKeys(target: EventTarget | null): boolean {
  if (isTypingTarget(target)) return true;
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.closest(
      '[role="tablist"],[role="radiogroup"],[role="group"],[role="slider"],[role="menu"],[role="listbox"],[role="toolbar"]',
    ) != null
  );
}

/**
 * Review run: where the underwriter stands in the queue, why this location
 * is in it, and one action that records the check and moves on. When the
 * boundary is the open point, that action confirms it as well. Enter
 * triggers it unless focus is on another control.
 */
export function ReviewStrip({
  d,
  run,
  onNavigate,
  onSkip,
  onCorrectBoundary,
  notices,
}: Readonly<{
  d: AnalyzedDealership;
  run: ReviewRun;
  onNavigate: (id: string) => void;
  onSkip: () => void;
  /** Leaves for the map editor; the run waits there. */
  onCorrectBoundary?: () => void;
  /**
   * The dialog's notices for the open points (keyed by review reason). Shown
   * here with their explanation, so the dialog need not repeat them below.
   */
  notices?: ReviewNotice[];
}>): React.JSX.Element {
  const { t } = useTranslation();
  const dealerships = useAppStore((s) => s.dealerships);
  const parameters = useAppStore((s) => s.parameters);
  const markReviewed = useAppStore((s) => s.markReviewed);
  const confirmBoundary = useAppStore((s) => s.confirmBoundary);
  const reanalyze = useAppStore((s) => s.reanalyzeDealership);
  const reanalyzing = useAppStore((s) => s.analyzingIds.includes(d.id));
  const [busy, setBusy] = useState(false);
  const reasons = reviewReasons(t, d, dealerships, parameters);
  const actions = recommendedActions(reasons, d);
  const aiNote = run.notes?.[d.id];
  const byId = new Map(dealerships.map((x) => [x.id, x]));
  const open = (id: string): boolean => {
    const x = byId.get(id);
    return x != null && !isReviewCurrent(x);
  };
  const remaining = run.ids.filter(open).length;
  const done = isReviewCurrent(d);
  const confirmsBoundary = reasons.includes("boundary");

  // "Undo" leads back to the site only while the run is still open.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function complete(): Promise<void> {
    if (busy) return;
    setBusy(true);
    try {
      if (!done) {
        if (confirmsBoundary) await confirmBoundary(d.id);
        await markReviewed(d.id);
        notifyReviewed(
          t,
          t(confirmsBoundary ? "map.page.boundaryConfirmed" : "review.marked", {
            name: d.name,
          }),
          d,
          () => {
            if (mounted.current) onNavigate(d.id);
          },
        );
      }
      const latest = new Map(
        useAppStore.getState().dealerships.map((x) => [x.id, x]),
      );
      const next = nextInReview(run.ids, d.id, (id) => {
        const x = latest.get(id);
        return x != null && !isReviewCurrent(x);
      });
      if (next) onNavigate(next);
      else run.onFinish();
    } catch (err) {
      notify.failed(err, t("common.saveFailed"));
    } finally {
      setBusy(false);
    }
  }
  const completeRef = useRef(complete);
  completeRef.current = complete;

  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.key !== "Enter" || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return;
      const target = event.target;
      if (
        isTypingTarget(target) ||
        (target instanceof HTMLElement &&
          target.closest("button, a, [role=menuitem], [role=tab]"))
      )
        return;
      event.preventDefault();
      void completeRef.current();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const noticeFor = (reason: ReviewReason): ReviewNotice | undefined =>
    notices?.find((n) => n.key === reason);

  return (
    <div className="space-y-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2.5 text-sm">
      {/* Where the run stands; skipping is the quiet way out. */}
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0">
            {t("review.progress", {
              position: run.ids.indexOf(d.id) + 1,
              total: run.ids.length,
              done: run.ids.length - remaining,
            })}
          </span>
          <Progress
            value={((run.ids.length - remaining) / run.ids.length) * 100}
            className="h-1 max-w-32"
            aria-hidden
          />
        </span>
        <Button size="xs" variant="ghost" className="-my-1" onClick={onSkip}>
          {t("review.skip")}
        </Button>
      </div>

      {/* What to look at, one block per open point. */}
      {done ? (
        <p className="font-medium">{t("review.alreadyReviewed")}</p>
      ) : (
        <ul className="space-y-1.5">
          {reasons.map((reason) => {
            const notice = noticeFor(reason);
            return (
              <li key={reason}>
                <p className="font-medium">
                  {notice?.title ?? reviewReasonTitle(t, reason, d)}
                </p>
                {notice?.detail && (
                  <p className="text-xs text-muted-foreground">
                    {notice.detail}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!done && actions.length > 0 && (
        <p className="text-xs">
          <span className="font-medium">{t("review.recommendation")}</span>{" "}
          {actions.map((a) => t(`review.action.${a}`)).join(" · ")}
        </p>
      )}
      {!done && aiNote && (
        <div className="flex items-start gap-1 text-xs text-muted-foreground">
          <Sparkles className="mt-0.5 size-3 shrink-0" />
          <span>{aiNote}</span>
        </div>
      )}

      {/* The actions on their own row, the one that moves on last. */}
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {/* Looking comes before deciding; the boundary has its own
            preview right below and "Grenze korrigieren" here. */}
        {!done &&
          reasons.map((reason) => {
            // The strip has its own "re-analyze" button below.
            const action =
              reason !== "boundary" &&
              reason !== "noImage" &&
              noticeFor(reason)?.action;
            if (!action) return null;
            return (
              <Button
                key={reason}
                size="xs"
                variant="outline"
                onClick={action.run}
              >
                <Eye />
                {action.label}
              </Button>
            );
          })}
        {actions.includes("reanalyze") && !done && (
          <Button
            size="xs"
            variant="outline"
            disabled={reanalyzing}
            onClick={() => void reanalyze(d.id)}
          >
            {reanalyzing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {t("review.reanalyze")}
          </Button>
        )}
        {actions.includes("correctBoundary") &&
          !done &&
          onCorrectBoundary &&
          d.boundary && (
            <Button size="xs" variant="outline" onClick={onCorrectBoundary}>
              <Pencil />
              {t("review.correctBoundary")}
            </Button>
          )}
        <Button size="xs" disabled={busy} onClick={() => void complete()}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />}
          {done
            ? t("review.next")
            : confirmsBoundary
              ? t("review.confirmBoundaryAndNext")
              : t("review.reviewedAndNext")}
          <kbd className="rounded border border-primary-foreground/40 px-1 text-xs leading-4">
            ↵
          </kbd>
        </Button>
      </div>
    </div>
  );
}
