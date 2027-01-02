// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SiteAnswer } from "@shared/site-questions";
import { useAppStore } from "@renderer/store/appStore";
import { useDecisionStore } from "@renderer/store/decisionStore";
import {
  currentPath,
  makeBoundary,
  makeHailDetail,
  makeRisk,
  makeSite,
  openMenu,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { Actions, TileMenu } from "./DashboardActions";

const withAi = async (): Promise<never> =>
  ({ llm: { provider: "local", model: "test" } }) as never;

async function open(
  api: Partial<Window["api"]> = {},
  compact = false,
): Promise<
  ReturnType<typeof renderDashboard> & { onScreeningRun: () => void }
> {
  const onScreeningRun = vi.fn();
  const view = renderDashboard(
    <Actions compact={compact} onScreeningRun={onScreeningRun} />,
    { getSettings: async () => ({}) as never, ...api },
  );
  await settle();
  return { ...view, onScreeningRun };
}
const exportMenu = (): void =>
  openMenu(screen.getByRole("button", { name: "Exportieren" }));
const moreMenu = (): void =>
  openMenu(screen.getByRole("button", { name: "Weitere Aktionen" }));
async function pick(name: string | RegExp): Promise<void> {
  fireEvent.click(screen.getByRole("menuitem", { name }));
  await settle();
}

beforeEach(() => {
  useAppStore.setState({
    sessionId: "s1",
    dealerships: [
      makeSite("a", { group: "Nord" }),
      makeSite("b", { group: "Süd", lat: 48 }),
    ],
  });
});

describe("the export menu", () => {
  it.each([
    ["PDF-Bericht", "pdf"],
    ["Excel-Bericht", "excel"],
    ["CSV-Bericht", "csv"],
  ])("writes the whole portfolio as %s", async (item, format) => {
    const { api } = await open({
      exportReport: async () => ({ path: `/exporte/bericht.${format}` }),
    });
    exportMenu();
    await pick(item);
    expect(api.exportReport).toHaveBeenCalledWith("s1", format, "de", {
      includeNotes: false,
    });
    expect(
      screen.getByText(`Bericht exportiert: bericht.${format}`),
    ).toBeTruthy();
  });

  it("writes the read-only view and the portfolio file", async () => {
    const { api } = await open({
      exportReadonlyView: async () => ({ path: "/exporte/ansicht.html" }),
      exportPortfolioFile: async () => ({ path: "/exporte/bestand.drm" }),
    });
    exportMenu();
    await pick(/HTML-Ansicht/);
    expect(api.exportReadonlyView).toHaveBeenCalledWith("s1", "de", undefined);
    expect(screen.getByText("Ansicht exportiert: ansicht.html")).toBeTruthy();
    exportMenu();
    await pick(/Portfolio-Datei/);
    expect(api.exportPortfolioFile).toHaveBeenCalledWith("s1", "de", {
      includeNotes: false,
    });
    expect(screen.getByText("Portfolio exportiert: bestand.drm")).toBeTruthy();
  });

  it.each([
    ["exportReport", "PDF-Bericht"],
    ["exportReadonlyView", /HTML-Ansicht/],
    ["exportPortfolioFile", /Portfolio-Datei/],
  ] as const)("says when %s fails", async (method, item) => {
    await open({
      [method]: async () => {
        throw new Error("disk full");
      },
    });
    exportMenu();
    await pick(item);
    expect(screen.getByText("Export fehlgeschlagen")).toBeTruthy();
    expect(screen.getByText("disk full")).toBeTruthy();
  });

  it("exports what the filter shows, or everything on request", async () => {
    useAppStore.getState().setFilters({ group: "Nord" });
    useAppStore.setState({
      pendingAnalysis: [
        { id: "row", name: "Ohne Ort", group: "Nord", assetValue: 250_000 },
        { id: "other", name: "Anderswo", group: "Süd" },
      ],
      analysisErrors: { row: "not found", other: "not found" },
    });
    const { api } = await open({ exportReport: async () => ({ path: null }) });
    exportMenu();
    expect(pageText(screen.getByRole("menu"))).toContain(
      "1 Zeile nicht verortet (VS 250.000 €)",
    );
    await pick("PDF-Bericht");
    expect(api.exportReport.mock.calls[0][3]).toEqual({
      includeNotes: false,
      siteIds: ["a", "row"],
    });
    exportMenu();
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: "Ganzes Portfolio (2)" }),
    );
    await pick("PDF-Bericht");
    expect(api.exportReport.mock.calls[1][3]).toEqual({ includeNotes: false });
    exportMenu();
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", {
        name: "Gefilterte Auswahl (1)",
      }),
    );
    await pick("PDF-Bericht");
    expect(api.exportReport.mock.calls[2][3]).toHaveProperty("siteIds");
  });

  it("remembers the choice to take notes along", async () => {
    const { api } = await open({
      setSettings: async () => ({ exportIncludeNotes: true }) as never,
      exportReport: async () => ({ path: null }),
    });
    exportMenu();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Notizen/ }));
    await settle();
    expect(api.setSettings).toHaveBeenCalledWith({ exportIncludeNotes: true });
    await pick("CSV-Bericht");
    expect(api.exportReport.mock.calls[0][3]).toEqual({ includeNotes: true });
  });

  it("says when that choice cannot be kept", async () => {
    await open({
      setSettings: async () => {
        throw new Error("disk full");
      },
    });
    exportMenu();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Notizen/ }));
    await settle();
    expect(screen.getByText("disk full")).toBeTruthy();
  });

  it("moves into the other menu when there is no room", async () => {
    const { api } = await open(
      { exportReport: async () => ({ path: null }) },
      true,
    );
    moreMenu();
    await pick("PDF-Bericht");
    expect(api.exportReport).toHaveBeenCalledTimes(1);
  });
});

