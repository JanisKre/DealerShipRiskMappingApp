// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { join } from "node:path";
import type { AiLogDetail, AiLogEntry } from "@shared/ai-log";
import type { Settings } from "@shared/types";
import {
  choose,
  click,
  expectToast,
  renderCard,
  settle,
  toasts,
  unfold,
  type DrmApi,
} from "@renderer/test/settingsFixtures";
import { AiLogCard, aiFeatureLabel } from "./AiIntegrationsCards";

const ENTRY: AiLogEntry = {
  id: 1,
  kind: "model",
  at: "2026-03-02T09:00:00.000Z",
  feature: "llm:stream:chat",
  provider: "openai",
  model: "test-model",
  endpointHost: "ai.example.com",
  local: false,
  status: "ok",
  durationMs: 2_400,
  requestChars: 20,
  responseChars: 10,
  imageCount: 2,
};
const LOCAL: AiLogEntry = {
  ...ENTRY,
  id: 2,
  feature: "llm:reviewPlan",
  model: "local-model",
  local: true,
  status: "error",
};
const DETAIL: AiLogDetail = {
  ...ENTRY,
  resolvedModel: "test-model-2026",
  inputTokens: 1_200,
  outputTokens: 80,
  cachedInputTokens: 900,
  promptId: "chat@3",
  promptHash: "abc123",
  siteId: "n1",
  runId: "run-7",
  request: "Worauf soll ich achten?",
  response: "Auf den Hagel.",
};

beforeEach(() => unfold("settings.aiLog"));

async function show(
  api: Partial<DrmApi> = {},
  settings: Partial<Settings> = {},
): Promise<ReturnType<typeof renderCard>> {
  const view = renderCard((props) => <AiLogCard {...props} />, {
    settings,
    api: {
      listAiLog: async () => ({ entries: [ENTRY, LOCAL], total: 120 }),
      getAiLogEntry: async () => DETAIL,
      ...api,
    },
  });
  await settle();
  return view;
}

const row = (text: string): HTMLElement => {
  const found = screen
    .getAllByRole("row")
    .find((r) => r.textContent?.includes(text));
  if (!found) throw new Error(`no row with ${text}`);
  return found;
};

describe("the list of AI requests", () => {
  it("names what was asked, by which model, where and how it ended", async () => {
    await show();
    expect(row("ai.example.com").textContent).toMatch(
      /Chattest-modelai\.example\.comOK$/,
    );
    expect(row("local-model").textContent).toMatch(
      /Prüfreihenfolgelocal-modeldieser ComputerFehler$/,
    );
    expect(
      screen.getByText(
        "Die neuesten 2 von 120 Einträgen. Der Export enthält alle.",
      ),
    ).toBeTruthy();
  });

  it("offers nothing to export or clear while it is empty", async () => {
    await show({ listAiLog: async () => ({ entries: [], total: 0 }) });
    expect(
      screen.getByText("Noch keine KI-Anfrage protokolliert."),
    ).toBeTruthy();
    for (const name of [
      "Als JSON exportieren",
      "Als CSV exportieren",
      "Protokoll leeren",
    ])
      expect(screen.getByRole("button", { name })).toHaveProperty(
        "disabled",
        true,
      );
  });

  it("counts as empty when it cannot be read, and can be read again", async () => {
    const { api } = await show({
      listAiLog: () => Promise.reject(new Error("database locked")),
    });
    expect(
      screen.getByText("Noch keine KI-Anfrage protokolliert."),
    ).toBeTruthy();
    api.listAiLog.mockResolvedValue({ entries: [ENTRY], total: 1 });
    click("button", "Aktualisieren");
    await settle();
    expect(row("ai.example.com")).toBeTruthy();
  });

  it.each([
    ["llm:stream:nlquery", "Frage zum Portfolio"],
    ["gateway:mcp:list_locations", "Agenten-Zugang: list_locations"],
    ["mcp:halls", "Eigene Datenquelle: halls"],
    ["llm:somethingNew", "Sonstige Anfrage"],
  ])("names the feature %s", (feature, label) => {
    expect(aiFeatureLabel(feature)).toBe(label);
  });
});

