import type { AnalyzedDealership, DealershipInput } from "@shared/types";
import { dedupeDealerships } from "@shared/dedupe";
import {
  type AppState,
  type PortfolioImportOptions,
  type StoreSet,
} from "./types";
import {
  applyBusinessClassification,
  unanalyzedInputs,
  DEFAULT_PORTFOLIO_NAME,
  withoutKey,
  errorMessage,
  withChange,
  withChanges,
  analyzedChange,
} from "./helpers";
import {
  portfolioGeneration,
  rescoreSites,
  runAnalysisQueue,
  sameScoringInputs,
} from "./runtime";
import { attachAnalysisJob, cancelAnalysisJob } from "./analysisJob";
import { recomputeStoredSite, scoreStoredSite } from "./recompute";
import {
  applyContractChanges,
  changesExposure,
  planRenewal,
  renewalHistory,
} from "@shared/renewal";

/** Analysis runs: batches, re-analysis, resume, retry and import. */
export function analysisActions(
  set: StoreSet,
  get: () => AppState,
): Pick<
  AppState,
  | "reanalyzeDealership"
  | "reanalyzeDealerships"
  | "refreshNatCat"
  | "analyzeAll"
  | "cancelAnalysis"
  | "attachAnalysisJob"
  | "resumeAnalysis"
  | "discardUnlocatedInput"
  | "discardPendingAnalysis"
  | "retryFailedAnalyses"
  | "addAndAnalyze"
  | "importPortfolio"
