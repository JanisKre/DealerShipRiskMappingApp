import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

/**
 * The AI channels through their registration: what reaches the service, what
 * comes back to the window and what is refused. The services are faked; the
 * cancel registry, the AI record context and the export memory are real.
 */

type Listener = (event: unknown, input: unknown) => Promise<unknown>;

const electron = vi.hoisted(() => ({
  handlers: new Map<
    string,
    (event: unknown, input: unknown) => Promise<unknown>
  >(),
  mainWindow: { id: 1 },
}));

vi.mock("electron", () => ({
  app: {
    isPackaged: false,
    getPath: () => "unused",
    getVersion: () => "0.0.0-test",
    getLocale: () => "de",
    on: () => undefined,
    once: () => undefined,
    whenReady: () => Promise.resolve(),
  },
  BrowserWindow: {
    fromWebContents: (sender: { window?: unknown }) => sender.window ?? null,
    getAllWindows: () => [],
  },
  ipcMain: {
    handle: (channel: string, fn: Listener) => {
      electron.handlers.set(channel, fn);
    },
    on: () => undefined,
  },
  clipboard: {},
  dialog: {},
  session: { defaultSession: {} },
  shell: {},
  safeStorage: { isEncryptionAvailable: () => false },
  utilityProcess: {},
  net: {},
  nativeImage: {},
}));

vi.mock("../../db/ai-log.repo");
vi.mock("../../services/ai/address-repair.service");
vi.mock("../../services/ai/agent-gateway/gateway.service");
vi.mock("../../services/ai/ai-log-export.service");
vi.mock("../../services/ai/decision.service");
vi.mock("../../services/ai/llm-agents.service", async (original) => {
  const actual =
    await original<typeof import("../../services/ai/llm-agents.service")>();
  return {
    AGENT_PROMPT_IDS: actual.AGENT_PROMPT_IDS,
    draftScenario: vi.fn(),
    extractQuestionnaireAnswers: vi.fn(),
    planChatTools: vi.fn(),
    proposeReviewOrder: vi.fn(),
    suggestColumnMapping: vi.fn(),
    translateGoal: vi.fn(),
    translatePortfolioQuery: vi.fn(),
    writeEvidenceMemo: vi.fn(),
  };
});
vi.mock("../../services/ai/llm.service");
vi.mock("../../services/ai/mcp-client.service");
vi.mock("../../services/ai/reply-photos.service");
vi.mock("../../services/ai/site-check.service");
vi.mock("../../services/ai/site-examples.service");
vi.mock("../../services/core/settings.service");

import { NO_USAGE } from "@shared/agent-runs";
import { IPC } from "@shared/ipc-channels";
import type { BoundaryResult, Settings } from "@shared/types";
import { APP_ENTRY_URL } from "../../app-protocol";
import { clearAiLog, getAiLogEntry, listAiLog } from "../../db/ai-log.repo";
import { suggestAddressRepairs } from "../../services/ai/address-repair.service";
import {
  agentGatewayStatus,
  answerAgentCommand,
  copyGatewaySetup,
  rotateAgentGatewayToken,
  saveClaudeDesktopPackage,
} from "../../services/ai/agent-gateway/gateway.service";
import { exportAiLog } from "../../services/ai/ai-log-export.service";
import {
  currentAiFeature,
  recordAiCall,
} from "../../services/ai/ai-log.service";
import {
  answerSiteQuestions,
  currentEngine,
  engineStaysLocal,
  engineTarget,
  localDecisionModels,
  testDecisionEngine,
} from "../../services/ai/decision.service";
import {
  draftScenario,
  extractQuestionnaireAnswers,
  planChatTools,
  proposeReviewOrder,
  suggestColumnMapping,
  translateGoal,
  translatePortfolioQuery,
  writeEvidenceMemo,
} from "../../services/ai/llm-agents.service";
import {
  classifyChatIntent,
  generateDashboardSurface,
} from "../../services/ai/llm.service";
import {
  listMcpServerTools,
  mcpChatLookup,
} from "../../services/ai/mcp-client.service";
import { readReplyPhotos } from "../../services/ai/reply-photos.service";
import {
  boundaryOpinion,
  checkSite,
} from "../../services/ai/site-check.service";
import {
  listExamples,
  removeExample,
  setExample,
} from "../../services/ai/site-examples.service";
import {
  getSettings,
  setDecisionApiKey,
  setMcpServerToken,
} from "../../services/core/settings.service";
import { isRememberedExport } from "../../services/io/exported-files";
import { setMainWindowProvider } from "../handle";
import { registerAiHandlers } from "./ai";

