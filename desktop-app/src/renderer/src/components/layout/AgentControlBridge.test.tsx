// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentCommand, AgentCommandRequest } from "@shared/agent-control";
import { useScreeningRunStore } from "@renderer/lib/screeningRun";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  analyzedSite,
  expectToast,
  renderApp,
  route,
  session,
  settle,
  site,
  subscription,
  toasts,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { AgentControlBridge } from "./AgentControlBridge";

const ID = "00000000-0000-4000-8000-000000000001";
const NORD = analyzedSite("n1", "Autohaus Nordlicht", 9_000);
const NEU = site("n2", "Autohaus Neuland");

beforeEach(() => {
  useAppStore.setState({
    sessionId: "nord",
    sessionName: "Hagel Nord",
    dealerships: [NORD, NEU],
  });
});

afterEach(() => {
  useScreeningRunStore.setState(useScreeningRunStore.getInitialState(), true);
  window.location.hash = "";
});

let commands = subscription<AgentCommandRequest>();

function connect(api: Partial<DrmApi> = {}): FakeApi {
  commands = subscription();
  return renderApp(<AgentControlBridge />, {
    hash: true,
    at: "/settings",
    api: {
      onAgentCommand: commands.method,
      attachAnalysisJob: async () => ({ job: null, outcomes: [] }),
      ...api,
    },
  }).api;
}

/** Sends a command and returns what the window answered. */
async function send(api: FakeApi, command: AgentCommand): Promise<unknown> {
  await commands.emit({ id: ID, command });
  await vi.waitFor(() => expect(api.agentCommandResult).toHaveBeenCalled());
  const answer = api.agentCommandResult.mock.lastCall?.[0] as {
    id: string;
    result: unknown;
  };
  expect(answer.id).toBe(ID);
  return answer.result;
}

describe("commands of a connected tool", () => {
  it("reads the state of the window without announcing it", async () => {
    const api = connect();
    expect(await send(api, { type: "getState" })).toMatchObject({
      ok: true,
      state: {
        view: "settings",
        portfolio: { name: "Hagel Nord", locations: 2, analyzed: 1 },
      },
    });
    expect(toasts()).toBe("");
  });

  it("opens a saved portfolio and says who asked for it", async () => {
    const sued = session("sued", "Hagel Süd", [site("s1", "Autohaus Südwind")]);
    const api = connect({
      listSessions: async () => [sued],
      loadSession: async () => sued,
    });
    expect(
      await send(api, { type: "openPortfolio", portfolioId: "sued" }),
    ).toMatchObject({ ok: true });
    expect(useAppStore.getState().sessionId).toBe("sued");
    await expectToast(
      "Portfolio „Hagel Süd“ geöffnet",
      "Ausgelöst über MCP von einem verbundenen KI-Werkzeug",
    );
  });

  it("shows a location with its details on the map", async () => {
    const api = connect();
    await send(api, {
      type: "showLocation",
      location: "Autohaus Nordlicht",
      details: true,
    });
    expect(useAppStore.getState().selectedId).toBe("n1");
    expect(useMapStore.getState().detailDialogId).toBe("n1");
    expect(route()).toBe("/");
    await expectToast("Standort „Autohaus Nordlicht“ angezeigt");
  });

  it("opens a page and answers with it", async () => {
    const api = connect();
    expect(
      await send(api, { type: "openView", view: "dashboard" }),
    ).toMatchObject({ ok: true, state: { view: "dashboard" } });
    expect(route()).toBe("/dashboard");
    await expectToast("Seite „Dashboard“ geöffnet");
  });

  it("starts and stops an analysis", async () => {
    const reanalyzeDealerships = vi.fn(async () => {});
    const cancelAnalysis = vi.fn(async () => {});
    useAppStore.setState({ reanalyzeDealerships, cancelAnalysis });
    const api = connect();
    expect(
      await send(api, { type: "startAnalysis", scope: "unanalysed" }),
    ).toMatchObject({ ok: true, started: 1 });
    expect(reanalyzeDealerships).toHaveBeenCalledWith(["n2"]);
    await expectToast("Analyse für 1 Standort gestartet");

    useAppStore.setState({ analyzing: true });
    await send(api, { type: "stopAnalysis" });
    expect(cancelAnalysis).toHaveBeenCalledTimes(1);
    await expectToast("Analyse wird gestoppt");
  });

  it("starts a screening run marked as the tool's", async () => {
    useAppStore.setState({ dealerships: [NORD] });
    const api = connect();
    expect(
      await send(api, { type: "runScreening", siteQuestions: false }),
    ).toMatchObject({ ok: true });
    await expectToast("Screening bis zur Prüfung gestartet");
    await vi.waitFor(() =>
      expect(useAppStore.getState().runs[0]?.status).not.toBe("running"),
    );
    expect(useAppStore.getState().runs[0]?.startedBy).toBe("agent");
  });

  it("puts a proposed address on the user's list and changes nothing itself", async () => {
    const api = connect({
      geocode: async () => [
        {
          lat: 51.5,
          lon: 7.1,
          label: "Musterweg 1, 12345 Musterstadt",
          source: "nominatim",
        },
      ],
    });
    expect(
      await send(api, {
        type: "proposeChange",
        location: "n2",
        change: { kind: "address", address: "Musterweg 1, 12345 Musterstadt" },
      }),
    ).toMatchObject({ ok: true, proposed: 1 });
    expect(api.geocode).toHaveBeenCalledWith(
      "Musterweg 1, 12345 Musterstadt",
      "Autohaus Neuland",
    );
    const state = useAppStore.getState();
    expect(state.proposals).toMatchObject([
      { siteId: "n2", source: "agent", status: "open" },
    ]);
    expect(state.dealerships[1]).toEqual(NEU);
    await expectToast(
      "Ein verbundenes Werkzeug hat eine Änderung vorgeschlagen",
    );
  });
});

