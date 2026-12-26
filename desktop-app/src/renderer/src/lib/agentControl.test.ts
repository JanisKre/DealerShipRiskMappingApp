import { describe, expect, it, vi } from "vitest";
import type { AnalyzedDealership } from "@shared/types";
import {
  executeAgentCommand,
  readWindowState,
  type ControlDeps,
} from "./agentControl";

function site(id: string, name: string, analysed = true): AnalyzedDealership {
  return {
    id,
    name,
    address: "Hauptstraße 1, 01067 Dresden",
    notes: "GEHEIM",
    lat: 51,
    lon: 13,
    ...(analysed
      ? {
          risk: {
            overallScore: 1,
            perils: [],
            eal: 1,
            computedAt: "2026-11-01T00:00:00Z",
          },
        }
      : {}),
  } as AnalyzedDealership;
}

function window(overrides: Partial<ReturnType<ControlDeps["app"]>> = {}): {
  deps: ControlDeps;
  app: ReturnType<ControlDeps["app"]>;
  route: () => string;
  details: () => string | null;
} {
  let route = "/dashboard";
  let details: string | null = null;
  const app: ReturnType<ControlDeps["app"]> = {
    sessionId: "p1",
    sessionName: "Bayern",
    dealerships: [
      site("a", "Autohaus Alpha"),
      site("b", "Autohaus Beta"),
      site("c", "Autohaus Gamma", false),
    ],
    selectedId: null,
    analyzing: false,
    progress: null,
    pendingAnalysis: [],
    analysisErrors: {},
    switchSession: vi.fn(async (id: string) => {
      app.sessionId = id;
      app.sessionName = "Sachsen";
    }),
    select: vi.fn((id: string | null) => {
      app.selectedId = id;
    }),
    reanalyzeDealerships: vi.fn(async () => {
      app.analyzing = true;
    }),
    resumeAnalysis: vi.fn(async () => undefined),
    retryFailedAnalyses: vi.fn(async () => undefined),
    cancelAnalysis: vi.fn(),
    failedInputs: {},
    addProposals: vi.fn(async (list) => list.length),
    ...overrides,
  };
  return {
    app,
    route: () => route,
    details: () => details,
    deps: {
      app: () => app,
      isSaved: () => true,
      detailDialogId: () => details,
      openDetailDialog: (id) => {
        details = id;
      },
      pathname: () => route,
      navigate: (next) => {
        route = next;
      },
      listPortfolios: async () => [{ id: "p1" }, { id: "p2" }],
    },
  };
}

