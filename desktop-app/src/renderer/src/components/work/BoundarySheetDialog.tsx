import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronLeft, ChevronRight, Eye, Loader2 } from "lucide-react";
import { BOUNDARY_REASONS } from "@shared/readiness";
import { isReviewCurrent, reviewReasons } from "@shared/review-queue";
import { boundaryAgreement } from "@shared/boundary-agreement";
import type { AnalyzedDealership, BoundaryCandidate } from "@shared/types";
import { Disclosure } from "@renderer/components/common/Disclosure";
import { EmptyState } from "@renderer/components/common/EmptyState";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import {
  adoptedBoundary,
  boundaryAlternatives,
} from "@renderer/components/dashboard/detail/boundaryChoice";
import { BoundaryPreview } from "@renderer/components/dashboard/detail/BoundaryPreview";
import { candidateLabel } from "@renderer/components/dashboard/detail/boundaryText";
import { reviewReasonTitle } from "@renderer/components/dashboard/reviewQueue";
import { num } from "@renderer/lib/format";
import { notify } from "@renderer/lib/notify";
import { notifyReviewed } from "@renderer/lib/reviewUndo";
import { limitTo } from "@shared/goal-work";
import { usePortfolioWork } from "@renderer/lib/usePortfolioWork";
import { useAppStore } from "@renderer/store/appStore";

/** Aerial images at once: each tile loads its own map. */
const PAGE = 6;
const ALTERNATIVES_MAX = 3;

/**
 * "Check boundaries": the open outlines side by side on their aerial image.
 * Each tile is decided on its own and nothing is preselected; the app does
 * not say which outline is right.
 */
