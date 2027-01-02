// @vitest-environment jsdom
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { LlmConnectionTest, LocalRuntimeStatus } from "@shared/ipc-schema";
import type { LlmCapabilities } from "@shared/llm-capabilities";
import type { LlmSettings, Settings } from "@shared/types";
import {
  choose,
  click,
  deferred,
  expectToast,
  renderApp,
  settle,
  type,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { useFoldStore } from "@renderer/store/foldStore";
import { LlmSettingsCard } from "./LlmSettingsCard";

const PASSED: LlmConnectionTest = { ok: true, code: "ok", latencyMs: 120 };
const NOTHING_RUNS: LocalRuntimeStatus[] = [
  {
    runtime: "ollama",
    baseUrl: "http://localhost:11434/v1",
    reachable: false,
  },
  {
    runtime: "lmstudio",
    baseUrl: "http://localhost:1234/v1",
    reachable: false,
  },
];

const onReadyChange = vi.fn<(ready: boolean) => void>();

beforeEach(() => onReadyChange.mockReset());

/** The card on a page whose main process keeps what is stored. */
async function show(
  llm: Partial<LlmSettings> | undefined,
  options: {
    api?: Partial<DrmApi>;
    capabilities?: LlmCapabilities;
    highlight?: boolean;
  } = {},
): Promise<FakeApi> {
  let stored: Settings = {
    language: "de",
    ...(llm ? { llm: { provider: "openai", model: "", ...llm } } : {}),
    llmCapabilities: options.capabilities,
  };
  function Page(): React.JSX.Element {
    const [settings, setSettings] = useState(stored);
    return (
      <LlmSettingsCard
        settings={settings}
        onSettingsChange={setSettings}
        onReadyChange={onReadyChange}
        highlight={options.highlight ?? false}
      />
    );
  }
  const setKey = (hasApiKey: boolean): void => {
    stored = {
      ...stored,
      llm: { provider: "openai", model: "", ...stored.llm, hasApiKey },
    };
  };
  const { api } = renderApp(<Page />, {
    api: {
      getSettings: async () => stored,
      setSettings: async (partial) => (stored = { ...stored, ...partial }),
      setLlmApiKey: async () => {
        setKey(true);
        return { ok: true };
      },
      deleteLlmApiKey: async () => {
        setKey(false);
        return { ok: true };
      },
      listLlmModels: async () => ({ models: [] }),
      testLlmConnection: async () => PASSED,
      detectLocalRuntimes: async () => NOTHING_RUNS,
      ...options.api,
    },
  });
  await settle();
  return api;
}

const savedLlm = (api: FakeApi): unknown =>
  (api.setSettings.mock.lastCall?.[0] as Partial<Settings> | undefined)?.llm;
const KEY = "Zugangsschlüssel (API-Key)";
const TWO_MODELS = { models: [{ id: "alpha" }, { id: "beta", label: "Beta" }] };

describe("a key for a cloud provider", () => {
  it("leads from nothing to a tested model", async () => {
    const api = await show(undefined, {
      api: { listLlmModels: async () => TWO_MODELS },
    });
    expect(screen.getByText("Nicht eingerichtet")).toBeTruthy();
    expect(screen.getByText(/^API-Key speichern – danach/)).toBeTruthy();
    expect(api.listLlmModels).not.toHaveBeenCalled();

    type(screen.getByLabelText(KEY), " test-key ");
    click("button", "Speichern");
    await settle();
    expect(api.setLlmApiKey).toHaveBeenCalledWith("openai", "test-key");
    expect(screen.getByLabelText(KEY)).toHaveProperty("value", "");

    // The models appear by themselves; choosing one tests it.
    await choose("", "Beta (beta)");
    await settle();
    expect(savedLlm(api)).toMatchObject({ provider: "openai", model: "beta" });
    expect(api.testLlmConnection).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("Verbindung funktioniert – Antwort in 120 ms."),
    ).toBeTruthy();
    expect(screen.getByText("Eingerichtet")).toBeTruthy();
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
  });

  it("stays in the field when it could not be stored", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await show(undefined, {
      api: { setLlmApiKey: () => Promise.reject(new Error("no keychain")) },
    });
    type(screen.getByLabelText(KEY), "test-key");
    click("button", "Speichern");
    await expectToast("Speichern fehlgeschlagen", "no keychain");
    expect(screen.getByLabelText(KEY)).toHaveProperty("value", "test-key");
  });

  it("is removed only after confirmation", async () => {
    const api = await show({ model: "alpha", hasApiKey: true });
    fireEvent.click(screen.getByRole("button", { name: /entfernen/ }));
    click("button", "Abbrechen");
    await settle();
    expect(api.deleteLlmApiKey).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /entfernen/ }));
    fireEvent.click(screen.getByRole("button", { name: /entfernen/ }));
    await settle();
    expect(api.deleteLlmApiKey).toHaveBeenCalledWith("openai");
    expect(screen.getByText("Nicht eingerichtet")).toBeTruthy();
  });

  it("says when it could not be removed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await show(
      { model: "alpha", hasApiKey: true },
      {
        api: {
          deleteLlmApiKey: () => Promise.reject(new Error("no keychain")),
        },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: /entfernen/ }));
    fireEvent.click(screen.getByRole("button", { name: /entfernen/ }));
    await expectToast("no keychain");
    expect(screen.getByText("Eingerichtet")).toBeTruthy();
  });

  it("does not count as set up once the provider refuses it", async () => {
    await show(
      { model: "alpha", hasApiKey: true },
      {
        api: {
          listLlmModels: () => Promise.reject(new Error("LLM 401: bad key")),
        },
        highlight: true,
      },
    );
    expect(screen.getByText("Nicht eingerichtet")).toBeTruthy();
    expect(onReadyChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText(/bad key/)).toBeNull();
  });
});

