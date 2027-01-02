// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  proposalBasis,
  type Proposal,
  type ProposalChange,
} from "@shared/proposals";
import type {
  AnalyzedDealership,
  DealershipInput,
  VehicleTimeline,
} from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import {
  AT,
  analysedSite,
  bareSite,
  boundary,
  deferred,
  detection,
  resetAppStore,
  risk,
  session,
} from "@renderer/test/coreFixtures";
import { installFakeApi } from "@renderer/test/renderWithProviders";

/** The store's actions against the main process, failures included. */

type Api = NonNullable<Parameters<typeof installFakeApi>[0]>;
type State = ReturnType<typeof useAppStore.getState>;
type Score = ReturnType<Window["api"]["scoreRisk"]>;

const app = (): State => useAppStore.getState();
const site = (id = "Nord"): AnalyzedDealership | undefined =>
  app().dealerships.find((d) => d.id === id);
let errors: ReturnType<typeof vi.spyOn>;

/** A main process that scores 7 EUR and saves. */
function install(extra: Api = {}): ReturnType<typeof installFakeApi> {
  return installFakeApi({
    scoreRisk: async () => risk(7),
    saveSession: async () => ({ ok: true, revision: 1 }),
    attachAnalysisJob: async () => ({ job: null, outcomes: [] }),
    ...extra,
  });
}
const failing = async (): Promise<never> => {
  throw new Error("disk full");
};

