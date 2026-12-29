/**
 * Results computed with old parameters or old inputs must not be mixed
 * silently with new ones (review 2026-12-21: KR-4, KR-5, DEV-5, DEV-6,
 * DEV-7, DEV-13).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AnalyzedDealership,
  DetectionResult,
  RiskParameters,
} from "@shared/types";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import { siteRiskParameters } from "@shared/risk-math";
import {
  riskParametersId,
  riskParametersStale,
} from "@shared/risk-parameters-id";
import type { SiteRiskInputs } from "@shared/recompute-site";
import { useAppStore } from "./appStore";
import { rescoreIfStale, storeReanalysis } from "./app/analysisJob";
import { scoreAndCommit } from "./app/commit";
import {
  EXPORT_RESCORE_WAIT_MS,
  savedPortfolioId,
} from "../lib/savedPortfolio";

/** A promise to resolve by hand: an IPC call that is still running. */
function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** The window's view of `risk:score`: EAL = vehicles × vehicle value. */
function fakeRisk(
  detection: DetectionResult | undefined,
  parameters: RiskParameters,
): NonNullable<AnalyzedDealership["risk"]> {
  const vehicles =
    detection?.manualVehicleCount ?? detection?.vehicleCount ?? 0;
  return {
    overallScore: 10,
    perils: [],
    eal: vehicles * parameters.vehicleValueCarEur,
    exposureEur: vehicles * parameters.vehicleValueCarEur,
    parametersId: riskParametersId(parameters),
    computedAt: "2026-12-21T00:00:00Z",
  };
}

type SiteScore =
  | { id: string; risk: NonNullable<AnalyzedDealership["risk"]> }
  | { id: string; error: string };

const api = {
  saveSession: vi.fn(async () => ({ revision: 1 })),
  saveSessionChanges: vi.fn(async () => ({ ok: false as const })),
  listSessions: vi.fn(async () => []),
  detectVehicles: vi.fn(),
  scoreRisk: vi.fn(
    async (
      _lat: number,
      _lon: number,
      _assetValue: number | undefined,
      detection: DetectionResult | undefined,
      _boundary: unknown,
      parameters: RiskParameters,
    ) => fakeRisk(detection, parameters),
  ),
  scoreSites: vi.fn(
    async ({
      sites,
      parameters,
    }: {
      sites: SiteRiskInputs[];
      parameters: RiskParameters;
    }): Promise<{ results: SiteScore[] }> => ({
      results: sites.map((site) => ({
        id: site.id,
        risk: fakeRisk(
          site.detection as DetectionResult | undefined,
          siteRiskParameters(site, parameters),
        ),
      })),
    }),
  ),
  setAnalysisJobParameters: vi.fn(async () => undefined),
  resetStockSeries: vi.fn(async () => undefined),
};

const P = DEFAULT_RISK_PARAMETERS;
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
} as NonNullable<AnalyzedDealership["boundary"]>;
const detection: DetectionResult = {
  vehicleCount: 10,
  confidence: 0.7,
  model: "test",
};

function site(
  id = "one",
  extra: Partial<AnalyzedDealership> = {},
): AnalyzedDealership {
  return {
    id,
    name: `Site ${id}`,
    lat: 51,
    lon: 7,
    boundary,
    detection,
    risk: fakeRisk(detection, P),
    ...extra,
  } as AnalyzedDealership;
}

const stored = (id = "one"): AnalyzedDealership =>
  useAppStore.getState().dealerships.find((d) => d.id === id)!;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", { api });
  useAppStore.setState({
    sessionId: "s1",
    dealerships: [site()],
    parameters: P,
    parametersUpdating: false,
    detectionUpdateIds: [],
    detectionUpdateErrors: {},
    pendingBoundaryDetectionIds: [],
    analysisErrors: {},
  });
});