describe("the list of models", () => {
  const ready = { model: "alpha", hasApiKey: true };

  it("keeps a chosen model the provider no longer lists", async () => {
    await show(
      { model: "old-one", hasApiKey: true },
      { api: { listLlmModels: async () => TWO_MODELS } },
    );
    expect(screen.getByRole("combobox").textContent).toBe("old-one");
  });

  it("takes the only one there is", async () => {
    const api = await show(
      { model: "", hasApiKey: true },
      { api: { listLlmModels: async () => ({ models: [{ id: "alpha" }] }) } },
    );
    expect(savedLlm(api)).toMatchObject({ model: "alpha" });
    expect(api.testLlmConnection).toHaveBeenCalledTimes(1);
  });

  it("takes a name typed by hand instead", async () => {
    const api = await show(ready, {
      api: { listLlmModels: async () => TWO_MODELS },
    });
    click("button", "Modell-ID manuell eingeben");
    const field = screen.getByPlaceholderText(/^Modell-ID eingeben/);
    expect(field).toHaveProperty("value", "alpha");
    fireEvent.blur(field);
    await settle();
    expect(api.setSettings).not.toHaveBeenCalled();
    type(field, " gamma ");
    fireEvent.blur(field);
    await settle();
    expect(savedLlm(api)).toMatchObject({ model: "gamma" });
    click("button", "Zurück zur Liste");
    expect(screen.getByRole("combobox").textContent).toBe("gamma");
  });

  it.each([
    ["the line is down", "Modellliste konnte nicht geladen werden: the line"],
    [
      "Unexpected token '<', \"<!doctype\" is not valid JSON",
      "Die Adresse antwortet, aber nicht mit einer Modellliste",
    ],
  ])("says why it is missing and can be loaded again (%s)", async (m, text) => {
    const api = await show(ready, {
      api: { listLlmModels: () => Promise.reject(new Error(m)) },
    });
    expect(screen.getByText(new RegExp(text))).toBeTruthy();
    api.listLlmModels.mockResolvedValue(TWO_MODELS);
    click("button", "Modellliste neu laden");
    await settle();
    expect(screen.queryByText(new RegExp(text))).toBeNull();
    expect(screen.getByRole("combobox").textContent).toBe("alpha");
  });

  it("says when the provider reports none", async () => {
    await show(ready);
    expect(
      screen.getByText(/Der KI-Anbieter hat keine Chat-Modelle gemeldet/),
    ).toBeTruthy();
  });

  it("drops the answer of the provider chosen before", async () => {
    const slow = deferred<typeof TWO_MODELS>();
    const api = await show(ready, {
      api: { listLlmModels: () => slow.promise },
    });
    fireEvent.click(screen.getByRole("radio", { name: /^Lokales Modell/ }));
    api.listLlmModels.mockResolvedValue({
      models: [{ id: "local-a" }, { id: "local-b" }],
    });
    await settle();
    await slow.resolve(TWO_MODELS);
    click("combobox", "");
    expect(savedLlm(api)).toMatchObject({
      provider: "local",
      model: "",
      baseUrl: "",
    });
    expect(screen.queryByText("alpha")).toBeNull();
  });
});

