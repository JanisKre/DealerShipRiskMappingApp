// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { join } from "node:path";
import { defaultDashboardSurface, type A2uiSurface } from "@shared/a2ui";
import type { LlmStreamChunk, LlmStreamRequest } from "@shared/ipc-schema";
import { LLM_CONTEXT_MAX_CHARS } from "@shared/ipc-schema";
import type { ChatMessage, Conversation } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useConversationStore } from "@renderer/store/conversationStore";
import { useDashboardStore } from "@renderer/store/dashboardStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  analyzedSite,
  chunkStream,
  click,
  conversation,
  deferred,
  NO_AI,
  openMenu,
  renderApp,
  route,
  settle,
  site,
  type,
  WITH_AI,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { ChatView } from "./ChatView";

const NORD = analyzedSite("nord", "Autohaus Nordlicht", 9_000, { hailZone: 5 });
const SUED = analyzedSite("sued", "Autohaus Südwind", 4_000, { hailZone: 2 });
const NEU = site("neu", "Autohaus Neuland");

let llm = chunkStream<[LlmStreamRequest], LlmStreamChunk>();
const onOpenLocation = vi.fn<(id: string) => void>();
const onShowLocation = vi.fn<(id: string) => void>();

beforeEach(() => {
  llm = chunkStream();
  onOpenLocation.mockReset();
  onShowLocation.mockReset();
  useAppStore.setState({ dealerships: [NORD, SUED, NEU] });
});

async function openChat(
  api: Partial<DrmApi> = {},
  props: Partial<React.ComponentProps<typeof ChatView>> = {},
): Promise<FakeApi> {
  const view = renderApp(
    <ChatView
      onOpenLocation={onOpenLocation}
      onShowLocation={onShowLocation}
      {...props}
    />,
    {
      at: "/start",
      api: {
        getSettings: async () => WITH_AI,
        listConversations: async () => [],
        mcpChatLookup: async () => ({
          results: "",
          used: [],
          needsApproval: [],
        }),
        llmStream: llm.method,
        ...api,
      },
    },
  );
  await settle();
  return view.api;
}

const openChatWithoutAi = (
  api: Partial<DrmApi> = {},
  props: Partial<React.ComponentProps<typeof ChatView>> = {},
): Promise<FakeApi> =>
  openChat({ getSettings: async () => NO_AI, ...api }, props);

const composer = (): HTMLElement =>
  screen.getByPlaceholderText("Frage an die KI stellen…");

async function ask(question: string): Promise<void> {
  type(composer(), question);
  fireEvent.keyDown(composer(), { key: "Enter" });
  await settle();
}

const log = (): string => screen.getByRole("log").textContent ?? "";
const stored = (): ChatMessage[] => useConversationStore.getState().messages;
const lastRequest = (): Extract<LlmStreamRequest, { kind: "chat" }> => {
  const [request] = llm.requests[llm.requests.length - 1];
  if (request.kind !== "chat") throw new Error("not a chat request");
  return request;
};

function surface(title: string): A2uiSurface {
  return defaultDashboardSurface({
    title,
    count: "Anzahl",
    eal: "EAL",
    exposure: "Exposure",
    vehicles: "Fahrzeuge",
    byZone: "Je Zone",
    topEal: "Höchste",
    table: "Tabelle",
  });
}

