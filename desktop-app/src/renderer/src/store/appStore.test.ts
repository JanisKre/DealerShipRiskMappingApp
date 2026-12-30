import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AnalyzedDealership,
  DetectionResult,
  BoundaryPeriod,
  DealershipInput,
  RiskParameters,
  Session,
} from "@shared/types";
import { NO_USAGE } from "@shared/agent-runs";
import {
  proposalBasis,
  type Proposal,
  type ProposalChange,
} from "@shared/proposals";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import {
  DEFAULT_PORTFOLIO_NAME,
  applyBusinessClassification,
  createCoalescedSaver,
  unanalyzedInputs,
  unlocatedInputs,
  useAppStore,
  withChange,
} from "./appStore";
import { DEALERSHIP_HISTORY_MAX } from "@shared/constants";
import { applyMetaFilters } from "@renderer/components/dashboard/PortfolioFilterBar";
import { changesSince } from "./app/sessionActions";
import type {
  AnalysisJobEvent,
  AnalysisJobStart,
  AnalysisJobState,
  AnalysisJobSummary,
} from "@shared/analysis-job";
import type { SiteRiskInputs } from "@shared/recompute-site";
import {
  keepCorrections,
  type KeptReanalysis,
  type ReanalysisKeep,
} from "@shared/reanalysis";
import { rendererRecompute } from "./app/recompute";
import { parametersSettled } from "./app/runtime";
import {
  aiCommentaryStatus,
  reportCommentary,
} from "@shared/report-commentary";
import { siteRiskParameters } from "@shared/risk-math";

const api = {
  analyzeDealership: vi.fn(),
  saveSession: vi.fn(),
  saveSessionChanges: vi.fn(
    async (): Promise<{ ok: true; revision: number } | { ok: false }> => ({
      ok: false,
    }),
  ),
  loadSession: vi.fn(),
  deleteSession: vi.fn(),
  listSessions: vi.fn(
    async (): Promise<
      Array<{ id: string; name: string; updatedAt: string }>
    > => [],
  ),
  detectVehicles: vi.fn(),
  resetStockSeries: vi.fn(async () => undefined),
  scoreRisk: vi.fn(),
  prefetchImagery: vi.fn(async (_lat: number, _lon: number) => null),
  // The batch analysis runs in main; here the real queue runs in-process
  // over `analyzeDealership`, and the batched rescore over `scoreRisk`.
  startAnalysisJob: async (request: AnalysisJobStart) => jobs.start(request),
  cancelAnalysisJob: async (jobId: string) => jobs.cancel(jobId),
  setAnalysisJobParameters: async (jobId: string, p: RiskParameters) =>
    jobs.setParameters(jobId, p),
  acknowledgeAnalysisJob: vi.fn(async (jobId: string, ids: string[]) =>
    jobs.acknowledge(jobId, ids),
  ),
  attachAnalysisJob: async (sessionId: string) => jobs.attach(sessionId),
  onAnalysisJobEvent: (listener: (event: AnalysisJobEvent) => void) => {
    jobListeners.add(listener);
    return () => jobListeners.delete(listener);
  },
  scoreSites: vi.fn(
    async ({
      sites,
      parameters,
    }: {
      sites: SiteRiskInputs[];
      parameters: RiskParameters;
    }) => ({
      results: await Promise.all(
        sites.map(async (site) => {
          try {
            const risk: unknown = await api.scoreRisk(
              site.lat,
              site.lon,
              site.assetValue,
              site.detection,
              site.boundary,
              siteRiskParameters(site, parameters),
              site.natCat,
              site.hailZone,
            );
            return { id: site.id, risk };
          } catch (err) {
            return { id: site.id, error: String(err) };
          }
        }),
      ),
    }),
  ),
};

/**
 * The main process's queue (main/services/analysis/analysis-queue.service.ts), run
 * in-process. It lies outside the renderer's TypeScript project, so it is
 * loaded by a computed path and typed by the part used here.
 */
interface JobQueue {
  onEvent(listener: (event: AnalysisJobEvent) => void): void;
  start(request: AnalysisJobStart): AnalysisJobSummary;
  cancel(jobId: string): void;
  setParameters(jobId: string, parameters: RiskParameters): void;
  acknowledge(jobId: string, ids: readonly string[]): void;
  attach(sessionId: string): AnalysisJobState;
  state(sessionId: string): AnalysisJobState;
}
const queueModule = "../../../main/services/analysis/analysis-queue.service";
const { AnalysisJobQueue } = (await import(/* @vite-ignore */ queueModule)) as {
  AnalysisJobQueue: new (deps: {
    analyze(
      input: DealershipInput,
      parameters: RiskParameters,
      signal: AbortSignal,
    ): Promise<AnalyzedDealership>;
    prefetch?(lat: number, lon: number): void;
    keep?(
      result: AnalyzedDealership,
      keep: ReanalysisKeep,
      parameters: RiskParameters,
      signal: AbortSignal,
    ): Promise<KeptReanalysis>;
  }) => JobQueue;
};
const jobListeners = new Set<(event: AnalysisJobEvent) => void>();
const jobs = new AnalysisJobQueue({
  // A cancel reaches the real analysis through its signal; here it ends
  // the site once the mock answers.
  analyze: async (input, parameters, signal): Promise<AnalyzedDealership> => {
    const result = (await api.analyzeDealership(
      input,
      parameters,
    )) as AnalyzedDealership;
    signal.throwIfAborted();
    return result;
  },
  prefetch: (lat, lon): void => void api.prefetchImagery(lat, lon),
  // Main binds its own recount and score; here they are the window's mocks.
  keep: (result, kept, parameters) =>
    keepCorrections(result, kept, parameters, rendererRecompute),
});
jobs.onEvent((event) => {
  for (const listener of jobListeners) listener(event);
});

const firstInput: DealershipInput = {
  id: "one",
  name: "First dealership",
  lat: 51,
  lon: 7,
};
const secondInput: DealershipInput = {
  id: "two",
  name: "Second dealership",
  lat: 52,
  lon: 8,
};

beforeEach(() => {
  vi.clearAllMocks();
  api.prefetchImagery.mockImplementation(async () => null);
  vi.stubGlobal("window", { api });
  useAppStore.setState({
    dealerships: [],
    analyzing: false,
    progress: null,
    analyzingIds: [],
    analysisErrors: {},
    failedInputs: {},
    analysisCancelRequested: false,
    pendingAnalysis: [],
  });
});

describe("import row accounting (UW-07) and per-result persistence (UW-04)", () => {
  const coordless: DealershipInput = {
    id: "nc",
    name: "Autohaus Ohne Koord",
    address: "Marienplatz 1, 80331 München",
  };

  it("saves the session after every finished location", async () => {
    const inputs = Array.from({ length: 4 }, (_, i) => ({
      ...firstInput,
      id: `s-${i}`,
    }));
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) =>
        ({ ...input, risk: { overallScore: 10 } }) as AnalyzedDealership,
    );
    const saved: number[] = [];
    api.saveSession.mockImplementation(
      async (session: { dealerships: AnalyzedDealership[] }) => {
        saved.push(session.dealerships.filter((d) => d.risk).length);
      },
    );
    await useAppStore.getState().analyzeAll(inputs);
    // The last save holds every result; no result waits for a 25er batch.
    expect(saved.at(-1)).toBe(4);
    expect(saved.length).toBeGreaterThanOrEqual(2);
  });

  it("does not count a queued input again once it has a result", () => {
    const analysed = {
      ...firstInput,
      risk: { overallScore: 1 },
    } as AnalyzedDealership;
    expect(
      unanalyzedInputs({
        pendingAnalysis: [firstInput, secondInput],
        dealerships: [analysed],
      }).map((i) => i.id),
    ).toEqual(["two"]);
  });

  it("lists rows without coordinates that are queued or failed", () => {
    const rows = unlocatedInputs({
      pendingAnalysis: [coordless, firstInput],
      dealerships: [],
      failedInputs: {
        nc: coordless,
        other: { id: "other", name: "Kaputt", address: "nowhere" },
      },
      analysisErrors: { other: "Address could not be resolved: nowhere" },
    });
    expect(rows.map((r) => r.input.id)).toEqual(["nc", "other"]);
    expect(rows[1].error).toMatch(/could not be resolved/);
  });

  it("keeps a failed coordless row visible until it is discarded", async () => {
    api.analyzeDealership.mockRejectedValueOnce(
      new Error("Address could not be resolved: Marienplatz 1"),
    );
    api.saveSession.mockResolvedValue(undefined);
    await useAppStore.getState().analyzeAll([coordless]);
    expect(unlocatedInputs(useAppStore.getState())).toHaveLength(1);
    useAppStore.getState().discardUnlocatedInput("nc");
    expect(unlocatedInputs(useAppStore.getState())).toHaveLength(0);
    expect(useAppStore.getState().pendingAnalysis).toEqual([]);
  });
});

describe("giving an unlocated row its place", () => {
  const row = {
    id: "nf",
    name: "Autohaus Ohneort",
    address: "Unbekannter Weg 99, 99999 Musterstadt",
    assetValue: 750_000,
    contractId: "V-7",
  };
  const place = { address: "Marienplatz 1, 80331 München", lat: 48, lon: 11 };

  beforeEach(async () => {
    api.saveSession.mockResolvedValue(undefined);
    useAppStore.setState({ dealerships: [] });
    api.analyzeDealership.mockRejectedValueOnce(
      new Error("Address could not be resolved: Unbekannter Weg 99"),
    );
    await useAppStore.getState().analyzeAll([row]);
    expect(unlocatedInputs(useAppStore.getState())).toHaveLength(1);
  });

  it("analyses it there with everything the file said", async () => {
    api.analyzeDealership.mockImplementationOnce(async (input) => ({
      ...input,
      risk: { overallScore: 10 },
    }));
    await useAppStore.getState().locateInput("nf", place);
    const state = useAppStore.getState();
    expect(unlocatedInputs(state)).toEqual([]);
    expect(state.pendingAnalysis).toEqual([]);
    expect(state.failedInputs).toEqual({});
    expect(state.analysisErrors).toEqual({});
    expect(state.dealerships).toHaveLength(1);
    expect(state.dealerships[0]).toMatchObject({
      ...place,
      id: "nf",
      assetValue: 750_000,
      contractId: "V-7",
      risk: { overallScore: 10 },
    });
    expect(state.dealerships[0].history).toMatchObject([
      { kind: "locationChanged", before: row.address, after: place.address },
      { kind: "analyzed" },
    ]);
  });

  it("keeps the row and its place when the analysis fails", async () => {
    api.analyzeDealership.mockRejectedValueOnce(new Error("offline"));
    await useAppStore.getState().locateInput("nf", place);
    const state = useAppStore.getState();
    expect(state.analysisErrors.nf).toContain("offline");
    expect(state.pendingAnalysis).toMatchObject([
      { id: "nf", lat: 48, contractId: "V-7" },
    ]);
  });

  it("does nothing for a row discarded meanwhile", async () => {
    useAppStore.getState().discardUnlocatedInput("nf");
    api.analyzeDealership.mockClear();
    await useAppStore.getState().locateInput("nf", place);
    expect(api.analyzeDealership).not.toHaveBeenCalled();
    expect(useAppStore.getState().dealerships).toEqual([]);
  });
});

describe("createCoalescedSaver", () => {
  it("never overlaps saves and runs one follow-up for late requests", async () => {
    let active = 0;
    let peak = 0;
    let calls = 0;
    const saver = createCoalescedSaver(async () => {
      calls++;
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
    });
    saver.request();
    saver.request();
    saver.request();
    await saver.flush();
    expect(peak).toBe(1);
    expect(calls).toBe(2);
  });
});

describe("analysis batch controls", () => {
  it("records a per-location error and continues the batch", async () => {
    api.analyzeDealership
      .mockRejectedValueOnce(new Error("network unavailable"))
      .mockResolvedValueOnce({
        ...secondInput,
        risk: { overallScore: 20 },
      } as AnalyzedDealership);

    await useAppStore.getState().analyzeAll([firstInput, secondInput]);

    expect(api.analyzeDealership).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().analysisErrors).toEqual({
      one: "network unavailable",
    });
    expect(useAppStore.getState().dealerships).toHaveLength(1);
    expect(useAppStore.getState().analyzing).toBe(false);
  });

  it("retries a failed location that never reached the map", async () => {
    api.analyzeDealership.mockRejectedValueOnce(new Error("not geocoded"));
    await useAppStore.getState().analyzeAll([firstInput]);
    expect(useAppStore.getState().dealerships).toHaveLength(0);
    expect(useAppStore.getState().failedInputs.one?.name).toBe(
      "First dealership",
    );

    api.analyzeDealership.mockResolvedValueOnce({
      ...firstInput,
      risk: { overallScore: 20 },
    } as AnalyzedDealership);
    await useAppStore.getState().retryFailedAnalyses();

    expect(api.analyzeDealership).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "one", name: "First dealership" }),
      expect.anything(),
    );
    expect(useAppStore.getState().dealerships.map((d) => d.id)).toEqual([
      "one",
    ]);
    expect(useAppStore.getState().analysisErrors).toEqual({});
    expect(useAppStore.getState().failedInputs).toEqual({});
    expect(useAppStore.getState().analyzing).toBe(false);
  });

  it("aborts the locations in flight when cancellation is requested", async () => {
    const slow = async (
      input: DealershipInput,
    ): Promise<AnalyzedDealership> => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ...input, risk: { overallScore: 20 } } as AnalyzedDealership;
    };
    api.analyzeDealership.mockImplementation(slow);
    api.analyzeDealership.mockImplementationOnce(
      async (input: DealershipInput) => {
        useAppStore.getState().cancelAnalysis();
        return slow(input);
      },
    );

    await useAppStore.getState().analyzeAll([firstInput, secondInput]);

    // Both ran at once; the stop aborted them, neither became a result,
    // and both stay queued for "resume".
    expect(api.analyzeDealership).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().dealerships).toEqual([]);
    expect(useAppStore.getState().pendingAnalysis.map((p) => p.id)).toEqual([
      "one",
      "two",
    ]);
    expect(useAppStore.getState().analysisErrors).toEqual({});
    expect(useAppStore.getState().analyzing).toBe(false);
    expect(useAppStore.getState().analysisCancelRequested).toBe(false);
  });

  it("ends a stopped batch for its caller when a new one starts while it stops", async () => {
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((r) => (releaseFirst = r));
    api.analyzeDealership.mockImplementation(async (input: DealershipInput) => {
      if (input.id === "one") await firstBlocked;
      return { ...input, risk: { overallScore: 20 } } as AnalyzedDealership;
    });
    api.saveSession.mockResolvedValue(undefined);
    let firstEnded = false;
    const first = useAppStore
      .getState()
      .analyzeAll([firstInput])
      .then(() => (firstEnded = true));
    await vi.waitFor(() =>
      expect(useAppStore.getState().analyzingIds).toEqual(["one"]),
    );
    useAppStore.getState().cancelAnalysis();
    // An address added while the stopped site is still in flight.
    const second = useAppStore.getState().addAndAnalyze([secondInput]);
    await vi.waitFor(() =>
      expect(api.analyzeDealership).toHaveBeenCalledTimes(2),
    );
    releaseFirst();
    await second;
    await vi.waitFor(() => expect(firstEnded).toBe(true));
    await first;
    expect(useAppStore.getState().analyzing).toBe(false);
  });

  it("analyses up to three locations at once and finishes them all", async () => {
    const inputs = Array.from({ length: 7 }, (_, i) => ({
      ...firstInput,
      id: `site-${i}`,
      name: `Site ${i}`,
    }));
    let inFlight = 0;
    let peak = 0;
    api.analyzeDealership.mockImplementation(async (input: DealershipInput) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return { ...input, risk: { overallScore: 10 } } as AnalyzedDealership;
    });
    api.saveSession.mockResolvedValue(undefined);

    await useAppStore.getState().analyzeAll(inputs);

    expect(peak).toBe(3);
    expect(useAppStore.getState().dealerships).toHaveLength(7);
    expect(useAppStore.getState().progress).toMatchObject({
      done: 7,
      total: 7,
    });
    expect(useAppStore.getState().analyzingIds).toEqual([]);
  });
});

