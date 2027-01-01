import { restoredRuns } from "@shared/agent-runs";
import type {
  AnalyzedDealership,
  DealershipInput,
  RiskParameters,
  Session,
} from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { riskInputsOf } from "@shared/recompute-site";
import { hailTermsChanged } from "@shared/risk-math";
import { forgetDeletedPortfolio, leaveAnalysisJob } from "./analysisJob";
import { type AppState } from "./types";
import { EMPTY_FILTERS, DEFAULT_PORTFOLIO_NAME } from "./helpers";

/**
 * Bumped whenever another portfolio becomes the active one. Work started
 * for the previous portfolio (a batch analysis, a re-analysis, a parameter
 * rescore) compares it before writing its result back and drops the result
 * when it changed, so it can never land in the portfolio opened meanwhile.
 */
let generationCounter = 0;

/** The generation of the active portfolio (see above). */
export const portfolioGeneration = (): number => generationCounter;

/** How often a vehicle detection follows a boundary edited while it ran. */
export const DETECTION_BOUNDARY_ATTEMPTS = 3;

/** Detaches running work from the portfolio that is being left. */
function abandonRunningAnalysis(): void {
  generationCounter += 1;
  // The job in main stops; the portfolio keeps its queue for "resume".
  leaveAnalysisJob();
}

/**
 * The open portfolio is being deleted: work still running for it (a batch,
 * a parameter rescore) must not save it back once the database row is gone.
 */
export function abandonDeletedPortfolio(sessionId: string): void {
  generationCounter += 1;
  forgetDeletedPortfolio(sessionId);
}

/**
 * Whether leaving the active portfolio has to save it first: it has
 * locations, or it is stored already (its last location may just have been
 * deleted, and that must not be undone by leaving it).
 */
export function hasPortfolioToSave(s: AppState): boolean {
  return s.dealerships.length > 0 || s.sessionId != null;
}

/**
 * The parts of the state a saved session holds, by reference: the store
 * replaces them on every change, so equal references mean nothing changed.
 */
interface SavedSnapshot {
  sessionId: string | null;
  sessionName: string;
  dealerships: AppState["dealerships"];
  parameters: AppState["parameters"];
  pendingAnalysis: AppState["pendingAnalysis"];
  boundaryHistory: AppState["boundaryHistory"];
  boundaryEditIds: AppState["boundaryEditIds"];
  runs: AppState["runs"];
  proposals: AppState["proposals"];
}

/** State as last loaded or saved; `null` before either happened. */
let savedSnapshot: SavedSnapshot | null = null;

/** Records what was last written to disk. */
export function setSavedSnapshot(snapshot: SavedSnapshot | null): void {
  savedSnapshot = snapshot;
}

export function snapshotOf(s: AppState): SavedSnapshot {
  return {
    sessionId: s.sessionId,
    sessionName: s.sessionName,
    dealerships: s.dealerships,
    parameters: s.parameters,
    pendingAnalysis: s.pendingAnalysis,
    boundaryHistory: s.boundaryHistory,
    boundaryEditIds: s.boundaryEditIds,
    runs: s.runs,
    proposals: s.proposals,
  };
}

/** Whether the open portfolio is saved and unchanged since. */
export function isSavedState(s: AppState): boolean {
  const saved = savedSnapshot;
  if (!saved || s.sessionId == null || saved.sessionId !== s.sessionId)
    return false;
  const now = snapshotOf(s);
  return (Object.keys(now) as (keyof SavedSnapshot)[]).every(
    (key) => now[key] === saved[key],
  );
}

/** Runs and proposals of a session just loaded; no run goes on by itself. */
export function restoredWork(
  session: Pick<Session, "runs" | "proposals">,
): Pick<AppState, "runs" | "proposals"> {
  return {
    runs: restoredRuns(session.runs ?? []),
    proposals: session.proposals ?? [],
  };
}

/** Makes a loaded session the open portfolio (switching, after a delete). */
export function applyLoadedSession(
  set: (partial: Partial<AppState>) => void,
  get: () => AppState,
  session: Session,
): void {
  // A batch of the portfolio being left was saved as pending and can be
  // resumed there; its late results must not land in this one.
  abandonRunningAnalysis();
  set({
    sessionId: session.id,
    sessionName: session.name,
    sessionSnapshotOf: session.snapshotOf ?? null,
    selectedId: null,
    analyzing: false,
    progress: null,
    analyzingIds: [],
    lastSavedAt: null,
    saveError: null,
    scenario: null,
    filters: EMPTY_FILTERS,
    pendingAnalysis: session.pendingAnalysis ?? [],
    ...restoredWork(session),
  });
  get().setDealerships(session.dealerships, session.boundaryEdits);
  get().setParameters(session.parameters, {
    revision: session.parametersRevision,
    log: session.parameterLog,
  });
  // After `setDealerships`, which clears the errors of the portfolio left.
  set(restoredPendingErrors(session));
  get().markSaved();
  // A batch of this portfolio may still run in main (it was not left).
  void get().attachAnalysisJob();
}