> {
  return {
    reanalyzeDealership: async (id) => {
      const d = get().dealerships.find((x) => x.id === id);
      if (!d) return;
      const generation = portfolioGeneration();
      set((s) => ({
        analyzingIds: [...s.analyzingIds, id],
        analysisErrors: withoutKey(s.analysisErrors, id),
      }));
      try {
        const result = await window.api.analyzeDealership(d, get().parameters);
        if (d.detection && result.detection) {
          result.detection = {
            ...result.detection,
            manualVehicleCount: d.detection.manualVehicleCount,
            manualVehiclePoints: d.detection.manualVehiclePoints,
            manualVehicleRemovedPoints: d.detection.manualVehicleRemovedPoints,
          };
        }
        // A manually-confirmed boundary must survive re-analysis
        // (docs/boundary-improvement-plan.md P7): re-running detection is
        // useful, but it must never silently discard a human's correction —
        // neither an edited outline nor a suggestion the reviewer confirmed.
        // Vehicles and risk are recomputed against the *preserved* boundary
        // rather than the freshly (re-)detected one that `result` carries.
        if (
          d.boundary?.source === "manual" ||
          d.boundary?.confirmedAt != null
        ) {
          result.boundary = d.boundary;
          result.boundaryBeforeManualEdit = d.boundaryBeforeManualEdit;
          try {
            // Boundary → count → risk on the preserved outline, with the
            // hazard inputs this run resolved.
            const recomputed = await recomputeStoredSite(
              d,
              {
                boundary: d.boundary,
                natCat: result.natCat,
                hailZone: result.hailZone ?? d.hailZone,
              },
              get().parameters,
            );
            result.detection = recomputed.detection;
            result.risk = recomputed.risk;
          } catch (err) {
            // Never store vehicles and risk of the freshly detected boundary
            // next to the preserved one: keep the previous, consistent pair.
            console.error(
              `Re-detecting vehicles for the preserved manual boundary failed (${id}):`,
              err,
            );
            result.detection = d.detection;
            result.risk = d.risk;
            set((s) => ({
              analysisErrors: {
                ...s.analysisErrors,
                [id]: errorMessage(err),
              },
            }));
          }
        }
        // Notes and website edited while the re-analysis ran must not be
        // overwritten by the snapshot `result` was built from. A location
        // deleted meanwhile (or another portfolio opened) stays gone.
        const latest = get().dealerships.find((x) => x.id === id);
        if (!latest || generation !== portfolioGeneration()) return;
        get().upsertDealership({
          ...withChange(
            { ...result, history: latest.history },
            analyzedChange(result),
          ),
          notes: latest.notes,
          notesUpdatedAt: latest.notesUpdatedAt,
          // The underwriter's review decision is theirs, like the notes.
          review: latest.review,
          // Site answers are the underwriter's and the dealer's: a new run
          // keeps them (the IPC input does not carry them).
          siteAnswers: latest.siteAnswers,
          // A link found by this run fills an empty slot only.
          website: latest.website ?? result.website,
          websiteSource: latest.website
            ? latest.websiteSource
            : result.websiteSource,
        });
      } catch (err) {
        console.error(`Re-analysis failed for ${d.name}:`, err);
        if (generation === portfolioGeneration()) {
          set((s) => ({
            analysisErrors: { ...s.analysisErrors, [id]: errorMessage(err) },
          }));
        }
      } finally {
        set((s) => ({ analyzingIds: s.analyzingIds.filter((x) => x !== id) }));
      }
    },

    reanalyzeDealerships: async (ids) => {
      const known = ids.filter((id) =>
        get().dealerships.some((d) => d.id === id),
      );
      if (known.length === 0 || get().analyzing) return;
      const generation = portfolioGeneration();
      let next = 0;
      let done = 0;
      set({
        analyzing: true,
        progress: { done: 0, total: known.length, startedAt: Date.now() },
        analysisCancelRequested: false,
      });
      async function worker(): Promise<void> {
        while (
          next < known.length &&
          !get().analysisCancelRequested &&
          generation === portfolioGeneration()
        ) {
          await get().reanalyzeDealership(known[next++]);
          done++;
          set((s) => ({
            progress: s.progress ? { ...s.progress, done } : s.progress,
          }));
        }
      }
      // Same parallelism as a batch import (see runAnalysisQueue).
      await Promise.all(
        Array.from({ length: Math.min(3, known.length) }, () => worker()),
      );
      if (generation !== portfolioGeneration()) return;
      set({ analyzing: false, analysisCancelRequested: false });
      await get()
        .saveSession()
        .catch((err: unknown) => {
          console.error("Saving after the re-analysis failed:", err);
        });
    },

    refreshNatCat: async (id) => {
      const d = get().dealerships.find((x) => x.id === id);
      if (!d) return;
      try {
        const natCat =
          (await window.api.resolveNatCat(d.lat, d.lon)) ?? undefined;
        const risk = await scoreStoredSite(d, get().parameters, { natCat });
        const latest = get().dealerships.find((x) => x.id === id);
        if (latest) {
          get().upsertDealership({ ...latest, natCat, risk });
          await get().saveSession();
        }
      } catch (err) {
        console.error(`NatCat refresh failed for ${d.name}:`, err);
        throw err;
      }
    },

    analyzeAll: async (inputs) => {
      set({
        analyzing: true,
        progress: { done: 0, total: inputs.length, startedAt: Date.now() },
        dealerships: [],
        analyzingIds: [],
        analysisErrors: {},
        failedInputs: {},
        analysisCancelRequested: false,
      });
      await runAnalysisQueue(inputs, set, get);
    },

    cancelAnalysis: () => {
      set({ analysisCancelRequested: true });
      // A batch in main aborts its sites in flight; a re-analysis run here
      // stops after the sites it is on (the flag above).
      cancelAnalysisJob();
    },

    attachAnalysisJob: () => attachAnalysisJob(set, get),

    resumeAnalysis: async () => {
      const inputs = unanalyzedInputs(get());
      if (inputs.length === 0 || get().analyzing) return;
      set({
        analyzing: true,
        progress: { done: 0, total: inputs.length, startedAt: Date.now() },
        analysisCancelRequested: false,
      });
      await runAnalysisQueue(inputs, set, get);
    },

    discardUnlocatedInput: (id) => {
      set((s) => ({
        pendingAnalysis: s.pendingAnalysis.filter((p) => p.id !== id),
        failedInputs: withoutKey(s.failedInputs, id),
        analysisErrors: withoutKey(s.analysisErrors, id),
      }));
      void get()
        .saveSession()
        .catch((err: unknown) => {
          console.error("Saving after discarding an import row failed:", err);
        });
    },

    discardPendingAnalysis: () => {
      // Only forgets the queue; imported locations are never deleted here.
      set({ pendingAnalysis: [] });
      void get()
        .saveSession()
        .catch((err: unknown) => {
          console.error(
            "Saving after discarding the pending analysis failed:",
            err,
          );
        });
    },

    retryFailedAnalyses: async () => {
      const { analysisErrors, failedInputs, dealerships } = get();
      const inputs = Object.keys(analysisErrors).flatMap((id) => {
        const input = failedInputs[id] ?? dealerships.find((d) => d.id === id);
        return input ? [input] : [];
      });
      if (inputs.length === 0 || get().analyzing) return;
      set({
        analyzing: true,
        progress: { done: 0, total: inputs.length, startedAt: Date.now() },
        analysisCancelRequested: false,
      });
      await runAnalysisQueue(inputs, set, get);
    },

    addAndAnalyze: async (inputs) => {
      // Deduplicate new locations against the existing set: existing entries
      // are already unique and come first, so the newly accepted ones are
      // exactly the tail of `unique` after the existing entries.
      const existing = get().dealerships;
      const { unique, duplicates } = dedupeDealerships([
        ...existing,
        ...inputs,
      ]);
      const fresh = unique.slice(existing.length);
      if (fresh.length === 0) return duplicates.length;

      // Make pending pins with coordinates visible immediately — in one update,
      // not one store write (and map rebuild) per imported row.
      const pendingPins = fresh.filter(
        (input) => input.lat != null && input.lon != null,
      ) as AnalyzedDealership[];
      if (pendingPins.length > 0) {
        set((s) => ({ dealerships: [...s.dealerships, ...pendingPins] }));
      }

      const freshIds = fresh.map((f) => f.id);
      set((s) => ({
        lastAddedIds: freshIds,
        // Single address → select directly so the map flies to it.
        selectedId: freshIds.length === 1 ? freshIds[0] : s.selectedId,
        analyzing: true,
        progress: { done: 0, total: fresh.length, startedAt: Date.now() },
        analysisCancelRequested: false,
        analysisErrors: fresh.reduce<Record<string, string>>(
          (errors, input) => {
            delete errors[input.id];
            return errors;
          },
          { ...get().analysisErrors },
        ),
      }));

      await runAnalysisQueue(fresh, set, get);
      return duplicates.length;
    },

    importPortfolio: async ({
      rows,
      target,
      renewMatches,
      name,
      business,
      report,
      parameters: assumptions,
    }) => {
      const classified = applyBusinessClassification(rows, business);
      if (target === "renew") {
        if (report) set({ lastImportReport: report });
        return renewPortfolio(classified, set, get, renewMatches);
      }
      if (target === "new") {
        // A new portfolio keeps the parameter set in use (e.g. calibrated
        // hail EAL values) instead of falling back to the defaults, unless
        // the dialog confirmed other assumptions.
        const parameters = assumptions ?? get().parameters;
        await get().newPortfolio();
        const trimmed = name.trim();
        set({ sessionName: trimmed || DEFAULT_PORTFOLIO_NAME });
        get().setParameters(parameters);
      } else if (get().dealerships.length === 0) {
        // The first import into the empty start portfolio names it, as the
        // dialog's name field promises; otherwise it stayed "New Portfolio".
        if (name.trim()) set({ sessionName: name.trim() });
        if (assumptions) get().setParameters(assumptions);
      }
      if (report) set({ lastImportReport: report });
      // addAndAnalyze adds the pins and the pending queue synchronously and
      // then analyses for a while; save right away so the rows are listed
      // (and survive closing the app) before the analysis finishes. On the
      // next start the "resume analysis" notice takes over.
      // The number of skipped duplicates is known now; the caller reports
      // it right after the import instead of when the analysis has ended
      // (minutes to hours later).
      const skipped = dedupeDealerships([...get().dealerships, ...classified])
        .duplicates.length;
      void get()
        .addAndAnalyze(classified)
        .catch((err: unknown) => {
          console.error("Analysing the imported portfolio failed:", err);
        });
      await get()
        .saveSession()
        .catch((err: unknown) => {
          console.error("Saving the imported portfolio failed:", err);
        });
      return skipped;
    },
  };
}