describe("KR-4: a failed rescore after a parameter change is reported", () => {
  it("counts the sites that kept the old parameters' risk", async () => {
    useAppStore.setState({ dealerships: [site("one"), site("two")] });
    api.scoreSites.mockImplementationOnce(async ({ sites, parameters }) => ({
      results: sites.map((s) =>
        s.id === "two"
          ? { id: s.id, error: "Open-Meteo unreachable" }
          : {
              id: s.id,
              risk: fakeRisk(
                s.detection as DetectionResult,
                siteRiskParameters(s, parameters),
              ),
            },
      ),
    }));
    const outcome = await useAppStore
      .getState()
      .updateParameters({ vehicleValueCarEur: 50_000 });
    expect(outcome).toEqual({ failed: 1 });
    const { parameters } = useAppStore.getState();
    // The failed site carries the old parameters' id: it shows as stale.
    expect(riskParametersStale(stored("one"), parameters)).toBe(false);
    expect(riskParametersStale(stored("two"), parameters)).toBe(true);
  });

  it("counts every analysed site when the whole rescore fails", async () => {
    useAppStore.setState({ dealerships: [site("one"), site("two")] });
    api.scoreSites.mockRejectedValueOnce(new Error("IPC down"));
    const outcome = await useAppStore
      .getState()
      .updateParameters({ hailFrequencyZone3: 0.5 });
    expect(outcome).toEqual({ failed: 2 });
    expect(useAppStore.getState().parametersUpdating).toBe(false);
  });

  it("reports nothing when every site was rescored", async () => {
    const outcome = await useAppStore
      .getState()
      .updateParameters({ vehicleValueCarEur: 50_000 });
    expect(outcome).toEqual({ failed: 0 });
    expect(stored().risk?.eal).toBe(10 * 50_000);
  });
});

describe("DEV-13: a site analysed across a parameter change", () => {
  it("is scored again with the parameters in force", async () => {
    const changed = { ...P, vehicleValueCarEur: 50_000 };
    // The parameter rescore already moved the stored site to the new values.
    useAppStore.setState({
      dealerships: [site("one", { risk: fakeRisk(detection, changed) })],
      parameters: changed,
    });
    // The re-analysis started before the change: its risk has the old ones.
    const result = site("one", { risk: fakeRisk(detection, P) });
    storeReanalysis(useAppStore.setState, useAppStore.getState, result);
    await vi.waitFor(() => expect(api.scoreRisk).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(stored().risk?.eal).toBe(10 * 50_000));
    expect(riskParametersStale(stored(), changed)).toBe(false);
  });

  it("leaves a current result and a result without an id alone", () => {
    const { parametersId: _id, ...legacy } = fakeRisk(detection, P);
    useAppStore.setState({
      dealerships: [site("one"), site("two", { risk: legacy })],
      parameters: { ...P, vehicleValueCarEur: 50_000 },
    });
    rescoreIfStale(useAppStore.getState, "two");
    useAppStore.setState({ parameters: P });
    rescoreIfStale(useAppStore.getState, "one");
    expect(api.scoreRisk).not.toHaveBeenCalled();
  });
});

describe("a re-analysis that finds the address (cascade v18)", () => {
  const run = (result: AnalyzedDealership, error?: string): void =>
    storeReanalysis(useAppStore.setState, useAppStore.getState, result, error);

  it("moves a site that stood in the middle of its street", () => {
    useAppStore.setState({
      dealerships: [site("one", { positionImprecise: true, notes: "Note" })],
    });
    run(site("one", { lat: 51.01, notes: "Note" }));
    expect(stored()).toMatchObject({ lat: 51.01, notes: "Note" });
    expect(stored().positionImprecise).toBeUndefined();
    // The image series showed the old place.
    expect(api.resetStockSeries).toHaveBeenCalledWith({
      sessionId: "s1",
      siteId: "one",
    });
  });

  it("stays when the count failed, and when a user placed the site", () => {
    useAppStore.setState({
      dealerships: [site("one", { positionImprecise: true })],
    });
    run(site("one", { lat: 51.01 }), "model missing");
    expect(stored().lat).toBe(51);
    useAppStore.setState({ dealerships: [site("one")] });
    run(site("one", { lat: 51.01 }));
    expect(stored().lat).toBe(51);
    expect(api.resetStockSeries).not.toHaveBeenCalled();
  });

  it("stays where a user confirmed the outline while the run was on", () => {
    const settled = site("one", { positionImprecise: true });
    useAppStore.setState({
      dealerships: [
        {
          ...settled,
          boundary: {
            source: "alkis",
            polygon: { type: "Polygon", coordinates: [] },
            areaSqm: 1_000,
            confidence: 0.75,
            confirmedAt: "2026-12-23T10:00:00Z",
          },
        },
      ],
    });
    run(site("one", { lat: 51.01 }));
    expect(stored().lat).toBe(51);
  });
});

