import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, MapPin, Search } from "lucide-react";
import { pausedRun } from "@shared/agent-runs";
import type { DealershipInput } from "@shared/types";
import { Button } from "@renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@renderer/components/ui/dialog";
import { Progress } from "@renderer/components/ui/progress";
import { RelocateDialog } from "@renderer/components/dashboard/detail/RelocateDialog";
import { AiRepairButton } from "@renderer/components/upload/RowRepairParts";
import type { RowRepair } from "@renderer/components/upload/rowRepair";
import {
  addressProposal,
  startLocateRun,
  stopLocateRun,
  useLocateRunStore,
  type PlaceHit,
} from "@renderer/lib/locateRun";
import { notify } from "@renderer/lib/notify";
import { useUnlocatedRows } from "@renderer/lib/useUnlocatedRows";
import { useAppStore } from "@renderer/store/appStore";
import { ProposalList } from "./ProposalList";

/**
 * "Clear addresses": the rows of an import that are not on the map. The app
 * searches with fixed rules, the AI only for what is left and only when
 * asked; the user accepts places and sets the rest by hand.
 */
export function AddressDialog({
  onClose,
  only,
}: Readonly<{
  onClose: () => void;
  /** Only these rows (a goal); all of them without it. */
  only?: readonly string[];
}>): React.JSX.Element {
  const { t } = useTranslation();
  const k = "work.addresses";
  const run = useLocateRunStore();
  const { all } = useUnlocatedRows();
  const proposals = useAppStore((s) => s.proposals);
  const runs = useAppStore((s) => s.runs);
  const addProposals = useAppStore((s) => s.addProposals);
  const [byHand, setByHand] = useState<DealershipInput | null>(null);
  /** Places of the addresses the AI suggested, by the text searched. */
  const hits = useRef(new Map<string, PlaceHit>());

  const addresses = useMemo(
    () =>
      proposals.filter(
        (p) =>
          p.change.kind === "address" && (!only || only.includes(p.siteId)),
      ),
    [proposals, only],
  );
  const proposed = new Set(
    addresses.filter((p) => p.status === "open").map((p) => p.siteId),
  );
  const left = all.flatMap(({ input, reason }) =>
    reason === "notFound" &&
    !proposed.has(input.id) &&
    (!only || only.includes(input.id))
      ? [input]
      : [],
  );
  const paused = pausedRun(runs, "locate");
  const searched = runs.some((r) => r.kind === "locate");

  async function search(): Promise<void> {
    try {
      const found = await startLocateRun(paused ?? undefined, undefined, only);
      if (found > 0) notify.success(t(`${k}.found`, { count: found }));
      else notify.info(t(`${k}.nothingFound`));
    } catch (error) {
      notify.failed(error);
    }
  }

  async function takeAiRepairs(
    repairs: Record<string, RowRepair>,
  ): Promise<void> {
    const rows = new Map(left.map((row) => [row.id, row]));
    await addProposals(
      Object.entries(repairs).flatMap(([id, repair]) => {
        const row = rows.get(id);
        const hit = hits.current.get(repair.to);
        if (!row || !hit) return [];
        return [
          addressProposal(row, {
            how: "ai",
            change: {
              kind: "address",
              address: repair.to.slice(0, 300),
              lat: hit.lat,
              lon: hit.lon,
              exact: false,
            },
          }),
        ];
      }),
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t(`${k}.title`)}</DialogTitle>
          <DialogDescription>{t(`${k}.description`)}</DialogDescription>
        </DialogHeader>
        {run.running && (
          <div className="space-y-2 text-sm" role="status">
            <p className="flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {t(`${k}.searching`, { done: run.done, total: run.total })}
            </p>
            <Progress value={(run.done / Math.max(1, run.total)) * 100} />
          </div>
        )}
        <ProposalList
          proposals={addresses}
          empty={left.length === 0 ? t(`${k}.allDone`) : undefined}
        />
        {left.length > 0 && (
          <div className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {t(`${k}.left`, { count: left.length })}
              </p>
              {/* Only after the fixed rules had their turn. */}
              {searched && !run.running && (
                <AiRepairButton
                  rows={left.flatMap((row) =>
                    row.address ? [{ id: row.id, address: row.address }] : [],
                  )}
                  geocode={async (query) => {
                    const [hit] = await window.api.geocode(query);
                    if (hit) hits.current.set(query, hit);
                    return hit?.label ?? null;
                  }}
                  onRepairs={(repairs) =>
                    void takeAiRepairs(repairs).catch((error: unknown) =>
                      notify.failed(error, t("common.saveFailed")),
                    )
                  }
                />
              )}
            </div>
            <ul className="divide-y rounded-md border">
              {left.map((row) => (
                <li
                  key={row.id}
                  className="flex items-center justify-between gap-3 px-3 py-1.5"
                >
                  <span className="min-w-0">
                    <span className="block truncate">{row.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {row.address || t(`${k}.noAddress`)}
                    </span>
                  </span>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => setByHand(row)}
                  >
                    <MapPin />
                    {t(`${k}.byHand`)}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <DialogFooter>
          {run.running ? (
            <Button
              variant="outline"
              disabled={run.stopRequested}
              onClick={stopLocateRun}
            >
              {t("screeningRun.stop")}
            </Button>
          ) : (
            left.length > 0 && (
              <Button onClick={() => void search()}>
                <Search />
                {t(
                  paused
                    ? `${k}.resume`
                    : searched
                      ? `${k}.searchAgain`
                      : `${k}.search`,
                  { count: left.length },
                )}
              </Button>
            )
          )}
        </DialogFooter>
        {byHand && (
          <RelocateDialog
            d={byHand}
            open
            onOpenChange={(open) => !open && setByHand(null)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