describe("remote control in the window", () => {
  it("reports what is open without notes, addresses or coordinates", () => {
    const { deps, app } = window({ selectedId: "b" });
    const state = readWindowState(deps);
    expect(state).toMatchObject({
      view: "dashboard",
      portfolio: { id: "p1", name: "Bayern", locations: 3, analyzed: 2 },
      selectedLocation: { id: "b", name: "Autohaus Beta" },
    });
    const text = JSON.stringify(state);
    expect(text).not.toContain("GEHEIM");
    expect(text).not.toContain("Hauptstraße");
    expect(text).not.toContain(String(app.dealerships[0].lat));
  });

  it("names the run, so one analysis can be told from the next", () => {
    const { deps, app } = window();
    expect(readWindowState(deps).analysis.startedAt).toBe(0);
    app.analyzing = true;
    app.progress = { done: 1, total: 3, startedAt: 1_700_000_000_000 };
    expect(readWindowState(deps).analysis).toMatchObject({
      running: true,
      done: 1,
      total: 3,
      startedAt: 1_700_000_000_000,
    });
    // The last run stays named after it has ended.
    app.analyzing = false;
    expect(readWindowState(deps).analysis.startedAt).toBe(1_700_000_000_000);
  });

  it("opens a saved portfolio and refuses an unknown one", async () => {
    const { deps, app } = window();
    const opened = await executeAgentCommand(
      { type: "openPortfolio", portfolioId: "p2" },
      deps,
    );
    expect(app.switchSession).toHaveBeenCalledWith("p2");
    expect(opened).toMatchObject({
      ok: true,
      state: { portfolio: { id: "p2", name: "Sachsen" } },
    });
    expect(
      await executeAgentCommand(
        { type: "openPortfolio", portfolioId: "nope" },
        deps,
      ),
    ).toMatchObject({ ok: false, error: "unknownPortfolio" });
  });

  it("does not switch the portfolio under a running analysis", async () => {
    const { deps, app } = window({ analyzing: true });
    expect(
      await executeAgentCommand(
        { type: "openPortfolio", portfolioId: "p2" },
        deps,
      ),
    ).toEqual({ ok: false, error: "analysisRunning" });
    expect(app.switchSession).not.toHaveBeenCalled();
  });

  it("shows a location by name on the map page, with its details on request", async () => {
    const { deps, app, route, details } = window();
    const result = await executeAgentCommand(
      { type: "showLocation", location: "autohaus beta", details: true },
      deps,
    );
    expect(app.select).toHaveBeenCalledWith("b");
    expect(route()).toBe("/");
    expect(details()).toBe("b");
    expect(result).toMatchObject({
      ok: true,
      state: { view: "map", selectedLocation: { id: "b" } },
    });
    expect(
      await executeAgentCommand(
        { type: "showLocation", location: "Autohaus Omega", details: false },
        deps,
      ),
    ).toMatchObject({ ok: false, error: "unknownLocation" });
  });

  it("changes the page", async () => {
    const { deps, route } = window();
    const result = await executeAgentCommand(
      { type: "openView", view: "settings" },
      deps,
    );
    expect(route()).toBe("/settings");
    expect(result).toMatchObject({ ok: true, state: { view: "settings" } });
  });

  it("analyses the locations without a result by default", async () => {
    const { deps, app } = window();
    const result = await executeAgentCommand(
      { type: "startAnalysis", scope: "unanalysed" },
      deps,
    );
    expect(app.reanalyzeDealerships).toHaveBeenCalledWith(["c"]);
    expect(result).toMatchObject({ ok: true, started: 1 });
  });

  it("continues an interrupted import before anything else", async () => {
    const { deps, app } = window({
      pendingAnalysis: [{ id: "x", name: "Neu", lat: 0, lon: 0 }],
    });
    const result = await executeAgentCommand(
      { type: "startAnalysis", scope: "unanalysed" },
      deps,
    );
    expect(app.resumeAnalysis).toHaveBeenCalled();
    expect(app.reanalyzeDealerships).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, started: 1 });
  });

  it("analyses named locations again and names the one it cannot find", async () => {
    const { deps, app } = window();
    expect(
      await executeAgentCommand(
        {
          type: "startAnalysis",
          locations: ["a", "Autohaus Omega"],
          scope: "unanalysed",
        },
        deps,
      ),
    ).toEqual({
      ok: false,
      error: "unknownLocation",
      detail: "Autohaus Omega",
    });
    expect(app.reanalyzeDealerships).not.toHaveBeenCalled();
    const result = await executeAgentCommand(
      {
        type: "startAnalysis",
        locations: ["a", "Autohaus Alpha", "b"],
        scope: "unanalysed",
      },
      deps,
    );
    expect(app.reanalyzeDealerships).toHaveBeenCalledWith(["a", "b"]);
    expect(result).toMatchObject({ ok: true, started: 2 });
  });

  it("says when there is nothing to analyse and never starts a second run", async () => {
    const done = window({ dealerships: [site("a", "Autohaus Alpha")] });
    expect(
      await executeAgentCommand(
        { type: "startAnalysis", scope: "unanalysed" },
        done.deps,
      ),
    ).toEqual({ ok: false, error: "nothingToAnalyse" });
    const busy = window({ analyzing: true });
    expect(
      await executeAgentCommand(
        { type: "startAnalysis", scope: "all" },
        busy.deps,
      ),
    ).toEqual({ ok: false, error: "analysisRunning" });
    expect(busy.app.reanalyzeDealerships).not.toHaveBeenCalled();
  });

  it("stops a running analysis only", async () => {
    const idle = window();
    expect(
      await executeAgentCommand({ type: "stopAnalysis" }, idle.deps),
    ).toEqual({ ok: false, error: "noAnalysisRunning" });
    const busy = window({ analyzing: true });
    await executeAgentCommand({ type: "stopAnalysis" }, busy.deps);
    expect(busy.app.cancelAnalysis).toHaveBeenCalled();
  });

  describe("screening run", () => {
    function withScreening(running = false): ReturnType<typeof window> & {
      screening: NonNullable<ControlDeps["screening"]> & {
        start: ReturnType<typeof vi.fn>;
        stop: ReturnType<typeof vi.fn>;
      };
    } {
      const w = window();
      const state = {
        running,
        phase: running ? ("ai" as const) : null,
        done: 0,
        total: 0,
        last: null,
      };
      const screening = {
        state: () => state,
        start: vi.fn((_siteQuestions: boolean) => {
          state.running = true;
          return true;
        }),
        stop: vi.fn(),
      };
      w.deps.screening = screening;
      return { ...w, screening };
    }

    it("starts the run and reports it in the window state", async () => {
      const w = withScreening();
      const result = await executeAgentCommand(
        { type: "runScreening", siteQuestions: false },
        w.deps,
      );
      expect(w.screening.start).toHaveBeenCalledWith(false);
      expect(result).toMatchObject({
        ok: true,
        state: { screening: { running: true } },
      });
    });

    it("refuses a second run, a run under an analysis and an empty portfolio", async () => {
      const running = withScreening(true);
      expect(
        await executeAgentCommand(
          { type: "runScreening", siteQuestions: true },
          running.deps,
        ),
      ).toEqual({ ok: false, error: "analysisRunning" });
      const empty = withScreening();
      empty.app.dealerships = [];
      expect(
        await executeAgentCommand(
          { type: "runScreening", siteQuestions: true },
          empty.deps,
        ),
      ).toEqual({ ok: false, error: "nothingToAnalyse" });
      expect(empty.screening.start).not.toHaveBeenCalled();
    });

    it("stops a running screening run with stop_analysis", async () => {
      const w = withScreening(true);
      await executeAgentCommand({ type: "stopAnalysis" }, w.deps);
      expect(w.screening.stop).toHaveBeenCalled();
      expect(w.app.cancelAnalysis).not.toHaveBeenCalled();
    });
  });
});