beforeEach(() => {
  localStorage.clear();
  resetAppStore({ dealerships: [analysedSite("Nord"), analysedSite("Süd")] });
  errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("correcting the vehicles of a site", () => {
  const points = [
    { lat: 48, lon: 11 },
    { lat: 48.0001, lon: 11.0001 },
  ];

  it("stores the reviewed count with its points, rescores and logs it", async () => {
    const api = install();
    await app().saveManualVehicleDetection("Nord", 12, points, [points[0]]);
    expect(site()).toMatchObject({
      detection: {
        vehicleCount: 10,
        manualVehicleCount: 12,
        manualVehiclePoints: points,
        manualVehicleRemovedPoints: [points[0]],
      },
      risk: { eal: 7 },
      history: [{ kind: "vehiclesReviewed", from: 10, to: 12 }],
    });
    expect(api.scoreRisk.mock.calls[0][3]).toMatchObject({
      manualVehicleCount: 12,
    });
    expect(api.saveSession).toHaveBeenCalled();

    await app().saveManualVehicleDetection("Nord", 10, [], []);
    expect(site()?.detection?.manualVehiclePoints).toBeUndefined();
    expect(site()?.detection?.manualVehicleRemovedPoints).toBeUndefined();
  });

  it("refuses what is no count and a site that was never counted", async () => {
    const api = install();
    useAppStore.setState({
      dealerships: [analysedSite("Nord"), bareSite("Neu")],
    });
    await app().saveManualVehicleDetection("Nord", 1.5, [], []);
    await app().saveManualVehicleDetection("Nord", -1, [], []);
    await app().saveManualVehicleDetection("Neu", 3, [], []);
    expect(site()?.detection?.manualVehicleCount).toBeUndefined();
    expect(site("Neu")?.detection).toBeUndefined();
    expect(api.saveSession).not.toHaveBeenCalled();
  });
});

describe("the stock range from older images", () => {
  const timeline: VehicleTimeline = {
    counts: [],
    median: 8,
    min: 4,
    max: 12,
    computedAt: AT,
  };

  it("is attached to the count and scored with it", async () => {
    const api = install({ stockRangeFromSeries: async () => timeline });
    await app().refreshStockRange("Nord");
    expect(api.stockRangeFromSeries).toHaveBeenCalledWith({
      sessionId: "p1",
      siteId: "Nord",
      boundary: analysedSite("Nord").boundary,
    });
    expect(site()).toMatchObject({ detection: { timeline }, risk: { eal: 7 } });
  });

  it("is kept when the score fails", async () => {
    install({
      stockRangeFromSeries: async () => timeline,
      scoreRisk: failing,
    });
    await app().refreshStockRange("Nord");
    expect(site()).toMatchObject({
      detection: { timeline },
      risk: { eal: 1000 },
    });
  });

  it("is dropped when the vehicles were counted again meanwhile", async () => {
    const score = deferred<Awaited<Score>>();
    install({
      stockRangeFromSeries: async () => timeline,
      scoreRisk: () => score.promise,
    });
    const refreshing = app().refreshStockRange("Nord");
    await vi.waitFor(() => expect(window.api.scoreRisk).toHaveBeenCalled());
    useAppStore.setState({
      dealerships: [analysedSite("Nord", { detection: detection(3) })],
    });
    score.resolve(risk(7));
    await refreshing;
    expect(site()?.detection).toEqual(detection(3));
    expect(site()?.risk?.eal).toBe(1000);
  });

  it("changes nothing without a range, a count or a saved portfolio", async () => {
    const api = install({ stockRangeFromSeries: async () => null });
    const before = site();
    await app().refreshStockRange("Nord");
    useAppStore.setState({ sessionId: null });
    await app().refreshStockRange("Nord");
    expect(site()).toBe(before);
    expect(api.stockRangeFromSeries).toHaveBeenCalledOnce();
  });
});

describe("texts and counts kept with a site", () => {
  it("stores the AI memo and removes it; not for a deleted site", async () => {
    const api = install();
    const memo = {
      sentences: ["Kurzfassung"],
      model: "test-model",
      promptId: "memo-1",
      createdAt: AT,
      basedOn: AT,
      approvedAt: AT,
    };
    await app().setAiCommentary("Nord", memo);
    expect(site()?.aiCommentary).toEqual(memo);
    await app().setAiCommentary("Nord", null);
    expect(site()?.aiCommentary).toBeUndefined();
    api.saveSession.mockClear();
    await app().setAiCommentary("gone", memo);
    expect(app().dealerships).toHaveLength(2);
    expect(api.saveSession).not.toHaveBeenCalled();
  });

  it("stores hand counts once", async () => {
    const api = install();
    const count = {
      key: "scene-1",
      capturedAt: "2025-05-01",
      detector: 9,
      truth: 11,
      countedAt: AT,
    };
    await app().recordHandCounts("Nord", [count]);
    expect(site()?.handCounts).toEqual([count]);
    const saves = api.saveSession.mock.calls.length;
    await app().recordHandCounts("Nord", [{ ...count }]);
    expect(api.saveSession).toHaveBeenCalledTimes(saves);
    await app().recordHandCounts("Nord", []);
    expect(site()?.handCounts).toBeUndefined();
  });

  it("keeps a new vehicle value when its score fails", async () => {
    const api = install({ scoreRisk: failing });
    await app().updateDealershipValues("Nord", { vehicleValueEur: 40_000 });
    expect(site()).toMatchObject({
      vehicleValueEur: 40_000,
      risk: { eal: 1000 },
    });
    expect(api.saveSession).toHaveBeenCalled();
  });
});

describe("hazard data of a provider", () => {
  it("is read again for the site's place and scored", async () => {
    const api = install({ resolveNatCat: async () => null });
    await app().refreshNatCat("Nord");
    expect(api.resolveNatCat).toHaveBeenCalledWith(48, 11);
    expect(site()?.risk?.eal).toBe(7);
  });

  it("leaves the site as it was when the provider fails", async () => {
    install({ resolveNatCat: failing });
    await expect(app().refreshNatCat("Nord")).rejects.toThrow("disk full");
    expect(site()?.risk?.eal).toBe(1000);
  });
});

describe("proposals", () => {
  const proposal = (
    id: string,
    change: ProposalChange,
    extra: Partial<Proposal> = {},
  ): Proposal => ({
    id,
    siteId: "Nord",
    at: AT,
    source: "agent",
    change,
    basis: proposalBasis(change, site()!),
    status: "open",
    ...extra,
  });
  const status = (id: string): string | undefined =>
    app().proposals.find((p) => p.id === id)?.status;
  const answer: ProposalChange = {
    kind: "dealerAnswer",
    question: "hailNet",
    value: "yes",
  };
  const dealerAnswer = (): string | undefined =>
    site()?.siteAnswers?.find((a) => a.source === "dealer")?.value;

  it("write and take back a dealer's answer", async () => {
    install();
    await app().addProposals([proposal("p", answer)]);
    expect(await app().acceptProposals(["p"])).toEqual({
      accepted: 1,
      failed: {},
    });
    expect(dealerAnswer()).toBe("yes");
    expect(await app().undoProposals(["p"])).toEqual({ undone: 1, failed: {} });
    expect(dealerAnswer()).toBeUndefined();
    expect(status("p")).toBe("undone");
  });

  it("rescore the site for a new sum insured", async () => {
    install();
    const change: ProposalChange = {
      kind: "contract",
      field: "assetValue",
      value: 900_000,
    };
    await app().addProposals([proposal("p", change)]);
    await app().acceptProposals(["p"]);
    expect(site()).toMatchObject({ assetValue: 900_000, risk: { eal: 7 } });
    await app().undoProposals(["p"]);
    expect(site()?.assetValue).toBeUndefined();
  });

  it("move a stored site and back", async () => {
    const api = install({
      analyzeDealership: async (input) => ({
        ...input,
        lat: input.lat!,
        lon: input.lon!,
        boundary: boundary(),
        detection: detection(),
        risk: risk(50),
      }),
    });
    useAppStore.setState({
      dealerships: [analysedSite("Nord", { address: "Alter Weg 1" })],
    });
    const change: ProposalChange = {
      kind: "address",
      address: "Neuer Weg 2",
      lat: 49,
      lon: 12,
      exact: true,
    };
    await app().addProposals([proposal("p", change)]);
    expect((await app().acceptProposals(["p"])).accepted).toBe(1);
    expect(site()).toMatchObject({ lat: 49, lon: 12, address: "Neuer Weg 2" });
    expect(app().proposals[0].before).toEqual({
      value: "Alter Weg 1",
      lat: 48,
      lon: 11,
    });
    expect((await app().undoProposals(["p"])).undone).toBe(1);
    expect(site()).toMatchObject({ lat: 48, lon: 11, address: "Alter Weg 1" });
    expect(api.analyzeDealership).toHaveBeenCalledTimes(2);
  });

  it("stay open with the reason when they could not be carried out", async () => {
    install({ analyzeDealership: failing });
    const change: ProposalChange = {
      kind: "address",
      address: "Neuer Weg 2",
      lat: 49,
      lon: 12,
      exact: true,
    };
    await app().addProposals([proposal("p", change)]);
    expect(await app().acceptProposals(["p"])).toEqual({
      accepted: 0,
      failed: { p: "disk full" },
    });
    expect(status("p")).toBe("open");
    expect(site()?.lat).toBe(48);
  });

  it("start a new analysis, but not while one runs", async () => {
    install();
    const reanalyzeDealerships = vi.fn(async () => undefined);
    useAppStore.setState({ reanalyzeDealerships, analyzing: true });
    await app().addProposals([proposal("p", { kind: "reanalyse" })]);
    expect((await app().acceptProposals(["p"])).failed).toEqual({ p: "busy" });
    expect(status("p")).toBe("open");
    useAppStore.setState({ analyzing: false });
    expect((await app().acceptProposals(["p"])).accepted).toBe(1);
    expect(reanalyzeDealerships).toHaveBeenCalledWith(["Nord"]);
    // There is no old value to put back.
    expect((await app().undoProposals(["p"])).undone).toBe(0);
  });

  it("do not overwrite each other when two change the same value", async () => {
    install();
    const first = proposal("1", answer);
    const second = proposal("2", { ...answer, value: "no" });
    useAppStore.setState({ proposals: [first, second] });
    expect(await app().acceptProposals(["1", "2"])).toEqual({
      accepted: 1,
      failed: { 2: "stale" },
    });
    expect(dealerAnswer()).toBe("yes");
  });
});

describe("imported rows", () => {
  const row: DealershipInput = { id: "r1", name: "Zeile", address: "Weg 1" };

  it("can be discarded, one or all, although saving fails", async () => {
    install({ saveSession: failing });
    useAppStore.setState({
      pendingAnalysis: [row, { ...row, id: "r2" }],
      analysisErrors: { r1: "nicht gefunden" },
      failedInputs: { r1: row },
    });
    app().discardUnlocatedInput("r1");
    expect(app()).toMatchObject({
      pendingAnalysis: [{ id: "r2" }],
      analysisErrors: {},
      failedInputs: {},
    });
    app().discardPendingAnalysis();
    expect(app().pendingAnalysis).toEqual([]);
    expect(app().dealerships).toHaveLength(2);
    await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(2));
  });
});

describe("portfolios", () => {
  it("open a file as one of their own, with its unfinished rows", async () => {
    const api = install();
    await app().openImportedSession(
      session({
        id: "file",
        name: "  Aus der Datei ",
        dealerships: [analysedSite("Datei")],
        pendingAnalysis: [bareSite("Wartet")],
      }),
    );
    expect(app()).toMatchObject({
      sessionName: "Aus der Datei",
      dealerships: [{ id: "Datei" }],
      pendingAnalysis: [{ id: "Wartet" }],
    });
    // The one left was saved first, then the new one under another id.
    const [left, opened] = api.saveSession.mock.calls.map(([saved]) => saved);
    expect(left).toMatchObject({ id: "p1" });
    expect(opened.id).not.toBe("p1");
    expect(opened.id).not.toBe("file");
  });

  it("switch, start and open although the one left cannot be saved", async () => {
    install({
      saveSession: failing,
      loadSession: async (id: string) =>
        id === "p2" ? session({ id, name: "Zweites" }) : null,
    });
    await app().switchSession("p2");
    expect(app()).toMatchObject({ sessionId: "p2", sessionName: "Zweites" });
    useAppStore.setState({ dealerships: [analysedSite("Nord")] });
    // One that is gone leaves the open one in place.
    await app().switchSession("gone");
    expect(app().sessionId).toBe("p2");
    await app().newPortfolio();
    expect(app().dealerships).toEqual([]);
  });

  it("start blank when the next one after a deletion cannot be read", async () => {
    install({
      listSessions: async () => [{ id: "p2", name: "Zweites", updatedAt: AT }],
      loadSession: failing,
    });
    expect(await app().deleteSavedSession("p1")).toBeNull();
    expect(app().dealerships).toEqual([]);
    expect(app().sessionId).not.toBe("p1");
  });

  it("rename only what exists", async () => {
    const api = install({ loadSession: async () => null });
    await app().renameSavedSession("gone", "Neu");
    expect(api.saveSession).not.toHaveBeenCalled();
  });
});

describe("confirming a boundary", () => {
  it("counts although the portfolio could not be saved", async () => {
    install({ saveSession: failing });
    useAppStore.setState({
      dealerships: [
        analysedSite("Nord", { boundary: boundary({ reviewRequired: true }) }),
      ],
    });
    await app().confirmBoundary("Nord");
    expect(site()?.boundary?.reviewRequired).toBe(false);
    expect(site()?.history).toMatchObject([
      { kind: "boundaryConfirmed", area: 5000 },
    ]);
    expect(errors).toHaveBeenCalled();
  });
});
