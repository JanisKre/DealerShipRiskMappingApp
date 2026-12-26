import { withRun } from "@shared/agent-runs";
import {
  canUndo,
  isStale,
  withProposals,
  type Proposal,
} from "@shared/proposals";
import { analysisInputOf } from "@shared/reanalysis";
import type {
  AnalyzedDealership,
  ChangeOrigin,
  DealershipChange,
  DealershipInput,
} from "@shared/types";
import { currentEditor } from "@renderer/lib/editorShortName";
import type { AppState, StoreSet } from "./types";
import { errorMessage, withoutKey } from "./helpers";

type Stamp = Pick<DealershipChange, "origin" | "runId" | "proposalId">;

/** What an accepted proposal writes next to its history entries. */
function stampOf(p: Proposal): Stamp {
  return {
    origin: p.source satisfies ChangeOrigin,
    proposalId: p.id,
    ...(p.runId ? { runId: p.runId } : {}),
  };
}

/**
 * Marks the history entries the location got since `before`. The actions a
 * proposal is carried out with are the ones the buttons use and know nothing
 * about it.
 */
export function stampNewEntries(
  before: AnalyzedDealership | undefined,
  now: AnalyzedDealership,
  stamp: Stamp,
): AnalyzedDealership {
  const known = new Set(before?.history ?? []);
  const history = now.history?.map((entry) =>
    known.has(entry) || entry.origin ? entry : { ...entry, ...stamp },
  );
  return history ? { ...now, history } : now;
}

/** Row of an import that is not on the map, or a stored location. */
export function proposalTarget(
  s: Pick<AppState, "dealerships" | "pendingAnalysis" | "failedInputs">,
  siteId: string,
): AnalyzedDealership | DealershipInput | undefined {
  return (
    s.dealerships.find((d) => d.id === siteId) ??
    s.pendingAnalysis.find((p) => p.id === siteId) ??
    s.failedInputs[siteId]
  );
}

/** The value to put back when the proposal is undone. */
function beforeOf(
  p: Proposal,
  target: AnalyzedDealership | DealershipInput,
): Proposal["before"] {
  switch (p.change.kind) {
    case "address":
      return {
        value: target.address?.slice(0, 300) ?? null,
        ...(target.lat != null && target.lon != null
          ? { lat: target.lat, lon: target.lon }
          : {}),
      };
    case "contract":
      return { value: target[p.change.field] ?? null };
    case "dealerAnswer": {
      const { question } = p.change;
      return {
        value:
          target.siteAnswers?.find(
            (a) => a.question === question && a.source === "dealer",
          )?.value ?? null,
      };
    }
    case "reanalyse":
      return undefined;
  }
}

async function writeContract(
  get: () => AppState,
  id: string,
  field: Extract<Proposal["change"], { kind: "contract" }>["field"],
  value: string | number | boolean | undefined,
): Promise<void> {
  if (field === "assetValue" || field === "vehicleValueEur") {
    await get().updateDealershipValues(id, {
      [field]: value as number | undefined,
    });
    return;
  }
  get().updateDealershipMeta(id, { [field]: value });
  await get().saveSession();
}

/** Runs and proposed changes of the open portfolio (docs/agentic-workflows.md). */
export function workActions(
  set: StoreSet,
  get: () => AppState,
): Pick<
  AppState,
  | "recordRun"
  | "dismissRun"
  | "addProposals"
  | "acceptProposals"
  | "rejectProposals"
  | "undoProposals"