describe("interrupted batch analysis", () => {
  it("keeps unfinished inputs pending and saves them with the session", async () => {
    let release: () => void = () => undefined;
    api.analyzeDealership.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({ ...firstInput, risk: { overallScore: 20 } });
        }),
    );
    const run = useAppStore.getState().analyzeAll([firstInput]);
    expect(useAppStore.getState().pendingAnalysis.map((p) => p.id)).toEqual([
      "one",
    ]);
    expect(useAppStore.getState().currentSession().pendingAnalysis).toEqual([
      firstInput,
    ]);
    release();
    await run;
    expect(useAppStore.getState().pendingAnalysis).toEqual([]);
    expect(
      useAppStore.getState().currentSession().pendingAnalysis,
    ).toBeUndefined();
  });

  it("resumes the pending inputs of a restored session", async () => {
    useAppStore.setState({ pendingAnalysis: [firstInput, secondInput] });
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({
        ...input,
        risk: { overallScore: 20 },
      }),
    );
    await useAppStore.getState().resumeAnalysis();
    expect(api.analyzeDealership).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().pendingAnalysis).toEqual([]);
    expect(useAppStore.getState().dealerships).toHaveLength(2);
  });

  it("resumes only the locations asked for; the others keep waiting", async () => {
    useAppStore.setState({ pendingAnalysis: [firstInput, secondInput] });
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({
        ...input,
        risk: { overallScore: 20 },
      }),
    );
    await useAppStore.getState().resumeAnalysis(["two"]);
    expect(api.analyzeDealership).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().pendingAnalysis.map((p) => p.id)).toEqual([
      "one",
    ]);
  });

  it("keeps failed and stopped inputs pending after a stop", async () => {
    api.analyzeDealership.mockImplementation(async (input: DealershipInput) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ...input, risk: { overallScore: 20 } } as AnalyzedDealership;
    });
    api.analyzeDealership.mockImplementationOnce(async () => {
      useAppStore.getState().cancelAnalysis();
      throw new Error("offline");
    });
    await useAppStore.getState().analyzeAll([firstInput, secondInput]);
    expect(api.analyzeDealership).toHaveBeenCalledTimes(2);
    // The second row never started; it must not vanish with the stop.
    expect(useAppStore.getState().pendingAnalysis.map((p) => p.id)).toEqual([
      "one",
      "two",
    ]);
  });

  it("forgets the queue but keeps the imported locations", () => {
    api.saveSession.mockResolvedValue(undefined);
    useAppStore.setState({
      pendingAnalysis: [firstInput],
      dealerships: [firstInput as AnalyzedDealership],
    });
    useAppStore.getState().discardPendingAnalysis();
    expect(useAppStore.getState().pendingAnalysis).toEqual([]);
    expect(useAppStore.getState().dealerships).toHaveLength(1);
  });

  it("records a review in the change history", async () => {
    api.saveSession.mockResolvedValue(undefined);
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          risk: { overallScore: 20, perils: [] },
          boundary: { reviewRequired: true },
        } as unknown as AnalyzedDealership,
      ],
    });
    await useAppStore.getState().markReviewed("one");
    // With what was open then, so the entry says what was checked.
    expect(useAppStore.getState().dealerships[0].history?.at(-1)).toMatchObject(
      { kind: "reviewed", openPoints: ["boundary"] },
    );
    expect(api.saveSession).toHaveBeenCalled();
  });
});

describe("re-analysis and manual boundaries", () => {
  const manualBoundary = {
    source: "manual",
    role: "operationalLot",
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [7, 51],
          [7.001, 51],
          [7.001, 51.001],
          [7, 51.001],
          [7, 51],
        ],
      ],
    },
    areaSqm: 5_000,
    confidence: 1,
  } as AnalyzedDealership["boundary"];

  const priorAutoBoundary = {
    source: "osm",
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [7, 51],
          [7.002, 51],
          [7.002, 51.002],
          [7, 51.002],
          [7, 51],
        ],
      ],
    },
    areaSqm: 8_000,
    confidence: 0.6,
  } as AnalyzedDealership["boundary"];

  it("keeps a manually-confirmed boundary through re-analysis instead of overwriting it", async () => {
    const existing = {
      ...firstInput,
      boundary: manualBoundary,
      boundaryBeforeManualEdit: priorAutoBoundary,
      detection: { vehicleCount: 3, confidence: 0.5, model: "test" },
      risk: { overallScore: 20 } as AnalyzedDealership["risk"],
    } as AnalyzedDealership;
    useAppStore.setState({ dealerships: [existing] });

    // The re-run would otherwise replace the boundary with a fresh detection.
    api.analyzeDealership.mockResolvedValueOnce({
      ...existing,
      boundary: priorAutoBoundary,
      detection: { vehicleCount: 7, confidence: 0.8, model: "test" },
    } as AnalyzedDealership);
    api.detectVehicles.mockResolvedValueOnce({
      vehicleCount: 4,
      confidence: 0.7,
      model: "test",
    });
    api.scoreRisk.mockResolvedValueOnce({ overallScore: 25 });

    await useAppStore.getState().reanalyzeDealership("one");

    const updated = useAppStore
      .getState()
      .dealerships.find((d) => d.id === "one")!;
    expect(updated.boundary).toEqual(manualBoundary);
    expect(updated.boundaryBeforeManualEdit).toEqual(priorAutoBoundary);
    // Vehicles/risk are recomputed against the preserved boundary, not discarded.
    expect(api.detectVehicles).toHaveBeenCalledWith(
      existing.lat,
      existing.lon,
      manualBoundary,
      expect.anything(),
      undefined,
      undefined,
    );
    expect(updated.detection?.vehicleCount).toBe(4);
    expect(updated.risk?.overallScore).toBe(25);
  });

  it("accepts the fresh boundary as usual when the prior one was not manual", async () => {
    const existing = {
      ...firstInput,
      boundary: priorAutoBoundary,
      detection: { vehicleCount: 3, confidence: 0.5, model: "test" },
    } as AnalyzedDealership;
    useAppStore.setState({ dealerships: [existing] });

    api.analyzeDealership.mockResolvedValueOnce({
      ...existing,
      boundary: manualBoundary, // stands in for "a different auto result"
      detection: { vehicleCount: 9, confidence: 0.9, model: "test" },
    } as AnalyzedDealership);

    await useAppStore.getState().reanalyzeDealership("one");

    const updated = useAppStore
      .getState()
      .dealerships.find((d) => d.id === "one")!;
    expect(updated.boundary).toEqual(manualBoundary);
    expect(updated.detection?.vehicleCount).toBe(9);
    expect(api.detectVehicles).not.toHaveBeenCalled();
  });
});

describe("saving a boundary edit", () => {
  const edited = {
    ...firstInput,
    boundary: { source: "manual", areaSqm: 5000, confidence: 0.6 },
    detection: { vehicleCount: 3, confidence: 0.5, model: "test" },
  } as unknown as AnalyzedDealership;

  beforeEach(() => {
    useAppStore.setState({
      dealerships: [edited],
      sessionId: "s1",
      boundaryEditIds: ["one"],
      detectionUpdateIds: [],
      detectionUpdateErrors: {},
      pendingBoundaryDetectionIds: ["one"],
    });
  });

  it("saves, re-runs the car detection and clears the edit in one step", async () => {
    api.detectVehicles.mockResolvedValueOnce({
      vehicleCount: 9,
      confidence: 0.8,
      model: "test",
    });
    api.scoreRisk.mockResolvedValueOnce({ overallScore: 30 });

    await useAppStore.getState().saveBoundaryEdit("one");

    const state = useAppStore.getState();
    expect(api.detectVehicles).toHaveBeenCalledTimes(1);
    // Once before the detection (edit survives a failure), once after.
    expect(api.saveSession).toHaveBeenCalledTimes(2);
    expect(state.dealerships[0].detection?.vehicleCount).toBe(9);
    expect(state.boundaryEditIds).toEqual([]);
    expect(state.pendingBoundaryDetectionIds).toEqual([]);
  });

  it("names a changed image, so its effect is not put on the outline", async () => {
    const image = (kind: string, id: string, capturedAt: string): object => ({
      chosen: { id, kind, label: id, capturedAt },
    });
    const count = (vehicleCount: number, imagery: object): DetectionResult =>
      ({
        vehicleCount,
        confidence: 0.8,
        model: "test",
        imagery,
      }) as unknown as DetectionResult;
    const nrw = image("state-dop", "dop:NW", "2024-06-01");
    const esri = image("esri", "esri:z19", "2022-03-01");
    const save = async (
      before: DetectionResult,
      after: DetectionResult,
    ): Promise<string[]> => {
      useAppStore.setState({
        dealerships: [{ ...edited, history: [], detection: before }],
        boundaryEditIds: ["one"],
      });
      api.detectVehicles.mockResolvedValueOnce(after);
      api.scoreRisk.mockResolvedValueOnce({ overallScore: 30 });
      await useAppStore.getState().saveBoundaryEdit("one");
      return (useAppStore.getState().dealerships[0].history ?? []).map(
        (change) => change.kind,
      );
    };

    // The state service was down: counted on Esri instead.
    expect(await save(count(45, nrw), count(12, esri))).toEqual([
      "vehicleCountChanged",
      "boundaryChanged",
    ]);
    const { boundaryImpact, dealerships } = useAppStore.getState();
    expect(boundaryImpact?.changedImage?.id).toBe("esri:z19");
    expect(dealerships[0].history?.[0]).toMatchObject({
      value: "imagery",
      from: 45,
      to: 12,
      imageDate: "2022-03-01",
    });

    // The same image, also at another zoom level: the outline alone.
    const esri18 = image("esri", "esri:z18", "2022-03-01");
    expect(await save(count(45, esri), count(12, esri18))).toEqual([
      "boundaryChanged",
    ]);
    expect(useAppStore.getState().boundaryImpact?.changedImage).toBeNull();
  });

  it("keeps the edit open and shows the error when the detection fails", async () => {
    api.detectVehicles.mockRejectedValueOnce(new Error("no imagery"));

    await useAppStore.getState().saveBoundaryEdit("one");

    const state = useAppStore.getState();
    expect(state.boundaryEditIds).toEqual(["one"]);
    expect(state.detectionUpdateErrors.one).toBe("no imagery");
    // The edited boundary was persisted before the detection ran.
    expect(api.saveSession).toHaveBeenCalledTimes(1);
  });

  it("ignores a second save while the detection is running", async () => {
    useAppStore.setState({ detectionUpdateIds: ["one"] });
    await useAppStore.getState().saveBoundaryEdit("one");
    expect(api.saveSession).not.toHaveBeenCalled();
    expect(api.detectVehicles).not.toHaveBeenCalled();
  });
});