describe("commands that do not work", () => {
  it("answers with the reason and announces nothing", async () => {
    const api = connect({ geocode: async () => [] });
    expect(
      await send(api, {
        type: "showLocation",
        location: "Autohaus Nirgendwo",
        details: false,
      }),
    ).toEqual({
      ok: false,
      error: "unknownLocation",
      detail: "Autohaus Nirgendwo",
    });
    expect(
      await send(api, {
        type: "proposeChange",
        location: "n2",
        change: { kind: "address", address: "Musterweg 99" },
      }),
    ).toEqual({ ok: false, error: "addressNotFound" });
    expect(toasts()).toBe("");
  });

  it("reports an unexpected error with its message", async () => {
    const api = connect({
      listSessions: () => Promise.reject(new Error("database locked")),
    });
    expect(
      await send(api, { type: "openPortfolio", portfolioId: "sued" }),
    ).toEqual({ ok: false, error: "failed", detail: "database locked" });
  });

  it("ignores a malformed message", async () => {
    const api = connect();
    await commands.emit({
      id: ID,
      command: { type: "deleteEverything" },
    } as unknown as AgentCommandRequest);
    await settle();
    expect(api.agentCommandResult).not.toHaveBeenCalled();
  });

  it("survives an answer that cannot be delivered", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const api = connect({
      agentCommandResult: () => Promise.reject(new Error("window closing")),
    });
    await send(api, { type: "openView", view: "map" });
    await vi.waitFor(() => expect(logged).toHaveBeenCalled());
    await send(api, { type: "openView", view: "parameters" });
    expect(route()).toBe("/parameters");
  });

  it("stops listening when the window goes away", () => {
    commands = subscription();
    const view = renderApp(<AgentControlBridge />, {
      api: { onAgentCommand: commands.method },
    });
    view.unmount();
    expect(commands.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