export function BoundarySheetDialog({
  onClose,
  onOpenSite,
  only,
}: Readonly<{
  onClose: () => void;
  onOpenSite: (id: string) => void;
  /** Only these locations (a goal); all of them without it. */
  only?: readonly string[];
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "work.boundaries";
  const work = usePortfolioWork();
  const dealerships = useAppStore((s) => s.dealerships);
  // The list as it was when the dialog opened: a decided tile stays where
  // it is instead of moving the next one under the pointer.
  const [ids, setIds] = useState<string[] | null>(null);
  if (ids == null && work) setIds(limitTo(work.open.boundaries, only));
  const [page, setPage] = useState(0);
  const byId = useMemo(
    () => new Map(dealerships.map((d) => [d.id, d])),
    [dealerships],
  );
  const listed = (ids ?? []).filter((id) => byId.has(id));
  const pages = Math.max(1, Math.ceil(listed.length / PAGE));
  const shown = listed.slice(page * PAGE, (page + 1) * PAGE);
  const open = new Set(work?.open.boundaries);
  const agreement = useMemo(
    () => boundaryAgreement(dealerships),
    [dealerships],
  );

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{t(`${k}.title`)}</DialogTitle>
          <DialogDescription>{t(`${k}.description`)}</DialogDescription>
        </DialogHeader>
        {listed.length === 0 ? (
          <EmptyState compact icon={Check} title={t(`${k}.none`)} />
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {shown.map((id) => (
                <BoundaryTile
                  key={id}
                  d={byId.get(id)!}
                  decided={work != null && !open.has(id)}
                  onOpenSite={onOpenSite}
                />
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground" role="status">
                {work &&
                  t(`${k}.left`, {
                    count: listed.filter((id) => open.has(id)).length,
                    total: listed.length,
                  })}
              </span>
              {pages > 1 && (
                <span className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page === 0}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft />
                    {t(`${k}.previous`)}
                  </Button>
                  {t(`${k}.page`, { page: page + 1, pages })}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page + 1 >= pages}
                    onClick={() => setPage(page + 1)}
                  >
                    {t(`${k}.next`)}
                    <ChevronRight />
                  </Button>
                </span>
              )}
            </div>
          </>
        )}
        {agreement.compared > 0 && (
          <Disclosure
            title={t(`${k}.agreement`)}
            summary={t(`${k}.agreementValue`, {
              agreed: agreement.agreed,
              total: agreement.compared,
            })}
          >
            <p className="text-sm text-muted-foreground">
              {t(`${k}.agreementHint`, {
                missed: agreement.missed,
                falseAlarm: agreement.falseAlarm,
              })}
            </p>
          </Disclosure>
        )}
      </DialogContent>
    </Dialog>
  );
}

function BoundaryTile({
  d,
  decided,
  onOpenSite,
}: Readonly<{
  d: AnalyzedDealership;
  decided: boolean;
  onOpenSite: (id: string) => void;
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "work.boundaries";
  const dealerships = useAppStore((s) => s.dealerships);
  const parameters = useAppStore((s) => s.parameters);
  const confirmBoundary = useAppStore((s) => s.confirmBoundary);
  const markReviewed = useAppStore((s) => s.markReviewed);
  const updateBoundary = useAppStore((s) => s.updateBoundaryAndRescore);
  const saveBoundaryEdit = useAppStore((s) => s.saveBoundaryEdit);
  const [shown, setShown] = useState<BoundaryCandidate | null>(null);
  const [busy, setBusy] = useState(false);
  const boundary = d.boundary;
  const others = useMemo(
    () =>
      boundary ? boundaryAlternatives(boundary).slice(0, ALTERNATIVES_MAX) : [],
    [boundary],
  );
  const frame = useMemo(() => others.map((c) => c.polygon), [others]);
  const reasons = isReviewCurrent(d)
    ? []
    : reviewReasons(d, dealerships, parameters);

  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      notify.failed(error, t("common.saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  const confirm = (): Promise<void> =>
    run(async () => {
      // The other points of the location are not on this image: only when
      // there are none is the location reviewed with it.
      const all = reasons.every((r) => BOUNDARY_REASONS.has(r));
      await confirmBoundary(d.id);
      if (all) await markReviewed(d.id);
      notifyReviewed(t, t("map.page.boundaryConfirmed", { name: d.name }), d);
    });

  const adopt = (candidate: BoundaryCandidate): Promise<void> =>
    run(async () => {
      if (!boundary) return;
      await updateBoundary(d.id, adoptedBoundary(boundary, candidate));
      await saveBoundaryEdit(d.id);
      setShown(null);
      notify.success(
        t("dashboard.detailDialog.boundaryAdopted", {
          label: candidateLabel(t, candidate),
        }),
      );
    });

  return (
    <section
      aria-label={d.name}
      className="flex flex-col gap-2 rounded-md border p-3 text-sm"
    >
      <div>
        <p className="truncate font-medium">{d.name}</p>
        <p className="text-xs text-muted-foreground">
          {decided
            ? t(`${k}.decided`)
            : reasons.map((r) => reviewReasonTitle(t, r, d)).join(" · ")}
        </p>
      </div>
      <BoundaryPreview
        d={d}
        compare={shown?.polygon ?? null}
        frame={frame}
        compact
      />
      {boundary && (
        <p className="text-xs text-muted-foreground">
          {candidateLabel(t, boundary)} · {num(boundary.areaSqm)} m²
        </p>
      )}
      {!decided && others.length > 0 && (
        <div>
          <p className="text-xs font-medium">{t(`${k}.alternatives`)}</p>
          <ul className="space-y-1">
            {others.map((candidate, index) => (
              <li key={`${candidate.provider ?? candidate.source}-${index}`}>
                <Button
                  size="xs"
                  variant={shown === candidate ? "secondary" : "ghost"}
                  aria-pressed={shown === candidate}
                  className="w-full justify-between"
                  onClick={() =>
                    setShown(shown === candidate ? null : candidate)
                  }
                >
                  <span className="truncate">
                    {candidateLabel(t, candidate)}
                  </span>
                  <span className="tabular-nums">
                    {num(candidate.areaSqm)} m²
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-auto flex flex-wrap gap-1.5">
        {!decided && shown ? (
          <Button
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => void adopt(shown)}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Check />}
            {t(`${k}.adopt`)}
          </Button>
        ) : (
          !decided &&
          boundary && (
            <Button
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Check />}
              {t(`${k}.fits`)}
            </Button>
          )
        )}
        <Button size="xs" variant="ghost" onClick={() => onOpenSite(d.id)}>
          <Eye />
          {t(`${k}.openSite`)}
        </Button>
      </div>
    </section>
  );
}