describe("a change proposed by another program", () => {
  const row = { id: "row", name: "Autohaus Zeile", address: "Alt 1" };

  it("goes on the list with the app's own place for the address", async () => {
    const { deps, app } = window({ pendingAnalysis: [row] });
    deps.findAddress = async () => ({
      lat: 51.1,
      lon: 13.1,
      label: "Neue Straße, 01067 Dresden",
    });
    const result = await executeAgentCommand(
      {
        type: "proposeChange",
        location: "Autohaus Zeile",
        change: { kind: "address", address: "Neue Straße 5, 01067 Dresden" },
        reason: "Mail of the broker",
        by: "Claude Desktop",
      },
      deps,
    );
    expect(result).toMatchObject({ ok: true, proposed: 1 });
    expect(vi.mocked(app.addProposals).mock.calls[0][0]).toMatchObject([
      {
        siteId: "row",
        source: "agent",
        by: "Claude Desktop",
        reason: "Mail of the broker",
        status: "open",
        // The lookup found the street only, and the proposal says so.
        change: { kind: "address", lat: 51.1, lon: 13.1, exact: false },
      },
    ]);
    expect(app.reanalyzeDealerships).not.toHaveBeenCalled();
  });

  it("is refused when the place, the value or the location is wrong", async () => {
    const { deps, app } = window({ pendingAnalysis: [row] });
    deps.findAddress = async () => null;
    const propose = (
      location: string,
      change: Extract<
        Parameters<typeof executeAgentCommand>[0],
        { type: "proposeChange" }
      >["change"],
    ): ReturnType<typeof executeAgentCommand> =>
      executeAgentCommand({ type: "proposeChange", location, change }, deps);
    expect(
      await propose("a", { kind: "address", address: "Nirgends 1" }),
    ).toMatchObject({ ok: false, error: "addressNotFound" });
    expect(
      await propose("a", {
        kind: "contract",
        field: "deductibleEur",
        value: "viel",
      }),
    ).toMatchObject({ ok: false, error: "invalidChange" });
    // Not on the map yet: there is nothing to analyse again.
    expect(await propose("row", { kind: "reanalyse" })).toMatchObject({
      ok: false,
      error: "invalidChange",
    });
    expect(await propose("nobody", { kind: "reanalyse" })).toMatchObject({
      ok: false,
      error: "unknownLocation",
    });
    expect(app.addProposals).not.toHaveBeenCalled();
  });
});