describe("boundary edits across a restart", () => {
  const square = (size: number): NonNullable<AnalyzedDealership["boundary"]> =>
    ({
      source: "osm",
      polygon: {
        type: "Polygon",
        coordinates: [
          [
            [7, 51],
            [7 + size, 51],
            [7 + size, 51 + size],
            [7, 51],
          ],
        ],
      },
      areaSqm: size * 1e6,
      confidence: 0.6,
    }) as NonNullable<AnalyzedDealership["boundary"]>;
  const located = {
    ...firstInput,
    boundary: square(0.001),
  } as AnalyzedDealership;

  beforeEach(() => {
    useAppStore.getState().setDealerships([located]);
    useAppStore.setState({ sessionId: "s1" });
    api.saveSession.mockResolvedValue(undefined);
    api.scoreRisk.mockResolvedValue({ overallScore: 10 });
  });

  it("keeps an unsaved edit on disk with its undo step", async () => {
    await useAppStore
      .getState()
      .updateBoundaryAndRescore("one", { ...square(0.002), source: "manual" });

    expect(api.saveSession).toHaveBeenCalledTimes(1);
    const saved = api.saveSession.mock.calls[0][0];
    expect(saved.boundaryEdits.one.unsaved).toBe(true);
    expect(saved.boundaryEdits.one.history).toEqual([square(0.001)]);
  });

  it("restores Undo and the open edit when the session is loaded again", async () => {
    await useAppStore
      .getState()
      .updateBoundaryAndRescore("one", { ...square(0.002), source: "manual" });
    const saved = useAppStore.getState().currentSession();

    // Fresh start: the store is empty until the saved session is loaded.
    useAppStore.getState().setDealerships([]);
    useAppStore
      .getState()
      .setDealerships(saved.dealerships, saved.boundaryEdits);

    const state = useAppStore.getState();
    expect(state.boundaryEditIds).toEqual(["one"]);
    expect(state.pendingBoundaryDetectionIds).toEqual(["one"]);
    expect(state.boundaryHistory.one).toEqual([square(0.001)]);

    await useAppStore.getState().undoBoundaryEdit("one");
    expect(useAppStore.getState().dealerships[0].boundary).toEqual(
      square(0.001),
    );
  });

  it("closes the edit when Undo brings back the outline it started from", async () => {
    const { updateBoundaryAndRescore, undoBoundaryEdit } =
      useAppStore.getState();
    await updateBoundaryAndRescore("one", {
      ...square(0.002),
      source: "manual",
    });
    await updateBoundaryAndRescore("one", {
      ...square(0.003),
      source: "manual",
    });
    await undoBoundaryEdit("one");
    // One edit is still unsaved.
    expect(useAppStore.getState().boundaryEditIds).toEqual(["one"]);

    await undoBoundaryEdit("one");
    expect(useAppStore.getState().boundaryEditIds).toEqual([]);
    expect(useAppStore.getState().pendingBoundaryDetectionIds).toEqual([]);
    expect(api.detectVehicles).not.toHaveBeenCalled();
  });

  it("opens an edit when Undo goes back behind a saved outline", async () => {
    await useAppStore
      .getState()
      .updateBoundaryAndRescore("one", { ...square(0.002), source: "manual" });
    api.detectVehicles.mockResolvedValueOnce({
      vehicleCount: 2,
      confidence: 0.8,
      model: "test",
    });
    await useAppStore.getState().saveBoundaryEdit("one");
    expect(useAppStore.getState().boundaryEditIds).toEqual([]);

    // The count belongs to the saved outline, so this one needs its own.
    await useAppStore.getState().undoBoundaryEdit("one");
    expect(useAppStore.getState().boundaryEditIds).toEqual(["one"]);
    expect(useAppStore.getState().pendingBoundaryDetectionIds).toEqual(["one"]);
  });

  it("logs an underwriter's site answer old → new, once per change", async () => {
    const { setSiteAnswer } = useAppStore.getState();
    await setSiteAnswer("one", "hailNet", "yes", "underwriter");
    await setSiteAnswer("one", "hailNet", "yes", "underwriter");
    await setSiteAnswer("one", "hailNet", null, "underwriter");
    expect(useAppStore.getState().dealerships[0].history).toMatchObject([
      {
        kind: "siteAnswerChanged",
        value: "hailNet",
        answerSource: "underwriter",
        after: "yes",
      },
      { kind: "siteAnswerChanged", value: "hailNet", before: "yes" },
    ]);
  });

  it("keeps Undo after saving, but no longer marks the edit as open", async () => {
    await useAppStore
      .getState()
      .updateBoundaryAndRescore("one", { ...square(0.002), source: "manual" });
    api.detectVehicles.mockResolvedValueOnce({
      vehicleCount: 2,
      confidence: 0.8,
      model: "test",
    });
    await useAppStore.getState().saveBoundaryEdit("one");

    const saved = api.saveSession.mock.calls.at(-1)![0];
    expect(saved.boundaryEdits.one).toEqual({
      history: [square(0.001)],
      unsaved: false,
    });
  });

  it("keeps at most the last 20 undo steps", async () => {
    for (let i = 1; i <= 25; i++) {
      await useAppStore.getState().updateBoundaryAndRescore("one", {
        ...square(0.001 * (i + 1)),
        source: "manual",
      });
    }
    expect(useAppStore.getState().boundaryHistory.one).toHaveLength(20);
    expect(
      useAppStore.getState().currentSession().boundaryEdits?.one.history,
    ).toHaveLength(20);
  });

  it("keeps the score of the latest edit when an older score answers last", async () => {
    let releaseFirst!: (value: unknown) => void;
    api.scoreRisk
      .mockImplementationOnce(
        () => new Promise((resolve) => (releaseFirst = resolve)),
      )
      .mockResolvedValueOnce({ overallScore: 22 });
    const first = useAppStore
      .getState()
      .updateBoundaryAndRescore("one", { ...square(0.002), source: "manual" });
    await useAppStore
      .getState()
      .updateBoundaryAndRescore("one", { ...square(0.003), source: "manual" });
    releaseFirst({ overallScore: 11 });
    await first;

    const site = useAppStore.getState().dealerships[0];
    expect(site.boundary?.areaSqm).toBe(0.003 * 1e6);
    expect(site.risk?.overallScore).toBe(22);
  });

  it("still keeps an undo on disk when its rescore fails", async () => {
    await useAppStore
      .getState()
      .updateBoundaryAndRescore("one", { ...square(0.002), source: "manual" });
    api.saveSession.mockClear();
    api.scoreRisk.mockRejectedValueOnce(new Error("offline"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await useAppStore.getState().undoBoundaryEdit("one");

    expect(useAppStore.getState().dealerships[0].boundary).toEqual(
      square(0.001),
    );
    expect(api.saveSession).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("ignores stored edits of locations that are gone", () => {
    useAppStore.getState().setDealerships([located], {
      gone: { history: [square(0.001)], unsaved: true },
    });
    expect(useAppStore.getState().boundaryEditIds).toEqual([]);
    expect(useAppStore.getState().currentSession()).not.toHaveProperty(
      "boundaryEdits",
    );
  });
});

describe("merging a portfolio file", () => {
  it("adds new locations, takes over edited boundaries and rescores them", async () => {
    const local = {
      ...firstInput,
      risk: { overallScore: 1 },
    } as AnalyzedDealership;
    useAppStore.setState({ dealerships: [local], sessionId: "s1" });
    api.scoreRisk.mockResolvedValue({ overallScore: 42 });

    const result = await useAppStore.getState().mergeSession({
      id: "other",
      name: "Shared",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      dealerships: [
        {
          ...firstInput,
          boundary: { source: "manual", areaSqm: 1, confidence: 1 },
        },
        { ...secondInput },
      ],
    } as never);

    expect(result.addedIds).toEqual(["two"]);
    expect(result.updatedIds).toEqual(["one"]);
    const merged = useAppStore.getState().dealerships;
    expect(merged.map((d) => d.id)).toEqual(["one", "two"]);
    expect(merged[0].boundary?.source).toBe("manual");
    expect(merged.every((d) => d.risk?.overallScore === 42)).toBe(true);
    // One batched score call for the merged sites, not one per site.
    expect(api.scoreSites).toHaveBeenCalledTimes(1);
    expect(
      api.scoreSites.mock.calls[0][0].sites.map((s: SiteRiskInputs) => s.id),
    ).toEqual(["one", "two"]);
    expect(api.saveSession).toHaveBeenCalled();
    // The open portfolio stays the open portfolio.
    expect(useAppStore.getState().sessionId).toBe("s1");
  });

  it("keeps the previous risk of a site whose score failed and notes the error", async () => {
    const local = {
      ...firstInput,
      risk: { overallScore: 1 },
    } as AnalyzedDealership;
    useAppStore.setState({ dealerships: [local], sessionId: "s1" });
    api.scoreRisk.mockRejectedValue(new Error("weather down"));

    await useAppStore.getState().mergeSession({
      id: "other",
      name: "Shared",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      dealerships: [{ ...secondInput, risk: { overallScore: 7 } }],
    } as never);

    const merged = useAppStore.getState().dealerships;
    expect(merged.find((d) => d.id === "two")?.risk?.overallScore).toBe(7);
    expect(useAppStore.getState().analysisErrors.two).toContain("weather down");
  });
});

describe("location removal", () => {
  const seeded = [
    { ...firstInput } as AnalyzedDealership,
    { ...secondInput } as AnalyzedDealership,
  ];

  it("removes a single location and clears its selection", () => {
    useAppStore.setState({
      dealerships: seeded,
      selectedId: "one",
      analysisErrors: { one: "boom" },
    });

    useAppStore.getState().removeDealership("one");

    expect(useAppStore.getState().dealerships.map((d) => d.id)).toEqual([
      "two",
    ]);
    expect(useAppStore.getState().selectedId).toBeNull();
    expect(useAppStore.getState().analysisErrors).toEqual({});
  });

  it("removes multiple locations at once and leaves an unrelated selection untouched", () => {
    useAppStore.setState({
      dealerships: seeded,
      selectedId: "two",
      analysisErrors: { one: "boom" },
    });

    useAppStore.getState().removeDealerships(["one"]);

    expect(useAppStore.getState().dealerships.map((d) => d.id)).toEqual([
      "two",
    ]);
    expect(useAppStore.getState().selectedId).toBe("two");
    expect(useAppStore.getState().analysisErrors).toEqual({});
  });

  it("clears the selection when the selected location is among those removed", () => {
    useAppStore.setState({ dealerships: seeded, selectedId: "one" });

    useAppStore.getState().removeDealerships(["one", "two"]);

    expect(useAppStore.getState().dealerships).toHaveLength(0);
    expect(useAppStore.getState().selectedId).toBeNull();
  });
});

describe("portfolio switching", () => {
  const seeded = [{ ...firstInput } as AnalyzedDealership];

  it("saves the current portfolio before starting a new one, then resets", async () => {
    useAppStore.setState({
      sessionId: "abc",
      sessionName: "Old name",
      dealerships: seeded,
      selectedId: "one",
      lastSavedAt: "2026-01-01T00:00:00.000Z",
    });

    await useAppStore.getState().newPortfolio();

    expect(api.saveSession).toHaveBeenCalledTimes(1);
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: "abc", name: "Old name" }),
    );
    const state = useAppStore.getState();
    expect(state.sessionId).toBeNull();
    expect(state.sessionName).toBe(DEFAULT_PORTFOLIO_NAME);
    expect(state.dealerships).toEqual([]);
    expect(state.parameters).toEqual(DEFAULT_RISK_PARAMETERS);
    expect(state.selectedId).toBeNull();
    expect(state.lastSavedAt).toBeNull();
  });

  it("does not save when starting a new portfolio from an already-empty one", async () => {
    useAppStore.setState({ dealerships: [], sessionId: null });

    await useAppStore.getState().newPortfolio();

    expect(api.saveSession).not.toHaveBeenCalled();
  });

  it("saves the current portfolio, then loads the target by id", async () => {
    const other: AnalyzedDealership = { ...secondInput } as AnalyzedDealership;
    api.loadSession.mockResolvedValue({
      id: "target",
      name: "Other portfolio",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      dealerships: [other],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    useAppStore.setState({
      sessionId: "abc",
      sessionName: "Current",
      dealerships: seeded,
    });

    await useAppStore.getState().switchSession("target");

    expect(api.saveSession).toHaveBeenCalledTimes(1);
    expect(api.loadSession).toHaveBeenCalledWith("target");
    const state = useAppStore.getState();
    expect(state.sessionId).toBe("target");
    expect(state.sessionName).toBe("Other portfolio");
    expect(state.dealerships).toEqual([other]);
  });

  it("keeps the stored errors of queued rows when switching to a portfolio", async () => {
    const queued: DealershipInput = { id: "x", name: "Nowhere", address: "?" };
    api.loadSession.mockResolvedValue({
      id: "target",
      name: "Other portfolio",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
      dealerships: [],
      parameters: DEFAULT_RISK_PARAMETERS,
      pendingAnalysis: [queued],
      pendingErrors: { x: "Address not found" },
    });
    useAppStore.setState({
      sessionId: "abc",
      sessionName: "Current",
      dealerships: seeded,
    });

    await useAppStore.getState().switchSession("target");

    const state = useAppStore.getState();
    expect(state.analysisErrors).toEqual({ x: "Address not found" });
    expect(state.failedInputs).toEqual({ x: queued });
    expect(state.currentSession().pendingErrors).toEqual({
      x: "Address not found",
    });
  });

  it("does not save a deleted portfolio back when its batch finishes a site", async () => {
    let releaseSite!: () => void;
    const siteBlocked = new Promise<void>((r) => (releaseSite = r));
    api.analyzeDealership.mockImplementation(async (input: DealershipInput) => {
      await siteBlocked;
      return { ...input, risk: { overallScore: 5 } } as AnalyzedDealership;
    });
    api.saveSession.mockResolvedValue(undefined);
    api.listSessions.mockResolvedValue([]);
    useAppStore.setState({ sessionId: "doomed", sessionName: "Doomed" });
    const batch = useAppStore.getState().analyzeAll([firstInput]);
    await vi.waitFor(() =>
      expect(useAppStore.getState().analyzingIds).toEqual(["one"]),
    );
    api.saveSession.mockClear();
    api.deleteSession.mockImplementation(async () => {
      // The site finishes while the delete is under way.
      releaseSite();
      await new Promise((r) => setTimeout(r, 10));
    });

    await useAppStore.getState().deleteSavedSession("doomed");
    await batch;
    await new Promise((r) => setTimeout(r, 10));

    const savedIds = api.saveSession.mock.calls.map(([saved]) => saved.id);
    expect(savedIds).not.toContain("doomed");
  });

  it("does nothing when switching to the already-active portfolio", async () => {
    useAppStore.setState({ sessionId: "abc", dealerships: seeded });

    await useAppStore.getState().switchSession("abc");

    expect(api.saveSession).not.toHaveBeenCalled();
    expect(api.loadSession).not.toHaveBeenCalled();
  });

  it("renames the active portfolio in place and persists it immediately", async () => {
    useAppStore.setState({
      sessionId: "abc",
      sessionName: "Old name",
      dealerships: seeded,
    });

    await useAppStore.getState().renameSavedSession("abc", "  New name  ");

    expect(useAppStore.getState().sessionName).toBe("New name");
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: "abc", name: "New name" }),
    );
  });

  it("renames a different, not-currently-active portfolio via load+save", async () => {
    api.loadSession.mockResolvedValue({
      id: "other",
      name: "Old other name",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      dealerships: [],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    useAppStore.setState({ sessionId: "abc", sessionName: "Active" });

    await useAppStore.getState().renameSavedSession("other", "New other name");

    expect(api.loadSession).toHaveBeenCalledWith("other");
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: "other", name: "New other name" }),
    );
    // The active portfolio's own name is untouched.
    expect(useAppStore.getState().sessionName).toBe("Active");
  });

  it("ignores a blank rename", async () => {
    useAppStore.setState({ sessionId: "abc", sessionName: "Keep me" });

    await useAppStore.getState().renameSavedSession("abc", "   ");

    expect(useAppStore.getState().sessionName).toBe("Keep me");
    expect(api.saveSession).not.toHaveBeenCalled();
  });

  it("deletes a saved portfolio and resets to a blank one when it was active", async () => {
    useAppStore.setState({
      sessionId: "abc",
      sessionName: "Doomed",
      dealerships: seeded,
      selectedId: "one",
      lastSavedAt: "2026-01-01T00:00:00.000Z",
    });

    await useAppStore.getState().deleteSavedSession("abc");

    expect(api.deleteSession).toHaveBeenCalledWith("abc");
    const state = useAppStore.getState();
    expect(state.sessionId).toBeNull();
    expect(state.sessionName).toBe(DEFAULT_PORTFOLIO_NAME);
    expect(state.dealerships).toEqual([]);
    expect(state.selectedId).toBeNull();
  });

  it("opens the most recent remaining portfolio after deleting the active one", async () => {
    useAppStore.setState({
      sessionId: "abc",
      sessionName: "Doomed",
      dealerships: seeded,
    });
    api.listSessions.mockResolvedValueOnce([
      { id: "next", name: "Bestand Süd", updatedAt: "2026-01-02T00:00:00Z" },
    ]);
    api.loadSession.mockResolvedValueOnce({
      id: "next",
      name: "Bestand Süd",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      dealerships: [{ ...secondInput } as AnalyzedDealership],
      parameters: DEFAULT_RISK_PARAMETERS,
    });

    const opened = await useAppStore.getState().deleteSavedSession("abc");

    expect(opened).toBe("Bestand Süd");
    const state = useAppStore.getState();
    expect(state.sessionId).toBe("next");
    expect(state.dealerships.map((d) => d.id)).toEqual(["two"]);
  });

  it("deletes a saved portfolio without resetting when it wasn't active", async () => {
    useAppStore.setState({
      sessionId: "abc",
      sessionName: "Still active",
      dealerships: seeded,
    });

    await useAppStore.getState().deleteSavedSession("someone-else");

    expect(api.deleteSession).toHaveBeenCalledWith("someone-else");
    const state = useAppStore.getState();
    expect(state.sessionId).toBe("abc");
    expect(state.sessionName).toBe("Still active");
    expect(state.dealerships).toEqual(seeded);
  });
});

describe("bulk insured marking", () => {
  it("marks the selected locations as insured and leaves others untouched", () => {
    useAppStore.setState({
      dealerships: [
        { ...firstInput, insured: false } as AnalyzedDealership,
        { ...secondInput, insured: false } as AnalyzedDealership,
      ],
    });

    useAppStore.getState().setInsuredForDealerships(["one"], true);

    const byId = new Map(
      useAppStore.getState().dealerships.map((d) => [d.id, d.insured]),
    );
    expect(byId.get("one")).toBe(true);
    expect(byId.get("two")).toBe(false);
  });

  it("marks multiple selected locations as not insured", () => {
    useAppStore.setState({
      dealerships: [
        { ...firstInput, insured: true } as AnalyzedDealership,
        { ...secondInput, insured: true } as AnalyzedDealership,
      ],
    });

    useAppStore.getState().setInsuredForDealerships(["one", "two"], false);

    const byId = new Map(
      useAppStore.getState().dealerships.map((d) => [d.id, d.insured]),
    );
    expect(byId.get("one")).toBe(false);
    expect(byId.get("two")).toBe(false);
  });
});