describe("asking a question", () => {
  it("streams the answer, keeps it with its model and saves the conversation", async () => {
    const api = await openChat();
    await ask("Worauf soll ich achten?");

    expect(lastRequest().messages).toEqual([
      { role: "user", content: "Worauf soll ich achten?" },
    ]);
    expect(lastRequest().sessionContext).toContain("Autohaus Nordlicht");
    expect(lastRequest().toolResults).toBeUndefined();
    expect(composer()).toHaveProperty("value", "");

    await llm.send({ type: "token", token: "Auf den " });
    await llm.send({ type: "token", token: "Hagel." });
    expect(log()).toContain("Auf den Hagel.");
    expect(screen.getByRole("log").getAttribute("aria-busy")).toBe("true");
    expect(stored()).toHaveLength(1);

    await llm.send({ type: "done", model: "test-model-2026" });
    expect(stored()[1]).toEqual({
      role: "assistant",
      content: "Auf den Hagel.",
      model: "test-model-2026",
    });
    expect(screen.getByRole("log").getAttribute("aria-busy")).toBe("false");
    const saved = api.saveConversation.mock.lastCall?.[0] as Conversation;
    expect(saved.name).toBe("Worauf soll ich achten?");
    expect(saved.messages).toHaveLength(2);
  });

  it("shows why an answer failed", async () => {
    await openChat();
    await ask("Worauf soll ich achten?");
    await llm.send({ type: "error", message: "the line is down" });
    expect(log()).toContain("the line is down");
    expect(stored()).toHaveLength(1);
  });

  it("says so when the model writes nothing", async () => {
    await openChat();
    await ask("Worauf soll ich achten?");
    await llm.send({ type: "done" });
    expect(log()).toContain("Das Modell hat keine Antwort geschrieben");
  });

  it("keeps the part that was written when the user stops the answer", async () => {
    await openChat();
    await ask("Worauf soll ich achten?");
    await llm.send({ type: "token", token: "Der erste Satz." });
    click("button", "Antwort stoppen");
    await settle();

    expect(llm.cancel).toHaveBeenCalled();
    expect(stored()[1].content).toBe("Der erste Satz.");
    expect(
      screen.queryByRole("button", { name: "Antwort stoppen" }),
    ).toBeNull();
  });

  it("asks the last question again in place of the old answer", async () => {
    await openChat();
    await ask("Worauf soll ich achten?");
    await llm.send(
      { type: "token", token: "Erste Antwort." },
      { type: "done" },
    );
    click("button", "Antwort neu erzeugen");
    await settle();

    expect(llm.requests).toHaveLength(2);
    expect(lastRequest().messages).toEqual([
      { role: "user", content: "Worauf soll ich achten?" },
    ]);
    await llm.send(
      { type: "token", token: "Zweite Antwort." },
      { type: "done" },
    );
    expect(stored().map((m) => m.content)).toEqual([
      "Worauf soll ich achten?",
      "Zweite Antwort.",
    ]);
  });

  it("marks figures of the answer that the app never gave the model", async () => {
    await openChat();
    await ask("Worauf soll ich achten?");
    await llm.send(
      { type: "token", token: "Der Schaden liegt bei 777.123 €." },
      { type: "done" },
    );
    expect(stored()[1].numberCheck).toEqual({
      basis: "data",
      unsupported: [expect.stringContaining("777.123")],
    });
    expect(log()).toContain("Diese Zahlen stehen nicht in den Daten");
  });

  it("condenses what no longer fits into the request", async () => {
    const messages = Array.from({ length: 24 }, (_, i): ChatMessage => ({
      role: i % 2 ? "assistant" : "user",
      content: `Nachricht ${i + 1}`,
    }));
    useConversationStore.setState({ activeId: "alt", messages });
    await openChat();
    await ask("Und jetzt?");

    const request = lastRequest();
    expect(request.messages.length).toBeLessThanOrEqual(20);
    expect(request.messages[request.messages.length - 1].content).toBe(
      "Und jetzt?",
    );
    expect(request.sessionContext).toContain(
      "Earlier part of this conversation",
    );
    expect(request.sessionContext).toContain("User: Nachricht 1");
  });

  it("sends the full context when the settings cannot be read", async () => {
    await openChat({
      getSettings: () => Promise.reject(new Error("settings locked")),
    });
    await ask("Worauf soll ich achten?");
    expect(lastRequest().sessionContext).toContain("Autohaus Südwind");
  });

  it("sends a smaller context to a model with a small window", async () => {
    useAppStore.setState({
      dealerships: Array.from({ length: 300 }, (_, i) =>
        analyzedSite(`s${i}`, `Autohaus Nummer ${i}`, 1_000 + i),
      ),
    });
    const capabilities = {
      provider: "openai",
      model: "test-model",
      checkedAt: "2026-03-02T09:00:00.000Z",
      contextSource: "reported",
      vision: "no",
      json: "yes",
    } as const;
    await openChat({
      getSettings: async () => ({
        ...WITH_AI,
        llmCapabilities: { ...capabilities, contextTokens: 4_096 },
      }),
    });
    await ask("Worauf soll ich achten?");
    const length = lastRequest().sessionContext?.length ?? 0;
    expect(length).toBeGreaterThan(0);
    expect(length).toBeLessThan(LLM_CONTEXT_MAX_CHARS / 4);
  });
});