/**
 * Renewal import ("Bestand aktualisieren"): matched sites take the file's
 * contract data, keeping boundary, counts, manual corrections, notes and
 * review; each changed field goes into the history. Sites whose declared
 * value changed are rescored on their stored detection and boundary (the
 * exposure basis moved). Unmatched rows are added as new sites; rows that
 * match several sites are left out. Returns the skipped duplicates.
 */
async function renewPortfolio(
  rows: DealershipInput[],
  set: StoreSet,
  get: () => AppState,
  confirmed?: PortfolioImportOptions["renewMatches"],
): Promise<number> {
  const plan = planRenewal(rows, get().dealerships, confirmed);
  const updated = new Map<string, AnalyzedDealership>();
  const rescore: string[] = [];
  for (const update of plan.updates) {
    if (update.changes.length === 0) continue;
    updated.set(
      update.existing.id,
      withChanges(
        applyContractChanges(update.existing, update.changes),
        renewalHistory(update.changes),
      ),
    );
    if (changesExposure(update.changes) && update.existing.risk)
      rescore.push(update.existing.id);
  }
  if (updated.size > 0)
    set((s) => ({
      dealerships: s.dealerships.map((d) => updated.get(d.id) ?? d),
    }));
  const skipped = dedupeDealerships([...get().dealerships, ...plan.fresh])
    .duplicates.length;
  if (plan.fresh.length > 0)
    void get()
      .addAndAnalyze(plan.fresh)
      .catch((err: unknown) => {
        console.error("Analysing the new sites of the renewal failed:", err);
      });
  await get()
    .saveSession()
    .catch((err: unknown) => {
      console.error("Saving the renewed portfolio failed:", err);
    });
  if (rescore.length > 0) void rescoreRenewedSites(rescore, set, get);
  return skipped;
}