const frame = { url: APP_ENTRY_URL };
const appEvent = {
  sender: { window: electron.mainWindow, mainFrame: frame },
  senderFrame: frame,
};

/** Calls a channel the way the app's own window does. */
function call(
  channel: string,
  input?: unknown,
  event: unknown = appEvent,
): Promise<unknown> {
  const handler = electron.handlers.get(channel);
  if (!handler) throw new Error(`No handler for ${channel}`);
  return handler(event, input);
}

const REQUEST = "0b0e7c4e-6f0a-4a3f-8d6e-1a2b3c4d5e01";
const AT = "2026-12-01T10:00:00.000Z";

const boundary: BoundaryResult = {
  source: "osm",
  areaSqm: 4000,
  confidence: 0.8,
  polygon: {
    type: "Polygon",
    coordinates: [
      [
        [11, 48],
        [11.001, 48],
        [11.001, 48.001],
        [11, 48],
      ],
    ],
  },
};
const settings: Settings = { language: "de" } as Settings;
const context = {
  locationCount: 3,
  salesPartners: ["Agentur Muster"],
  subPortfolios: [],
  groups: [],
  towns: ["Musterstadt"],
};
const questions = [
  { id: "hailProtection", text: "Gibt es einen Hagelschutz?" },
];

/** Responses that do not fit the channel's schema, as the wrapper logs them. */
let mismatches: unknown[] = [];

beforeAll(() => {
  setMainWindowProvider(() => electron.mainWindow as never);
  registerAiHandlers();
});

beforeEach(() => {
  mismatches = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    mismatches.push(args);
  });
  vi.mocked(getSettings).mockReturnValue(settings);
});

afterEach(() => {
  expect(mismatches).toEqual([]);
  vi.resetAllMocks();
});

describe("chat helpers and agents", () => {
  it("returns the intent of a chat message", async () => {
    vi.mocked(classifyChatIntent).mockResolvedValue("edit");
    await expect(
      call(IPC.llmChatIntent, {
        message: "  Zeige nur Bayern  ",
        dashboardTitle: "Süd",
      }),
    ).resolves.toEqual({ intent: "edit" });
    expect(classifyChatIntent).toHaveBeenCalledWith("Zeige nur Bayern", "Süd");
  });

  it("plans the lookups for a question", async () => {
    vi.mocked(planChatTools).mockResolvedValue([
      { tool: "evidence", locationId: "s1" },
    ]);
    const locations = [{ id: "s1", name: "Autohaus Muster" }];
    await expect(
      call(IPC.llmChatTools, {
        question: "Woher kommt der Wert?",
        locations,
        selectedId: "s1",
      }),
    ).resolves.toEqual({ calls: [{ tool: "evidence", locationId: "s1" }] });
    expect(planChatTools).toHaveBeenCalledWith(
      "Woher kommt der Wert?",
      locations,
      "s1",
    );
  });

  it("hands the review order, the scenario and the dashboard to their agents", async () => {
    const items = [
      {
        id: "s1",
        reasons: ["boundary"],
        hailZone: 3,
        ealRank: 1,
        imageryAgeYears: null,
        boundarySource: "osm",
        boundaryConfidence: 0.5,
        vehicleSource: "detected",
      },
    ];
    vi.mocked(proposeReviewOrder).mockResolvedValue({
      order: ["s1"],
      notes: {},
    });
    await expect(call(IPC.llmReviewPlan, { items })).resolves.toEqual({
      order: ["s1"],
      notes: {},
    });
    expect(proposeReviewOrder).toHaveBeenCalledWith(items);

    const draft = {
      places: ["Musterstadt", "Beispielhausen"],
      widthKm: 10,
      intensityLevel: "HIGH" as const,
      name: "Zug",
    };
    vi.mocked(draftScenario).mockResolvedValue(draft);
    await expect(
      call(IPC.llmScenarioDraft, {
        description: "Von Musterstadt nach Beispielhausen",
        fallbackName: "Hagelzug",
      }),
    ).resolves.toEqual(draft);
    expect(draftScenario).toHaveBeenCalledWith(
      "Von Musterstadt nach Beispielhausen",
      "Hagelzug",
    );

    vi.mocked(generateDashboardSurface).mockResolvedValue({
      ok: false,
      issues: [{ path: "components", message: "empty" }],
    });
    await expect(
      call(IPC.llmDashboardSurface, {
        prompt: "EAL je Stadt",
        current: null,
        context,
      }),
    ).resolves.toMatchObject({ ok: false });
    expect(generateDashboardSurface).toHaveBeenCalledWith(
      "EAL je Stadt",
      null,
      context,
    );
  });

  it("returns a portfolio query, or null when the question is none", async () => {
    vi.mocked(translatePortfolioQuery)
      .mockResolvedValueOnce({ measure: "eal", top: 5 })
      .mockResolvedValueOnce(null);
    const ask = (): Promise<unknown> =>
      call(IPC.llmPortfolioQuery, { question: "Top 5?", context });
    await expect(ask()).resolves.toEqual({ query: { measure: "eal", top: 5 } });
    await expect(ask()).resolves.toEqual({ query: null });
    expect(translatePortfolioQuery).toHaveBeenCalledWith(
      "Top 5?",
      context,
      undefined,
    );
  });

  it("asks for a goal plan only with a model that was measured for it", async () => {
    vi.mocked(translateGoal).mockResolvedValue({ steps: ["locate"] });
    const input = { sentence: "Alles prüfen", context };
    await expect(call(IPC.llmGoalPlan, input)).rejects.toThrow(
      "not measured for goals",
    );
    expect(translateGoal).not.toHaveBeenCalled();

    vi.mocked(getSettings).mockReturnValue({
      ...settings,
      llm: { provider: "claude", model: "claude-opus-5-6" },
    } as Settings);
    await expect(call(IPC.llmGoalPlan, input)).resolves.toEqual({
      plan: { steps: ["locate"] },
    });
    expect(translateGoal).toHaveBeenCalledWith(
      "Alles prüfen",
      context,
      undefined,
    );
  });
});