describe("the check before an export", () => {
  const notice = (): string => {
    exportMenu();
    return pageText(screen.getByRole("menu"));
  };

  it("names what is still provisional", async () => {
    useAppStore.setState({
      dealerships: [
        makeSite("a", { boundary: makeBoundary({ reviewRequired: true }) }),
        makeSite("b", {
          detection: undefined,
          risk: makeRisk(0, {
            ealBreakdown: {
              hail: 0,
              total: 0,
              hailDetail: makeHailDetail({
                vehicles: 0,
                exposedVehicles: 0,
                vehicleSource: "none",
              }),
            },
          }),
        }),
        makeSite("c", { risk: undefined, detection: undefined }),
      ],
      pendingAnalysis: [{ id: "row", name: "Ohne Ort" }],
      analysisErrors: { row: "not found" },
    });
    await open();
    const text = notice();
    expect(text).toContain("Vorläufig: 2 von 3 Standorten analysiert");
    expect(text).toContain("1 Standort ohne Fahrzeugzahl");
    expect(text).toContain("1 Grenze ungeprüft");
    expect(text).toContain("1 Zeile nicht verortet –");
  });

  it("is silent when nothing is", async () => {
    await open();
    expect(notice()).not.toContain("vorläufig");
  });
});

describe("the other actions", () => {
  it("open the comparison and the screening run", async () => {
    const { onScreeningRun } = await open({ listSessions: async () => [] });
    moreMenu();
    await pick("Vergleichen");
    expect(
      screen.getByRole("dialog", { name: "Portfoliovergleich" }),
    ).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();
    moreMenu();
    await pick(/Screening bis zur Prüfung/);
    expect(onScreeningRun).toHaveBeenCalledTimes(1);
  });

  it("save a state of the portfolio", async () => {
    const { api } = await open();
    moreMenu();
    await pick("Stand speichern");
    expect(api.saveSession).toHaveBeenCalledWith(
      expect.objectContaining({ snapshotOf: "s1" }),
    );
  });

  it("offer the site questions only with an engine", async () => {
    await open();
    moreMenu();
    expect(
      screen.queryByRole("menuitem", { name: /Standort-Fragen/ }),
    ).toBeNull();
  });
});

