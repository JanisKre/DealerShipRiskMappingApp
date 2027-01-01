import type { SitePlace } from "@shared/relocation";
import type {
  AnalyzedDealership,
  BoundaryEditState,
  BoundaryResult,
  DealershipChange,
  DetectionResult,
  BoundaryPeriod,
  DealershipInput,
  HailstormScenario,
  ImportReport,
  ManualVehiclePoint,
  ReviewStatus,
  ParameterLogEntry,
  RiskParameters,
  Session,
} from "@shared/types";
import { type PortfolioMergeResult } from "@shared/portfolio-merge";
import type { RunRecord } from "@shared/agent-runs";
import type { DealerCase } from "@shared/dealer-case";
import type { Proposal } from "@shared/proposals";
import type { RenewalMatchBy } from "@shared/renewal";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { WaybackImage } from "@shared/imagery-wayback";
import type { HandCount } from "@shared/hand-count";
import type { AiCommentary } from "@shared/ai-commentary";
import type {
  ProtectionState,
  SiteAnswer,
  SiteQuestionId,
} from "@shared/site-questions";

/** State and actions of the central renderer store (`appStore`). */

/** The outcome of counting a site's vehicles on another image. */
export interface VehicleRecount {
  from: number;
  to: number;
  ealBefore: number | null;
  ealAfter: number | null;
  /** Detections the roof mask dropped on the new image (null: no mask). */
  roofRemoved: number | null;
  /**
   * The image counted on: the automatic choice is made again for a count
   * and can end on another image than the one in view.
   */
  image: ImageryCandidate | null;
  previous: {
    detection: DetectionResult;
    risk: AnalyzedDealership["risk"];
    boundary: AnalyzedDealership["boundary"];
  };
}

/**
 * A count on another image that stored nothing: another count of the site
 * was running (`busy`), or the site, its outline or its detection changed
 * while it ran (`changed`; the change is counted and scored by itself).
 */
export interface VehicleRecountSkipped {
  skipped: "busy" | "changed";
}

/** What a rescore after a parameter change left behind. */
export interface ParameterRescoreOutcome {
  /**
   * Analysed sites that keep a risk computed with other parameters: their
   * rescore failed. 0 when every site was rescored, or when a newer change
   * or another portfolio took over (that run reports for itself).
   */
  failed: number;
}

export interface AppState {
  sessionId: string | null;
  sessionName: string;
  dealerships: AnalyzedDealership[];
  parameters: RiskParameters;
  parametersUpdating: boolean;
  selectedId: string | null;
  analyzing: boolean;
  /** Batch progress; `startedAt` (epoch ms) drives the remaining-time estimate. */
  progress: { done: number; total: number; startedAt: number } | null;
  /** Last error per location from a batch analysis. */
  analysisErrors: Record<string, string>;
  /**
   * The input of every failed analysis, by id. A row that never got
   * coordinates is not in `dealerships`, so its name and its retry need it.
   */
  failedInputs: Record<string, DealershipInput>;
  /** Analyses every failed location again (also those never placed on the map). */
  retryFailedAnalyses: () => Promise<void>;
  /** Requests that the current batch stop after the active item. */
  analysisCancelRequested: boolean;
  /**
   * Inputs of the current or an interrupted batch that are not analysed
   * yet. Saved with the session, so a restart can resume the batch.
   */
  pendingAnalysis: DealershipInput[];
  /**
   * Continues an interrupted batch analysis; `only` limits it to these
   * locations, the others keep waiting.
   */
  resumeAnalysis: (only?: readonly string[]) => Promise<void>;
  /** Drops an interrupted batch without analysing it. */
  discardPendingAnalysis: () => void;
  /**
   * Drops one imported row that never reached the map (no coordinates,
   * address not found) from the queue and the error list.
   */
  discardUnlocatedInput: (id: string) => void;
  /**
   * Gives such a row its place and analyses it like a new site, with
   * everything else its file said. Nothing happens when the row is gone.
   */
  locateInput: (id: string, place: SitePlace) => Promise<void>;
  /** The same for several rows, analysed as one run. */
  locateInputs: (
    rows: Array<{
      id: string;
      place: SitePlace;
      /** Marks the history entry of an accepted proposal. */
      stamp?: Pick<DealershipChange, "origin" | "runId" | "proposalId">;
    }>,
  ) => Promise<void>;
  /** IDs whose background analysis is currently running (pin feedback). */
  analyzingIds: string[];
  /** Locations whose manually edited boundary has not been re-detected yet. */
  pendingBoundaryDetectionIds: string[];
  /** Locations currently running vehicle detection after a boundary edit. */
  detectionUpdateIds: string[];
  /** Last boundary-detection error per location, shown next to its CTA. */
  detectionUpdateErrors: Record<string, string>;
  /** Locations with unsaved manual boundary edits. */
  boundaryEditIds: string[];
  /**
   * Outline and count each open edit started from, by site. Undoing back to
   * it closes the edit. Not stored: an edit reopened after a restart is
   * closed by saving it.
   */
  boundaryEditStart: Record<
    string,
    { boundary: BoundaryResult; detection?: DetectionResult }
  >;
  /**
   * What the last saved boundary change did to the vehicle count and hail
   * EAL, for the confirmation toast; `at` tells repeated saves apart.
   */
  boundaryImpact: {
    id: string;
    name: string;
    vehiclesBefore: number | null;
    vehiclesAfter: number | null;
    /** A count entered by hand: it stays in force over the new detection. */
    manualCount: number | null;
    eal: number | null;
    /** The image of the new count, when the count before used another one. */
    changedImage: ImageryCandidate | null;
    at: number;
  } | null;
  /** Previous manual boundary states, newest state last. */
  boundaryHistory: Record<string, BoundaryResult[]>;
  /** Most recently added location IDs — drives map focus. */
  lastAddedIds: string[];
  /** Locations the map should fit into view once (e.g. an accumulation). */
  mapFocusIds: string[] | null;
  /** Radius drawn around the focused locations' centre, kept fully in view. */
  mapFocusRadiusKm: number | null;
  /** Timestamp of the last successful save (manual or autosave). */
  lastSavedAt: string | null;
  /** Message of the last failed save; null once a save succeeds again. */
  saveError: string | null;
  /** Quality report from the most recent CSV/XLSX import. */
  lastImportReport: ImportReport | null;