describe("the connection test", () => {
  const ready = { model: "alpha", hasApiKey: true };
  const test = async (): Promise<void> => {
    click("button", "Verbindung testen");
    await settle();
  };

  it("shows what the model can do and what that hides", async () => {
    await show(ready, {
      api: {
        testLlmConnection: async () => ({
          ...PASSED,
          capabilities: {
            provider: "openai",
            model: "alpha",
            checkedAt: "2026-03-02T09:00:00.000Z",
            contextTokens: 4_096,
            contextSource: "default",
            vision: "no",
            json: "unknown",
          },
        }),
      },
    });
    await test();
    expect(
      screen.getByText(/Kontext: 4\.096 Tokens \(angenommen/).textContent,
    ).toMatch(/Der Chat schickt die \d+ Standorte/);
    expect(screen.getByText(/^Liest keine Bilder/)).toBeTruthy();
    expect(screen.getByText(/^Ob das Modell in JSON antwortet/)).toBeTruthy();
  });

  it.each([
    ["auth", "API-Key abgelehnt", "key revoked"],
    ["not_found", "Modell oder Endpunkt nicht gefunden", "no such model"],
  ] as const)("explains a failure (%s)", async (code, text, detail) => {
    await show(ready, {
      api: {
        testLlmConnection: async () => ({
          ok: false,
          code,
          detail: `HTTP_FAILED: ${detail}`,
          latencyMs: 5,
        }),
      },
    });
    await test();
    expect(screen.getByText(new RegExp(text))).toBeTruthy();
    // Without the code meant for the logs.
    expect(screen.getByText(detail)).toBeTruthy();
  });

  it("reports an error of the app itself", async () => {
    await show(ready, {
      api: { testLlmConnection: () => Promise.reject(new Error("crashed")) },
    });
    await test();
    expect(
      screen.getByText("Der KI-Anbieter hat einen Fehler gemeldet."),
    ).toBeTruthy();
    expect(screen.getByText("crashed")).toBeTruthy();
  });

  it("is not run for a model that could not be stored", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const api = await show(
      { model: "alpha", hasApiKey: true },
      {
        api: {
          listLlmModels: async () => TWO_MODELS,
          setSettings: () => Promise.reject(new Error("disk full")),
        },
      },
    );
    await choose("", "Beta (beta)");
    await expectToast("Speichern fehlgeschlagen", "disk full");
    expect(api.testLlmConnection).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox").textContent).toBe("alpha");
  });
});

describe("a server of one's own", () => {
  const ADDRESS = "Adresse (Base-URL)";

  it("needs an address first and lists its models then", async () => {
    const api = await show({ provider: "custom" });
    expect(screen.getByText(/^Base-URL eintragen – danach/)).toBeTruthy();
    api.listLlmModels.mockResolvedValue(TWO_MODELS);
    const field = screen.getByLabelText(ADDRESS);
    type(field, " https://ai.example.com/v1 ");
    fireEvent.keyDown(field, { key: "Enter" });
    await settle();
    expect(savedLlm(api)).toMatchObject({
      provider: "custom",
      baseUrl: "https://ai.example.com/v1",
    });
    expect(screen.getByRole("combobox")).toBeTruthy();
  });

  it.each([
    ["kein-url", "Keine gültige Adresse."],
    ["http://ai.example.com/v1", "Ohne Verschlüsselung (http://) nur auf"],
  ])("does not store the address %s", async (value, text) => {
    const api = await show({ provider: "custom" });
    const field = screen.getByLabelText(ADDRESS);
    type(field, value);
    fireEvent.blur(field);
    await settle();
    expect(screen.getByText(text, { exact: false })).toBeTruthy();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(api.setSettings).not.toHaveBeenCalled();
  });

  it("says that the server refused the access", async () => {
    await show(
      { provider: "custom", baseUrl: "https://ai.example.com/v1" },
      {
        api: {
          listLlmModels: () =>
            Promise.reject(new Error("LLM 403: key required")),
        },
      },
    );
    expect(
      screen.getByText(/^Der KI-Endpunkt hat den API-Key nicht akzeptiert/),
    ).toBeTruthy();
  });

  it("puts a company proxy of a known provider under the advanced part", async () => {
    const api = await show({ model: "alpha", hasApiKey: true });
    click("button", "Erweitert: Firmen-Proxy oder eigene Adresse");
    const field = screen.getByLabelText(ADDRESS);
    type(field, "https://proxy.example.com/v1");
    fireEvent.blur(field);
    await settle();
    expect(savedLlm(api)).toMatchObject({
      provider: "openai",
      baseUrl: "https://proxy.example.com/v1",
    });
  });
});