describe("the site questions for every site", () => {
  const answer = vi.fn();
  const question = async (
    api: Partial<Window["api"]> = {},
    engine: "llm" | "ollama" = "ollama",
  ): Promise<ReturnType<typeof renderDashboard>> => {
    useDecisionStore.setState({
      loaded: true,
      engine,
      local: engine === "ollama",
    });
    const view = await open({
      decisionEngine: async () =>
        ({ engine, model: "m", local: engine === "ollama" }) as never,
      getSettings: withAi,
      answerSiteQuestions: answer,
      ...api,
    });
    moreMenu();
    return view;
  };
  const start = (): Promise<void> => pick(/Standort-Fragen für alle prüfen/);
  const reply = (
    at = "2027-01-02T10:00:00.000Z",
  ): { answers: SiteAnswer[] } => ({
    answers: [
      {
        question: "hailNet",
        value: "no",
        source: "model",
        engine: "ollama",
        model: "m",
        at,
      },
    ],
  });

  beforeEach(() => {
    answer.mockReset().mockResolvedValue(reply());
    useAppStore.setState({
      dealerships: [
        makeSite("low", { risk: makeRisk(10) }),
        makeSite("high", { risk: makeRisk(900), lat: 48 }),
        makeSite("new", { risk: undefined }),
      ],
    });
  });

  it("asks the analysed ones, the highest EAL first, and keeps the answers", async () => {
    await question();
    expect(pageText(screen.getByRole("menu"))).toContain(
      "die Luftbilder bleiben auf diesem Computer",
    );
    await start();
    expect(answer.mock.calls.map(([request]) => request.siteId)).toEqual([
      "high",
      "low",
    ]);
    expect(
      screen.getByText(
        "Standort-Fragen für 2 Standorte beantwortet (0 fehlgeschlagen)",
      ),
    ).toBeTruthy();
    const stored = useAppStore.getState().dealerships;
    expect(stored[1].siteAnswers?.[0]).toMatchObject({ value: "no" });
    expect(stored[2].siteAnswers).toBeUndefined();
    // Asked once: nothing is left for a second run.
    moreMenu();
    await start();
    expect(answer).toHaveBeenCalledTimes(2);
    expect(
      screen.getByText(/Alle analysierten Standorte haben schon Antworten/),
    ).toBeTruthy();
  });

  it("shows how far it is and stops when asked", async () => {
    let finish = (): void => {};
    answer.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(reply());
        }),
    );
    await question();
    await start();
    expect(
      screen.getByText("Standort-Fragen: 0 von 2 Standorten"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Anhalten" }));
    finish();
    await settle();
    expect(answer).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(
        "Standort-Fragen für 1 Standort beantwortet (0 fehlgeschlagen)",
      ),
    ).toBeTruthy();
  });

  it("counts a site that failed and goes on", async () => {
    answer.mockRejectedValueOnce(new Error("busy"));
    await question();
    await start();
    expect(
      screen.getByText(
        "Standort-Fragen für 1 Standort beantwortet (1 fehlgeschlagen)",
      ),
    ).toBeTruthy();
  });

  it("gives up after three failures in a row and says why", async () => {
    useAppStore.setState({
      dealerships: ["a", "b", "c", "d"].map((id) => makeSite(id)),
    });
    answer.mockRejectedValue(new Error("refused"));
    await question();
    await start();
    expect(answer).toHaveBeenCalledTimes(3);
    expect(
      screen.getByText("Die Standort-Fragen konnten nicht beantwortet werden"),
    ).toBeTruthy();
    expect(screen.getByText("refused")).toBeTruthy();
  });

  it("needs an AI provider when the AI model is to answer", async () => {
    await question({ getSettings: async () => ({}) as never }, "llm");
    expect(pageText(screen.getByRole("menu"))).toContain(
      "KI-Assistent noch nicht eingerichtet",
    );
    await start();
    expect(answer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "KI einrichten" }));
    expect(currentPath()).toBe("/settings");
  });
});

describe("the menu of tiles", () => {
  it("shows and hides tiles, says why one is empty, and resets", () => {
    const onToggle = vi.fn();
    const onReset = vi.fn();
    renderDashboard(
      <TileMenu
        tileOrder={["summary"]}
        tileLabels={new Map([["summary", "Portfolio-KPIs"]])}
        emptyHints={new Map([["clusters", "Keine Kumulation"]])}
        onToggle={onToggle}
        onReset={onReset}
      />,
    );
    openMenu(screen.getByRole("button", { name: "Dashboard anpassen" }));
    const summary = screen.getByRole("menuitemcheckbox", {
      name: "Portfolio-KPIs",
    });
    expect(summary.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(summary);
    expect(onToggle).toHaveBeenCalledWith("summary", false);
    fireEvent.click(
      screen.getByRole("menuitemcheckbox", { name: /Keine Kumulation/ }),
    );
    expect(onToggle).toHaveBeenLastCalledWith("clusters", true);
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Layout zurücksetzen" }),
    );
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