  // Map: active hailstorm scenario (corridor) + comparison session
  scenario: HailstormScenario | null;
  comparison: Session | null;

  /** Structured portfolio filters (sub-portfolio, partner, group, cluster). */
  filters: PortfolioFilters;

  /** Portfolio-wide parameter changes, oldest first (saved with it). */
  parameterLog: ParameterLogEntry[];

  /** Runs started in this portfolio, oldest first (saved with it). */
  runs: RunRecord[];
  /** Proposed changes, open and decided (saved with it). */
  proposals: Proposal[];
  /** Adds a run or its newer state; the caller decides when to save. */
  recordRun: (run: RunRecord) => void;
  /** Ends a paused run without resuming it. */
  dismissRun: (id: string) => Promise<void>;
  /** Adds open proposals and saves; how many were new. */
  addProposals: (proposals: Proposal[]) => Promise<number>;
  /**
   * Puts open proposals into force with the same actions the user's own
   * edits use. One whose basis has changed is left alone (`failed`: "stale",
   * "busy" or the error).
   */
  acceptProposals: (
    ids: string[],
  ) => Promise<{ accepted: number; failed: Record<string, string> }>;
  rejectProposals: (ids: string[]) => Promise<void>;
  /** Puts the values before accepted proposals back, where still unchanged. */
  undoProposals: (
    ids: string[],
  ) => Promise<{ undone: number; failed: Record<string, string> }>;

