import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { notify } from "@renderer/lib/notify";
import {
  Check,
  Pencil,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import area from "@turf/area";
import type {
  AnalyzedDealership,
  BoundaryCandidate,
  BoundaryResult,
} from "@shared/types";
import { asPolygon, outerRings } from "@shared/boundary-geometry-utils";
import { boundaryOutdated, CASCADE_VERSION } from "@shared/boundary-version";
import {
  comparableCount,
  moreVehiclesNearby,
} from "@shared/boundary-suggestions";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { useAppStore } from "@renderer/store/appStore";
import { num, pct } from "@renderer/lib/format";
import { Disclosure, Metric } from "./shared";
import { candidateLabel, boundaryReviewText } from "./boundaryText";
import { TileInfo } from "../TileInfo";
import { BoundaryPreview } from "./BoundaryPreview";

/**
 * Drops every extra `MultiPolygon` part except the largest, producing a
 * plain `Polygon` (docs/boundary-improvement-plan.md P6 — a reviewer
 * rejecting a separately-confirmed component, P3, should not have to
 * redraw the whole site by hand).
 */
function withoutExtraComponents(boundary: BoundaryResult): BoundaryResult {
  if (boundary.polygon.type !== "MultiPolygon") return boundary;
  const rings = outerRings(boundary.polygon);
  const largest = rings.reduce((best, ring) =>
    Math.abs(area(asPolygon(ring) as never)) >
    Math.abs(area(asPolygon(best) as never))
      ? ring
      : best,
  );
  const polygon = asPolygon(largest);
  let areaSqm = boundary.areaSqm;
  try {
    areaSqm = area(polygon as never);
  } catch {
    // Area stays unchanged on error.
  }
  return { ...boundary, source: "manual", polygon, areaSqm };
}

/**
 * The vehicle outline is only a fallback for sites without a usable cadastre.
 * Next to parcels that already hold most of the vehicles (full stage-1
 * confidence) it is always the worse choice — it follows parked cars into the
 * street — so it is not offered there.
 */
function weakerVehicleOutline(
  candidate: BoundaryCandidate,
  current: BoundaryResult,
): boolean {
  return (
    candidate.provider === "vehicle-hull" &&
    current.provider === "alkis-vehicle-parcels" &&
    current.confidence >= 0.75
  );
}

function sameGeometry(a: BoundaryCandidate, b: BoundaryResult): boolean {
  return (
    a.provider === b.provider &&
    Math.abs(a.areaSqm - b.areaSqm) < 1 &&
    a.source === b.source
  );
}

export function BoundaryPanel({
  d,
  onEditOnMap,
  inReview = false,
}: {
  d: AnalyzedDealership;
  /** Absent where there is no map to edit on: the button is then left out. */
  onEditOnMap?: () => void;
  /**
   * The review strip above already says why the boundary is open and
   * confirms it; the panel then leaves both out instead of repeating them.
   */
  inReview?: boolean;
}): React.JSX.Element {
  const { t } = useTranslation();
  const parameters = useAppStore((s) => s.parameters);
  const updateBoundary = useAppStore((s) => s.updateBoundaryAndRescore);
  const saveBoundaryEdit = useAppStore((s) => s.saveBoundaryEdit);
  const undoBoundaryEdit = useAppStore((s) => s.undoBoundaryEdit);
  const revertBoundaryToDefault = useAppStore((s) => s.revertBoundaryToDefault);
  const reanalyze = useAppStore((s) => s.reanalyzeDealership);
  const analyzing = useAppStore((s) => s.analyzingIds.includes(d.id));
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<BoundaryCandidate | null>(null);
  // Suggestion under the pointer: drawn dashed on the preview image.
  const [hovered, setHovered] = useState<BoundaryCandidate | null>(null);
  const boundary = d.boundary;
  const others = useMemo(
    () =>
      (boundary?.candidates ?? []).filter(
        (candidate) =>
          boundary != null &&
          !sameGeometry(candidate, boundary) &&
          !weakerVehicleOutline(candidate, boundary),
      ),
    [boundary],
  );
  const frame = useMemo(
    () => others.slice(0, 4).map((candidate) => candidate.polygon),
    [others],
  );
  if (!boundary) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("dashboard.detailDialog.boundaryNone")}
      </p>
    );
  }
  const ownCount = comparableCount(d);
  const moreVehicles = moreVehiclesNearby(d);
  const confirmed =
    boundary.source === "manual" || boundary.confirmedAt != null;

  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      notify.failed(error);
    } finally {
      setBusy(false);
    }
  }

  function adopt(candidate: BoundaryCandidate): Promise<void> {
    // Choosing a computed candidate is a reviewer's decision: it counts as
    // confirmed, and the vehicles are recounted inside it.
    return run(async () => {
      await updateBoundary(d.id, {
        ...boundary!,
        source: candidate.source,
        role: candidate.role,
        provider: candidate.provider,
        polygon: candidate.polygon,
        areaSqm: candidate.areaSqm,
        confidence: candidate.confidence,
        label: candidate.label,
        evidence: candidate.evidence ?? boundary!.evidence,
        quality: {
          ...(candidate.quality ?? boundary!.quality ?? { reasons: [] }),
          reasons: [
            `chosen manually from the boundary suggestions (${candidate.provider ?? candidate.source})`,
          ],
        } as BoundaryResult["quality"],
        reviewRequired: false,
        confirmedAt: new Date().toISOString(),
      });
      await saveBoundaryEdit(d.id);
      notify.success(
        t("dashboard.detailDialog.boundaryAdopted", {
          label: candidateLabel(t, candidate),
        }),
        {
          action: {
            label: t("map.page.undoBoundaryEdit"),
            onClick: () =>
              void run(async () => {
                await undoBoundaryEdit(d.id);
                await saveBoundaryEdit(d.id);
              }),
          },
        },
      );
    });
  }

  function restoreOriginal(): Promise<void> {
    return run(async () => {
      await revertBoundaryToDefault(d.id);
      await saveBoundaryEdit(d.id);
    });
  }

  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">
          {t("dashboard.detailDialog.boundaryTitle")}
        </h4>
        {boundary.reviewRequired ? (
          <Badge variant="warning">
            {t("dashboard.detailDialog.boundaryReviewLabel")}
          </Badge>
        ) : confirmed ? (
          <Badge variant="outline" className="gap-1">
            <Check className="size-3" />
            {t("dashboard.detailDialog.boundaryStatusConfirmed")}
          </Badge>
        ) : null}
      </div>
      {boundary.reviewRequired && !inReview && (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <TriangleAlert
            aria-hidden
            className="mt-0.5 size-3.5 shrink-0 text-warning-foreground"
          />
          {boundaryReviewText(t, boundary, parameters)}
        </p>
      )}
      {boundary.source !== "manual" && (
        <p className="text-xs text-muted-foreground">
          {t("dashboard.detailDialog.boundaryEstimateNote")}
        </p>
      )}
      <BoundaryPreview
        d={d}
        compare={(pending ?? hovered)?.polygon ?? null}
        frame={frame}
      />
      <p className="text-muted-foreground">
        {candidateLabel(t, boundary)} · {num(boundary.areaSqm)} m² ·{" "}
        {t("dashboard.detailDialog.confidenceValue", {
          value: pct(boundary.confidence, 0),
        })}
        <span className="ml-1 inline-block align-middle">
          <TileInfo
            topic="boundaryConfidence"
            label={t("dashboard.detailDialog.boundaryConfidenceLabel")}
          />
        </span>
      </p>
      {moreVehicles != null && others.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("dashboard.detailDialog.boundaryMoreVehicles", {
            count: moreVehicles,
            formatted: num(moreVehicles),
          })}
        </p>
      )}
      {boundaryOutdated(boundary) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>
            {t("dashboard.detailDialog.boundaryOutdated", {
              version: boundary.quality?.resultVersion,
              current: CASCADE_VERSION,
            })}
          </span>
          <Button
            size="xs"
            variant="outline"
            disabled={busy || analyzing}
            onClick={() => void run(() => reanalyze(d.id))}
          >
            <RefreshCw className={analyzing ? "animate-spin" : undefined} />
            {t("dashboard.detailDialog.boundaryRecompute")}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {onEditOnMap && (
          <Button size="sm" variant="outline" onClick={onEditOnMap}>
            <Pencil className="size-3.5" />
            {t("dashboard.detailDialog.boundaryEditOnMap")}
          </Button>
        )}
        {d.boundaryBeforeManualEdit && (
          <Tooltip delayDuration={150}>
            <TooltipTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void restoreOriginal()}
              >
                <RotateCcw className="size-3.5" />
                {t("dashboard.detailDialog.boundaryRestore")}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {t("dashboard.detailDialog.boundaryRestoreHint", {
                label: candidateLabel(t, d.boundaryBeforeManualEdit),
                area: num(d.boundaryBeforeManualEdit.areaSqm),
              })}
            </TooltipContent>
          </Tooltip>
        )}
        {boundary.polygon.type === "MultiPolygon" && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              void run(() =>
                updateBoundary(d.id, withoutExtraComponents(boundary)),
              )
            }
          >
            {t("dashboard.detailDialog.boundaryExcludePartAction")}
          </Button>
        )}
      </div>

      {others.length > 0 && (
        // Open when the boundary still has to be checked: the other
        // proposals are then part of the decision.
        <Disclosure
          key={`${d.id}-${boundary.reviewRequired ? "review" : "ok"}`}
          defaultOpen={boundary.reviewRequired === true}
          title={t("dashboard.detailDialog.boundaryAlternativesCount", {
            count: Math.min(others.length, 4),
          })}
        >
          <div className="space-y-1">
            {others
              .slice(0, 4)
              .some((c) => c.confidence > boundary.confidence + 0.05) && (
              // A higher percentage next to the chosen one read as a wrong
              // pick: say what the percentage means and how the pick works.
              <p className="text-xs text-muted-foreground">
                {t("dashboard.detailDialog.boundaryHigherConfidenceNote")}
              </p>
            )}
            {others.slice(0, 4).map((candidate, index) => (
              <div
                key={`${candidate.provider ?? candidate.source}-${index}`}
                className="flex items-center justify-between gap-2 rounded-sm hover:bg-muted/50"
                onMouseEnter={() => setHovered(candidate)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(candidate)}
                onBlur={() => setHovered(null)}
              >
                <span className="min-w-0 flex-1 truncate">
                  {candidateLabel(t, candidate)}
                </span>
                {/* Fixed widths: every row is its own flex box, so the
                    figures line up as columns only this way. */}
                <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                  {num(candidate.areaSqm)} m²
                </span>
                {ownCount != null && candidate.vehicleCount != null && (
                  <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                    {t("dashboard.detailDialog.boundaryCandidateVehicles", {
                      count: candidate.vehicleCount,
                      formatted: num(candidate.vehicleCount),
                    })}
                  </span>
                )}
                <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                  {pct(candidate.confidence, 0)}
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  className="shrink-0"
                  disabled={busy}
                  onClick={() => setPending(candidate)}
                >
                  {t("dashboard.detailDialog.boundaryAdopt")}
                </Button>
              </div>
            ))}
          </div>
        </Disclosure>
      )}

      <Dialog
        open={pending != null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t("dashboard.detailDialog.boundaryAdoptTitle")}
            </DialogTitle>
            <DialogDescription>
              {t("dashboard.detailDialog.boundaryAdoptDescription")}
            </DialogDescription>
          </DialogHeader>
          {pending && (
            <div className="grid grid-cols-2 gap-2 text-sm">
              <Metric
                label={t("dashboard.detailDialog.boundaryCurrent")}
                value={`${num(boundary.areaSqm)} m² · ${pct(boundary.confidence, 0)}`}
              />
              <Metric
                label={candidateLabel(t, pending)}
                value={`${num(pending.areaSqm)} m² · ${pct(pending.confidence, 0)}`}
              />
            </div>
          )}
          {pending && pending.confidence < boundary.confidence && (
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <TriangleAlert
                aria-hidden
                className="mt-0.5 size-3.5 shrink-0 text-warning-foreground"
              />
              {t("dashboard.detailDialog.boundaryAdoptWeaker")}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPending(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => {
                const candidate = pending;
                setPending(null);
                if (candidate) void adopt(candidate);
              }}
            >
              {t("dashboard.detailDialog.boundaryAdopt")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