describe("dealership notes", () => {
  beforeEach(() => {
    api.saveSession.mockResolvedValue(undefined);
  });

  it("stores notes on the location, stamps them and persists the session", async () => {
    useAppStore.setState({
      sessionId: "abc",
      dealerships: [
        { ...firstInput, insured: true } as AnalyzedDealership,
        { ...secondInput, insured: false } as AnalyzedDealership,
      ],
    });

    await useAppStore
      .getState()
      .updateDealershipNotes("two", "Sales partner visit planned");

    const [one, two] = useAppStore.getState().dealerships;
    expect(two.notes).toBe("Sales partner visit planned");
    expect(two.notesUpdatedAt).toEqual(expect.any(String));
    expect(one.notes).toBeUndefined();
    expect(api.saveSession).toHaveBeenCalledTimes(1);
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({
        dealerships: expect.arrayContaining([
          expect.objectContaining({
            id: "two",
            notes: "Sales partner visit planned",
          }),
        ]),
      }),
    );
  });

  it("clears notes when only whitespace is saved", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          notes: "Old note",
          notesUpdatedAt: "2026-01-01T00:00:00.000Z",
        } as AnalyzedDealership,
      ],
    });

    await useAppStore.getState().updateDealershipNotes("one", "   ");

    const [one] = useAppStore.getState().dealerships;
    expect(one.notes).toBeUndefined();
    expect(one.notesUpdatedAt).toBeUndefined();
    expect(api.saveSession).toHaveBeenCalledTimes(1);
  });

  it("stores earlier outlines sorted and saves without rescoring", async () => {
    const original = {
      ...firstInput,
      risk: { score: 1 },
    } as unknown as AnalyzedDealership;
    useAppStore.setState({ dealerships: [original] });
    const polygon: BoundaryPeriod["polygon"] = {
      type: "Polygon",
      coordinates: [
        [
          [7, 51],
          [7.001, 51],
          [7.001, 51.001],
          [7, 51],
        ],
      ],
    };
    const period = (until: string): BoundaryPeriod => ({
      until,
      polygon,
      areaSqm: 100,
      createdAt: "2026-12-08T10:00:00Z",
    });

    await useAppStore
      .getState()
      .setBoundaryPeriods("one", [period("2021-01-01"), period("2018-05-01")]);

    const [one] = useAppStore.getState().dealerships;
    expect(one.boundaryPeriods?.map((p) => p.until)).toEqual([
      "2018-05-01",
      "2021-01-01",
    ]);
    expect(one.risk).toBe(original.risk);
    expect(api.saveSession).toHaveBeenCalledTimes(1);

    await useAppStore.getState().setBoundaryPeriods("one", []);
    expect(
      useAppStore.getState().dealerships[0].boundaryPeriods,
    ).toBeUndefined();
  });

  it("does not save when the notes are unchanged", async () => {
    useAppStore.setState({
      dealerships: [{ ...firstInput, notes: "Same" } as AnalyzedDealership],
    });

    await useAppStore.getState().updateDealershipNotes("one", "Same");

    expect(api.saveSession).not.toHaveBeenCalled();
  });

  it("keeps notes edited while a re-analysis is running", async () => {
    useAppStore.setState({
      dealerships: [{ ...firstInput, notes: "Before" } as AnalyzedDealership],
    });
    api.analyzeDealership.mockImplementationOnce(async (input) => {
      await useAppStore.getState().updateDealershipNotes("one", "During");
      return { ...input, risk: { overallScore: 10 } } as AnalyzedDealership;
    });

    await useAppStore.getState().reanalyzeDealership("one");

    const [one] = useAppStore.getState().dealerships;
    expect(one.notes).toBe("During");
    expect(one.risk?.overallScore).toBe(10);
  });

  it("stores site answers, replaces one per source and keeps them through a re-analysis", async () => {
    useAppStore.setState({
      dealerships: [{ ...firstInput } as AnalyzedDealership],
    });
    const store = useAppStore.getState();
    await store.setSiteAnswer("one", "hailNet", "no", "dealer");
    await store.setSiteAnswer("one", "hailNet", "yes", "underwriter");
    await store.setSiteAnswer("one", "hailNet", "yes", "dealer");
    await store.recordSiteAnswers("one", [
      {
        question: "canopy",
        value: "no",
        source: "model",
        at: "2026-11-21T00:00:00Z",
        engine: "ollama",
        model: "d1:2b",
        probabilities: { yes: 0.05, no: 0.95 },
        probabilityKind: "decision",
      },
    ]);
    let [one] = useAppStore.getState().dealerships;
    expect(
      one.siteAnswers?.map((a) => [a.question, a.source, a.value]),
    ).toEqual([
      ["hailNet", "dealer", "yes"],
      ["hailNet", "underwriter", "yes"],
      ["canopy", "model", "no"],
    ]);
    expect(api.saveSession).toHaveBeenCalledTimes(4);

    // The IPC input carries no answers; the stored ones stay.
    api.analyzeDealership.mockImplementationOnce(async (input) => {
      return { ...input, risk: { overallScore: 10 } } as AnalyzedDealership;
    });
    await useAppStore.getState().reanalyzeDealership("one");
    [one] = useAppStore.getState().dealerships;
    expect(one.siteAnswers).toHaveLength(3);

    await useAppStore
      .getState()
      .setSiteAnswer("one", "hailNet", null, "underwriter");
    [one] = useAppStore.getState().dealerships;
    expect(
      one.siteAnswers?.some(
        (a) => a.question === "hailNet" && a.source === "underwriter",
      ),
    ).toBe(false);
  });

  it("drops model answers for a location deleted meanwhile", async () => {
    useAppStore.setState({ dealerships: [] });
    await useAppStore.getState().recordSiteAnswers("gone", [
      {
        question: "canopy",
        value: "no",
        source: "model",
        at: "2026-11-21T00:00:00Z",
      },
    ]);
    expect(api.saveSession).not.toHaveBeenCalled();
  });
});

describe("correcting the place of a site", () => {
  const lot = {
    source: "alkis",
    confirmedAt: "2026-12-01T00:00:00Z",
    areaSqm: 5000,
    confidence: 0.9,
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [13, 51],
          [13.002, 51],
          [13.002, 51.002],
          [13, 51.002],
          [13, 51],
        ],
      ],
    },
  };
  const stored = {
    id: "one",
    name: "Autohaus Nord",
    address: "Alte Str. 1, 01067 Dresden",
    lat: 51.001,
    lon: 13.001,
    productLimitEur: 500_000,
    notes: "Note",
    review: { status: "write", at: "2026-12-02T00:00:00Z" },
    boundary: lot,
    detection: {
      vehicleCount: 40,
      manualVehicleCount: 44,
      confidence: 0.8,
      model: "test",
    },
    risk: { overallScore: 10 },
    siteAddresses: ["Alte Str. 3"],
    website: "https://example.org",
    websiteSource: "osm",
    siteAnswers: [
      { question: "hailNet", value: "yes", source: "dealer", at: "2026" },
      { question: "canopy", value: "no", source: "model", at: "2026" },
    ],
    handCounts: [],
    history: [],
  } as unknown as AnalyzedDealership;
  const elsewhere = { address: "Neue Str. 5, 80331 München", lat: 48, lon: 11 };
  const one = (): AnalyzedDealership => useAppStore.getState().dealerships[0];

  beforeEach(() => {
    api.saveSession.mockResolvedValue(undefined);
    api.resetStockSeries.mockClear();
    api.analyzeDealership.mockReset();
    api.analyzeDealership.mockImplementation(async (input) => ({
      ...input,
      detection: { vehicleCount: 7, confidence: 0.9, model: "test" },
      risk: { overallScore: 70 },
    }));
    useAppStore.setState({
      dealerships: [stored],
      sessionId: "s1",
      boundaryEditIds: ["one"],
    });
  });

  it("starts again on another lot and keeps what belongs to the business", async () => {
    const ok = await useAppStore
      .getState()
      .relocateDealership("one", elsewhere);
    expect(ok).toBe(true);
    // The old place's image series is neither read nor kept.
    const [input, , sessionId] = api.analyzeDealership.mock.calls[0];
    expect(sessionId).toBeUndefined();
    expect(input.siteAddresses).toBeUndefined();
    expect(api.resetStockSeries).toHaveBeenCalledWith({
      sessionId: "s1",
      siteId: "one",
    });
    expect(one()).toMatchObject({
      ...elsewhere,
      productLimitEur: 500_000,
      notes: "Note",
      review: { status: "write" },
      detection: { vehicleCount: 7 },
    });
    expect(one().boundary).toBeUndefined();
    expect(one().detection?.manualVehicleCount).toBeUndefined();
    expect(one().website).toBeUndefined();
    expect(one().handCounts).toBeUndefined();
    expect(one().siteAnswers?.map((a) => a.question)).toEqual(["hailNet"]);
    expect(one().history?.map((h) => h.kind)).toEqual([
      "locationChanged",
      "analyzed",
    ]);
    expect(one().history?.[0]).toMatchObject({
      before: stored.address,
      after: elsewhere.address,
    });
    expect(useAppStore.getState().boundaryEditIds).toEqual([]);
  });

  it("keeps the confirmed boundary and own count on the same lot", async () => {
    api.detectVehicles.mockResolvedValueOnce({
      vehicleCount: 41,
      confidence: 0.8,
      model: "test",
    });
    api.scoreRisk.mockResolvedValueOnce({ overallScore: 12 });
    await useAppStore.getState().relocateDealership("one", {
      address: stored.address,
      lat: 51.0015,
      lon: 13.0015,
    });
    expect(api.analyzeDealership.mock.calls[0][2]).toBe("s1");
    expect(api.resetStockSeries).not.toHaveBeenCalled();
    expect(one().lat).toBe(51.0015);
    expect(one().boundary).toEqual(lot);
    expect(one().detection?.manualVehicleCount).toBe(44);
    expect(one().siteAnswers).toHaveLength(2);
    // The address stayed, so the history names the points.
    expect(one().history?.[0].after).toBe("51.00150 / 13.00150");
  });

  it("changes nothing when the analysis fails", async () => {
    api.analyzeDealership.mockReset();
    api.analyzeDealership.mockRejectedValueOnce(new Error("offline"));
    await expect(
      useAppStore.getState().relocateDealership("one", elsewhere),
    ).rejects.toThrow("offline");
    expect(one()).toBe(stored);
    expect(api.resetStockSeries).not.toHaveBeenCalled();
    expect(useAppStore.getState().analyzingIds).toEqual([]);
  });

  it("drops a re-analysis of the old place that ends after the move", async () => {
    let finish: (() => void) | undefined;
    api.analyzeDealership.mockImplementationOnce(
      (input) =>
        new Promise((resolve) => {
          finish = () => resolve({ ...input, risk: { overallScore: 1 } });
        }),
    );
    const old = useAppStore.getState().reanalyzeDealership("one");
    await useAppStore.getState().relocateDealership("one", elsewhere);
    finish!();
    await old;
    expect(one().lat).toBe(48);
    expect(one().risk?.overallScore).toBe(70);
  });

  it("keeps contract data edited while a re-analysis runs", async () => {
    api.analyzeDealership.mockImplementationOnce(async (input) => {
      useAppStore
        .getState()
        .updateDealershipMeta("one", { productLimitEur: 900_000 });
      return { ...input, risk: { overallScore: 70 } };
    });
    useAppStore.setState({
      dealerships: [{ ...stored, boundary: undefined, detection: undefined }],
    });
    await useAppStore.getState().reanalyzeDealership("one");
    expect(one().productLimitEur).toBe(900_000);
  });
});

describe("dealership website", () => {
  beforeEach(() => {
    api.saveSession.mockResolvedValue(undefined);
  });

  it("stores a detected OSM website and persists the session", async () => {
    useAppStore.setState({
      dealerships: [{ ...firstInput } as AnalyzedDealership],
    });

    const ok = await useAppStore
      .getState()
      .updateDealershipWebsite("one", "autohaus.de", "osm");

    expect(ok).toBe(true);
    const [one] = useAppStore.getState().dealerships;
    expect(one.website).toBe("https://autohaus.de/");
    expect(one.websiteSource).toBe("osm");
    expect(api.saveSession).toHaveBeenCalledTimes(1);
  });

  it("never lets an OSM link replace a manual one", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          website: "https://manual.de/",
          websiteSource: "manual",
        } as AnalyzedDealership,
      ],
    });

    await useAppStore
      .getState()
      .updateDealershipWebsite("one", "https://osm.de/", "osm");

    const [one] = useAppStore.getState().dealerships;
    expect(one.website).toBe("https://manual.de/");
    expect(one.websiteSource).toBe("manual");
    expect(api.saveSession).not.toHaveBeenCalled();
  });

  it("never lets an OSM link replace one from the import file", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          website: "https://aus-der-datei.de/",
          websiteSource: "import",
        } as AnalyzedDealership,
      ],
    });

    await useAppStore
      .getState()
      .updateDealershipWebsite("one", "https://osm.de/", "osm");

    const [one] = useAppStore.getState().dealerships;
    expect(one.website).toBe("https://aus-der-datei.de/");
    expect(one.websiteSource).toBe("import");
    expect(api.saveSession).not.toHaveBeenCalled();
  });

  it("replaces an OSM link manually and resets back to automatic", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          website: "https://osm.de/",
          websiteSource: "osm",
        } as AnalyzedDealership,
      ],
    });

    await useAppStore
      .getState()
      .updateDealershipWebsite("one", "www.richtig.de", "manual");
    expect(useAppStore.getState().dealerships[0]).toMatchObject({
      website: "https://www.richtig.de/",
      websiteSource: "manual",
    });

    await useAppStore.getState().updateDealershipWebsite("one", null, "manual");
    const [one] = useAppStore.getState().dealerships;
    expect(one.website).toBeUndefined();
    expect(one.websiteSource).toBeUndefined();
    expect(api.saveSession).toHaveBeenCalledTimes(2);
  });

  it("rejects an invalid URL without changing the stored link", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          website: "https://osm.de/",
          websiteSource: "osm",
        } as AnalyzedDealership,
      ],
    });

    const ok = await useAppStore
      .getState()
      .updateDealershipWebsite("one", "javascript:alert(1)", "manual");

    expect(ok).toBe(false);
    expect(useAppStore.getState().dealerships[0].website).toBe(
      "https://osm.de/",
    );
    expect(api.saveSession).not.toHaveBeenCalled();
  });

  it("takes a website found by re-analysis only when none is stored", async () => {
    useAppStore.setState({
      dealerships: [
        { ...firstInput } as AnalyzedDealership,
        {
          ...secondInput,
          website: "https://manual.de/",
          websiteSource: "manual",
        } as AnalyzedDealership,
      ],
    });
    api.analyzeDealership.mockImplementation(
      async (input: AnalyzedDealership) =>
        ({
          ...input,
          website: input.website ?? "https://osm.de/",
          websiteSource: input.websiteSource ?? "osm",
          risk: { overallScore: 10 },
        }) as AnalyzedDealership,
    );

    await useAppStore.getState().reanalyzeDealership("one");
    await useAppStore.getState().reanalyzeDealership("two");

    const [one, two] = useAppStore.getState().dealerships;
    expect(one).toMatchObject({
      website: "https://osm.de/",
      websiteSource: "osm",
    });
    expect(two).toMatchObject({
      website: "https://manual.de/",
      websiteSource: "manual",
    });
  });

  it("keeps a website set while a re-analysis is running", async () => {
    useAppStore.setState({
      dealerships: [{ ...firstInput } as AnalyzedDealership],
    });
    api.analyzeDealership.mockImplementationOnce(async (input) => {
      await useAppStore
        .getState()
        .updateDealershipWebsite("one", "autohaus.de", "manual");
      return { ...input, risk: { overallScore: 10 } } as AnalyzedDealership;
    });

    await useAppStore.getState().reanalyzeDealership("one");

    expect(useAppStore.getState().dealerships[0]).toMatchObject({
      website: "https://autohaus.de/",
      websiteSource: "manual",
    });
  });
});