> {
  const decide = (
    ids: ReadonlySet<string>,
    patch: (p: Proposal) => Partial<Proposal>,
  ): void =>
    set((s) => ({
      proposals: s.proposals.map((p) =>
        ids.has(p.id) ? { ...p, ...patch(p) } : p,
      ),
    }));
  const decision = (): Pick<Proposal, "decidedAt" | "editor"> => {
    const editor = currentEditor();
    return {
      decidedAt: new Date().toISOString(),
      ...(editor ? { editor } : {}),
    };
  };
  const stamp = (
    id: string,
    before: AnalyzedDealership | undefined,
    mark: Stamp,
  ): void => {
    const now = get().dealerships.find((d) => d.id === id);
    if (now) get().upsertDealership(stampNewEntries(before, now, mark));
  };

  return {
    recordRun: (run) => set((s) => ({ runs: withRun(s.runs, run) })),

    dismissRun: async (id) => {
      set((s) => ({
        runs: s.runs.map((r) =>
          r.id === id && r.status === "paused"
            ? {
                ...r,
                status: "finished",
                finishedAt: new Date().toISOString(),
              }
            : r,
        ),
      }));
      await get().saveSession();
    },

    addProposals: async (incoming) => {
      const before = get().proposals;
      const next = withProposals(before, incoming);
      const known = new Set(before.map((p) => p.id));
      const added = next.filter((p) => !known.has(p.id)).length;
      if (added === 0) return 0;
      set({ proposals: next });
      await get().saveSession();
      return added;
    },

    acceptProposals: async (ids) => {
      const wanted = new Set(ids);
      const failed: Record<string, string> = {};
      let accepted = 0;
      const usable = get().proposals.filter((p) => {
        if (!wanted.has(p.id) || p.status !== "open") return false;
        const stale = isStale(p, proposalTarget(get(), p.siteId));
        if (stale) failed[p.id] = "stale";
        return !stale;
      });
      const accept = (p: Proposal, before: Proposal["before"]): void => {
        accepted++;
        decide(new Set([p.id]), () => ({
          ...decision(),
          status: "accepted",
          ...(before ? { before } : {}),
        }));
      };

      // Rows without a place are analysed together, as one run.
      const rows = usable.flatMap((p) => {
        if (
          p.change.kind !== "address" ||
          get().dealerships.some((d) => d.id === p.siteId)
        )
          return [];
        return [{ p, change: p.change }];
      });
      if (rows.length > 0) {
        for (const { p } of rows)
          accept(p, beforeOf(p, proposalTarget(get(), p.siteId)!));
        // Not awaited: the analysis takes minutes, the decision is made.
        void get()
          .locateInputs(
            rows.map(({ p, change }) => ({
              id: p.siteId,
              place: {
                address: change.address,
                lat: change.lat,
                lon: change.lon,
              },
              stamp: stampOf(p),
            })),
          )
          .catch((err: unknown) => {
            console.error("Analysing the accepted addresses failed:", err);
          });
      }

      const again = usable.filter((p) => p.change.kind === "reanalyse");
      if (again.length > 0) {
        if (get().analyzing) {
          for (const p of again) failed[p.id] = "busy";
        } else {
          for (const p of again) accept(p, undefined);
          void get()
            .reanalyzeDealerships(again.map((p) => p.siteId))
            .catch((err: unknown) => {
              console.error("Starting the accepted analyses failed:", err);
            });
        }
      }

      for (const p of usable) {
        const site = get().dealerships.find((d) => d.id === p.siteId);
        if (!site || p.change.kind === "reanalyse") continue;
        if (rows.some((r) => r.p === p)) continue;
        // The value may have changed while an earlier one was carried out.
        if (isStale(p, site)) {
          failed[p.id] = "stale";
          continue;
        }
        const before = beforeOf(p, site);
        try {
          switch (p.change.kind) {
            case "address":
              if (
                !(await get().relocateDealership(p.siteId, {
                  address: p.change.address,
                  lat: p.change.lat,
                  lon: p.change.lon,
                }))
              )
                throw new Error("The location is gone.");
              break;
            case "contract":
              await writeContract(
                get,
                p.siteId,
                p.change.field,
                p.change.value,
              );
              break;
            case "dealerAnswer":
              await get().setSiteAnswer(
                p.siteId,
                p.change.question,
                p.change.value,
                "dealer",
              );
              break;
          }
          stamp(p.siteId, site, stampOf(p));
          accept(p, before);
        } catch (err) {
          failed[p.id] = errorMessage(err);
        }
      }
      await get().saveSession();
      return { accepted, failed };
    },

    rejectProposals: async (ids) => {
      const open = new Set(
        get()
          .proposals.filter((p) => ids.includes(p.id) && p.status === "open")
          .map((p) => p.id),
      );
      if (open.size === 0) return;
      decide(open, () => ({ ...decision(), status: "rejected" }));
      await get().saveSession();
    },

    undoProposals: async (ids) => {
      const failed: Record<string, string> = {};
      let undone = 0;
      const wanted = get().proposals.filter(
        (p) => ids.includes(p.id) && canUndo(p),
      );
      // Newest first, so two changes to one value end at the oldest one.
      for (const p of wanted.reverse()) {
        const site = get().dealerships.find((d) => d.id === p.siteId);
        const before = p.before!;
        // Changed again since: the newer value is somebody's own.
        if (!site || !holdsAccepted(p, site)) {
          failed[p.id] = "stale";
          continue;
        }
        const mark: Stamp = { proposalId: p.id };
        try {
          const { change } = p;
          if (change.kind === "contract")
            await writeContract(
              get,
              p.siteId,
              change.field,
              before.value ?? undefined,
            );
          else if (change.kind === "dealerAnswer")
            await get().setSiteAnswer(
              p.siteId,
              change.question,
              before.value == null ? null : String(before.value),
              "dealer",
            );
          else if (before.lat != null && before.lon != null)
            await get().relocateDealership(p.siteId, {
              ...(before.value != null
                ? { address: String(before.value) }
                : {}),
              lat: before.lat,
              lon: before.lon,
            });
          else unlocate(set, get, site, before.value);
          stamp(p.siteId, site, mark);
          decide(new Set([p.id]), () => ({ status: "undone" }));
          undone++;
        } catch (err) {
          failed[p.id] = errorMessage(err);
        }
      }
      await get().saveSession();
      return { undone, failed };
    },
  };
}

/** Whether the location still has the value the proposal gave it. */
function holdsAccepted(p: Proposal, site: AnalyzedDealership): boolean {
  const { change } = p;
  switch (change.kind) {
    case "address":
      return site.lat === change.lat && site.lon === change.lon;
    case "contract":
      return site[change.field] === change.value;
    case "dealerAnswer":
      return (
        site.siteAnswers?.find(
          (a) => a.question === change.question && a.source === "dealer",
        )?.value === change.value
      );
    case "reanalyse":
      return false;
  }
}

/** Puts a row back among those without a place, as the file had it. */
function unlocate(
  set: StoreSet,
  get: () => AppState,
  site: AnalyzedDealership,
  address: string | number | boolean | null,
): void {
  const { lat: _lat, lon: _lon, ...rest } = analysisInputOf(site);
  const row: DealershipInput = {
    ...rest,
    ...(address != null ? { address: String(address) } : {}),
  };
  if (address == null) delete row.address;
  get().removeDealership(site.id);
  set((s) => ({
    pendingAnalysis: [
      ...s.pendingAnalysis.filter((p) => p.id !== site.id),
      row,
    ],
    analysisErrors: withoutKey(s.analysisErrors, site.id),
  }));
}