describe("one request in detail", () => {
  it("shows the texts and what is known about the answer", async () => {
    const { api } = await show();
    fireEvent.click(row("ai.example.com"));
    await settle();
    expect(api.getAiLogEntry).toHaveBeenCalledWith(1);
    const dialog = screen.getByRole("dialog", { name: "Chat" });
    for (const text of [
      "Geantwortet hat: test-model-2026",
      "Tokens: 1200 hin, 80 zurück, davon 900 aus dem Cache",
      "Prompt: chat@3 · abc123",
      "Standort: n1",
      "Lauf run-7",
      "Worauf soll ich achten?",
      "Auf den Hagel.",
      "2.4 s · Bilder: 2",
    ])
      expect(dialog.textContent).toContain(text);

    click("button", "Schließen");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens with the keyboard and shows a failed request without an answer", async () => {
    const { api } = await show({
      getAiLogEntry: async () => ({
        ...LOCAL,
        error: "model not loaded",
        request: "Plan",
        response: "",
      }),
    });
    fireEvent.keyDown(row("local-model"), { key: "ArrowDown" });
    expect(api.getAiLogEntry).not.toHaveBeenCalled();
    fireEvent.keyDown(row("local-model"), { key: "Enter" });
    await settle();
    const dialog = screen.getByRole("dialog", { name: "Prüfreihenfolge" });
    expect(within(dialog).getByText("model not loaded")).toBeTruthy();
    expect(within(dialog).getByText("—")).toBeTruthy();
    expect(dialog.textContent).not.toContain("Tokens:");
  });

  it("names the program that called a tool", async () => {
    await show({
      getAiLogEntry: async () => ({
        ...DETAIL,
        kind: "tool",
        resolvedModel: "Testclient",
        inputTokens: undefined,
      }),
    });
    fireEvent.click(row("ai.example.com"));
    await settle();
    const text = screen.getByRole("dialog").textContent;
    expect(text).toContain("Aufrufer: Testclient");
    expect(text).toContain("Tokens: – hin, 80 zurück");
  });
});

describe("exporting and clearing", () => {
  it.each([
    ["Als JSON exportieren", "json"],
    ["Als CSV exportieren", "csv"],
  ])("writes the log (%s)", async (button, format) => {
    const path = join("exports", `ki.${format}`);
    const { api } = await show({ exportAiLog: async () => ({ path }) });
    click("button", button);
    await expectToast(`Protokollbuch exportiert: ki.${format}`);
    expect(api.exportAiLog).toHaveBeenCalledWith(format);
    click("button", "Im Ordner zeigen");
    expect(api.showExportedFile).toHaveBeenCalledWith(path);
  });

  it("stays quiet when the export is cancelled, and says when it failed", async () => {
    const { api } = await show({ exportAiLog: async () => ({ path: null }) });
    click("button", "Als JSON exportieren");
    await settle();
    expect(toasts()).toBe("");
    api.exportAiLog.mockRejectedValue(new Error("disk full"));
    click("button", "Als JSON exportieren");
    await expectToast("Export fehlgeschlagen", "disk full");
  });

  it("clears only after the question was confirmed", async () => {
    const { api } = await show();
    click("button", "Protokoll leeren");
    click("button", "Abbrechen");
    await settle();
    expect(api.clearAiLog).not.toHaveBeenCalled();

    click("button", "Protokoll leeren");
    api.listAiLog.mockResolvedValue({ entries: [], total: 0 });
    click("button", "Protokoll leeren");
    await settle();
    expect(api.clearAiLog).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByText("Noch keine KI-Anfrage protokolliert."),
    ).toBeTruthy();
  });

  it("keeps the question open when clearing failed", async () => {
    await show({
      clearAiLog: () => Promise.reject(new Error("database locked")),
    });
    click("button", "Protokoll leeren");
    click("button", "Protokoll leeren");
    await expectToast("database locked");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("how long requests are kept", () => {
  it("can be switched off", async () => {
    const { onUpdate } = await show();
    click("switch", "Protokoll führen");
    await settle();
    expect(onUpdate).toHaveBeenCalledWith({ aiLogEnabled: false });
    expect(
      screen
        .getByRole("switch", { name: "Protokoll führen" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("limits the entries and their age", async () => {
    const { onUpdate } = await show();
    await choose("Gespeicherte Einträge", "20.000");
    await settle();
    expect(onUpdate).toHaveBeenLastCalledWith({
      aiLogRetention: { maxEntries: 20_000 },
    });
    await choose("Höchstes Alter", "365 Tage");
    await settle();
    expect(onUpdate).toHaveBeenLastCalledWith({
      aiLogRetention: { maxEntries: 20_000, maxDays: 365 },
    });
    await choose("Höchstes Alter", "Unbegrenzt");
    await settle();
    expect(onUpdate).toHaveBeenLastCalledWith({
      aiLogRetention: { maxEntries: 20_000 },
    });
  });

  it("keeps values that are not among the offered ones", async () => {
    await show({}, { aiLogRetention: { maxEntries: 2_500, maxDays: 30 } });
    expect(
      screen.getByRole("combobox", { name: "Gespeicherte Einträge" })
        .textContent,
    ).toBe("2.500");
    expect(
      screen.getByRole("combobox", { name: "Höchstes Alter" }).textContent,
    ).toBe("30 Tage");
  });
});
