import { etaRangeMinutes } from "@renderer/lib/analysisEta";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  Filter,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Save,
  ScanEye,
  ScanSearch,
  Square,
  Undo2,
  X,
} from "lucide-react";
import type { AnalyzedDealership } from "@shared/types";
import { usePausedReview } from "@renderer/components/dashboard/reviewRunStore";
import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "@renderer/components/ui/alert";
import { Button } from "@renderer/components/ui/button";
import { HintButton } from "@renderer/components/ui/hint-button";
import { Progress } from "@renderer/components/ui/progress";
import { unanalyzedInputs, useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import { boundaryEditFocus } from "@renderer/lib/boundaryUndo";
import { errorReason } from "@renderer/lib/notify";
import type { DetectionEditDraft } from "./DetectionOverlay";

/**
 * The status notices at the top of the map are the app's `Alert`, floating
 * over the imagery: this only limits their width.
 */
const MAP_NOTICE = "max-w-[28rem]";

export function DismissButton({
  label,
  onClick,
}: Readonly<{ label: string; onClick: () => void }>): React.JSX.Element {
  return (
    <HintButton
      type="button"
      variant="ghost"
      size="icon-xs"
      className="-mr-1.5 -mt-1 text-muted-foreground"
      onClick={onClick}
      aria-label={label}
    >
      <X />
    </HintButton>
  );
}

/** Remaining-time estimate for a batch analysis, as a coarse range. */
export function remainingLabel(
  t: TFunction,
  progress: { done: number; total: number; startedAt: number },
): string {
  // The first results include warm-up (model load, cold caches); wait for a
  // few before extrapolating.
  const range = etaRangeMinutes(
    progress.done,
    progress.total,
    Date.now() - progress.startedAt,
  );
  if (!range) return t("map.page.analyzingEstimating");
  const duration = (minutes: number): string =>
    minutes < 60
      ? t("map.page.durationMinutes", { minutes })
      : t("map.page.durationHours", {
          hours: Math.floor(minutes / 60),
          minutes: minutes % 60,
        });
  // "1–2 min", not "1 min–2 min": the unit once when both are minutes.
  const time = t("map.page.durationRange", {
    low: range[1] < 60 ? String(range[0]) : duration(range[0]),
    high: duration(range[1]),
  });
  return t("map.page.analyzingRemaining", { time });
}

/**
 * The vehicle review in progress: machine count, added, removed, total,
 * what a click does, and Save / Discard right under the counts they act on.
 */
export function DetectionReviewNotice({
  dealership,
  draft,
  onSave,
  onDiscard,
}: Readonly<{
  dealership: AnalyzedDealership;
  draft: DetectionEditDraft;
  onSave: () => void;
  onDiscard: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Alert floating variant="info" icon={ScanSearch} className={MAP_NOTICE}>
      <AlertTitle className="truncate" title={dealership.name}>
        {dealership.name}
      </AlertTitle>
      <AlertDescription>
        {t("map.page.detectionReviewSummary", {
          machine: dealership.detection?.vehicleCount ?? 0,
          added: draft.manualVehiclePoints.length,
          removed: draft.manualVehicleRemovedPoints.length,
          total: draft.manualVehicleCount,
        })}
      </AlertDescription>
      <AlertDescription>
        {t("map.layerPanel.detectionEditingHint")}
      </AlertDescription>
      <AlertActions>
        <Button type="button" size="xs" onClick={onSave}>
          <Check />
          {t("map.layerPanel.saveDetectionEditsButton")}
        </Button>
        <Button type="button" size="xs" variant="outline" onClick={onDiscard}>
          <X />
          {t("map.layerPanel.cancelDetectionEditsButton")}
        </Button>
      </AlertActions>
    </Alert>
  );
}

/**
 * The prompt for an edited boundary: save (and recount), undo, revert. One
 * prompt only, for the selected location or else the latest edit
 * (`boundaryEditFocus`); further unsaved edits are counted in it, with a
 * button that selects the next, so editing several sites does not stack a
 * prompt per site over the map.
 */
export function BoundaryEditNotices(): React.JSX.Element | null {
  const { t } = useTranslation();
  const dealerships = useAppStore((s) => s.dealerships);
  const selectedId = useAppStore((s) => s.selectedId);
  const select = useAppStore((s) => s.select);
  const boundaryEditIds = useAppStore((s) => s.boundaryEditIds);
  const boundaryHistory = useAppStore((s) => s.boundaryHistory);
  const detectionUpdateIds = useAppStore((s) => s.detectionUpdateIds);
  const detectionUpdateErrors = useAppStore((s) => s.detectionUpdateErrors);
  const saveBoundaryEdit = useAppStore((s) => s.saveBoundaryEdit);
  const undoBoundaryEdit = useAppStore((s) => s.undoBoundaryEdit);
  const revertBoundaryToDefault = useAppStore((s) => s.revertBoundaryToDefault);
  const present = boundaryEditIds.filter((id) =>
    dealerships.some((d) => d.id === id),
  );
  const focus = boundaryEditFocus(selectedId, present);
  if (!focus) return null;
  const { id, others, next } = focus;
  const dealership = dealerships.find((d) => d.id === id)!;
  const hasHistory = (boundaryHistory[id]?.length ?? 0) > 0;
  const hasDefault = dealership.boundaryBeforeManualEdit != null;
  const busy = detectionUpdateIds.includes(id);
  return (
    // A little wider than the other notices: its three actions fit in one
    // row, and wrap only on a narrow map.
    <Alert floating variant="info" icon={Save} className="max-w-[32rem]">
      <AlertTitle className="line-clamp-2 break-words">
        {t("map.page.boundaryEditedPrompt", {
          name: dealership.name,
        })}
      </AlertTitle>
      <AlertActions>
        <Button
          type="button"
          size="xs"
          onClick={() => void saveBoundaryEdit(id)}
          disabled={busy}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Save />}
          {t("map.page.saveBoundaryEdit")}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => void undoBoundaryEdit(id)}
          disabled={!hasHistory || busy}
          title={t("map.page.undoBoundaryEditShortcut")}
          aria-keyshortcuts="Control+Z Meta+Z"
        >
          <Undo2 />
          {t("map.page.undoBoundaryEdit")}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={() => void revertBoundaryToDefault(id)}
          disabled={!hasDefault || busy}
        >
          <RotateCcw />
          {t("map.page.revertBoundaryDefault")}
        </Button>
      </AlertActions>
      {detectionUpdateErrors[id] && (
        <Alert variant="destructive" className="px-2 py-1.5 text-xs">
          {errorReason(detectionUpdateErrors[id])}
        </Alert>
      )}
      {next && (
        <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{t("map.page.boundaryEditsMore", { count: others })}</span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="shrink-0"
            onClick={() => select(next)}
          >
            {t("map.page.boundaryEditsNext")}
            <ArrowRight />
          </Button>
        </div>
      )}
    </Alert>
  );
}