describe("portfolio import", () => {
  const rows: DealershipInput[] = [
    { ...firstInput, insured: true },
    { ...secondInput, insured: undefined },
  ];

  beforeEach(() => {
    api.saveSession.mockResolvedValue(undefined);
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) =>
        ({ ...input, risk: { overallScore: 10 } }) as AnalyzedDealership,
    );
  });

  it("classifies rows from the file or for the whole portfolio", () => {
    expect(
      applyBusinessClassification(rows, "file").map((r) => r.insured),
    ).toEqual([true, undefined]);
    expect(
      applyBusinessClassification(rows, "existing").map((r) => r.insured),
    ).toEqual([true, true]);
    expect(
      applyBusinessClassification(rows, "new").map((r) => r.insured),
    ).toEqual([false, false]);
  });

  it("saves the current portfolio and imports into a new, named one", async () => {
    const parameters = {
      ...DEFAULT_RISK_PARAMETERS,
      hailFrequencyZone1: 0.5,
    };
    useAppStore.setState({
      sessionId: "old",
      sessionName: "Old portfolio",
      dealerships: [
        { id: "x", name: "Existing", lat: 50, lon: 9 } as AnalyzedDealership,
      ],
      parameters,
    });

    await useAppStore.getState().importPortfolio({
      rows,
      target: "new",
      name: "  Händler Q3  ",
      business: "new",
    });

    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: "old", name: "Old portfolio" }),
    );
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Händler Q3" }),
    );
    const state = useAppStore.getState();
    expect(state.sessionName).toBe("Händler Q3");
    expect(state.parameters.hailFrequencyZone1).toBe(0.5);
    expect(state.dealerships.map((d) => d.id)).toEqual(["one", "two"]);
    expect(state.dealerships.every((d) => d.insured === false)).toBe(true);
  });

  it("renews the book: contract data of matched sites, new sites added", async () => {
    const detection = {
      vehicleCount: 40,
      manualVehicleCount: 42,
      confidence: 0.9,
      model: "yolo",
    };
    useAppStore.setState({
      sessionId: "cur",
      sessionName: "Current",
      dealerships: [
        {
          id: "x",
          name: "Autohaus Alt",
          address: "Ring 2, 04109 Leipzig",
          lat: 50,
          lon: 9,
          assetValue: 1_000_000,
          productLimitEur: 500_000,
          notes: "bleibt",
          detection,
          risk: { overallScore: 10, eal: 100 },
        } as unknown as AnalyzedDealership,
      ],
    });
    api.scoreRisk.mockResolvedValue({ overallScore: 11, eal: 120 });
    api.analyzeDealership.mockImplementation(async (input) => ({
      ...input,
      lat: 51,
      lon: 10,
    }));

    await useAppStore.getState().importPortfolio({
      rows: [
        {
          id: "r1",
          name: "Autohaus Alt GmbH",
          address: "Ring 2, 04109 Leipzig",
          assetValue: 1_200_000,
          productLimitEur: 600_000,
        },
        { id: "r2", name: "Autohaus Neu", lat: 51, lon: 10 },
      ],
      target: "renew",
      name: "ignored",
      business: "file",
      renewMatches: { r1: { existingId: "x", by: "address" } },
    });

    await vi.waitFor(() =>
      expect(useAppStore.getState().dealerships).toHaveLength(2),
    );
    await vi.waitFor(() => expect(api.scoreRisk).toHaveBeenCalled());
    const renewed = useAppStore.getState().dealerships[0];
    expect(renewed.id).toBe("x");
    expect(renewed.name).toBe("Autohaus Alt");
    expect(renewed.productLimitEur).toBe(600_000);
    expect(renewed.assetValue).toBe(1_200_000);
    expect(renewed.notes).toBe("bleibt");
    expect(renewed.detection?.manualVehicleCount).toBe(42);
    expect(renewed.history?.map((h) => [h.field, h.before, h.after])).toEqual([
      ["assetValue", 1_000_000, 1_200_000],
      ["productLimitEur", 500_000, 600_000],
    ]);
    // The declared value moved: rescored on the stored count and boundary.
    expect(api.scoreRisk.mock.calls[0][2]).toBe(1_200_000);
    // The stored count, without boxes (none here), is what was scored.
    expect(api.scoreRisk.mock.calls[0][3]).toEqual(detection);
    await vi.waitFor(() =>
      expect(useAppStore.getState().dealerships[0].risk?.eal).toBe(120),
    );
    expect(useAppStore.getState().dealerships[1].id).toBe("r2");
  });

  it("classifies only the added sites in a renewal (D26)", async () => {
    useAppStore.setState({
      sessionId: "cur",
      sessionName: "Current",
      dealerships: [
        {
          id: "x",
          name: "Autohaus Alt",
          address: "Ring 2, 04109 Leipzig",
          lat: 50,
          lon: 9,
          insured: false,
          productLimitEur: 500_000,
        } as AnalyzedDealership,
      ],
    });
    api.analyzeDealership.mockImplementation(async (input) => ({
      ...input,
      lat: 51,
      lon: 10,
    }));

    await useAppStore.getState().importPortfolio({
      rows: [
        {
          id: "r1",
          name: "Autohaus Alt",
          address: "Ring 2, 04109 Leipzig",
          productLimitEur: 600_000,
        },
        { id: "r2", name: "Autohaus Neu", lat: 51, lon: 10 },
      ],
      target: "renew",
      name: "ignored",
      business: "existing",
      renewMatches: { r1: { existingId: "x", by: "address" } },
    });

    await vi.waitFor(() =>
      expect(useAppStore.getState().dealerships).toHaveLength(2),
    );
    const [renewed, added] = useAppStore.getState().dealerships;
    // The updated site keeps its business type; no history entry for it.
    expect(renewed.insured).toBe(false);
    expect(renewed.productLimitEur).toBe(600_000);
    expect(renewed.history?.map((h) => h.field)).toEqual(["productLimitEur"]);
    // The added site takes the dialog's choice.
    expect(added.insured).toBe(true);
  });

  it("renewal: takes the file's answers and removes only the confirmed sites", async () => {
    useAppStore.setState({
      sessionId: "cur",
      dealerships: [
        { id: "x", name: "Autohaus Alt", lat: 51, lon: 13 },
        { id: "y", name: "Autohaus Weg", lat: 52, lon: 13 },
        { id: "z", name: "Autohaus Rest", lat: 53, lon: 13 },
      ] as AnalyzedDealership[],
    });

    await useAppStore.getState().importPortfolio({
      rows: [
        {
          id: "r1",
          name: "Autohaus Alt",
          deductibleText: "5 %",
          siteAnswers: [
            {
              question: "hailNet",
              value: "yes",
              source: "import",
              at: "2026-12-22T00:00:00Z",
            },
          ],
        },
      ],
      target: "renew",
      name: "ignored",
      business: "file",
      renewMatches: { r1: { existingId: "x", by: "name" } },
      removeIds: ["y"],
    });

    const sites = useAppStore.getState().dealerships;
    expect(sites.map((d) => d.id)).toEqual(["x", "z"]);
    expect(sites[0]).toMatchObject({
      deductibleText: "5 %",
      siteAnswers: [{ question: "hailNet", value: "yes", source: "import" }],
    });
  });

  it("adds to the current portfolio without renaming it", async () => {
    useAppStore.setState({
      sessionId: "cur",
      sessionName: "Current",
      dealerships: [
        { id: "x", name: "Existing", lat: 50, lon: 9 } as AnalyzedDealership,
      ],
    });

    await useAppStore.getState().importPortfolio({
      rows,
      target: "current",
      name: "ignored",
      business: "existing",
    });

    const state = useAppStore.getState();
    expect(state.sessionId).toBe("cur");
    expect(state.sessionName).toBe("Current");
    expect(state.dealerships.map((d) => d.id)).toEqual(["x", "one", "two"]);
    expect(
      state.dealerships.filter((d) => d.id !== "x").every((d) => d.insured),
    ).toBe(true);
  });

  it("filters existing vs. new business, counting unknown as new", () => {
    const portfolio = [
      { ...firstInput, insured: true },
      { ...secondInput, insured: false },
      { ...firstInput, id: "three", insured: undefined },
    ] as AnalyzedDealership[];
    const filters = useAppStore.getState().filters;

    expect(
      applyMetaFilters(portfolio, { ...filters, business: "existing" }).map(
        (d) => d.id,
      ),
    ).toEqual(["one"]);
    expect(
      applyMetaFilters(portfolio, { ...filters, business: "new" }).map(
        (d) => d.id,
      ),
    ).toEqual(["two", "three"]);
  });
});

describe("map focus", () => {
  it("requests a one-off fit to the given locations and clears the selection", () => {
    useAppStore.setState({ selectedId: "one", mapFocusIds: null });

    useAppStore.getState().focusDealerships(["one", "two"]);
    expect(useAppStore.getState().mapFocusIds).toEqual(["one", "two"]);
    expect(useAppStore.getState().selectedId).toBeNull();

    useAppStore.getState().focusDealerships(["one"], 10);
    expect(useAppStore.getState().mapFocusRadiusKm).toBe(10);

    useAppStore.getState().clearMapFocus();
    expect(useAppStore.getState().mapFocusIds).toBeNull();
    expect(useAppStore.getState().mapFocusRadiusKm).toBeNull();
  });
});

describe("rescoring keeps the postcode hail zone", () => {
  it("passes the stored hail zone to scoreRisk on a parameter change", async () => {
    const risk = {
      overallScore: 60,
      perils: [],
      eal: 1,
      computedAt: "2026-10-09T00:00:00.000Z",
    } as unknown as AnalyzedDealership["risk"];
    const dealership: AnalyzedDealership = {
      ...firstInput,
      lat: 51,
      lon: 7,
      hailZone: 4,
      risk,
    };
    useAppStore.setState({ dealerships: [dealership], sessionId: null });
    api.scoreRisk.mockResolvedValue(risk);
    api.saveSession.mockResolvedValue({ ok: true });

    await useAppStore.getState().updateParameters({});

    expect(api.scoreRisk).toHaveBeenCalledTimes(1);
    expect(api.scoreRisk.mock.calls[0].at(-1)).toBe(4);
  });

  it("leaves a location without a result pending on a parameter change", async () => {
    const pending: AnalyzedDealership = { ...firstInput, lat: 51, lon: 7 };
    useAppStore.setState({ dealerships: [pending], sessionId: null });
    api.scoreRisk.mockClear();
    api.saveSession.mockResolvedValue({ ok: true });

    await useAppStore.getState().updateParameters({});

    expect(api.scoreRisk).not.toHaveBeenCalled();
    expect(useAppStore.getState().dealerships[0].risk).toBeUndefined();
  });
});

describe("parameter changes in quick succession", () => {
  it("keeps the risks of the newest values when an older rescore answers last", async () => {
    const scored = (score: number): AnalyzedDealership["risk"] =>
      ({
        overallScore: score,
        perils: [],
        eal: score,
        computedAt: "2026-12-15T00:00:00.000Z",
      }) as unknown as AnalyzedDealership["risk"];
    const dealership: AnalyzedDealership = {
      ...firstInput,
      lat: 51,
      lon: 7,
      risk: scored(1),
    };
    useAppStore.setState({ dealerships: [dealership], sessionId: null });
    api.saveSession.mockResolvedValue({ ok: true });
    let releaseFirst!: (value: unknown) => void;
    api.scoreRisk
      .mockImplementationOnce(
        () => new Promise((resolve) => (releaseFirst = resolve)),
      )
      .mockResolvedValueOnce(scored(2));

    const first = useAppStore
      .getState()
      .updateParameters({ vehicleValueCarEur: 31_000 });
    await useAppStore
      .getState()
      .updateParameters({ vehicleValueCarEur: 32_000 });
    releaseFirst(scored(3));
    await first;

    const state = useAppStore.getState();
    expect(state.parameters.vehicleValueCarEur).toBe(32_000);
    expect(state.dealerships[0].risk?.overallScore).toBe(2);
    expect(state.parametersUpdating).toBe(false);
  });
});

describe("calibration status after a parameter change (AK-3)", () => {
  const calibrated = {
    ...DEFAULT_RISK_PARAMETERS,
    hailCalibrationStatus: "calibrated" as const,
    hailCalibrationSource: "Loss data 2019–2025",
    hailCalibrationDate: "2026-12-01",
  };

  it("makes calibrated λ, p and S own values again once one is changed", async () => {
    useAppStore.setState({
      dealerships: [],
      sessionId: null,
      parameters: calibrated,
    });
    api.saveSession.mockResolvedValue({ ok: true });
    await useAppStore.getState().updateParameters({ hailFrequencyZone6: 0.5 });
    expect(useAppStore.getState().parameters.hailCalibrationStatus).toBe("own");
  });

  it("keeps the status on other changes and on an explicit status", async () => {
    useAppStore.setState({
      dealerships: [],
      sessionId: null,
      parameters: calibrated,
    });
    api.saveSession.mockResolvedValue({ ok: true });
    await useAppStore
      .getState()
      .updateParameters({ vehicleValueCarEur: 31_000 });
    expect(useAppStore.getState().parameters.hailCalibrationStatus).toBe(
      "calibrated",
    );
    // A template or an undo brings its own status along.
    await useAppStore
      .getState()
      .updateParameters({ ...calibrated, hailFrequencyZone6: 0.5 });
    expect(useAppStore.getState().parameters.hailCalibrationStatus).toBe(
      "calibrated",
    );
  });
});

describe("closing the window during a parameter rescore", () => {
  it("waits for the rescore before the close save", async () => {
    useAppStore.setState({ parametersUpdating: true });
    let settled = false;
    const wait = parametersSettled(useAppStore, 1_000).then(
      () => (settled = true),
    );
    await new Promise((r) => setTimeout(r, 5));
    expect(settled).toBe(false);
    useAppStore.setState({ parametersUpdating: false });
    await wait;
    expect(settled).toBe(true);
  });

  it("gives up waiting after the time limit", async () => {
    useAppStore.setState({ parametersUpdating: true });
    await parametersSettled(useAppStore, 5);
    useAppStore.setState({ parametersUpdating: false });
  });
});

describe("imagery prefetch", () => {
  it("loads the next location's tiles while the current one is analysed", async () => {
    const inputs: DealershipInput[] = [1, 2, 3, 4, 5].map((n) => ({
      id: `p${n}`,
      name: `Site ${n}`,
      lat: 50 + n / 10,
      lon: 8,
    }));
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({
        ...input,
        lat: input.lat!,
        lon: input.lon!,
      }),
    );
    await useAppStore.getState().addAndAnalyze(inputs);
    const prefetched = api.prefetchImagery.mock.calls.map(([lat]) => lat);
    // Three run at once; the fourth and fifth are fetched ahead.
    expect(prefetched).toEqual(expect.arrayContaining([50.4, 50.5]));
    expect(prefetched).not.toContain(50.1);
  });
});

describe("adding to a portfolio whose sites count as duplicates", () => {
  it("adds a new location although two analysed lots of one dealer lie close together", async () => {
    const lot = (
      id: string,
      address: string,
      lat: number,
    ): AnalyzedDealership =>
      ({
        id,
        name: "Autohaus Müller",
        address,
        lat,
        lon: 8,
        risk: { overallScore: 1 },
      }) as unknown as AnalyzedDealership;
    useAppStore.setState({
      dealerships: [
        lot("e1", "Hauptstraße 1", 50),
        lot("e2", "Hauptstraße 9", 50.0009),
      ],
    });
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({ ...input, lat: 51, lon: 7 }),
    );

    const skipped = await useAppStore
      .getState()
      .addAndAnalyze([{ id: "n1", name: "Autohaus Weber", lat: 51, lon: 7 }]);

    expect(skipped).toBe(0);
    expect(useAppStore.getState().dealerships.map((d) => d.id)).toEqual([
      "e1",
      "e2",
      "n1",
    ]);
  });
});