describe("another conversation opened while an answer is under way", () => {
  it("stops the answer and does not write it into the other one", async () => {
    const other = conversation("b", "Ältere Runde", [
      { role: "user", content: "Frage von gestern" },
    ]);
    await openChat({
      listConversations: async () => [other],
      loadConversation: async () => other,
    });
    await ask("Worauf soll ich achten?");
    await llm.send({ type: "token", token: "Halbe Antwort" });

    click("button", /Konversation wechseln/);
    fireEvent.click(
      await screen.findByRole("option", { name: /Ältere Runde/ }),
    );
    await settle();

    expect(llm.cancel).toHaveBeenCalled();
    expect(stored()).toEqual(other.messages);
    expect(log()).toContain("Frage von gestern");
    expect(log()).not.toContain("Halbe Antwort");
  });

  it("starts an empty one with the plus button", async () => {
    useConversationStore.setState({
      activeId: "alt",
      messages: [{ role: "user", content: "Frage von gestern" }],
    });
    await openChat();
    click("button", "Neue Konversation");
    expect(screen.getByText("Noch keine Fragen")).toBeTruthy();
    expect(stored()).toEqual([]);
  });

  it("renames and deletes a conversation of the list", async () => {
    const other = conversation("b", "Ältere Runde");
    const api = await openChat({
      listConversations: async () => [other],
      loadConversation: async () => other,
    });
    const rowMenu = async (): Promise<void> => {
      click("button", /Konversation wechseln/);
      openMenu(
        await screen.findByRole("button", {
          name: "Aktionen für Ältere Runde",
        }),
      );
    };
    await rowMenu();
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Umbenennen" }),
    );
    type(await screen.findByLabelText("Name"), "Hagel im Süden");
    click("button", "Umbenennen");
    await settle();
    expect(api.saveConversation).toHaveBeenCalledWith({
      ...other,
      name: "Hagel im Süden",
    });

    await rowMenu();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Löschen" }));
    fireEvent.click(await screen.findByRole("button", { name: "Löschen" }));
    await settle();
    expect(api.deleteConversation).toHaveBeenCalledWith("b");
  });
});

describe("lookups before the answer", () => {
  it("reads what the question needs and names it above the answer", async () => {
    const api = await openChat({
      planChatTools: async () => ({
        calls: [
          { tool: "evidence", locationId: "nord" },
          { tool: "hailHistory", locationId: "nord" },
        ],
      }),
      hailHistory: () => Promise.reject(new Error("station data missing")),
    });
    await ask("Woher kommen die Werte von Autohaus Nordlicht?");

    expect(api.planChatTools).toHaveBeenCalledWith({
      question: "Woher kommen die Werte von Autohaus Nordlicht?",
      locations: [
        { id: "nord", name: "Autohaus Nordlicht" },
        { id: "sued", name: "Autohaus Südwind" },
        { id: "neu", name: "Autohaus Neuland" },
      ],
      selectedId: null,
    });
    expect(lastRequest().toolResults).toContain(
      "[evidence] Autohaus Nordlicht",
    );
    expect(lastRequest().toolResults).toContain("lookup failed");
    expect(log()).toContain(
      "Abgerufene Belege: Herkunft der Werte – Autohaus Nordlicht · Hagelhistorie (DWD-Stationen) – Autohaus Nordlicht (fehlgeschlagen)",
    );
  });

  it.each([
    ["nothing is needed", async () => ({ calls: [] })],
    ["the plan fails", () => Promise.reject(new Error("no plan"))],
  ] as const)("answers from the portfolio alone when %s", async (_, plan) => {
    await openChat({
      planChatTools: plan as unknown as DrmApi["planChatTools"],
    });
    await ask("Wie steht es um Autohaus Nordlicht?");
    expect(llm.requests).toHaveLength(1);
    expect(lastRequest().toolResults).toBeUndefined();
    expect(log()).not.toContain("Abgerufene Belege");
  });

  it("names external sources and tools that wait for an allowance", async () => {
    await openChat({
      mcpChatLookup: async () => ({
        results: "Hallenplan: 40 Plätze",
        used: [
          { server: "Gebäudedaten", tool: "halls", ok: true },
          { server: "Gebäudedaten", tool: "roofs", ok: false },
        ],
        needsApproval: [{ server: "Wetterarchiv", tool: "storms" }],
      }),
    });
    await ask("Worauf soll ich achten?");
    expect(lastRequest().toolResults).toBe("Hallenplan: 40 Plätze");
    expect(log()).toContain(
      "Externe Quelle (verbundener MCP-Server): Gebäudedaten – halls · Gebäudedaten – roofs (fehlgeschlagen)",
    );
    expect(log()).toContain("Wetterarchiv – storms");
  });

  it("answers without the external source when it fails", async () => {
    await openChat({
      mcpChatLookup: () => Promise.reject(new Error("offline")),
    });
    await ask("Worauf soll ich achten?");
    expect(llm.requests).toHaveLength(1);
    expect(log()).not.toContain("Externe Quelle");
  });

  it("does not answer a question that was stopped during the lookup", async () => {
    const plan = deferred<Awaited<ReturnType<DrmApi["planChatTools"]>>>();
    await openChat({ planChatTools: () => plan.promise });
    await ask("Wie steht es um Autohaus Nordlicht?");
    expect(log()).toContain("Belege werden abgerufen…");
    click("button", "Antwort stoppen");
    await plan.resolve({ calls: [] });
    expect(llm.requests).toHaveLength(0);
    expect(log()).not.toContain("Belege werden abgerufen…");
  });
});