/** Recomputes the risk of sites on their stored detection and boundary. */
async function rescoreRenewedSites(
  ids: string[],
  set: StoreSet,
  get: () => AppState,
): Promise<void> {
  const generation = portfolioGeneration();
  const wanted = new Set(ids);
  const sites = get().dealerships.filter((d) => wanted.has(d.id));
  try {
    const { risks, errors } = await rescoreSites(sites, get().parameters);
    if (generation !== portfolioGeneration()) return;
    // Only sites whose scored inputs are unchanged take the new risk.
    const scored = new Map(sites.map((d) => [d.id, d]));
    set((s) => ({
      dealerships: s.dealerships.map((x) => {
        const risk = risks.get(x.id);
        const before = scored.get(x.id);
        return risk && before && sameScoringInputs(before, x)
          ? { ...x, risk }
          : x;
      }),
      analysisErrors: { ...s.analysisErrors, ...Object.fromEntries(errors) },
    }));
  } catch (err) {
    console.error("Rescoring after the renewal failed:", err);
    set((s) => ({
      analysisErrors: {
        ...s.analysisErrors,
        ...Object.fromEntries(ids.map((id) => [id, errorMessage(err)])),
      },
    }));
  }
  await get()
    .saveSession()
    .catch((err: unknown) => {
      console.error("Saving after the renewal rescoring failed:", err);
    });
}