  setSession: (id: string | null, name: string) => void;
  /**
   * Set while a saved state ("Stand") is the open portfolio: the id of the
   * portfolio it was taken from. Kept on every save so the flag survives.
   */
  sessionSnapshotOf: string | null;
  setSessionName: (name: string) => void;
  /**
   * Saves the current portfolio (if it has locations or is stored) and resets to a
   * fresh, empty, unsaved one — the next `saveSession()` creates a new row
   * rather than overwriting the one just left.
   */
  newPortfolio: () => Promise<void>;
  /**
   * Saves the current portfolio (if it has locations or is stored), then loads a
   * different saved one by id and makes it the active portfolio.
   */
  switchSession: (id: string) => Promise<void>;
  /**
   * Renames any saved portfolio by id — including ones other than the
   * currently active one, for the portfolio-switcher list.
   */
  renameSavedSession: (id: string, name: string) => Promise<void>;
  /**
   * Permanently deletes a saved portfolio by id. If it's the active one,
   * opens the most recent remaining portfolio (or a fresh empty one when
   * none is left) and returns its name; otherwise returns null.
   */
  deleteSavedSession: (id: string) => Promise<string | null>;
  setImportReport: (report: ImportReport | null) => void;
  /**
   * Replaces the portfolio. `boundaryEdits` restores the undo steps and
   * unsaved boundary edits stored with a session.
   */
  setDealerships: (
    d: AnalyzedDealership[],
    boundaryEdits?: Record<string, BoundaryEditState>,
  ) => void;
  /**
   * Sets the parameters. With `revision` (a stored session's
   * `parametersRevision`, undefined on an old one) retired defaults are
   * migrated when the session predates the retune; without the argument
   * the values are taken as chosen now.
   */
  setParameters: (
    parameters?: Partial<RiskParameters> | null,
    stored?: {
      revision: number | undefined;
      /** The portfolio's parameter change log (restored with it). */
      log?: ParameterLogEntry[];
    },
  ) => void;
  updateParameters: (
    patch: Partial<RiskParameters>,
  ) => Promise<ParameterRescoreOutcome>;
  resetParameters: () => Promise<ParameterRescoreOutcome>;
  upsertDealership: (d: AnalyzedDealership) => void;
  updateBoundary: (
    id: string,
    boundary: AnalyzedDealership["boundary"],
  ) => void;
  /**
   * Writes back a (typically manually edited) boundary and rescores the
   * risk — capacity, utilisation, and EAL depend on the area, so a plain
   * area update is not enough.
   */
  updateBoundaryAndRescore: (
    id: string,
    boundary: NonNullable<AnalyzedDealership["boundary"]>,
  ) => Promise<void>;
  /** Re-runs vehicle detection and risk scoring using the current boundary. */
  updateDetectionForBoundary: (id: string) => Promise<void>;
  /**
   * Counts the vehicles again on the image the map shows: an archived Esri
   * version, or the automatic choice (`null`). Replaces the stored count and
   * rescores; a manual count and the counts over time are kept. Returns the
   * model counts and hail EALs before and after (null EAL: none), how many
   * detections the roof mask removed, and the previous state for an undo;
   * otherwise why nothing was stored (`VehicleRecountSkipped`).
   */
  countVehiclesOnImage: (
    id: string,
    wayback: WaybackImage | null,
  ) => Promise<VehicleRecount | VehicleRecountSkipped>;
  /**
   * Undoes `countVehiclesOnImage`: puts the previous detection and risk back,
   * unless the boundary changed since. Returns whether it did.
   */
  restoreVehicleCount: (
    id: string,
    previous: VehicleRecount["previous"],
  ) => Promise<boolean>;
  /**
   * Saves a manual boundary edit and re-runs the car detection for it in one
   * step. The edit stays marked (and the error visible) if detection fails.
   */
  saveBoundaryEdit: (id: string) => Promise<void>;
  /** Marks the detected boundary as visually confirmed, clears its review flag and rescores. */
  confirmBoundary: (id: string) => Promise<void>;
  /** Records that the underwriter checked the location's open review points. */
  markReviewed: (id: string) => Promise<void>;
  /**
   * Takes back a confirmation or "reviewed" ("Undo" in its toast): the
   * boundary's review state of `before` returns and the site is open again.
   * The history keeps both. Does nothing once the outline has changed.
   */
  undoReview: (before: AnalyzedDealership) => Promise<void>;
  /** Restores the previous manual boundary state and rescored risk. */
  undoBoundaryEdit: (id: string) => Promise<void>;
  /** Restores the original boundary from before manual editing started. */
  revertBoundaryToDefault: (id: string) => Promise<void>;
  /** Updates portfolio metadata (insured, partner, group, limit, …). */
  updateDealershipMeta: (
    id: string,
    patch: Partial<
      Pick<
        AnalyzedDealership,
        | "insured"
        | "salesPartner"
        | "subPortfolio"
        | "group"
        | "contractId"
        | "productLimitEur"
        | "deductibleEur"
        | "deductibleText"
        | "declaredVehicles"
        | "siteAddresses"
      >
    >,
  ) => void;
  /**
   * Sets a location's declared value (sum insured) or its own vehicle
   * value (undefined clears it), rescores an analysed location and saves.
   */
  updateDealershipValues: (
    id: string,
    patch: Partial<Pick<AnalyzedDealership, "assetValue" | "vehicleValueEur">>,
  ) => Promise<void>;
  /**
   * Saves a location's free-text notes (empty clears them), stamps the
   * change time and persists the session right away.
   */
  updateDealershipNotes: (id: string, notes: string) => Promise<void>;
  /**
   * Records the underwriter's own review decision (status, optional
   * reason, the editor's short name) for one or more locations, writes it
   * into their history and saves. A decision record, not an app verdict.
   */
  setReviewDecision: (
    ids: string[],
    status: ReviewStatus,
    reason?: string,
  ) => Promise<void>;
  /**
   * Stores a location's earlier outlines (`boundaryPeriods`; empty clears
   * them) and saves the session. Only the image series reads them: the
   * risk and the stock range keep today's outline, so nothing is rescored.
   */
  setBoundaryPeriods: (id: string, periods: BoundaryPeriod[]) => Promise<void>;
  /**
   * The underwriter's or the dealer's answer to a site question; `null`
   * removes it. Saved right away.
   */
  setSiteAnswer: (
    id: string,
    question: SiteQuestionId,
    value: string | null,
    source: "underwriter" | "dealer",
  ) => Promise<void>;
  /**
   * Adds or replaces messages to dealerships (shared/dealer-case.ts), one
   * entry per location and case, and saves.
   */
  saveDealerCases: (
    entries: ReadonlyArray<{ siteId: string; dealerCase: DealerCase }>,
  ) => Promise<void>;
  /** Stores the answers of a model run (one engine, one image) and saves. */
  recordSiteAnswers: (id: string, answers: SiteAnswer[]) => Promise<void>;
  /**
   * Takes a checked AI commentary into the site report, or removes it
   * (null), and saves (shared/ai-commentary.ts).
   */
  setAiCommentary: (
    id: string,
    commentary: AiCommentary | null,
  ) => Promise<void>;
  /**
   * Stores the hand counts of the site's image series with the site (for
   * the review queue) and saves; does nothing when they are unchanged.
   */
  recordHandCounts: (id: string, counts: HandCount[]) => Promise<void>;
  /**
   * Stores a location's website and persists the session. `null` clears it
   * (back to automatic lookup). An OSM link never replaces a manual one.
   * Returns false when the URL isn't a usable http(s) website.
   */
  updateDealershipWebsite: (
    id: string,
    website: string | null,
    source: "osm" | "manual",
  ) => Promise<boolean>;
  /** Bulk-sets the insured flag for multiple locations at once. */
  setInsuredForDealerships: (ids: string[], insured: boolean) => void;
  /** Saves an optional human-reviewed vehicle count and recalculates risk. */
  updateManualVehicleCount: (id: string, count: number | null) => Promise<void>;
  /** Persists a completed map-based vehicle review and recalculates risk. */
  saveManualVehicleDetection: (
    id: string,
    count: number,
    points: ManualVehiclePoint[],
    removedPoints: ManualVehiclePoint[],
  ) => Promise<void>;
  /**
   * Takes the stock range the hail EAL reads from the site's image series
   * (`stockRangeTimeline`: the newest sharp dated images, as before),
   * stores it on the detection and rescores. Called when a scan of the
   * series ends; the point EAL keeps the current count.
   */
  refreshStockRange: (id: string) => Promise<void>;
  select: (id: string | null) => void;
  /**
   * Asks the map to fit these locations into view the next time it renders;
   * with `radiusKm`, the whole circle of that radius around their centre.
   */
  focusDealerships: (ids: string[], radiusKm?: number) => void;
  /** Called by the map once it has applied `mapFocusIds`. */
  clearMapFocus: () => void;
  /** Permanently removes a location from the portfolio. */
  removeDealership: (id: string) => void;
  /** Permanently removes multiple locations from the portfolio at once. */
  removeDealerships: (ids: string[]) => void;
  /** Re-analyzes an existing location (recomputes boundary/detection/risk). */
  reanalyzeDealership: (id: string) => Promise<void>;
  /**
   * Re-analyzes several locations as one run, with the batch progress and
   * its stop button (for example once the detection model is installed).
   */
  reanalyzeDealerships: (ids: string[]) => Promise<void>;
  /**
   * Corrects the address or position of a location and analyses it there
   * (shared/relocation.ts). Rejects, with nothing changed, when that fails;
   * false when the location or its portfolio is gone meanwhile.
   */
  relocateDealership: (id: string, place: SitePlace) => Promise<boolean>;
  /** Re-resolves the routed NatCat sources and rescores one location. */
  refreshNatCat: (id: string) => Promise<void>;
  analyzeAll: (inputs: DealershipInput[]) => Promise<void>;
  /** Stops the batch: main aborts the sites in flight, the rest stay queued. */
  cancelAnalysis: () => void;
  /**
   * After the open portfolio was loaded: follows its batch analysis in the
   * main process, if one runs, and stores the results not stored yet.
   */
  attachAnalysisJob: () => Promise<void>;
  /**
   * Adds locations to the portfolio (deduplicated against existing
   * entries), shows them immediately as pins, and analyzes them in the
   * background. Returns the number of skipped duplicates.
   */
  addAndAnalyze: (inputs: DealershipInput[]) => Promise<number>;
  /**
   * Imports an uploaded portfolio file: into a new portfolio named `name`
   * (the current one is saved first) or the current one, with the business
   * type taken from the file or set for every row. Returns the number of
   * skipped duplicates.
   */
  importPortfolio: (options: PortfolioImportOptions) => Promise<number>;