/** Name of a location for the notices, also while its analysis failed. */
function useLocationName(): (id: string) => string {
  const dealerships = useAppStore((s) => s.dealerships);
  const failedInputs = useAppStore((s) => s.failedInputs);
  // A location in its first analysis is only in the pending batch yet.
  const pendingAnalysis = useAppStore((s) => s.pendingAnalysis);
  return (id) =>
    dealerships.find((d) => d.id === id)?.name ??
    failedInputs[id]?.name ??
    pendingAnalysis.find((input) => input.id === id)?.name ??
    id;
}

/** Progress of a running batch analysis, with the stop button. */
export function AnalysisProgressNotice(): React.JSX.Element | null {
  const { t } = useTranslation();
  const analyzing = useAppStore((s) => s.analyzing);
  const progress = useAppStore((s) => s.progress);
  const analyzingIds = useAppStore((s) => s.analyzingIds);
  const cancelAnalysis = useAppStore((s) => s.cancelAnalysis);
  // Stopping waits for the locations in flight; say so right away.
  const cancelRequested = useAppStore((s) => s.analysisCancelRequested);
  const nameOf = useLocationName();
  if (!analyzing || !progress || progress.total <= 0) return null;
  const analyzingNames = analyzingIds.map(nameOf);
  return (
    <Alert
      floating
      variant="info"
      busy
      // Only the count below is announced, not the whole notice per tick.
      announce={false}
      className={MAP_NOTICE}
      aside={
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="shrink-0"
          onClick={cancelAnalysis}
          disabled={cancelRequested}
        >
          {cancelRequested ? <Loader2 className="animate-spin" /> : <Square />}
          {t(
            cancelRequested
              ? "map.page.cancellingAnalysis"
              : "map.page.cancelAnalysis",
          )}
        </Button>
      }
    >
      {/* Announced politely to screen readers as the count moves. */}
      <div
        role="status"
        className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
      >
        <span className="min-w-0 font-medium tabular-nums">
          {t("map.page.analyzingProgress", {
            done: progress.done,
            total: progress.total,
          })}
        </span>
        <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
          {remainingLabel(t, progress)}
        </span>
      </div>
      {analyzingNames.length > 0 && (
        <AlertDescription className="truncate">
          {analyzingNames.join(" · ")}
        </AlertDescription>
      )}
      <Progress
        value={(progress.done / progress.total) * 100}
        className="h-1"
        aria-label={t("map.page.analyzingProgress", {
          done: progress.done,
          total: progress.total,
        })}
      />
    </Alert>
  );
}