/**
 * Resolves once no parameter rescore runs (it saves the new parameters with
 * their risks itself), or after `maxMs`. Closing the window waits for it:
 * saving new parameters with the risks of the old ones would leave every
 * stored EAL stale without a sign of it.
 */
export function parametersSettled(
  store: {
    getState: () => Pick<AppState, "parametersUpdating">;
    subscribe: (
      listener: (state: Pick<AppState, "parametersUpdating">) => void,
    ) => () => void;
  },
  maxMs: number,
): Promise<void> {
  if (!store.getState().parametersUpdating) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(done, maxMs);
    const unsubscribe = store.subscribe((state) => {
      if (!state.parametersUpdating) done();
    });
  });
}

/** Shared by `newPortfolio` and `deleteSavedSession` (when deleting the active one). */
export function resetToBlankPortfolio(
  set: (partial: Partial<AppState>) => void,
  get: () => AppState,
): void {
  abandonRunningAnalysis();
  set({
    sessionId: null,
    sessionName: DEFAULT_PORTFOLIO_NAME,
    sessionSnapshotOf: null,
    selectedId: null,
    analyzing: false,
    progress: null,
    analysisCancelRequested: false,
    analyzingIds: [],
    lastAddedIds: [],
    mapFocusIds: null,
    mapFocusRadiusKm: null,
    lastSavedAt: null,
    saveError: null,
    lastImportReport: null,
    scenario: null,
    filters: EMPTY_FILTERS,
    pendingAnalysis: [],
  });
  get().setDealerships([]);
  get().setParameters(DEFAULT_RISK_PARAMETERS);
  set({ parameterLog: [], runs: [], proposals: [] });
}

/**
 * Keeps an edit that was not saved yet (and its undo steps) on disk. Saving
 * still re-runs the car detection; this only protects the draft.
 */
export async function saveBoundaryDraft(get: () => AppState): Promise<void> {
  await get()
    .saveSession()
    .catch((err: unknown) => {
      console.error("Keeping the boundary edit failed:", err);
    });
}

export { runAnalysisQueue, removedIds } from "./analysisJob";

/**
 * Rescores sites on their stored count and boundary with `parameters`, in
 * one call to the main process (a parameter change, a merge, a renewal).
 * Only counts, areas and sources travel (`riskInputsOf`), no vehicle boxes
 * or outlines: one call per site with every box made a 5,000-site rescore
 * slow. A site that fails keeps its error.
 */
export async function rescoreSites(
  dealerships: AnalyzedDealership[],
  parameters: RiskParameters,
): Promise<{
  risks: Map<string, NonNullable<AnalyzedDealership["risk"]>>;
  errors: Map<string, string>;
}> {
  const risks = new Map<string, NonNullable<AnalyzedDealership["risk"]>>();
  const errors = new Map<string, string>();
  if (dealerships.length === 0) return { risks, errors };
  const { results } = await window.api.scoreSites({
    sites: dealerships.map((d) => riskInputsOf(d)),
    parameters,
  });
  for (const result of results) {
    if ("risk" in result) risks.set(result.id, result.risk);
    else {
      console.error(`Rescore failed for ${result.id}:`, result.error);
      errors.set(result.id, result.error);
    }
  }
  return { risks, errors };
}

/**
 * Whether a site still has the inputs it was scored on: a rescore that
 * returns after the boundary, count, value or hazard changed is dropped
 * for that site (the change rescored it already). `risk`: the result; one
 * that depends on the deductible or the maximum indemnity has to fit the
 * site's current ones as well.
 */
export function sameScoringInputs(
  before: AnalyzedDealership,
  now: AnalyzedDealership,
  risk?: AnalyzedDealership["risk"],
): boolean {
  return (
    !(risk && hailTermsChanged({ ...now, risk })) &&
    before.detection === now.detection &&
    before.boundary === now.boundary &&
    before.assetValue === now.assetValue &&
    before.vehicleValueEur === now.vehicleValueEur &&
    before.natCat === now.natCat &&
    before.hailZone === now.hailZone
  );
}

/**
 * Failed queued inputs as they were before the app closed: the error and
 * the input, so the list says "not found" instead of "queued" and the
 * resume notice does not count them as interrupted.
 */
export function restoredPendingErrors(session: {
  pendingAnalysis?: DealershipInput[];
  pendingErrors?: Record<string, string>;
}): {
  analysisErrors: Record<string, string>;
  failedInputs: Record<string, DealershipInput>;
} {
  const errors = session.pendingErrors ?? {};
  const failed = (session.pendingAnalysis ?? []).filter((i) => errors[i.id]);
  return {
    analysisErrors: Object.fromEntries(failed.map((i) => [i.id, errors[i.id]])),
    failedInputs: Object.fromEntries(failed.map((i) => [i.id, i])),
  };
}