describe("change history", () => {
  const boundary = {
    source: "alkis",
    provider: "alkis-vehicle-parcels",
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [7, 51],
          [7.001, 51],
          [7.001, 51.001],
          [7, 51],
        ],
      ],
    },
    areaSqm: 4125.4,
    confidence: 0.75,
  } as AnalyzedDealership["boundary"];

  it("keeps only the most recent entries", () => {
    let d = { ...firstInput, lat: 51, lon: 7 } as AnalyzedDealership;
    for (let i = 0; i < DEALERSHIP_HISTORY_MAX + 5; i += 1) {
      d = withChange(d, { kind: "vehiclesReviewed", to: i });
    }
    expect(d.history).toHaveLength(DEALERSHIP_HISTORY_MAX);
    expect(d.history?.at(-1)?.to).toBe(DEALERSHIP_HISTORY_MAX + 4);
  });

  it("records a confirmed boundary", async () => {
    api.scoreRisk.mockResolvedValue({ overallScore: 10 });
    useAppStore.setState({
      dealerships: [
        { ...firstInput, lat: 51, lon: 7, boundary } as AnalyzedDealership,
      ],
    });
    await useAppStore.getState().confirmBoundary("one");
    const entry = useAppStore.getState().dealerships[0].history?.at(-1);
    expect(entry).toMatchObject({
      kind: "boundaryConfirmed",
      value: "alkis-vehicle-parcels",
      area: 4125,
    });
  });

  it("records a manual vehicle count with the value it replaced", async () => {
    api.scoreRisk.mockResolvedValue({ overallScore: 10 });
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          lat: 51,
          lon: 7,
          detection: { vehicleCount: 42, confidence: 0.8, model: "test" },
        } as AnalyzedDealership,
      ],
    });
    await useAppStore.getState().updateManualVehicleCount("one", 50);
    expect(useAppStore.getState().dealerships[0].history?.at(-1)).toMatchObject(
      {
        kind: "vehicleCountChanged",
        from: 42,
        to: 50,
      },
    );
  });

  it("keeps the history across a re-analysis and adds the run", async () => {
    const earlier = {
      at: "2026-11-01T10:00:00.000Z",
      kind: "boundaryConfirmed" as const,
    };
    const existing = {
      ...firstInput,
      lat: 51,
      lon: 7,
      boundary,
      history: [earlier],
    } as AnalyzedDealership;
    useAppStore.setState({ dealerships: [existing] });
    api.analyzeDealership.mockResolvedValueOnce({
      ...existing,
      history: undefined,
      detection: { vehicleCount: 9, confidence: 0.9, model: "test" },
    } as AnalyzedDealership);
    await useAppStore.getState().reanalyzeDealership("one");
    const history = useAppStore.getState().dealerships[0].history ?? [];
    expect(history[0]).toEqual(earlier);
    expect(history.at(-1)).toMatchObject({ kind: "analyzed", to: 9 });
  });

  it("records a change of business type only when it changes", () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          lat: 51,
          lon: 7,
          insured: false,
        } as AnalyzedDealership,
      ],
    });
    useAppStore.getState().updateDealershipMeta("one", { insured: true });
    useAppStore.getState().updateDealershipMeta("one", { insured: true });
    useAppStore.getState().updateDealershipMeta("one", { group: "Nord" });
    useAppStore.getState().updateDealershipMeta("one", { group: "Nord" });
    const history = useAppStore.getState().dealerships[0].history ?? [];
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      kind: "businessTypeChanged",
      value: "existing",
    });
    // Contract fields go in old → new (limit, deductible, group, …).
    expect(history[1]).toMatchObject({
      kind: "contractChanged",
      field: "group",
      after: "Nord",
    });
    expect(history[1]).not.toHaveProperty("before");
  });

  it("records the underwriter's review decision with its reason", async () => {
    useAppStore.setState({
      dealerships: [
        { ...firstInput, lat: 51, lon: 7 } as AnalyzedDealership,
        { ...secondInput, lat: 52, lon: 8 } as AnalyzedDealership,
      ],
    });
    await useAppStore
      .getState()
      .setReviewDecision(["one", "two"], "conditions", "  Netz bis Mai ");
    await useAppStore
      .getState()
      .setReviewDecision(["one"], "conditions", "Netz bis Mai");
    const [one, two] = useAppStore.getState().dealerships;
    expect(one.review).toMatchObject({
      status: "conditions",
      reason: "Netz bis Mai",
    });
    expect(two.review?.status).toBe("conditions");
    // The same decision again adds no second entry.
    expect(one.history).toHaveLength(1);
    expect(one.history?.[0]).toMatchObject({
      kind: "reviewStatusChanged",
      value: "conditions",
      reason: "Netz bis Mai",
    });
    expect(api.saveSession).toHaveBeenCalled();
  });

  it("records a changed value per vehicle (UW-3)", async () => {
    api.saveSession.mockResolvedValue(undefined);
    useAppStore.setState({
      dealerships: [{ ...firstInput, lat: 51, lon: 7 } as AnalyzedDealership],
    });
    await useAppStore
      .getState()
      .updateDealershipValues("one", { vehicleValueEur: 45_000 });
    const one = useAppStore.getState().dealerships[0];
    expect(one.vehicleValueEur).toBe(45_000);
    expect(one.history).toEqual([
      expect.objectContaining({
        kind: "contractChanged",
        field: "vehicleValueEur",
        after: 45_000,
      }),
    ]);
  });

  it("completes the decision's entry with a reason typed right after (UW-4)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-21T10:00:00.000Z"));
      useAppStore.setState({
        dealerships: [{ ...firstInput, lat: 51, lon: 7 } as AnalyzedDealership],
      });
      const { setReviewDecision } = useAppStore.getState();
      await setReviewDecision(["one"], "conditions", "");
      vi.setSystemTime(new Date("2026-12-21T10:01:00.000Z"));
      await setReviewDecision(["one"], "conditions", "Netz bis Mai");
      let one = useAppStore.getState().dealerships[0];
      expect(one.history).toHaveLength(1);
      expect(one.history?.[0]).toMatchObject({
        at: "2026-12-21T10:01:00.000Z",
        kind: "reviewStatusChanged",
        value: "conditions",
        reason: "Netz bis Mai",
      });
      expect(one.review?.at).toBe("2026-12-21T10:01:00.000Z");

      // A reason changed much later is a change of its own.
      vi.setSystemTime(new Date("2026-12-22T09:00:00.000Z"));
      await setReviewDecision(["one"], "conditions", "Netz bis Juni");
      // A new status is always a new entry.
      await setReviewDecision(["one"], "write", "Netz bis Juni");
      one = useAppStore.getState().dealerships[0];
      expect(one.history?.map((h) => [h.value, h.reason])).toEqual([
        ["conditions", "Netz bis Mai"],
        ["conditions", "Netz bis Juni"],
        ["write", "Netz bis Juni"],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps 500 history entries per site", () => {
    expect(DEALERSHIP_HISTORY_MAX).toBe(500);
  });
});

/** A promise the test settles by hand, to stop work half-way. */
function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("work that finishes after the portfolio changed", () => {
  const square = (
    size: number,
  ): NonNullable<AnalyzedDealership["boundary"]>["polygon"] => ({
    type: "Polygon",
    coordinates: [
      [
        [7, 51],
        [7 + size, 51],
        [7 + size, 51 + size],
        [7, 51 + size],
        [7, 51],
      ],
    ],
  });

  beforeEach(() => {
    useAppStore.setState({
      sessionId: "s1",
      boundaryEditIds: [],
      boundaryHistory: {},
      detectionUpdateIds: [],
      detectionUpdateErrors: {},
      pendingBoundaryDetectionIds: [],
    });
  });

  it("does not put a batch's late results into the portfolio opened meanwhile", async () => {
    const running = deferred<AnalyzedDealership>();
    api.analyzeDealership.mockReturnValueOnce(running.promise);
    const batch = useAppStore.getState().analyzeAll([firstInput]);

    const other = { ...secondInput } as AnalyzedDealership;
    api.loadSession.mockResolvedValueOnce({
      id: "s2",
      name: "Other",
      createdAt: "",
      updatedAt: "",
      dealerships: [other],
    });
    await useAppStore.getState().switchSession("s2");
    expect(useAppStore.getState().analyzing).toBe(false);

    running.resolve({ ...firstInput, risk: { overallScore: 10 } } as never);
    await batch;

    const state = useAppStore.getState();
    expect(state.sessionId).toBe("s2");
    expect(state.dealerships.map((d) => d.id)).toEqual(["two"]);
    expect(state.analyzing).toBe(false);
  });

  it("keeps a location deleted while it is analysed deleted", async () => {
    const running = deferred<AnalyzedDealership>();
    api.analyzeDealership.mockReturnValueOnce(running.promise);
    const batch = useAppStore.getState().addAndAnalyze([firstInput]);
    expect(useAppStore.getState().dealerships.map((d) => d.id)).toEqual([
      "one",
    ]);

    useAppStore.getState().removeDealerships(["one"]);
    expect(useAppStore.getState().pendingAnalysis).toEqual([]);

    running.resolve({ ...firstInput, risk: { overallScore: 10 } } as never);
    await batch;

    expect(useAppStore.getState().dealerships).toEqual([]);
    expect(useAppStore.getState().pendingAnalysis).toEqual([]);
  });

  it("does not offer a deleted location for resuming", () => {
    useAppStore.setState({
      dealerships: [{ ...firstInput } as AnalyzedDealership],
      pendingAnalysis: [firstInput, secondInput],
    });
    useAppStore.getState().removeDealerships(["one"]);
    expect(useAppStore.getState().pendingAnalysis).toEqual([secondInput]);
  });

  it("drops a re-analysis of a location deleted meanwhile", async () => {
    const running = deferred<AnalyzedDealership>();
    useAppStore.setState({
      dealerships: [{ ...firstInput } as AnalyzedDealership],
    });
    api.analyzeDealership.mockReturnValueOnce(running.promise);
    const reanalysis = useAppStore.getState().reanalyzeDealership("one");
    useAppStore.getState().removeDealerships(["one"]);
    running.resolve({ ...firstInput, risk: { overallScore: 10 } } as never);
    await reanalysis;
    expect(useAppStore.getState().dealerships).toEqual([]);
  });

  it("saves a stored portfolio whose last location was deleted before leaving it", async () => {
    useAppStore.setState({ dealerships: [], sessionId: "s1" });
    await useAppStore.getState().newPortfolio();
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: "s1", dealerships: [] }),
    );
  });

  it("keeps a confirmed suggestion through re-analysis", async () => {
    const confirmed = {
      source: "alkis",
      polygon: square(0.001),
      areaSqm: 5_000,
      confidence: 0.7,
      confirmedAt: "2026-11-01T10:00:00.000Z",
    } as AnalyzedDealership["boundary"];
    const existing = {
      ...firstInput,
      boundary: confirmed,
      detection: { vehicleCount: 3, confidence: 0.5, model: "test" },
    } as AnalyzedDealership;
    useAppStore.setState({ dealerships: [existing] });
    api.analyzeDealership.mockResolvedValueOnce({
      ...existing,
      boundary: {
        ...confirmed,
        polygon: square(0.003),
        confirmedAt: undefined,
      },
    } as AnalyzedDealership);
    api.detectVehicles.mockResolvedValueOnce({
      vehicleCount: 4,
      confidence: 0.7,
      model: "test",
    });
    api.scoreRisk.mockResolvedValueOnce({ overallScore: 25 });

    await useAppStore.getState().reanalyzeDealership("one");

    const updated = useAppStore.getState().dealerships[0];
    expect(updated.boundary).toEqual(confirmed);
    expect(updated.detection?.vehicleCount).toBe(4);
  });

  it("counts the vehicles again when the boundary changed during the detection", async () => {
    const first = {
      source: "manual",
      polygon: square(0.001),
      areaSqm: 5_000,
      confidence: 1,
    } as AnalyzedDealership["boundary"];
    const second = { ...first!, polygon: square(0.002), areaSqm: 20_000 };
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          boundary: first,
          detection: { vehicleCount: 3, confidence: 0.5, model: "test" },
        } as AnalyzedDealership,
      ],
      pendingBoundaryDetectionIds: ["one"],
    });
    const firstRun = deferred<AnalyzedDealership["detection"]>();
    api.detectVehicles
      .mockReturnValueOnce(firstRun.promise)
      .mockResolvedValueOnce({
        vehicleCount: 12,
        confidence: 0.8,
        model: "test",
      });
    api.scoreRisk.mockResolvedValue({ overallScore: 30 });

    const update = useAppStore.getState().updateDetectionForBoundary("one");
    useAppStore.getState().updateBoundary("one", second);
    firstRun.resolve({ vehicleCount: 5, confidence: 0.8, model: "test" });
    await update;

    expect(api.detectVehicles).toHaveBeenCalledTimes(2);
    expect(api.detectVehicles).toHaveBeenLastCalledWith(
      51,
      7,
      second,
      expect.anything(),
      undefined,
      undefined,
    );
    const state = useAppStore.getState();
    expect(state.dealerships[0].detection?.vehicleCount).toBe(12);
    expect(state.pendingBoundaryDetectionIds).toEqual([]);
  });
});