/**
 * Locations whose analysis failed, with a retry. Shown on the map and on
 * the empty state: when every imported row fails, nothing reaches the map,
 * and this is the only way back.
 */
export function AnalysisErrorNotice({
  dismissed,
  onDismiss,
}: Readonly<{
  dismissed: boolean;
  onDismiss: () => void;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const analyzing = useAppStore((s) => s.analyzing);
  const analysisErrors = useAppStore((s) => s.analysisErrors);
  const retryFailedAnalyses = useAppStore((s) => s.retryFailedAnalyses);
  const nameOf = useLocationName();
  const failedIds = Object.keys(analysisErrors);
  if (analyzing || dismissed || failedIds.length === 0) return null;
  return (
    // An error that appears after a run must be announced (WCAG 4.1.3).
    <Alert
      floating
      variant="destructive"
      className={MAP_NOTICE}
      aside={
        <DismissButton label={t("map.page.dismissHint")} onClick={onDismiss} />
      }
    >
      <AlertTitle>
        {t("map.page.analysisErrors", { count: failedIds.length })}
      </AlertTitle>
      <AlertDescription className="line-clamp-2 break-words">
        {failedIds.map(nameOf).join(" · ")}
      </AlertDescription>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() => void retryFailedAnalyses()}
      >
        <RefreshCw />
        {t("map.page.retryAnalysis")}
      </Button>
    </Alert>
  );
}

/** An import that was interrupted (app closed or crashed): resume it. */
export function ResumeAnalysisNotice({
  dismissed,
  onDismiss,
}: Readonly<{
  dismissed: boolean;
  onDismiss: () => void;
}>): React.JSX.Element | null {
  const { t } = useTranslation();
  const analyzing = useAppStore((s) => s.analyzing);
  const errorCount = useAppStore((s) => Object.keys(s.analysisErrors).length);
  const unanalyzedCount = useAppStore((s) => unanalyzedInputs(s).length);
  const resumeAnalysis = useAppStore((s) => s.resumeAnalysis);
  if (analyzing || dismissed || unanalyzedCount === 0 || errorCount > 0)
    return null;
  return (
    <Alert floating variant="info" icon={RefreshCw} className={MAP_NOTICE}>
      <AlertTitle>
        {t("map.page.resumeTitle", { count: unanalyzedCount })}
      </AlertTitle>
      <AlertDescription>{t("map.page.resumeDetail")}</AlertDescription>
      <AlertActions>
        <Button type="button" size="xs" onClick={() => void resumeAnalysis()}>
          {t("map.page.resumeAction")}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          // "Later" only closes the notice. Rows without coordinates exist
          // in the pending queue alone; clearing it deleted them.
          onClick={onDismiss}
        >
          {t("map.page.resumeDiscard")}
        </Button>
      </AlertActions>
    </Alert>
  );
}

/** A dashboard review run paused for a boundary correction on the map. */
export function PausedReviewNotice(): React.JSX.Element | null {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const pausedReviewId = usePausedReview((s) => s.resumeId);
  const editing = useMapStore((s) => s.editing);
  const editCount = useAppStore((s) => s.boundaryEditIds.length);
  if (!pausedReviewId || editing || editCount > 0) return null;
  return (
    <Alert
      floating
      variant="info"
      icon={ClipboardCheck}
      className={MAP_NOTICE}
      aside={
        <div className="flex shrink-0 flex-col gap-1">
          <Button
            type="button"
            size="xs"
            onClick={() => navigate("/dashboard")}
          >
            <ArrowRight />
            {t("review.resume")}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => usePausedReview.getState().clear()}
          >
            {t("review.endRun")}
          </Button>
        </div>
      }
    >
      <AlertTitle>{t("review.pausedTitle")}</AlertTitle>
      <AlertDescription>{t("review.pausedHint")}</AlertDescription>
    </Alert>
  );
}

