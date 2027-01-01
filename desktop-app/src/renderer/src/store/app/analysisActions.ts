import type { AnalyzedDealership, DealershipInput } from "@shared/types";
import { dedupeNewRows } from "@shared/dedupe";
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
} from "./helpers";
import {
  portfolioGeneration,
  rescoreSites,
  runAnalysisQueue,
  sameScoringInputs,
} from "./runtime";
import {
  attachAnalysisJob,
  cancelAnalysisJob,
  storeReanalysis,
  storeRelocation,
} from "./analysisJob";
import { rendererRecompute, scoreStoredSite } from "./recompute";
import { keepCorrections, reanalysisRequestOf } from "@shared/reanalysis";
import {
  applyContractChanges,
  changesExposure,
  importedAnswerChanges,
  planRenewal,
  renewalHistory,
} from "@shared/renewal";
import {
  inputPlaceChange,
  relocationRequestOf,
  staysOnLot,
} from "@shared/relocation";
import { mergeAnswers } from "@shared/site-questions";

/** Puts new inputs on the map and analyses them. */
async function analyzeNew(
  fresh: DealershipInput[],
  set: StoreSet,
  get: () => AppState,
): Promise<void> {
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
}

/** Analysis runs: batches, re-analysis, resume, retry and import. */
export function analysisActions(
  set: StoreSet,
  get: () => AppState,
): Pick<
  AppState,
  | "reanalyzeDealership"
  | "reanalyzeDealerships"
  | "relocateDealership"
  | "refreshNatCat"
  | "analyzeAll"
  | "cancelAnalysis"
  | "attachAnalysisJob"
  | "resumeAnalysis"
  | "discardUnlocatedInput"
  | "locateInput"
  | "locateInputs"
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
        // Only the input fields travel; the run keeps a manual or
        // confirmed boundary and the manual count (shared/reanalysis.ts).
        const { input, keep } = reanalysisRequestOf(d);
        const parameters = get().parameters;
        // The portfolio lets the run read the site's scanned image series.
        const fresh = await window.api.analyzeDealership(
          input,
          parameters,
          get().sessionId ?? undefined,
        );
        const { site, recountError } = await keepCorrections(
          fresh,
          keep,
          parameters,
          rendererRecompute,
        );
        if (recountError != null) {
          console.error(
            `Recounting on the kept corrections failed (${id}):`,
            recountError,
          );
        }
        // A location deleted meanwhile (or another portfolio opened) stays
        // gone; notes, review and the rest are the stored site's.
        if (generation !== portfolioGeneration()) return;
        storeReanalysis(set, get, site, recountError);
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

    relocateDealership: async (id, place) => {
      const d = get().dealerships.find((x) => x.id === id);
      if (!d) return false;
      const generation = portfolioGeneration();
      const { sessionId, parameters } = get();
      const sameLot = staysOnLot(d, place);
      set((s) => ({ analyzingIds: [...s.analyzingIds, id] }));
      try {
        // Analysed first, stored only when everything worked: a failure
        // leaves the site as it was, at its old place.
        const { input, keep } = relocationRequestOf(d, place);
        const fresh = await window.api.analyzeDealership(
          input,
          parameters,
          // Another lot must not read the image series of the old one.
          sameLot ? (sessionId ?? undefined) : undefined,
        );
        const { site, recountError } = await keepCorrections(
          fresh,
          keep,
          parameters,
          rendererRecompute,
        );
        if (recountError != null) throw new Error(recountError);
        if (generation !== portfolioGeneration()) return false;
        if (!sameLot && sessionId) {
          await window.api.resetStockSeries({ sessionId, siteId: id });
          if (generation !== portfolioGeneration()) return false;
        }
        if (!storeRelocation(set, get, site, place)) return false;
      } finally {
        set((s) => ({ analyzingIds: s.analyzingIds.filter((x) => x !== id) }));
      }
      await get().saveSession();
      return true;
    },

    reanalyzeDealerships: async (ids) => {
      const wanted = new Set(ids);
      const sites = get().dealerships.filter((d) => wanted.has(d.id));
      if (sites.length === 0 || get().analyzing) return;
      set({
        analyzing: true,
        progress: { done: 0, total: sites.length, startedAt: Date.now() },
        analysisCancelRequested: false,
      });
      // A job in main, like a batch import: cancellable, with progress,
      // and still running while the window reloads.
      await runAnalysisQueue([], set, get, sites.map(reanalysisRequestOf));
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
      // The job in main (batch or re-analysis) aborts its sites in flight.
      cancelAnalysisJob();
    },

    attachAnalysisJob: () => attachAnalysisJob(set, get),

    resumeAnalysis: async (only) => {
      const wanted = only && new Set(only);
      const inputs = unanalyzedInputs(get()).filter(
        (input) => !wanted || wanted.has(input.id),
      );
      if (inputs.length === 0 || get().analyzing) return;
      set({
        analyzing: true,
        progress: { done: 0, total: inputs.length, startedAt: Date.now() },
        analysisCancelRequested: false,
      });
      await runAnalysisQueue(inputs, set, get);
    },

    locateInput: (id, place) => get().locateInputs([{ id, place }]),

    locateInputs: async (rows) => {
      const s = get();
      const present = new Set(s.dealerships.map((d) => d.id));
      const located = rows.flatMap(({ id, place, stamp }) => {
        const row =
          s.pendingAnalysis.find((p) => p.id === id) ?? s.failedInputs[id];
        if (!row || present.has(id)) return [];
        const { address: _notFound, positionImprecise: _guess, ...rest } = row;
        return [
          withChange(
            {
              ...rest,
              ...(place.address ? { address: place.address } : {}),
              lat: place.lat,
              lon: place.lon,
            },
            { ...inputPlaceChange(row, place), ...stamp },
          ),
        ];
      });
      if (located.length > 0) await analyzeNew(located, set, get);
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
      const byId = new Map(dealerships.map((d) => [d.id, d]));
      const inputs: DealershipInput[] = [];
      const again: AnalyzedDealership[] = [];
      for (const id of Object.keys(analysisErrors)) {
        const queued = failedInputs[id];
        const stored = byId.get(id);
        // A queued input that failed is analysed as new; a stored site
        // whose re-analysis or rescore failed is re-analysed, keeping its
        // corrections.
        if (queued) inputs.push(queued);
        else if (stored) again.push(stored);
      }
      const total = inputs.length + again.length;
      if (total === 0 || get().analyzing) return;
      set({
        analyzing: true,
        progress: { done: 0, total, startedAt: Date.now() },
        analysisCancelRequested: false,
      });
      await runAnalysisQueue(inputs, set, get, again.map(reanalysisRequestOf));
    },

    addAndAnalyze: async (inputs) => {
      // Deduplicate new locations against the existing set (and each other).
      const { unique: fresh, duplicates } = dedupeNewRows(
        get().dealerships,
        inputs,
      );
      if (fresh.length === 0) return duplicates.length;

      await analyzeNew(fresh, set, get);
      return duplicates.length;
    },

    importPortfolio: async ({
      rows,
      target,
      renewMatches,
      removeIds,
      name,
      business,
      report,
      parameters: assumptions,
    }) => {
      if (target === "renew") {
        if (report) set({ lastImportReport: report });
        // The save at the end of the renewal covers the removal too.
        if (removeIds?.length) get().removeDealerships(removeIds);
        return renewPortfolio(rows, business, set, get, renewMatches);
      }
      const classified = applyBusinessClassification(rows, business);
      if (target === "new") {
        // A new portfolio keeps the parameter set in use (e.g. calibrated
        // hail EAL values) instead of falling back to the defaults, unless
        // the dialog confirmed other assumptions.
        const parameters = assumptions ?? get().parameters;
        await get().newPortfolio();
        const trimmed = name.trim();
        set({ sessionName: trimmed || DEFAULT_PORTFOLIO_NAME });
        get().setParameters(parameters);
      } else if (
        get().dealerships.length === 0 &&
        get().pendingAnalysis.length === 0
      ) {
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
      const skipped = dedupeNewRows(get().dealerships, classified).duplicates
        .length;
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
 * match several sites are left out. The dialog's business choice
 * ("all existing" / "all new") classifies the added sites only: a matched
 * site's business type changes only through the file's own column.
 * Returns the skipped duplicates.
 */
async function renewPortfolio(
  rows: DealershipInput[],
  business: PortfolioImportOptions["business"],
  set: StoreSet,
  get: () => AppState,
  confirmed?: PortfolioImportOptions["renewMatches"],
): Promise<number> {
  const fromFile = business === "file";
  const planned = planRenewal(
    // Without a file column the rows carry no business type of their own.
    fromFile ? rows : rows.map(({ insured: _ignored, ...row }) => row),
    get().dealerships,
    confirmed,
  );
  const plan = {
    ...planned,
    fresh: applyBusinessClassification(planned.fresh, business),
  };
  const updated = new Map<string, AnalyzedDealership>();
  const rescore: string[] = [];
  for (const update of plan.updates) {
    const answers = importedAnswerChanges(update.existing, update.row);
    if (update.changes.length === 0 && answers.length === 0) continue;
    const renewed = withChanges(
      applyContractChanges(update.existing, update.changes),
      renewalHistory(update.changes),
    );
    updated.set(
      update.existing.id,
      answers.length > 0
        ? {
            ...renewed,
            siteAnswers: mergeAnswers(
              renewed.siteAnswers,
              answers.map((answer) => answer.after),
            ),
          }
        : renewed,
    );
    if (changesExposure(update.changes) && update.existing.risk)
      rescore.push(update.existing.id);
  }
  if (updated.size > 0)
    set((s) => ({
      dealerships: s.dealerships.map((d) => updated.get(d.id) ?? d),
    }));
  const skipped = dedupeNewRows(get().dealerships, plan.fresh).duplicates
    .length;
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
        return risk && before && sameScoringInputs(before, x, risk)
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