describe("questions over the whole portfolio", () => {
  it("computes the result itself and hands it to the model", async () => {
    const api = await openChat({
      translatePortfolioQuery: async () => ({
        query: { measure: "count", filter: { minHailZone: 4 } },
      }),
    });
    await ask("Wie viele Standorte liegen ab Zone 4?");

    expect(api.translatePortfolioQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        question: "Wie viele Standorte liegen ab Zone 4?",
        context: expect.objectContaining({ locationCount: 3 }),
      }),
    );
    const evidence = screen.getByLabelText("Über alle Standorte berechnet");
    expect(evidence.textContent).toContain("Hagelzone ab 4");
    expect(evidence.textContent).toContain("1 von 3 Standorten");
    expect(lastRequest().toolResults).toBeTruthy();

    await llm.send(
      { type: "token", token: "Es sind 1 Standort und 4711 Fahrzeuge." },
      { type: "done" },
    );
    expect(stored()[1].numberCheck).toEqual({
      basis: "result",
      unsupported: ["4711"],
    });
  });

  it("gives the ordinary answer when the translation fails", async () => {
    await openChat({
      translatePortfolioQuery: () => Promise.reject(new Error("no json")),
    });
    await ask("Wie viele Standorte liegen ab Zone 4?");
    expect(llm.requests).toHaveLength(1);
    expect(screen.queryByLabelText("Über alle Standorte berechnet")).toBeNull();
  });

  it("cancels the translation when the user stops", async () => {
    const answer = deferred<{ query: null }>();
    const api = await openChat({
      translatePortfolioQuery: () => answer.promise,
      cancelLlmRequest: () => Promise.reject(new Error("already over")),
    });
    await ask("Wie viele Standorte liegen ab Zone 4?");
    const [{ requestId }] = api.translatePortfolioQuery.mock.calls[0] as [
      { requestId: string },
    ];
    click("button", "Antwort stoppen");
    await settle();
    expect(api.cancelLlmRequest).toHaveBeenCalledWith(requestId);
    await answer.resolve({ query: null });
    expect(llm.requests).toHaveLength(0);
  });

  it("is not asked for an empty portfolio", async () => {
    useAppStore.setState({ dealerships: [] });
    const api = await openChat();
    await ask("Wie viele Standorte liegen ab Zone 4?");
    expect(api.translatePortfolioQuery).not.toHaveBeenCalled();
    expect(llm.requests).toHaveLength(1);
  });
});