describe("DEV-7: an export during a parameter rescore", () => {
  it("waits for the rescore before it saves", async () => {
    useAppStore.setState({ parametersUpdating: true });
    const id = savedPortfolioId();
    await Promise.resolve();
    expect(api.saveSession).not.toHaveBeenCalled();
    useAppStore.setState({ parametersUpdating: false });
    await expect(id).resolves.toBe("s1");
  });

  it("refuses when the rescore does not finish in time", async () => {
    vi.useFakeTimers();
    try {
      useAppStore.setState({ parametersUpdating: true });
      const id = savedPortfolioId();
      const refused = expect(id).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(EXPORT_RESCORE_WAIT_MS);
      await refused;
      expect(api.saveSession).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("DEV-5 / DEV-6: async writes keep only results of current inputs", () => {
  it("scores a recount on a vehicle value changed while it ran", async () => {
    const pending = deferred<DetectionResult>();
    api.detectVehicles.mockReturnValueOnce(pending.promise);
    const recount = useAppStore.getState().updateDetectionForBoundary("one");
    await vi.waitFor(() => expect(api.detectVehicles).toHaveBeenCalled());
    await useAppStore
      .getState()
      .updateDealershipValues("one", { vehicleValueEur: 40_000 });
    pending.resolve({ ...detection, vehicleCount: 20 });
    await recount;
    const d = stored();
    expect(d.vehicleValueEur).toBe(40_000);
    expect(d.detection?.vehicleCount).toBe(20);
    // 20 vehicles × the new value, not the value from the start.
    expect(d.risk?.eal).toBe(20 * 40_000);
    expect(riskParametersStale(d, P)).toBe(false);
  });

  it("keeps a recount that lands while a manual count scores", async () => {
    const pending = deferred<NonNullable<AnalyzedDealership["risk"]>>();
    api.scoreRisk.mockReturnValueOnce(pending.promise);
    const manual = useAppStore.getState().updateManualVehicleCount("one", 7);
    // A recount writes its detection meanwhile.
    const recounted = { ...detection, vehicleCount: 25 };
    useAppStore.getState().upsertDealership({
      ...stored(),
      detection: recounted,
      risk: fakeRisk(recounted, P),
    });
    pending.resolve(fakeRisk({ ...detection, manualVehicleCount: 7 }, P));
    await manual;
    const d = stored();
    expect(d.detection?.vehicleCount).toBe(25);
    expect(d.detection?.manualVehicleCount).toBe(7);
    expect(d.risk?.eal).toBe(7 * P.vehicleValueCarEur);
    expect(d.history?.at(-1)).toMatchObject({
      kind: "vehicleCountChanged",
      from: 25,
      to: 7,
    });
  });

  it("does not let an older value edit overwrite a newer one", async () => {
    const first = deferred<NonNullable<AnalyzedDealership["risk"]>>();
    api.scoreRisk.mockReturnValueOnce(first.promise);
    const older = useAppStore
      .getState()
      .updateDealershipValues("one", { vehicleValueEur: 30_000 });
    await useAppStore
      .getState()
      .updateDealershipValues("one", { vehicleValueEur: 60_000 });
    first.resolve(
      fakeRisk(detection, siteRiskParameters({ vehicleValueEur: 30_000 }, P)),
    );
    await older;
    const d = stored();
    expect(d.vehicleValueEur).toBe(60_000);
    expect(d.risk?.eal).toBe(10 * 60_000);
  });

  it("says why a count on another image stored nothing", async () => {
    useAppStore.setState({ detectionUpdateIds: ["one"] });
    await expect(
      useAppStore.getState().countVehiclesOnImage("one", null),
    ).resolves.toEqual({ skipped: "busy" });
  });

  it("keeps a count on another image when only the review flag changed", async () => {
    const pending = deferred<DetectionResult>();
    api.detectVehicles.mockReturnValueOnce(pending.promise);
    const counting = useAppStore.getState().countVehiclesOnImage("one", null);
    await vi.waitFor(() => expect(api.detectVehicles).toHaveBeenCalled());
    // A parameter change replaces the boundary object, same outline.
    useAppStore.getState().upsertDealership({
      ...stored(),
      boundary: { ...boundary, reviewRequired: true },
    });
    pending.resolve({ ...detection, vehicleCount: 14 });
    const result = await counting;
    expect(result).toMatchObject({ from: 10, to: 14 });
    expect(stored().detection?.vehicleCount).toBe(14);
  });

  it("scores again when the parameters change during the score", async () => {
    const first = deferred<NonNullable<AnalyzedDealership["risk"]>>();
    api.scoreRisk.mockReturnValueOnce(first.promise);
    const changed = { ...P, vehicleValueCarEur: 50_000 };
    const commit = scoreAndCommit(useAppStore.getState, "one", () => ({}));
    useAppStore.setState({ parameters: changed });
    first.resolve(fakeRisk(detection, P));
    await expect(commit).resolves.toMatchObject({ status: "committed" });
    expect(api.scoreRisk).toHaveBeenCalledTimes(2);
    expect(stored().risk?.eal).toBe(10 * 50_000);
  });
});

describe("deductible and maximum indemnity in a hail model with loss scatter", () => {
  /** A result computed for the given deductible; the limit is the model's. */
  function termsRisk(
    deductibleEur: number,
    eal = 100 - deductibleEur / 100,
  ): NonNullable<AnalyzedDealership["risk"]> {
    return {
      ...fakeRisk(detection, P),
      eal,
      ealBreakdown: {
        hail: eal,
        total: eal,
        hailDetail: {
          hailModel: {
            terms: { deductibleEur, limitEur: 100_000, ownLimit: false },
          },
        },
      },
    } as unknown as NonNullable<AnalyzedDealership["risk"]>;
  }
  const usedDeductible = (): number | undefined =>
    stored().risk?.ealBreakdown?.hailDetail?.hailModel?.terms?.deductibleEur;

  it("scores the site again when the deductible changes", async () => {
    useAppStore.setState({
      dealerships: [site("one", { risk: termsRisk(0) })],
    });
    api.scoreRisk.mockResolvedValueOnce(termsRisk(500));
    useAppStore.getState().updateDealershipMeta("one", { deductibleEur: 500 });
    expect(stored().deductibleEur).toBe(500);
    await vi.waitFor(() => expect(usedDeductible()).toBe(500));
    expect(api.scoreRisk.mock.calls[0].at(-1)).toEqual({
      deductibleEur: 500,
      maxPayoutEur: undefined,
    });
  });

  it("does not score again for other fields or other models", async () => {
    useAppStore.setState({
      dealerships: [site("one", { risk: termsRisk(0) })],
    });
    useAppStore.getState().updateDealershipMeta("one", { group: "Nord" });
    useAppStore.setState({ dealerships: [site("one")] });
    useAppStore.getState().updateDealershipMeta("one", { deductibleEur: 500 });
    await Promise.resolve();
    expect(api.scoreRisk).not.toHaveBeenCalled();
  });

  it("scores once more when the deductible changes during the score", async () => {
    useAppStore.setState({
      dealerships: [site("one", { risk: termsRisk(0) })],
    });
    const first = deferred<NonNullable<AnalyzedDealership["risk"]>>();
    api.scoreRisk
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(termsRisk(900));
    const commit = scoreAndCommit(useAppStore.getState, "one", () => ({}));
    useAppStore.setState({
      dealerships: [{ ...stored(), deductibleEur: 900 }],
    });
    first.resolve(termsRisk(0));
    await expect(commit).resolves.toMatchObject({ status: "committed" });
    expect(api.scoreRisk).toHaveBeenCalledTimes(2);
    expect(usedDeductible()).toBe(900);
  });

  it("drops a portfolio rescore for terms that changed meanwhile", async () => {
    useAppStore.setState({
      dealerships: [site("one", { risk: termsRisk(0) })],
    });
    api.scoreRisk.mockResolvedValue(termsRisk(500));
    const bulk = deferred<{ results: SiteScore[] }>();
    api.scoreSites.mockReturnValueOnce(bulk.promise);
    const update = useAppStore.getState().updateParameters({});
    await vi.waitFor(() => expect(api.scoreSites).toHaveBeenCalled());
    useAppStore.getState().updateDealershipMeta("one", { deductibleEur: 500 });
    await vi.waitFor(() => expect(usedDeductible()).toBe(500));
    bulk.resolve({ results: [{ id: "one", risk: termsRisk(0) }] });
    await update;
    expect(usedDeductible()).toBe(500);
  });
});