describe("counting on the image the map shows", () => {
  const version = { release: 22869, publishedAt: "2025-03-27" };
  const pinnedImagery = {
    mode: "auto",
    reason: "pinned-version",
    chosen: {
      id: "wayback:22869:z20",
      kind: "esri-wayback",
      label: "Esri Wayback 2025-03-27",
      capturedAt: "2024-06-01",
      dateSource: "esri-wayback-metadata",
      resolutionM: 0.15,
      zoom: 20,
      attribution: "",
      wayback: version,
    },
    candidates: [],
    toleranceDays: 183,
    resolvedAt: "2026-11-22T00:00:00Z",
  } as NonNullable<NonNullable<AnalyzedDealership["detection"]>["imagery"]>;
  const boundary = {
    source: "alkis",
    polygon: {
      type: "Polygon",
      coordinates: [
        [
          [7, 51],
          [7.001, 51],
          [7.001, 51.001],
          [7, 51],
        ],
      ],
    },
    areaSqm: 5_000,
    confidence: 0.8,
  } as AnalyzedDealership["boundary"];
  const timeline = {
    counts: [
      { candidateId: "a", capturedAt: "2024-06-01", vehicleCount: 30 },
      { candidateId: "b", capturedAt: "2020-07-01", vehicleCount: 20 },
    ],
    median: 25,
    min: 20,
    max: 30,
  };

  it("replaces the count with the one on the chosen version, keeping the manual count and the counts over time", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          boundary,
          detection: {
            vehicleCount: 12,
            confidence: 0.5,
            model: "test",
            manualVehicleCount: 15,
            timeline,
          },
        } as AnalyzedDealership,
      ],
    });
    api.detectVehicles.mockResolvedValue({
      vehicleCount: 31,
      confidence: 0.8,
      model: "test",
      imagery: pinnedImagery,
    });
    api.scoreRisk.mockResolvedValue({ overallScore: 30 });
    api.saveSession.mockResolvedValue(undefined);

    const result = await useAppStore
      .getState()
      .countVehiclesOnImage("one", version);

    expect(result).toMatchObject({ from: 12, to: 31, roofRemoved: null });
    expect(api.detectVehicles).toHaveBeenLastCalledWith(
      51,
      7,
      boundary,
      expect.anything(),
      version,
      undefined,
    );
    const state = useAppStore.getState();
    const detection = state.dealerships[0].detection;
    expect(detection).toMatchObject({
      vehicleCount: 31,
      manualVehicleCount: 15,
      timeline,
      imagery: { reason: "pinned-version" },
    });
    expect(state.dealerships[0].risk).toEqual({ overallScore: 30 });
    expect(state.detectionUpdateIds).toEqual([]);
    // The replaced count stays traceable (UW-5): old → new and the image.
    expect(state.dealerships[0].history).toEqual([
      expect.objectContaining({
        kind: "vehicleCountChanged",
        value: "imagery",
        from: 12,
        to: 31,
        imageDate: "2024-06-01",
      }),
    ]);
  });

  it("reports the hail EAL change and the roof mask, and undoes the count", async () => {
    const before = {
      vehicleCount: 6,
      confidence: 0.6,
      model: "test",
    };
    const oldRisk = {
      overallScore: 20,
      eal: 125,
      ealBreakdown: { hailDetail: { vehicleSource: "detected" } },
    };
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          boundary,
          detection: before,
          risk: oldRisk,
        } as unknown as AnalyzedDealership,
      ],
    });
    api.detectVehicles.mockResolvedValue({
      vehicleCount: 0,
      confidence: 0,
      model: "test",
      imagery: pinnedImagery,
      roofMask: { sources: "ALKIS buildings HE", removed: 38 },
    });
    // No vehicles, no EAL basis.
    api.scoreRisk.mockResolvedValue({
      overallScore: 10,
      eal: 0,
      ealBreakdown: { hailDetail: { vehicleSource: "none" } },
    });
    api.saveSession.mockResolvedValue(undefined);

    const result = await useAppStore
      .getState()
      .countVehiclesOnImage("one", version);

    expect(result).toMatchObject({
      from: 6,
      to: 0,
      ealBefore: 125,
      ealAfter: null,
      roofRemoved: 38,
    });
    expect(useAppStore.getState().dealerships[0].detection?.vehicleCount).toBe(
      0,
    );

    if ("skipped" in result) throw new Error("count was not stored");
    const undone = await useAppStore
      .getState()
      .restoreVehicleCount("one", result.previous);

    expect(undone).toBe(true);
    const restored = useAppStore.getState().dealerships[0];
    expect(restored.detection).toEqual(before);
    expect(restored.risk).toEqual(oldRisk);
    // Both the recount and its undo are in the history (UW-5).
    expect(
      restored.history?.map((h) => [h.kind, h.value, h.from, h.to]),
    ).toEqual([
      ["vehicleCountChanged", "imagery", 6, 0],
      ["vehicleCountChanged", "imagery", 0, 6],
    ]);
    expect(restored.history?.[0].imageDate).toBe("2024-06-01");
    expect(restored.history?.[1]).not.toHaveProperty("imageDate");
  });

  it("logs no recount when count and image stay the same", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          boundary,
          detection: {
            vehicleCount: 31,
            confidence: 0.8,
            model: "test",
            imagery: pinnedImagery,
          },
        } as AnalyzedDealership,
      ],
    });
    api.detectVehicles.mockResolvedValue({
      vehicleCount: 31,
      confidence: 0.8,
      model: "test",
      imagery: pinnedImagery,
    });
    api.scoreRisk.mockResolvedValue({ overallScore: 30 });
    api.saveSession.mockResolvedValue(undefined);
    await useAppStore.getState().countVehiclesOnImage("one", version);
    expect(useAppStore.getState().dealerships[0].history).toBeUndefined();
  });

  it("does not undo a count once the boundary changed", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          boundary: { ...boundary!, areaSqm: 9_000 },
          detection: { vehicleCount: 3, confidence: 0.5, model: "test" },
        } as AnalyzedDealership,
      ],
    });
    const undone = await useAppStore.getState().restoreVehicleCount("one", {
      detection: { vehicleCount: 6, confidence: 0.6, model: "test" },
      risk: undefined,
      boundary,
    });
    expect(undone).toBe(false);
    expect(useAppStore.getState().dealerships[0].detection?.vehicleCount).toBe(
      3,
    );
  });

  it("recounts a boundary edit on the version the count was moved to", async () => {
    useAppStore.setState({
      dealerships: [
        {
          ...firstInput,
          boundary,
          detection: {
            vehicleCount: 31,
            confidence: 0.8,
            model: "test",
            imagery: pinnedImagery,
          },
        } as AnalyzedDealership,
      ],
    });
    api.detectVehicles.mockResolvedValue({
      vehicleCount: 29,
      confidence: 0.8,
      model: "test",
    });
    api.scoreRisk.mockResolvedValue({ overallScore: 30 });

    await useAppStore.getState().updateDetectionForBoundary("one");

    expect(api.detectVehicles).toHaveBeenLastCalledWith(
      51,
      7,
      boundary,
      expect.anything(),
      { ...version, zoom: 20 },
      undefined,
    );
  });
});

describe("importing into the empty start portfolio", () => {
  it("takes the dialog's name and saves the rows before the analysis ends", async () => {
    api.saveSession.mockResolvedValue(undefined);
    let release: () => void = () => undefined;
    api.analyzeDealership.mockImplementation(
      (input: DealershipInput) =>
        new Promise((resolve) => {
          release = () => resolve({ ...input, risk: { overallScore: 20 } });
        }),
    );
    useAppStore.setState({
      sessionId: null,
      sessionName: DEFAULT_PORTFOLIO_NAME,
    });

    const run = useAppStore.getState().importPortfolio({
      rows: [firstInput],
      target: "current",
      name: "  dealers_10  ",
      business: "existing",
    });
    // Saved while the analysis is still running: closing the app now keeps
    // the row and its pending queue for "resume analysis".
    await vi.waitFor(() => expect(api.saveSession).toHaveBeenCalled());
    expect(api.saveSession.mock.calls[0][0]).toMatchObject({
      name: "dealers_10",
      dealerships: [expect.objectContaining({ id: "one" })],
      pendingAnalysis: [expect.objectContaining({ id: "one" })],
    });
    expect(useAppStore.getState().sessionName).toBe("dealers_10");
    release();
    await run;
  });

  it("keeps the name of a current portfolio that already has rows", async () => {
    api.saveSession.mockResolvedValue(undefined);
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({
        ...input,
        risk: { overallScore: 20 },
      }),
    );
    useAppStore.setState({
      sessionId: "s1",
      sessionName: "Bestand Nord",
      dealerships: [{ ...secondInput } as AnalyzedDealership],
    });

    await useAppStore.getState().importPortfolio({
      rows: [firstInput],
      target: "current",
      name: "dealers_10",
      business: "existing",
    });

    expect(useAppStore.getState().sessionName).toBe("Bestand Nord");
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Bestand Nord" }),
    );
  });
});

describe("saving only what changed", () => {
  it("does not re-save a portfolio that is unchanged since it was loaded", async () => {
    api.saveSession.mockResolvedValue(undefined);
    api.loadSession.mockResolvedValueOnce({
      id: "loaded",
      name: "Geladen",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      dealerships: [{ ...firstInput } as AnalyzedDealership],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    useAppStore.setState({ sessionId: null, dealerships: [] });
    await useAppStore.getState().switchSession("loaded");

    // Switching away (or an idle autosave) leaves its timestamp alone…
    await useAppStore.getState().saveSessionIfChanged();
    expect(api.saveSession).not.toHaveBeenCalled();

    // …but any change is saved.
    useAppStore.getState().setSessionName("Umbenannt");
    await useAppStore.getState().saveSessionIfChanged();
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ id: "loaded", name: "Umbenannt" }),
    );
  });

  it("records a failed save and clears it on the next success", async () => {
    useAppStore.setState({
      sessionId: null,
      saveError: null,
      dealerships: [{ ...firstInput } as AnalyzedDealership],
    });
    api.saveSession.mockRejectedValueOnce(new Error("disk full"));
    await expect(useAppStore.getState().saveSession()).rejects.toThrow(
      "disk full",
    );
    expect(useAppStore.getState().saveError).toBe("disk full");

    api.saveSession.mockResolvedValue(undefined);
    await useAppStore.getState().saveSession();
    expect(useAppStore.getState().saveError).toBeNull();
  });

  it("always saves a portfolio that was never saved", async () => {
    api.saveSession.mockResolvedValue(undefined);
    useAppStore.setState({
      sessionId: null,
      dealerships: [{ ...firstInput } as AnalyzedDealership],
    });
    await useAppStore.getState().saveSessionIfChanged();
    expect(api.saveSession).toHaveBeenCalledTimes(1);
  });

  it("sends only the locations that changed after a full save", async () => {
    const one = { ...firstInput } as AnalyzedDealership;
    const two = { ...secondInput } as AnalyzedDealership;
    useAppStore.setState({ sessionId: "inc", dealerships: [one, two] });
    api.saveSession.mockResolvedValue({ ok: true, revision: 3 });
    await useAppStore.getState().saveSession();
    expect(api.saveSession).toHaveBeenCalledTimes(1);

    const changed = { ...two, notes: "Dach geprüft" };
    useAppStore.setState({ dealerships: [one, changed] });
    api.saveSessionChanges.mockResolvedValueOnce({ ok: true, revision: 4 });
    await useAppStore.getState().saveSession();
    expect(api.saveSession).toHaveBeenCalledTimes(1);
    const [changes] = api.saveSessionChanges.mock.calls[0] as unknown as [
      { baseRevision: number; order: string[]; upserts: { id: string }[] },
    ];
    expect(changes.baseRevision).toBe(3);
    expect(changes.order).toEqual(["one", "two"]);
    expect(changes.upserts.map((d) => d.id)).toEqual(["two"]);

    // Refused (another save came in between): the whole portfolio follows.
    useAppStore.setState({ dealerships: [one] });
    api.saveSessionChanges.mockResolvedValueOnce({ ok: false });
    api.saveSession.mockResolvedValue(undefined);
    await useAppStore.getState().saveSession();
    expect(api.saveSession).toHaveBeenCalledTimes(2);
  });
});

describe("changesSince", () => {
  const a = { id: "a", name: "A", lat: 1, lon: 1 } as AnalyzedDealership;
  const b = { id: "b", name: "B", lat: 1, lon: 1 } as AnalyzedDealership;
  const session = (dealerships: AnalyzedDealership[]): Session => ({
    id: "s",
    name: "S",
    createdAt: "",
    updatedAt: "",
    dealerships,
  });

  it("lists added, changed and removed locations", () => {
    const base = {
      revision: 1,
      sites: new Map([
        ["a", a],
        ["b", b],
      ]),
    };
    const c = { ...a, id: "c" };
    const changes = changesSince(base, session([{ ...a }, c]));
    expect(changes?.upserts.map((d) => d.id)).toEqual(["a", "c"]);
    expect(changes?.removed).toEqual(["b"]);
    expect(changes?.session).not.toHaveProperty("dealerships");
  });

  it("asks for a full save when ids repeat", () => {
    expect(
      changesSince({ revision: 1, sites: new Map() }, session([a, { ...a }])),
    ).toBeNull();
  });
});