describe("requests with a cancel button", () => {
  const columns = [{ name: "Spalte A", hint: "text", field: null }];

  it("aborts the running request the id names, and only once", async () => {
    let signal: AbortSignal | undefined;
    vi.mocked(suggestColumnMapping).mockImplementation(
      (_columns, given) =>
        new Promise((_resolve, reject) => {
          signal = given;
          given?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const running = call(IPC.llmColumnMapping, { columns, requestId: REQUEST });
    const failed = expect(running).rejects.toThrow("aborted");
    await vi.waitFor(() => expect(signal).toBeDefined());

    await expect(call(IPC.llmCancel, { requestId: REQUEST })).resolves.toEqual({
      ok: true,
    });
    await failed;
    expect(signal?.aborted).toBe(true);
    await expect(call(IPC.llmCancel, { requestId: REQUEST })).resolves.toEqual({
      ok: false,
    });
  });

  it("forgets a request that has finished", async () => {
    vi.mocked(suggestColumnMapping).mockResolvedValue({ name: "Spalte A" });
    await expect(
      call(IPC.llmColumnMapping, { columns, requestId: REQUEST }),
    ).resolves.toEqual({ name: "Spalte A" });
    await expect(call(IPC.llmCancel, { requestId: REQUEST })).resolves.toEqual({
      ok: false,
    });
  });

  it("passes the origin the user agreed to on with an address repair", async () => {
    const rows = [{ id: "r1", address: "Musterstr 1 Musterstadt" }];
    vi.mocked(suggestAddressRepairs).mockResolvedValue(rows);
    await expect(
      call(IPC.llmAddressRepair, {
        rows,
        consentOrigin: "https://ai.example.com",
        requestId: REQUEST,
      }),
    ).resolves.toEqual(rows);
    expect(suggestAddressRepairs).toHaveBeenCalledWith(
      rows,
      "https://ai.example.com",
      expect.any(AbortSignal),
    );
  });

  it("files a dealership's reply under its channel and names no unknown model", async () => {
    const answers = [
      { questionId: "hailProtection" as const, answer: "Ja", quote: "Netze" },
    ];
    let feature = "";
    vi.mocked(extractQuestionnaireAnswers).mockImplementation(async () => {
      feature = currentAiFeature();
      return answers;
    });
    await expect(
      call(IPC.llmQuestionnaireAnswers, {
        siteId: "s1",
        questions,
        reply: "Wir haben Netze über allen Plätzen.",
        requestId: REQUEST,
      }),
    ).resolves.toEqual({ answers });
    expect(feature).toBe(IPC.llmQuestionnaireAnswers);
  });

  it("returns what the photos of a reply show", async () => {
    const findings = [
      {
        photo: 1,
        questionId: "hailProtection" as const,
        answer: "Netz",
        visible: "Netz über Fahrzeugen",
        certain: true,
      },
    ];
    vi.mocked(readReplyPhotos).mockResolvedValue(findings);
    const photos = ["data:image/png;base64,AAAA"];
    await expect(
      call(IPC.llmReplyPhotos, { questions, photos }),
    ).resolves.toEqual({ findings });
    expect(readReplyPhotos).toHaveBeenCalledWith(questions, photos, undefined);
  });

  it("returns a memo with the prompt it was written from", async () => {
    vi.mocked(writeEvidenceMemo).mockResolvedValue({
      sentences: [{ text: "Der Standort liegt in Zone 3.", facts: ["zone"] }],
      removed: [],
    });
    const dealership = { id: "s1", name: "Autohaus Muster", lat: 48, lon: 11 };
    await expect(
      call(IPC.llmEvidenceMemo, { dealership }),
    ).resolves.toMatchObject({
      sentences: [{ facts: ["zone"] }],
      promptId: expect.stringMatching(/^evidenceMemo@\d+$/),
    });
    expect(writeEvidenceMemo).toHaveBeenCalledWith(
      dealership,
      undefined,
      undefined,
    );
  });
});

describe("the AI record book", () => {
  it("lists a page, opens an entry and clears only with the explicit word", async () => {
    vi.mocked(listAiLog).mockReturnValue({ entries: [], total: 0 });
    vi.mocked(getAiLogEntry).mockReturnValue(null);
    await expect(call(IPC.aiLogList, { offset: 50 })).resolves.toEqual({
      entries: [],
      total: 0,
    });
    expect(listAiLog).toHaveBeenCalledWith(50);
    await expect(call(IPC.aiLogGet, { id: 7 })).resolves.toBeNull();
    expect(getAiLogEntry).toHaveBeenCalledWith(7);

    await expect(call(IPC.aiLogClear, {})).rejects.toThrow();
    expect(clearAiLog).not.toHaveBeenCalled();
    await expect(
      call(IPC.aiLogClear, { confirm: "clear-ai-log" }),
    ).resolves.toEqual({ ok: true });
    expect(clearAiLog).toHaveBeenCalledOnce();
  });

  it("exports JSON unless CSV is asked for, and remembers the written file", async () => {
    vi.mocked(exportAiLog)
      .mockResolvedValueOnce("ai-log-test.json")
      .mockResolvedValueOnce("ai-log-test.csv")
      .mockResolvedValueOnce(null);
    await expect(call(IPC.aiLogExport)).resolves.toEqual({
      path: "ai-log-test.json",
    });
    await call(IPC.aiLogExport, { format: "csv" });
    // The save dialog was closed.
    await expect(call(IPC.aiLogExport)).resolves.toEqual({ path: null });
    expect(vi.mocked(exportAiLog).mock.calls.map((c) => c[1])).toEqual([
      "json",
      "csv",
      "json",
    ]);
    expect(vi.mocked(exportAiLog).mock.calls[0]?.[0]).toBe(electron.mainWindow);
    expect(isRememberedExport("ai-log-test.csv")).toBe(true);
  });
});

describe("the agent gateway", () => {
  const status = { running: true, port: 47821, hasToken: true, requests: 2 };

  it("reports its status and renews the token", async () => {
    vi.mocked(agentGatewayStatus).mockReturnValue(status);
    vi.mocked(rotateAgentGatewayToken).mockResolvedValue({
      ...status,
      requests: 0,
    });
    await expect(call(IPC.gatewayStatus)).resolves.toEqual(status);
    await expect(call(IPC.gatewayRotateToken)).resolves.toMatchObject({
      requests: 0,
    });
  });

  it("copies setup text only with the placeholder for the token", async () => {
    vi.mocked(copyGatewaySetup).mockReturnValue(true);
    await expect(
      call(IPC.gatewayCopySetup, { text: "no placeholder" }),
    ).rejects.toThrow("token placeholder");
    expect(copyGatewaySetup).not.toHaveBeenCalled();
    await expect(
      call(IPC.gatewayCopySetup, { text: "token: {{gateway-token}}" }),
    ).resolves.toEqual({ ok: true });
  });

  it("saves the desktop package and remembers where", async () => {
    vi.mocked(saveClaudeDesktopPackage).mockResolvedValue("gateway-test.mcpb");
    await expect(call(IPC.gatewaySaveDesktopPackage)).resolves.toEqual({
      path: "gateway-test.mcpb",
    });
    expect(isRememberedExport("gateway-test.mcpb")).toBe(true);
  });

  it("passes the window's answer to a command on, unknown errors refused", async () => {
    vi.mocked(answerAgentCommand).mockReturnValue(false);
    const result = { ok: false, error: "unknownLocation", detail: "s9" };
    await expect(
      call(IPC.agentCommandResult, { id: REQUEST, result }),
    ).resolves.toEqual({ ok: false });
    expect(answerAgentCommand).toHaveBeenCalledWith(REQUEST, result);
    await expect(
      call(IPC.agentCommandResult, {
        id: REQUEST,
        result: { ok: false, error: "made-up" },
      }),
    ).rejects.toThrow();
    expect(answerAgentCommand).toHaveBeenCalledOnce();
  });
});

describe("connected MCP servers", () => {
  it("stores a token only for a server the user connected", async () => {
    const input = { serverId: "tickets", token: "test-token" };
    await expect(call(IPC.mcpSetServerToken, input)).rejects.toThrow(
      "Unknown MCP server",
    );
    expect(setMcpServerToken).not.toHaveBeenCalled();

    vi.mocked(getSettings).mockReturnValue({
      ...settings,
      mcpServers: [{ id: "tickets" }],
    } as Settings);
    await expect(call(IPC.mcpSetServerToken, input)).resolves.toEqual({
      ok: true,
    });
    expect(setMcpServerToken).toHaveBeenCalledWith("tickets", "test-token");
  });

  it("looks a question up and lists a server's tools", async () => {
    const lookup = {
      results: "1 ticket",
      used: [{ server: "Tickets", tool: "search", ok: true }],
      needsApproval: [],
    };
    vi.mocked(mcpChatLookup).mockResolvedValue(lookup);
    await expect(
      call(IPC.mcpChatLookup, { question: " Offene Tickets? " }),
    ).resolves.toEqual(lookup);
    expect(mcpChatLookup).toHaveBeenCalledWith("Offene Tickets?");

    vi.mocked(listMcpServerTools).mockRejectedValue(new Error("offline"));
    await expect(
      call(IPC.mcpServerTools, { serverId: "tickets" }),
    ).rejects.toThrow("offline");
    await expect(
      call(IPC.mcpServerTools, { serverId: "../etc" }),
    ).rejects.toThrow();
    expect(listMcpServerTools).toHaveBeenCalledOnce();
  });
});

describe("site checks and site questions", () => {
  const check = {
    checkedAt: AT,
    model: "made-up-vision",
    imageCapturedAt: null,
    imageLabel: "Testbild",
  };

  it("checks a site on its image and gives an opinion on the outline", async () => {
    const result = {
      current: {
        ...check,
        findings: {
          imageUsable: true,
          hailNet: "no" as const,
          canopy: "unclear" as const,
          parkingStructure: "no" as const,
          openAirShare: "most" as const,
          note: "",
        },
      },
      history: [],
    };
    vi.mocked(checkSite).mockResolvedValue(result);
    await expect(
      call(IPC.llmSiteCheck, {
        siteId: "s1",
        lat: 48,
        lon: 11,
        boundary,
        history: true,
      }),
    ).resolves.toEqual(result);
    expect(checkSite).toHaveBeenCalledWith(48, 11, boundary, true);

    const opinion = { ...check, verdict: "unclear" as const, note: "" };
    vi.mocked(boundaryOpinion).mockResolvedValue(opinion);
    await expect(
      call(IPC.llmBoundaryOpinion, { lat: 48, lon: 11, boundary }),
    ).resolves.toEqual(opinion);
    expect(boundaryOpinion).toHaveBeenCalledWith(48, 11, boundary);
  });

  it("counts what the site questions of a run sent", async () => {
    vi.mocked(answerSiteQuestions).mockImplementation(async () => {
      recordAiCall({
        provider: "test",
        model: "made-up-vision",
        baseUrl: "http://127.0.0.1:1",
        messages: [{ role: "user", content: "?" }],
        imageCount: 1,
        startedAt: 0,
        usage: { inputTokens: 10, outputTokens: 2 },
      });
      return {
        engine: "llm",
        model: "made-up-vision",
        at: AT,
        imageCapturedAt: null,
        imageLabel: "Testbild",
        imageUsable: true,
        answers: [],
      };
    });
    await expect(
      call(IPC.aiRunUsage, { runId: "run-ipc-test" }),
    ).resolves.toEqual(NO_USAGE);
    await call(IPC.decisionsAnswer, {
      siteId: "s1",
      lat: 48,
      lon: 11,
      engine: "llm",
      runId: "run-ipc-test",
    });
    expect(answerSiteQuestions).toHaveBeenCalledWith(48, 11, undefined, "llm");
    await expect(
      call(IPC.aiRunUsage, { runId: "run-ipc-test" }),
    ).resolves.toEqual({
      requests: 1,
      images: 1,
      inputTokens: 10,
      outputTokens: 2,
    });
  });

  it("names the engine, its model and whether the image stays here", async () => {
    vi.mocked(currentEngine).mockReturnValue("ollama");
    vi.mocked(engineTarget).mockReturnValue({
      model: "made-up-local",
    } as ReturnType<typeof engineTarget>);
    vi.mocked(engineStaysLocal).mockResolvedValue(true);
    await expect(call(IPC.decisionsEngine)).resolves.toEqual({
      engine: "ollama",
      model: "made-up-local",
      local: true,
    });
    expect(engineStaysLocal).toHaveBeenCalledWith("ollama", "made-up-local");
  });

  it("reports an engine that is not set up, or only half", async () => {
    vi.mocked(currentEngine).mockImplementationOnce(() => {
      throw new Error("nothing configured");
    });
    await expect(call(IPC.decisionsEngine)).resolves.toEqual({
      engine: null,
      model: "",
      local: false,
    });

    vi.mocked(currentEngine).mockReturnValue("google");
    vi.mocked(engineTarget).mockImplementation(() => {
      throw new Error("no key");
    });
    vi.mocked(engineStaysLocal).mockResolvedValue(false);
    await expect(call(IPC.decisionsEngine)).resolves.toEqual({
      engine: "google",
      model: "",
      local: false,
    });
  });

  it("manages the examples, the local models, the test and the key", async () => {
    vi.mocked(listExamples).mockReturnValue([]);
    vi.mocked(setExample).mockResolvedValue([]);
    vi.mocked(removeExample).mockReturnValue([]);
    await expect(call(IPC.decisionsExamples)).resolves.toEqual([]);
    const example = {
      question: "hailNet",
      name: "Autohaus Muster",
      lat: 48,
      lon: 11,
    };
    await call(IPC.decisionsSetExample, example);
    expect(setExample).toHaveBeenCalledWith(example);
    await call(IPC.decisionsRemoveExample, { question: "canopy" });
    expect(removeExample).toHaveBeenCalledWith("canopy");

    const local = { reachable: false, installed: [], remote: [] };
    vi.mocked(localDecisionModels).mockResolvedValue(local);
    await expect(call(IPC.decisionsLocalModels)).resolves.toEqual(local);

    vi.mocked(testDecisionEngine).mockResolvedValue({
      ok: false,
      engine: "google",
      model: "",
      probability: null,
      error: "no key",
    });
    await expect(
      call(IPC.decisionsTest, { engine: "google" }),
    ).resolves.toMatchObject({ ok: false, error: "no key" });
    expect(testDecisionEngine).toHaveBeenCalledWith("google");

    await expect(
      call(IPC.decisionsSetKey, { kind: "google", key: "test-key" }),
    ).resolves.toEqual({ ok: true });
    expect(setDecisionApiKey).toHaveBeenCalledWith("google", "test-key");
  });
});

describe("messages that are refused", () => {
  it("does not run for a page that is not the app", async () => {
    const foreign = { url: "https://example.com/" };
    await expect(
      call(
        IPC.decisionsSetKey,
        { kind: "google", key: "test-key" },
        {
          sender: { window: electron.mainWindow, mainFrame: foreign },
          senderFrame: foreign,
        },
      ),
    ).rejects.toThrow("Rejected IPC sender");
    expect(setDecisionApiKey).not.toHaveBeenCalled();
  });

  it.each([
    [IPC.llmChatIntent, { message: "   ", dashboardTitle: null }],
    [IPC.llmSiteCheck, { lat: 91, lon: 11, history: false }],
    [IPC.llmReplyPhotos, { questions, photos: ["https://example.com/a.png"] }],
    [IPC.llmAddressRepair, { rows: [] }],
    [IPC.decisionsTest, { engine: "made-up" }],
    [IPC.llmCancel, { requestId: "1" }],
  ])("%s refuses a payload outside its schema", async (channel, payload) => {
    await expect(call(channel, payload)).rejects.toThrow();
    for (const service of [
      classifyChatIntent,
      checkSite,
      readReplyPhotos,
      suggestAddressRepairs,
      testDecisionEngine,
    ])
      expect(service).not.toHaveBeenCalled();
  });
});