describe("a model on this computer", () => {
  it("switches to the program that runs", async () => {
    const api = await show(
      { provider: "local" },
      {
        api: {
          detectLocalRuntimes: async () => [
            NOTHING_RUNS[0],
            { ...NOTHING_RUNS[1], reachable: true, modelCount: 2 },
          ],
        },
      },
    );
    expect(savedLlm(api)).toMatchObject({
      baseUrl: "http://localhost:1234/v1",
      model: "",
    });
    expect(
      screen
        .getByRole("radio", { name: /^LM Studio/ })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(screen.getByText("Läuft · 2 Modelle")).toBeTruthy();
  });

  it("says when none runs, without the network error below", async () => {
    const api = await show(
      { provider: "local" },
      {
        api: {
          listLlmModels: () => Promise.reject(new Error("ERR_REFUSED")),
        },
      },
    );
    expect(screen.getByText(/^Keine lokale Laufzeit gefunden/)).toBeTruthy();
    expect(screen.queryByText(/ERR_REFUSED/)).toBeNull();

    api.detectLocalRuntimes.mockRejectedValue(new Error("no answer"));
    click("button", "Erneut suchen");
    await settle();
    expect(screen.queryByText(/^Keine lokale Laufzeit gefunden/)).toBeNull();
  });

  it("is chosen by its program", async () => {
    const api = await show({ provider: "local", model: "alpha" });
    fireEvent.click(screen.getByRole("radio", { name: /^llama\.cpp/ }));
    await settle();
    expect(savedLlm(api)).toMatchObject({
      baseUrl: "http://localhost:8080/v1",
      model: "",
    });
  });

  it("warns when Ollama passes the requests on", async () => {
    await show({ provider: "local", model: "alpha:cloud" });
    expect(
      screen.getByText(/Ollama leitet jede Anfrage an ollama\.com weiter/),
    ).toBeTruthy();
  });

  it("warns when the test found the model on another server", async () => {
    await show(
      { provider: "local", model: "alpha" },
      {
        capabilities: {
          provider: "local",
          model: "alpha",
          checkedAt: "2026-03-02T09:00:00.000Z",
          contextTokens: 8_192,
          contextSource: "reported",
          remoteOrigin: "https://models.example.com",
          vision: "yes",
          json: "yes",
        },
      },
    );
    expect(screen.getByText(/an models\.example\.com weiter/)).toBeTruthy();
  });

  it("is used at once after it was installed", async () => {
    const api = await show(
      { provider: "local" },
      {
        api: {
          searchHfModels: async () => [
            { id: "testlab/mini", downloads: 10, likes: 1 },
          ],
          hfModelFiles: async () => ({
            repoId: "testlab/mini",
            gated: false,
            quants: [{ tag: "Q4_K_M", file: "mini.gguf" }],
          }),
          pullOllamaModel: (model, onChunk) => {
            queueMicrotask(() => onChunk({ type: "done", model }));
            return () => {};
          },
        },
      },
    );
    click("button", "Modell von Hugging Face installieren");
    await settle();
    click("button", /^testlab\/mini/);
    await settle();
    click("button", "Installieren");
    await settle();
    expect(savedLlm(api)).toMatchObject({ model: "hf.co/testlab/mini:Q4_K_M" });
  });
});

describe("arriving from the setup prompt", () => {
  it("opens the card although it was folded", async () => {
    useFoldStore.setState({ open: { "settings.llm": false } });
    await show(undefined, { highlight: true });
    expect(screen.getByLabelText(KEY)).toBeTruthy();
  });
});