/** Boundaries that need a check: confirm, correct, or step to the next. */
export function BoundaryReviewHint({
  count,
  openCount,
  openBoundaryCount,
  fallbackCount,
  target,
  position,
  fallbackFilterActive,
  onConfirm,
  onCorrect,
  onNext,
  onStartReview,
  onShowFallback,
  onDismiss,
}: Readonly<{
  /** Boundaries to check. */
  count: number;
  /**
   * All open review points (boundaries, outdated images, notices): the
   * Dashboard's "Review (n)" counts the same queue.
   */
  openCount: number;
  /** Boundaries among the open review points (same queue). */
  openBoundaryCount: number;
  /** Fallback circles among them: the least reliable kind. */
  fallbackCount: number;
  /** The selected location, when it needs a check. */
  target: AnalyzedDealership | null;
  /** 1-based position of `target` in the review queue. */
  position: number;
  fallbackFilterActive: boolean;
  onConfirm: (id: string) => void;
  onCorrect: (target: AnalyzedDealership) => void;
  onNext: () => void;
  /** Starts the review run of the Dashboard, the same one as its button. */
  onStartReview: () => void;
  onShowFallback: () => void;
  onDismiss: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Alert
      floating
      variant="warning"
      className={MAP_NOTICE}
      aside={
        <DismissButton label={t("map.page.dismissHint")} onClick={onDismiss} />
      }
    >
      <AlertTitle>
        {t("review.openPoints", { count: openCount })},{" "}
        {t("review.ofWhichBoundaries", { count: openBoundaryCount })}
      </AlertTitle>
      {fallbackCount > 0 && (
        <AlertDescription>
          {t("map.page.fallbackBoundaries", { count: fallbackCount })}
        </AlertDescription>
      )}
      {target ? (
        <>
          <AlertDescription
            className="line-clamp-3 break-words"
            title={target.name}
          >
            {t("map.page.boundaryReviewQuestion", {
              name: target.name,
              position,
              count,
            })}
          </AlertDescription>
          <AlertActions>
            <Button
              type="button"
              size="xs"
              onClick={() => onConfirm(target.id)}
            >
              <Check />
              {t("map.page.boundaryConfirm")}
              <kbd className="ml-0.5 rounded border border-current/30 px-1 font-mono text-xs leading-none opacity-70">
                ↵
              </kbd>
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => onCorrect(target)}
            >
              <Pencil />
              {t("map.page.boundaryCorrect")}
              <kbd className="ml-0.5 rounded border border-current/30 px-1 font-mono text-xs leading-none opacity-70">
                E
              </kbd>
            </Button>
            {count > 1 && (
              <Button type="button" size="xs" variant="ghost" onClick={onNext}>
                {t("map.page.boundaryNext")}
                <ArrowRight />
                <kbd className="ml-0.5 rounded border border-current/30 px-1 font-mono text-xs leading-none opacity-70">
                  N
                </kbd>
              </Button>
            )}
          </AlertActions>
        </>
      ) : (
        <>
          <AlertDescription>
            {t("map.page.boundaryWarningHint")}
          </AlertDescription>
          <AlertActions>
            <Button type="button" size="xs" onClick={onStartReview}>
              {t("review.startCount", { count: openCount })}
              <ArrowRight />
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={onNext}>
              {t("map.page.boundaryReviewOnMap")}
            </Button>
            {fallbackCount > 0 && !fallbackFilterActive && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={onShowFallback}
              >
                <Filter />
                {t("map.page.showFallbackBoundaries")}
              </Button>
            )}
          </AlertActions>
        </>
      )}
    </Alert>
  );
}

/** Vehicle counts that are only estimated because no model is installed. */
export function DetectionModelHint({
  count,
  total,
  modelAvailable,
  onReanalyze,
  onDismiss,
}: Readonly<{
  count: number;
  total: number;
  /** The model is installed by now: offer the re-analysis, not the setup. */
  modelAvailable: boolean;
  onReanalyze: () => void;
  onDismiss: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Alert
      floating
      variant="warning"
      className={MAP_NOTICE}
      aside={
        <DismissButton label={t("map.page.dismissHint")} onClick={onDismiss} />
      }
    >
      <AlertTitle>
        {t("map.page.detectionWarning", { count, total })}
      </AlertTitle>
      <AlertDescription>
        {t(
          modelAvailable
            ? "map.page.detectionWarningReady"
            : "map.page.detectionWarningHint",
        )}
      </AlertDescription>
      {modelAvailable ? (
        <Button type="button" size="xs" onClick={onReanalyze}>
          <RefreshCw />
          {t("map.page.reanalyzeEstimated", { count })}
        </Button>
      ) : (
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => navigate("/settings?section=data")}
        >
          <ScanEye />
          {t("map.page.setupDetection")}
        </Button>
      )}
    </Alert>
  );
}

/** The cluster layer is on but empty: say why, so it is not read as a bug. */
export function NoClustersHint({
  radiusKm,
  outOfView = 0,
  onDismiss,
}: Readonly<{
  radiusKm: number;
  /** Clusters there are, none of them in view (0: there are none). */
  outOfView?: number;
  onDismiss: () => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <Alert
      floating
      variant="neutral"
      className={MAP_NOTICE}
      aside={
        <DismissButton label={t("map.page.dismissHint")} onClick={onDismiss} />
      }
    >
      <AlertDescription>
        {outOfView > 0
          ? t("map.page.noClustersInView", { count: outOfView })
          : t("map.page.noClustersInfo", { radius: radiusKm })}
      </AlertDescription>
    </Alert>
  );
}