describe("commands the app runs itself", () => {
  it("opens a location without asking the model", async () => {
    await openChat();
    await ask("öffne Autohaus Nordlicht");
    expect(onOpenLocation).toHaveBeenCalledWith("nord");
    expect(stored()[1]).toEqual({
      role: "assistant",
      content: "Autohaus Nordlicht geöffnet.",
      source: "app",
    });
    expect(llm.requests).toHaveLength(0);
    // There is no answer of the AI that could be written again.
    expect(
      screen.queryByRole("button", { name: "Antwort neu erzeugen" }),
    ).toBeNull();
  });

  it("shows a location on the map", async () => {
    await openChat();
    await ask("zeige Autohaus Südwind auf der Karte");
    expect(onShowLocation).toHaveBeenCalledWith("sued");
    expect(log()).toContain("Autohaus Südwind auf der Karte gezeigt.");
  });

  it("switches a map layer on and goes to the map", async () => {
    await openChat();
    await ask("Zeige Hagelzonen auf der Karte");
    expect(useMapStore.getState().layers.hailZones).toBe(true);
    expect(route()).toBe("/");
    expect(log()).toContain("Hagelzonen auf der Karte eingeblendet.");
  });

  it("exports the report of the saved portfolio", async () => {
    useAppStore.setState({ sessionId: "p1", sessionName: "Hagel Süd" });
    const api = await openChat({
      exportReport: async () => ({ path: join("reports", "hagel.pdf") }),
    });
    await ask("Exportiere den PDF-Bericht");
    await waitFor(() =>
      expect(log()).toContain("Bericht gespeichert: hagel.pdf"),
    );
    expect(api.exportReport).toHaveBeenCalledWith(
      useAppStore.getState().sessionId,
      "pdf",
      "de",
    );
  });

  it("says when the export was cancelled or failed", async () => {
    useAppStore.setState({ sessionId: "p1", sessionName: "Hagel Süd" });
    const api = await openChat({ exportReport: async () => ({ path: null }) });
    await ask("Exportiere den PDF-Bericht");
    await waitFor(() => expect(log()).toContain("Export abgebrochen."));

    api.exportReport.mockRejectedValue(new Error("disk full"));
    await ask("Exportiere den PDF-Bericht");
    await waitFor(() =>
      expect(log()).toContain("Das hat nicht geklappt: disk full"),
    );
  });

  it("lets the page answer its own commands", async () => {
    await openChat(
      {},
      {
        onCommand: (prompt) =>
          prompt === "Kachel Zone" ? "Kachel angelegt." : null,
      },
    );
    await ask("Kachel Zone");
    expect(log()).toContain("Kachel angelegt.");
    expect(llm.requests).toHaveLength(0);
  });

  it("offers no new answer for an old command reply without a mark", async () => {
    useConversationStore.setState({
      activeId: "alt",
      messages: [
        { role: "user", content: "Kachel Zone" },
        { role: "assistant", content: "Kachel angelegt." },
      ],
    });
    await openChat({}, { isCommand: (prompt) => prompt === "Kachel Zone" });
    expect(
      screen.queryByRole("button", { name: "Antwort neu erzeugen" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Antwort kopieren" }),
    ).toBeTruthy();
  });
});

describe("without an AI provider", () => {
  it("offers only commands that work, and runs one from its chip", async () => {
    useAppStore.setState({ selectedId: "nord" });
    await openChatWithoutAi();
    expect(
      screen.getByText("Diese Befehle funktionieren auch ohne KI:"),
    ).toBeTruthy();
    click("button", "Öffne Autohaus Nordlicht");
    await settle();
    expect(onOpenLocation).toHaveBeenCalledWith("nord");
    // Still at hand after the first command.
    expect(
      screen.getByRole("button", { name: "Zeige Kumulationen auf der Karte" }),
    ).toBeTruthy();
  });

  it("keeps a question in the composer and says what it needs", async () => {
    await openChatWithoutAi();
    await ask("Worauf soll ich achten?");
    expect(
      screen.getByText(/Für Fragen ist ein KI-Anbieter nötig/),
    ).toBeTruthy();
    expect(composer()).toHaveProperty("value", "Worauf soll ich achten?");
    expect(stored()).toEqual([]);
  });

  it("builds the starter dashboard instead of an adapted one", async () => {
    const api = await openChatWithoutAi({ listDashboards: async () => [] });
    await ask("Baue mir ein Dashboard zu Zone 4");
    await waitFor(() =>
      expect(log()).toContain(
        "Ohne KI-Anbieter habe ich die Vorlage „Portfolio-Überblick“ angelegt",
      ),
    );
    expect(api.saveDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Portfolio-Überblick", prompt: "" }),
    );
    expect(api.generateDashboard).not.toHaveBeenCalled();
    expect(route()).toBe("/dashboard");
  });
});

describe("dashboards by request", () => {
  const shown = {
    id: "d1",
    name: "Zonen",
    createdAt: "2026-03-02T09:00:00.000Z",
    updatedAt: "2026-03-02T09:00:00.000Z",
    prompt: "Zonen",
    surface: surface("Zonen"),
  };

  it("builds a new one and shows it", async () => {
    const api = await openChat({
      listDashboards: async () => [],
      generateDashboard: async () => ({
        ok: true,
        surface: surface("Hagel ab Zone 4"),
        repaired: false,
      }),
    });
    await ask("Baue mir ein Dashboard zu Zone 4");
    await waitFor(() =>
      expect(log()).toContain("Dashboard „Hagel ab Zone 4“ ist fertig"),
    );
    expect(api.generateDashboard).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: "Baue mir ein Dashboard zu Zone 4",
        current: null,
      }),
    );
    expect(route()).toBe("/dashboard");
  });

  it("explains what stood in the way when it cannot be built", async () => {
    await openChat({
      generateDashboard: async () => ({
        ok: false,
        issues: [{ path: "k1", message: "unknown measure" }],
      }),
    });
    await ask("Baue mir ein Dashboard zu Zone 4");
    await waitFor(() => expect(log()).toContain("(unknown measure)"));
    expect(route()).toBe("/start");
  });

  it("warns when no location fits what the dashboard shows", async () => {
    await openChat({
      listDashboards: async () => [],
      generateDashboard: async () => ({
        ok: true,
        surface: {
          surfaceId: "s",
          catalogId: surface("x").catalogId,
          title: "Zone 6",
          components: [
            {
              id: "root",
              component: "KpiCard",
              title: "Anzahl",
              value: {
                "@call": "aggregate",
                args: { measure: "count", filter: { minHailZone: 6 } },
              },
            },
          ],
        },
        repaired: false,
      }),
    });
    await ask("Baue mir ein Dashboard zu Zone 6");
    await waitFor(() =>
      expect(log()).toContain("Kein Standort im Portfolio passt"),
    );
  });

  it("warns when a town of the request was left out", async () => {
    useAppStore.setState({
      dealerships: [
        analyzedSite("a", "Autohaus Nordlicht", 9_000, {
          address: "Musterweg 1, 12345 Musterstadt",
        }),
      ],
    });
    await openChat({
      listDashboards: async () => [],
      generateDashboard: async () => ({
        ok: true,
        surface: surface("Musterstadt"),
        repaired: false,
      }),
    });
    await ask("Baue mir ein Dashboard zu Musterstadt");
    await waitFor(() =>
      expect(log()).toContain("Achtung: Die Anfrage nennt Musterstadt"),
    );
  });

  it("changes the one on screen when the message asks for that", async () => {
    useDashboardStore.setState({ active: shown });
    const api = await openChat(
      {
        classifyChatIntent: async () => ({ intent: "edit" }),
        listDashboards: async () => [],
        generateDashboard: async () => ({
          ok: true,
          surface: surface("Zonen neu"),
          repaired: false,
        }),
      },
      { dashboardPage: true },
    );
    await ask("Das könnte übersichtlicher sein");
    await waitFor(() =>
      expect(log()).toContain("Dashboard „Zonen neu“ ist angepasst."),
    );
    expect(api.classifyChatIntent).toHaveBeenCalledWith({
      message: "Das könnte übersichtlicher sein",
      dashboardTitle: "Zonen",
    });
    expect(api.saveDashboard).toHaveBeenCalledWith(
      expect.objectContaining({ id: "d1", name: "Zonen neu" }),
    );
  });

  it.each([
    ["is an ordinary question", async () => ({ intent: "chat" as const })],
    ["cannot be classified", () => Promise.reject(new Error("no answer"))],
  ])("answers in text when the message %s", async (_, classify) => {
    useDashboardStore.setState({ active: shown });
    await openChat({ classifyChatIntent: classify }, { dashboardPage: true });
    await ask("Was bedeutet das?");
    expect(llm.requests).toHaveLength(1);
    await llm.send(
      { type: "token", token: "Es heißt dies." },
      { type: "done" },
    );
    expect(stored().map((m) => m.content)).toEqual([
      "Was bedeutet das?",
      "Es heißt dies.",
    ]);
  });
});

describe("what the chat shows around the messages", () => {
  it("states what the AI sees and links locations in an answer", async () => {
    useAppStore.setState({ selectedId: "sued", sessionName: "Hagel Süd" });
    useConversationStore.setState({
      activeId: "alt",
      messages: [
        { role: "user", content: "Wer ist vorn?" },
        { role: "assistant", content: "Vorn liegt Autohaus Nordlicht." },
      ],
    });
    await openChat();
    expect(
      screen.getByText(
        "Bezieht sich auf: Hagel Süd · 3 Standorte · ausgewählt: Autohaus Südwind",
      ),
    ).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole("log")).getByText("Autohaus Nordlicht"),
    );
    expect(onOpenLocation).toHaveBeenCalledWith("nord");
  });

  it("closes from its header", async () => {
    const onClose = vi.fn();
    await openChat({}, { onClose });
    click("button", "KI-Assistent schließen");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks an example question from its chip", async () => {
    await openChat({}, { extraPrompts: ["Erkläre die Kacheln"] });
    click("button", "Erkläre die Kacheln");
    await settle();
    expect(lastRequest().messages[0].content).toBe("Erkläre die Kacheln");
  });
});