describe("batch analysis in the main process", () => {
  it("takes over the results of a running job after a reload", async () => {
    api.saveSession.mockResolvedValue(undefined);
    const waiting = new Map<string, () => void>();
    const release = (id: string): void => waiting.get(id)?.();
    api.analyzeDealership.mockImplementation(
      (input: DealershipInput) =>
        new Promise((resolve) => {
          waiting.set(input.id, () =>
            resolve({ ...input, risk: { overallScore: 5 } }),
          );
        }),
    );
    // A job of this portfolio that main kept running while the window
    // reloaded: one site finished before the window came back.
    const job = jobs.start({
      sessionId: "reloaded",
      inputs: [firstInput, secondInput],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    release("one");
    await vi.waitFor(() =>
      expect(jobs.state("reloaded").outcomes).toHaveLength(1),
    );
    // The reloaded window opens the saved portfolio (both rows queued).
    useAppStore.setState({
      sessionId: "reloaded",
      pendingAnalysis: [firstInput, secondInput],
      dealerships: [],
    });
    await useAppStore.getState().attachAnalysisJob();
    expect(useAppStore.getState().dealerships.map((d) => d.id)).toEqual([
      "one",
    ]);
    expect(useAppStore.getState().analyzing).toBe(true);
    expect(useAppStore.getState().progress).toMatchObject({
      done: 1,
      total: 2,
    });
    // The rest arrives live and ends the run.
    release("two");
    await vi.waitFor(() =>
      expect(useAppStore.getState().analyzing).toBe(false),
    );
    expect(useAppStore.getState().pendingAnalysis).toEqual([]);
    expect(useAppStore.getState().dealerships).toHaveLength(2);
    // Stored outcomes are acknowledged, so main forgets them.
    await vi.waitFor(() => expect(jobs.state("reloaded").outcomes).toEqual([]));
    expect(api.acknowledgeAnalysisJob).toHaveBeenCalledWith(
      job.jobId,
      expect.arrayContaining(["two"]),
    );
  });

  it("rescores a parameter change in one call, without boxes or outlines", async () => {
    api.saveSession.mockResolvedValue(undefined);
    api.scoreRisk.mockResolvedValue({ overallScore: 7, eal: 1 });
    const analysed = (id: string): AnalyzedDealership =>
      ({
        ...firstInput,
        id,
        detection: {
          vehicleCount: 1,
          confidence: 1,
          model: "m",
          boxes: [{ x: 0, y: 0, w: 1, h: 1, score: 1, cls: "car" }],
        },
        boundary: {
          source: "osm",
          polygon: { type: "Polygon", coordinates: [] },
          areaSqm: 100,
          confidence: 1,
        },
        risk: { overallScore: 1 },
      }) as unknown as AnalyzedDealership;
    useAppStore.setState({
      dealerships: [analysed("a"), analysed("b"), firstInput as never],
    });
    await useAppStore
      .getState()
      .updateParameters({ vehicleValueCarEur: 31_000 });
    expect(api.scoreSites).toHaveBeenCalledTimes(1);
    const { sites } = api.scoreSites.mock.calls[0][0];
    expect(sites.map((x) => x.id)).toEqual(["a", "b"]);
    expect(sites[0].detection).not.toHaveProperty("boxes");
    expect(sites[0].boundary).not.toHaveProperty("polygon");
    expect(
      useAppStore.getState().dealerships.map((d) => d.risk?.overallScore),
    ).toEqual([7, 7, undefined]);
  });
});

describe("re-analysis as a job in the main process", () => {
  const manualBoundary = {
    source: "manual",
    areaSqm: 900,
    confidence: 1,
  } as AnalyzedDealership["boundary"];
  const earlier = {
    at: "2026-11-01T10:00:00.000Z",
    kind: "boundaryConfirmed" as const,
  };
  const review = {
    status: "write",
    at: "2026-11-02T10:00:00.000Z",
  } as AnalyzedDealership["review"];
  const handCounts: NonNullable<AnalyzedDealership["handCounts"]> = [
    {
      key: "wayback-2021",
      capturedAt: "2021-05-01",
      detector: 10,
      truth: 18,
      countedAt: "2026-11-04T10:00:00Z",
    },
  ];
  const boundaryPeriods: NonNullable<AnalyzedDealership["boundaryPeriods"]> = [
    {
      until: "2019-01-01",
      polygon: {
        type: "Polygon",
        coordinates: [
          [
            [7, 51],
            [7.001, 51],
            [7.001, 51.001],
            [7, 51],
          ],
        ],
      },
      areaSqm: 700,
      createdAt: "2026-11-05T10:00:00Z",
    },
  ];
  // Describes the stored result: its basedOn is that risk's computedAt.
  const commentary: NonNullable<AnalyzedDealership["aiCommentary"]> = {
    sentences: ["Hail zone 3, about 6 vehicles."],
    model: "test-model",
    promptId: "evidenceMemo@1",
    createdAt: "2026-11-06T10:00:00Z",
    basedOn: "old",
    approvedAt: "2026-11-06T10:05:00Z",
  };
  const stored = (): AnalyzedDealership[] => [
    {
      ...firstInput,
      boundary: manualBoundary,
      detection: {
        vehicleCount: 3,
        confidence: 0.5,
        model: "m",
        manualVehicleCount: 6,
        boxes: [{ x: 0, y: 0, w: 1, h: 1, score: 1 }],
      },
      notes: "Gate locked at night",
      review,
      history: [earlier],
      siteAnswers: [
        {
          question: "hailNet",
          value: "yes",
          source: "underwriter",
          at: "2026-11-03T10:00:00Z",
        },
      ],
      website: "https://manual.de/",
      websiteSource: "manual",
      risk: { overallScore: 1, computedAt: "old" },
      handCounts,
      boundaryPeriods,
      aiCommentary: commentary,
    } as AnalyzedDealership,
    {
      ...secondInput,
      detection: { vehicleCount: 2, confidence: 0.5, model: "m" },
      risk: { overallScore: 2, computedAt: "old" },
    } as AnalyzedDealership,
  ];

  beforeEach(() => {
    api.saveSession.mockResolvedValue(undefined);
  });

  it("re-analyses through the job and keeps corrections, notes, review, answers and history", async () => {
    useAppStore.setState({ dealerships: stored(), sessionId: "re" });
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({
        ...input,
        boundary: { source: "osm", areaSqm: 4_000, confidence: 0.5 },
        detection: { vehicleCount: 30, confidence: 0.9, model: "m" },
        website: "https://found.de/",
        websiteSource: "osm",
        risk: { overallScore: 9, computedAt: `fresh-${input.id}` },
      }),
    );
    api.detectVehicles.mockResolvedValue({
      vehicleCount: 4,
      confidence: 0.7,
      model: "m",
    });
    api.scoreRisk.mockResolvedValue({ overallScore: 5, computedAt: "kept" });

    await useAppStore.getState().reanalyzeDealerships(["one", "two"]);

    // Only input fields travel: no boxes, outline or risk.
    const sent = api.analyzeDealership.mock.calls.map(
      ([input]) => input as Record<string, unknown>,
    );
    expect(sent.map((input) => input.id)).toEqual(["one", "two"]);
    for (const input of sent) {
      expect(input).not.toHaveProperty("detection");
      expect(input).not.toHaveProperty("boundary");
    }
    const [one, two] = useAppStore.getState().dealerships;
    expect(one.boundary).toEqual(manualBoundary);
    expect(one.detection).toMatchObject({
      vehicleCount: 4,
      manualVehicleCount: 6,
    });
    expect(one.risk?.computedAt).toBe("kept");
    expect(one).toMatchObject({
      notes: "Gate locked at night",
      review,
      website: "https://manual.de/",
      websiteSource: "manual",
    });
    expect(one.siteAnswers).toHaveLength(1);
    // The user's hand counts and earlier outlines stay; the commentary
    // stays stored but no longer describes the new result.
    expect(one.handCounts).toEqual(handCounts);
    expect(one.boundaryPeriods).toEqual(boundaryPeriods);
    expect(one.aiCommentary).toEqual(commentary);
    expect(aiCommentaryStatus(one)).toBe("outdated");
    expect(one.history?.[0]).toEqual(earlier);
    expect(one.history?.at(-1)?.kind).toBe("analyzed");
    // A site without corrections takes the run as it is.
    expect(two.detection?.vehicleCount).toBe(30);
    expect(two.risk?.computedAt).toBe("fresh-two");
    expect(two.website).toBe("https://found.de/");
    const state = useAppStore.getState();
    expect(state.analyzing).toBe(false);
    expect(state.pendingAnalysis).toEqual([]);
    expect(state.progress).toMatchObject({ done: 2, total: 2 });
    expect(api.saveSession).toHaveBeenCalled();
  });

  it("stops on cancel; stored sites keep their results", async () => {
    useAppStore.setState({ dealerships: stored(), sessionId: "re" });
    const slow = async (
      input: DealershipInput,
    ): Promise<AnalyzedDealership> => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ...input, risk: { overallScore: 9 } } as AnalyzedDealership;
    };
    api.analyzeDealership.mockImplementation(slow);
    api.analyzeDealership.mockImplementationOnce(
      async (input: DealershipInput) => {
        useAppStore.getState().cancelAnalysis();
        return slow(input);
      },
    );

    await useAppStore.getState().reanalyzeDealerships(["one", "two"]);

    const state = useAppStore.getState();
    expect(state.dealerships.map((d) => d.risk?.computedAt)).toEqual([
      "old",
      "old",
    ]);
    expect(state.analyzing).toBe(false);
    expect(state.analysisCancelRequested).toBe(false);
    // Nothing is queued for "resume": the sites were analysed before.
    expect(state.pendingAnalysis).toEqual([]);
  });

  it("shows a failed re-analysis on the site and keeps it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    useAppStore.setState({ dealerships: stored(), sessionId: "re" });
    api.analyzeDealership.mockRejectedValue(new Error("imagery down"));

    await useAppStore.getState().reanalyzeDealerships(["two"]);

    const state = useAppStore.getState();
    expect(state.analysisErrors).toEqual({ two: "imagery down" });
    expect(state.failedInputs).toEqual({});
    expect(state.dealerships[1].risk?.computedAt).toBe("old");
  });

  it("keeps the previous count and risk when the recount on the kept boundary fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    useAppStore.setState({ dealerships: stored(), sessionId: "re" });
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({
        ...input,
        detection: { vehicleCount: 30, confidence: 0.9, model: "m" },
        risk: { overallScore: 9, computedAt: "fresh" },
      }),
    );
    api.detectVehicles.mockRejectedValue(new Error("no model"));

    await useAppStore.getState().reanalyzeDealerships(["one"]);

    const [one] = useAppStore.getState().dealerships;
    expect(one.boundary).toEqual(manualBoundary);
    expect(one.detection?.vehicleCount).toBe(3);
    expect(one.risk?.computedAt).toBe("old");
    expect(useAppStore.getState().analysisErrors.one).toBe("no model");
    // The kept risk is the one the commentary describes.
    expect(aiCommentaryStatus(one)).toBe("current");
    expect(one.handCounts).toEqual(handCounts);
  });

  it("re-analyses a stored site whose re-analysis failed when retried", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    useAppStore.setState({
      dealerships: stored(),
      sessionId: "re",
      analysisErrors: { one: "imagery down" },
    });
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({
        ...input,
        risk: { overallScore: 9, computedAt: "fresh" },
      }),
    );
    api.detectVehicles.mockResolvedValue({
      vehicleCount: 4,
      confidence: 0.7,
      model: "m",
    });
    api.scoreRisk.mockResolvedValue({ overallScore: 5, computedAt: "kept" });

    await useAppStore.getState().retryFailedAnalyses();

    const [one] = useAppStore.getState().dealerships;
    expect(one.boundary).toEqual(manualBoundary);
    expect(one.notes).toBe("Gate locked at night");
    expect(useAppStore.getState().analysisErrors).toEqual({});
    expect(useAppStore.getState().pendingAnalysis).toEqual([]);
  });

  it("keeps hand counts, earlier outlines and the commentary on a single-site re-analysis", async () => {
    useAppStore.setState({ dealerships: stored(), sessionId: "re" });
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({
        ...input,
        risk: { overallScore: 9, computedAt: "fresh" },
      }),
    );
    api.detectVehicles.mockResolvedValue({
      vehicleCount: 4,
      confidence: 0.7,
      model: "m",
    });
    api.scoreRisk.mockResolvedValue({ overallScore: 5, computedAt: "kept" });

    await useAppStore.getState().reanalyzeDealership("one");

    const [one] = useAppStore.getState().dealerships;
    expect(one.handCounts).toEqual(handCounts);
    expect(one.boundaryPeriods).toEqual(boundaryPeriods);
    expect(one.aiCommentary).toEqual(commentary);
    expect(aiCommentaryStatus(one)).toBe("outdated");
    // The report prints only a commentary that describes the result.
    expect(reportCommentary(one)).toBeNull();
  });

  it("takes over the re-analysis results after a reload, each once", async () => {
    api.analyzeDealership.mockImplementation(
      async (input: DealershipInput) => ({
        ...input,
        risk: { overallScore: 9, computedAt: `fresh-${input.id}` },
      }),
    );
    // The job ran on while the window reloaded.
    jobs.start({
      sessionId: "re-reloaded",
      inputs: [],
      reanalyze: [
        { input: secondInput, keep: {} },
        { input: { ...firstInput, id: "gone" }, keep: {} },
      ],
      parameters: DEFAULT_RISK_PARAMETERS,
    });
    await vi.waitFor(() =>
      expect(jobs.state("re-reloaded").job?.state).toBe("done"),
    );
    useAppStore.setState({ dealerships: stored(), sessionId: "re-reloaded" });

    // Two attaches before the first acknowledgement arrived.
    await useAppStore.getState().attachAnalysisJob();
    await useAppStore.getState().attachAnalysisJob();

    const state = useAppStore.getState();
    // A site deleted before the reload stays deleted.
    expect(state.dealerships.map((d) => d.id)).toEqual(["one", "two"]);
    const two = state.dealerships[1];
    expect(two.risk?.computedAt).toBe("fresh-two");
    expect(two.history?.filter((h) => h.kind === "analyzed")).toHaveLength(1);
    await vi.waitFor(() =>
      expect(jobs.state("re-reloaded").outcomes).toEqual([]),
    );
  });
});

describe("a parameter change while a batch analysis runs (DEV-13)", () => {
  it("rescores a site that finished with the parameters it started with", async () => {
    const { riskParametersId } = await import("@shared/risk-parameters-id");
    const riskWith = (p: RiskParameters): AnalyzedDealership["risk"] =>
      ({
        overallScore: 10,
        perils: [],
        eal: 10 * p.vehicleValueCarEur,
        parametersId: riskParametersId(p),
        computedAt: "2026-12-21T00:00:00.000Z",
      }) as unknown as AnalyzedDealership["risk"];
    useAppStore.setState({
      dealerships: [],
      parameters: DEFAULT_RISK_PARAMETERS,
      sessionId: null,
    });
    api.saveSession.mockResolvedValue({ ok: true });
    let finish!: (site: AnalyzedDealership) => void;
    api.analyzeDealership.mockImplementationOnce(
      (input: DealershipInput) =>
        new Promise<AnalyzedDealership>((resolve) => {
          // The site started with the defaults.
          finish = (site) => resolve({ ...input, ...site });
        }),
    );
    api.scoreRisk.mockImplementation(async (...args: unknown[]) =>
      riskWith(args[5] as RiskParameters),
    );
    const batch = useAppStore.getState().analyzeAll([firstInput]);
    await vi.waitFor(() => expect(api.analyzeDealership).toHaveBeenCalled());
    // Changed while the site is in flight: the rescore does not reach it.
    await useAppStore
      .getState()
      .updateParameters({ vehicleValueCarEur: 50_000 });
    finish({
      ...firstInput,
      risk: riskWith(DEFAULT_RISK_PARAMETERS),
    } as AnalyzedDealership);
    await batch;
    await vi.waitFor(() =>
      expect(useAppStore.getState().dealerships[0]?.risk?.eal).toBe(500_000),
    );
    expect(useAppStore.getState().dealerships[0].risk?.parametersId).toBe(
      riskParametersId(useAppStore.getState().parameters),
    );
  });
});

describe("proposed changes", () => {
  const site = {
    ...firstInput,
    deductibleEur: 1000,
    risk: { overallScore: 20, perils: [], computedAt: "2026-12-01T00:00:00Z" },
  } as unknown as AnalyzedDealership;
  const make = (
    id: string,
    change: ProposalChange,
    extra: Partial<Proposal> = {},
  ): Proposal => ({
    id,
    siteId: "one",
    at: "2026-12-02T00:00:00Z",
    source: "ai",
    change,
    basis: proposalBasis(change, site),
    status: "open",
    ...extra,
  });
  const deductible = (value: number): ProposalChange => ({
    kind: "contract",
    field: "deductibleEur",
    value,
  });
  const store = useAppStore.getState;
  const status = (id: string): string | undefined =>
    store().proposals.find((p) => p.id === id)?.status;

  beforeEach(() => {
    api.saveSession.mockResolvedValue(undefined);
    useAppStore.setState({ dealerships: [site], proposals: [], runs: [] });
  });

  it("change nothing until they are accepted, and can be undone", async () => {
    await store().addProposals([
      make("p", deductible(500), { runId: "run-1" }),
    ]);
    expect(store().dealerships[0].deductibleEur).toBe(1000);

    const result = await store().acceptProposals(["p"]);
    expect(result).toEqual({ accepted: 1, failed: {} });
    expect(store().dealerships[0].deductibleEur).toBe(500);
    // The history says where the value came from.
    expect(store().dealerships[0].history?.at(-1)).toMatchObject({
      origin: "ai",
      proposalId: "p",
      runId: "run-1",
    });

    expect(await store().undoProposals(["p"])).toEqual({
      undone: 1,
      failed: {},
    });
    expect(store().dealerships[0].deductibleEur).toBe(1000);
    expect(status("p")).toBe("undone");
  });

  it("does not overwrite a value corrected since", async () => {
    await store().addProposals([make("p", deductible(500))]);
    store().updateDealershipMeta("one", { deductibleEur: 750 });
    expect(await store().acceptProposals(["p"])).toEqual({
      accepted: 0,
      failed: { p: "stale" },
    });
    expect(store().dealerships[0].deductibleEur).toBe(750);
    expect(status("p")).toBe("open");
  });

  it("does not undo over a newer correction", async () => {
    await store().addProposals([make("p", deductible(500))]);
    await store().acceptProposals(["p"]);
    store().updateDealershipMeta("one", { deductibleEur: 900 });
    expect(await store().undoProposals(["p"])).toEqual({
      undone: 0,
      failed: { p: "stale" },
    });
    expect(store().dealerships[0].deductibleEur).toBe(900);
  });

  it("stay rejected", async () => {
    await store().addProposals([make("p", deductible(500))]);
    await store().rejectProposals(["p"]);
    expect(status("p")).toBe("rejected");
    expect(await store().addProposals([make("q", deductible(500))])).toBe(0);
  });

  it("give a row its place, and undoing puts it back among the unlocated", async () => {
    const row: DealershipInput = {
      id: "row",
      name: "Autohaus Zeile",
      address: "Alt 1",
      contractId: "V-9",
    };
    useAppStore.setState({ pendingAnalysis: [row] });
    const change: ProposalChange = {
      kind: "address",
      address: "Neu 1, 80331 München",
      lat: 48,
      lon: 11,
      exact: true,
    };
    api.analyzeDealership.mockImplementationOnce(async (input) => ({
      ...input,
      risk: { overallScore: 10, perils: [] },
    }));
    await store().addProposals([
      make("p", change, {
        siteId: "row",
        source: "rule",
        basis: proposalBasis(change, row),
      }),
    ]);
    await store().acceptProposals(["p"]);
    await vi.waitFor(() =>
      expect(
        store().dealerships.find((d) => d.id === "row")?.risk,
      ).toBeDefined(),
    );
    await vi.waitFor(() => expect(store().analyzing).toBe(false));
    expect(store().dealerships.find((d) => d.id === "row")).toMatchObject({
      lat: 48,
      contractId: "V-9",
    });

    await store().undoProposals(["p"]);
    expect(store().dealerships.map((d) => d.id)).toEqual(["one"]);
    expect(store().pendingAnalysis).toMatchObject([
      { id: "row", address: "Alt 1", contractId: "V-9" },
    ]);
    expect(store().pendingAnalysis[0].lat).toBeUndefined();
  });

  it("ends a paused run only when the user says so", async () => {
    store().recordRun({
      id: "r",
      kind: "screening",
      status: "paused",
      startedAt: "",
      updatedAt: "",
      startedBy: "person",
      ai: true,
      done: 1,
      total: 2,
      usage: NO_USAGE,
    });
    await store().dismissRun("r");
    expect(store().runs[0]).toMatchObject({ id: "r", status: "finished" });
  });
});