  setScenario: (s: HailstormScenario | null) => void;
  setComparison: (s: Session | null) => void;
  setFilters: (patch: Partial<PortfolioFilters>) => void;
  resetFilters: () => void;

  /** Opens a portfolio file as a new, separate portfolio. */
  openImportedSession: (session: Session) => Promise<void>;
  /**
   * Merges a portfolio file into the open one (added locations, edited
   * boundaries) and rescores what changed with the current parameters.
   */
  mergeSession: (session: Session) => Promise<PortfolioMergeResult>;

  currentSession: () => Session;
  /** Persists the current session in SQLite (manually or via autosave). */
  saveSession: () => Promise<void>;
  /**
   * Like `saveSession`, but skips a saved portfolio nothing changed in since
   * it was loaded or saved — switching portfolios or an idle autosave must
   * not bump its "last changed" time.
   */
  saveSessionIfChanged: () => Promise<void>;
  /** Records the current state as saved (after loading a session). */
  markSaved: () => void;
}

/** How an import classifies its rows as existing or new business. */
export type ImportBusinessMode = "file" | "existing" | "new";

export interface PortfolioImportOptions {
  rows: DealershipInput[];
  /**
   * `renew` ("Bestand aktualisieren"): rows matching a site update its
   * contract data (see `shared/renewal.ts`); the others are added.
   */
  target: "new" | "current" | "renew";
  /**
   * Renewal only: the matches the preview showed (row id → site and how it
   * was matched); the import updates exactly these sites.
   */
  renewMatches?: Record<string, { existingId: string; by: RenewalMatchBy }>;
  /**
   * Renewal only: sites missing from the file that the user ticked for
   * removal and confirmed. Never filled automatically.
   */
  removeIds?: string[];
  /**
   * Name of the new portfolio. For `target: "current"` it only names an
   * empty current portfolio (the first import of a fresh start).
   */
  name: string;
  /**
   * In a renewal, "existing" and "new" classify only the added sites; an
   * updated site keeps its business type unless the file's own column
   * ("file") says otherwise.
   */
  business: ImportBusinessMode;
  /** Parser report, kept for the import-quality notice. */
  report?: ImportReport;
  /**
   * Assumptions confirmed in the import dialog, for a new or still empty
   * portfolio; an import into a filled one keeps its parameters.
   */
  parameters?: RiskParameters;
}

/** Active portfolio filters. `null`/`undefined` = no restriction. */
export interface PortfolioFilters {
  /** Existing vs. new business. */
  business: "existing" | "new" | null;
  subPortfolio: string | null;
  salesPartner: string | null;
  group: string | null;
  clusterId: string | null;
  boundarySource: "fallback" | null;
  /** Hail zone 1–6, or "none" for locations without a zone yet. */
  hailZone: number | "none" | null;
  /** Where a location stands: analysed, still to analyse, or to check. */
  status: LocationStatus | null;
  /** Hail protection from the site questions (shared/site-questions.ts). */
  protection: ProtectionState | null;
}

/** Processing state of a location, for filtering large portfolios. */
export type LocationStatus = "analyzed" | "pending" | "review";

export type StoreSet = (
  partial: Partial<AppState> | ((s: AppState) => Partial<AppState>),
) => void;
