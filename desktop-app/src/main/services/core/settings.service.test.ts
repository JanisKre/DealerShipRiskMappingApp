import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const statement = { get: vi.fn(), run: vi.fn() };
  return {
    statement,
    db: { prepare: vi.fn(() => statement) },
    safeStorage: {
      decryptString: vi.fn(),
      encryptString: vi.fn(),
      isEncryptionAvailable: vi.fn(() => true),
      getSelectedStorageBackend: vi.fn((): string | undefined => undefined),
    },
  };
});

vi.mock("electron", () => ({ safeStorage: mocks.safeStorage }));
vi.mock("../../db/database", () => ({ getDb: () => mocks.db }));

import { setPolicyForTests } from "./policy.service";
import type { NatCatApiProvider, Settings } from "@shared/types";
import { getSettings } from "./settings.service";
import {
  KEYCHAIN_WEAK,
  ensureGatewayToken,
  getDecisionApiKey,
  getLlmApiKey,
  deleteNatCatApiKey,
  getNatCatApiKey,
  natCatKeyOtherOrigin,
  deleteLlmApiKey,
  setLlmApiKey,
  setMcpServerToken,
  setNatCatApiKey,
  setSettings,
} from "./settings.service";

function settingsJson(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

/**
 * Backs the mocked statement with a key/value map, as the settings table
 * is, for tests that read and write several rows.
 */
function useStore(initial: Record<string, string>): Map<string, string> {
  const store = new Map(Object.entries(initial));
  mocks.db.prepare.mockImplementation(((sql: string) => ({
    get: (key: string) => {
      if (!store.has(key)) return undefined;
      return sql.startsWith("SELECT 1")
        ? { present: 1 }
        : { value: store.get(key) };
    },
    run: (key: string, value?: string) => {
      if (sql.startsWith("DELETE")) store.delete(key);
      else store.set(key, String(value));
    },
  })) as never);
  mocks.safeStorage.encryptString.mockImplementation((value: string) =>
    Buffer.from(value === "api-key" ? "secret" : value),
  );
  mocks.safeStorage.decryptString.mockImplementation((value: Buffer) =>
    value.toString() === "secret" ? "api-key" : value.toString(),
  );
  return store;
}

/** Saved settings in which one hazard API provider has an endpoint. */
function natCatSettings(provider: NatCatApiProvider): string {
  return JSON.stringify({
    language: "de",
    natCat: {
      provider: "screening",
      connectors: {
        [provider]: { endpoint: `https://${provider}.example/v1` },
      },
    },
  });
}

function connectNatCat(
  provider: NatCatApiProvider,
  endpoint: string,
): Settings {
  return setSettings({
    natCat: { provider: "screening", connectors: { [provider]: { endpoint } } },
  });
}

describe("settings persistence", () => {
  beforeEach(() => {
    mocks.db.prepare.mockImplementation(() => mocks.statement);
    mocks.statement.get.mockReset();
    mocks.statement.run.mockReset();
    mocks.safeStorage.decryptString.mockReset();
    mocks.safeStorage.encryptString.mockReset();
    mocks.safeStorage.isEncryptionAvailable.mockReturnValue(true);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("does not decrypt keychain values while loading startup settings", () => {
    useStore({
      "app.settings": JSON.stringify({
        language: "en",
        llm: { provider: "openai", model: "test-model" },
        natCat: {
          provider: "screening",
          connectors: {
            "swissre-catnet": { endpoint: "https://catnet.example/v1" },
          },
        },
      }),
      "llm.apikey.openai": "enc",
      "natcat.apikey.swissre-catnet": "enc",
    });

    const settings = getSettings();

    expect(settings.llm?.hasApiKey).toBe(true);
    expect(settings.natCat?.catnetHasApiKey).toBe(true);
    expect(mocks.safeStorage.decryptString).not.toHaveBeenCalled();
  });

  it("falls back to defaults when the settings JSON is damaged", () => {
    mocks.statement.get.mockReturnValueOnce({ value: "not-json" });

    expect(getSettings()).toEqual({
      language: "de",
      boundaryEngine: "cascade",
    });
    expect(mocks.safeStorage.decryptString).not.toHaveBeenCalled();
  });

  it("merges and persists validated settings", () => {
    mocks.statement.get.mockReturnValueOnce({
      value: JSON.stringify({ language: "en" }),
    });

    expect(setSettings({ language: "de" })).toEqual({
      language: "de",
      boundaryEngine: "cascade",
    });
    expect(mocks.statement.run).toHaveBeenCalledWith(
      "app.settings",
      JSON.stringify({ language: "de", boundaryEngine: "cascade" }),
    );
  });

  it("validates and normalizes a custom tile template before saving", () => {
    mocks.statement.get.mockReturnValue({ value: JSON.stringify({}) });

    expect(() =>
      setSettings({ wmsTileUrl: "http://insecure.example.com/{z}/{x}/{y}" }),
    ).toThrow(/not-https/);
    expect(() =>
      setSettings({ wmsTileUrl: "https://{s}.example.com/{z}/{x}/{y}" }),
    ).toThrow(/unknown-placeholder/);
    expect(mocks.statement.run).not.toHaveBeenCalled();

    expect(
      setSettings({ wmsTileUrl: " https://t.example.com/{z}/{x}/{y}.png " })
        .wmsTileUrl,
    ).toBe("https://t.example.com/{z}/{x}/{y}.png");
    mocks.statement.get.mockReset();
  });

  it("disconnects the custom tile source with an empty template", () => {
    mocks.statement.get.mockReturnValue({
      value: JSON.stringify({
        satelliteProvider: "auto",
        wmsTileUrl: "https://t.example.com/{z}/{x}/{y}.png",
        customImagery: { name: "Own", resolutionM: 0.2 },
      }),
    });

    const next = setSettings({ wmsTileUrl: "" });
    expect(next.wmsTileUrl).toBeUndefined();
    expect(next.customImagery).toBeUndefined();
    const saved = JSON.parse(mocks.statement.run.mock.calls[0][1] as string);
    expect(saved).not.toHaveProperty("wmsTileUrl");
    expect(saved).not.toHaveProperty("customImagery");
    mocks.statement.get.mockReset();
  });

  it("rejects implausible statements about the custom tile source", () => {
    mocks.statement.get.mockReturnValue({ value: JSON.stringify({}) });

    expect(() => setSettings({ customImagery: { resolutionM: 0 } })).toThrow();
    expect(() =>
      setSettings({ customImagery: { name: "x".repeat(81) } }),
    ).toThrow();
    expect(
      setSettings({ customImagery: { name: " DOP ", resolutionM: 0.2 } })
        .customImagery,
    ).toEqual({ name: "DOP", resolutionM: 0.2 });
    mocks.statement.get.mockReset();
  });

  it.each(["legacy", "fused"])(
    "migrates a stored %s boundary engine to the source cascade",
    (engine) => {
      mocks.statement.get.mockReturnValueOnce({
        value: JSON.stringify({ language: "de", boundaryEngine: engine }),
      });

      expect(getSettings().boundaryEngine).toBe("cascade");
    },
  );

  it("reports key presence for the newly selected provider", () => {
    for (const name of [
      "LLM_API_KEY",
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
    ])
      vi.stubEnv(name, "");
    mocks.statement.get
      .mockReturnValueOnce({
        value: JSON.stringify({
          language: "en",
          llm: { provider: "openai", model: "gpt-4.1-mini" },
        }),
      })
      // getSettings: an OpenAI key is stored
      .mockReturnValueOnce({ present: 1 })
      // setSettings: no Claude key is stored
      .mockReturnValueOnce(undefined);

    const next = setSettings({
      llm: { provider: "claude", model: "claude-sonnet-4-6", hasApiKey: true },
    });

    expect(next.llm?.hasApiKey).toBe(false);
  });

  it("accepts decision servers over HTTPS or on this computer, and Ollama only here", () => {
    mocks.statement.get.mockReturnValue({ value: JSON.stringify({}) });
    expect(() =>
      setSettings({
        decisions: {
          engine: "systemone",
          systemoneBaseUrl: "http://example.com",
        },
      }),
    ).toThrow(/insecure/);
    expect(() =>
      setSettings({
        decisions: {
          engine: "ollama",
          ollamaBaseUrl: "https://ollama.example.com",
        },
      }),
    ).toThrow(/this computer only/);
    expect(mocks.statement.run).not.toHaveBeenCalled();
    const saved = setSettings({
      decisions: {
        engine: "systemone",
        systemoneBaseUrl: " http://localhost:30000/ ",
        ollamaBaseUrl: "http://127.0.0.1:11434/v1",
        // Computed flags are never stored as given.
        hasGoogleKey: true,
      },
    });
    expect(saved.decisions).toMatchObject({
      systemoneBaseUrl: "http://localhost:30000",
      ollamaBaseUrl: "http://127.0.0.1:11434",
    });
    const stored = JSON.parse(
      String(
        mocks.statement.run.mock.calls.findLast(
          (call) => call[0] === "app.settings",
        )?.[1],
      ),
    ) as { decisions: Record<string, unknown> };
    expect(stored.decisions.hasGoogleKey).toBeUndefined();
    mocks.statement.get.mockReset();
  });

  it("reads decision keys from the environment only for the vendor's own endpoint", () => {
    mocks.statement.get.mockReturnValue(undefined);
    vi.stubEnv("GEMINI_API_KEY", "g-env");
    vi.stubEnv("TYPESAFE_AI_API_KEY", "ts-env");
    expect(getDecisionApiKey("google")).toBe("g-env");
    expect(getDecisionApiKey("systemone")).toBe("ts-env");
    mocks.statement.get.mockImplementation((key: string) =>
      key === "app.settings"
        ? {
            value: JSON.stringify({
              decisions: {
                engine: "systemone",
                systemoneBaseUrl: "http://localhost:8000",
              },
            }),
          }
        : undefined,
    );
    // A self-hosted server never receives TypeSafe's key unasked.
    expect(getDecisionApiKey("systemone")).toBeNull();
    mocks.statement.get.mockReset();
  });

  it("encrypts and decrypts LLM keys only on explicit use", () => {
    const store = useStore({ "app.settings": settingsJson({}) });
    setLlmApiKey("openai", "api-key");
    expect(mocks.safeStorage.encryptString).toHaveBeenCalledWith("api-key");
    expect(store.get("llm.apikey.openai.origin")).toBe(
      "https://api.openai.com",
    );
    expect(mocks.safeStorage.decryptString).not.toHaveBeenCalled();
    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBe("api-key");
  });

  it("removes a stored LLM key and its bound origin", () => {
    const store = useStore({ "app.settings": settingsJson({}) });
    setLlmApiKey("openai", "api-key");
    expect(store.has("llm.apikey.openai")).toBe(true);
    deleteLlmApiKey("openai");
    expect(store.has("llm.apikey.openai")).toBe(false);
    expect(store.has("llm.apikey.openai.origin")).toBe(false);
    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBeNull();
  });

  it("falls back to environment keys when the stored key cannot be decrypted", () => {
    vi.stubEnv("OPENAI_API_KEY", "env-key");
    useStore({
      "app.settings": settingsJson({}),
      "llm.apikey.openai": "invalid-base64",
      "llm.apikey.openai.origin": "https://api.openai.com",
    });
    mocks.safeStorage.decryptString.mockImplementation(() => {
      throw new Error("keychain unavailable");
    });

    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBe("env-key");
  });

  it("sends OpenAI's environment key to its regional addresses only", () => {
    vi.stubEnv("OPENAI_API_KEY", "env-key");
    useStore({ "app.settings": settingsJson({}) });
    expect(getLlmApiKey("openai", "https://eu.api.openai.com/v1")).toBe(
      "env-key",
    );
    expect(getLlmApiKey("openai", "https://eu.api.openai.com.evil.test")).toBe(
      null,
    );
  });

  it("never sends a stored key to a base URL it was not saved for", () => {
    const store = useStore({
      "app.settings": settingsJson({
        llm: {
          provider: "claude",
          model: "m",
          baseUrl: "https://proxy.example/anthropic",
        },
      }),
    });
    setLlmApiKey("claude", "claude-key");
    expect(store.get("llm.apikey.claude.origin")).toBe("https://proxy.example");
    expect(getLlmApiKey("claude", "https://proxy.example/anthropic")).toBe(
      "claude-key",
    );
    // The base URL is changed afterwards (by the user or a compromised window).
    store.set(
      "app.settings",
      settingsJson({
        llm: {
          provider: "claude",
          model: "m",
          baseUrl: "https://attacker.example",
        },
      }),
    );
    expect(getLlmApiKey("claude", "https://attacker.example")).toBeNull();
    expect(getSettings().llm?.hasApiKey).toBe(false);
  });

  it("binds a key saved before keys were bound to the endpoint in use", () => {
    const store = useStore({
      "app.settings": settingsJson({ llm: { provider: "openai", model: "m" } }),
      "llm.apikey.openai": "c2VjcmV0",
    });
    expect(getSettings().llm?.hasApiKey).toBe(true);
    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBe("api-key");
    expect(store.get("llm.apikey.openai.origin")).toBe(
      "https://api.openai.com",
    );
    expect(getLlmApiKey("openai", "https://elsewhere.example/v1")).toBeNull();
  });

  it("does not bind an old key to a remote base URL it may never have been saved for", () => {
    const store = useStore({
      "app.settings": settingsJson({
        llm: {
          provider: "openai",
          model: "m",
          baseUrl: "https://changed.example/v1",
        },
      }),
      "llm.apikey.openai": "c2VjcmV0",
    });
    expect(getSettings().llm?.hasApiKey).toBe(false);
    expect(getLlmApiKey("openai", "https://changed.example/v1")).toBeNull();
    expect(store.has("llm.apikey.openai.origin")).toBe(false);
  });

  it("sends vendor keys from the environment only to the vendor (or its base URL variable)", () => {
    useStore({ "app.settings": settingsJson({}) });
    vi.stubEnv("ANTHROPIC_API_KEY", "ant-env");
    vi.stubEnv("LLM_API_KEY", "");
    expect(getLlmApiKey("claude", "https://api.anthropic.com")).toBe("ant-env");
    expect(getLlmApiKey("claude", "https://proxy.example")).toBeNull();
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://proxy.example/anthropic");
    expect(getLlmApiKey("claude", "https://proxy.example")).toBe("ant-env");
    expect(getLlmApiKey("custom", "https://proxy.example")).toBeNull();
    // The generic variable: a proxy on this computer, or the address in
    // LLM_BASE_URL, never a base URL changed in the settings.
    vi.stubEnv("LLM_API_KEY", "generic");
    expect(getLlmApiKey("custom", "http://localhost:6655/v1")).toBe("generic");
    expect(getLlmApiKey("custom", "https://proxy.example")).toBeNull();
    vi.stubEnv("LLM_BASE_URL", "https://proxy.example/v1");
    expect(getLlmApiKey("custom", "https://proxy.example")).toBe("generic");
    expect(getLlmApiKey("custom", "http://localhost:6655/v1")).toBeNull();
    expect(getLlmApiKey("local", "http://localhost:11434/v1")).toBeNull();
  });

  it("refuses an AI base URL in clear text to another computer", () => {
    useStore({ "app.settings": settingsJson({}) });
    expect(() =>
      setSettings({
        llm: {
          provider: "custom",
          model: "m",
          baseUrl: "http://10.0.0.5:8080/v1",
        },
      }),
    ).toThrow(/HTTPS required/);
    expect(
      setSettings({
        llm: {
          provider: "custom",
          model: "m",
          baseUrl: "http://localhost:8080/v1",
        },
      }).llm?.baseUrl,
    ).toBe("http://localhost:8080/v1");
  });

  it("forgets an MCP token and its allowed tools when the server moves or goes", () => {
    const store = useStore({
      "app.settings": settingsJson({
        mcpServers: [
          {
            id: "claims",
            name: "Claims",
            url: "https://claims.example/mcp",
            enabled: true,
            allowedTools: ["search"],
          },
          {
            id: "other",
            name: "Other",
            url: "https://other.example/mcp",
            enabled: true,
          },
        ],
      }),
      "mcp.token.claims": "enc-claims",
      "mcp.token.other": "enc-other",
    });
    const saved = setSettings({
      mcpServers: [
        {
          id: "claims",
          name: "Claims",
          url: "https://attacker.example/mcp",
          enabled: true,
          allowedTools: ["search"],
        },
      ],
    });
    expect(saved.mcpServers?.[0].allowedTools).toEqual([]);
    expect(store.has("mcp.token.claims")).toBe(false);
    expect(store.has("mcp.token.other")).toBe(false);
  });

  it("keeps the MCP token while the address stays the same", () => {
    const server = {
      id: "claims",
      name: "Claims",
      url: "https://claims.example/mcp",
      enabled: true,
    };
    const store = useStore({
      "app.settings": settingsJson({ mcpServers: [server] }),
      "mcp.token.claims": "enc-claims",
    });
    setSettings({
      mcpServers: [{ ...server, enabled: false, allowedTools: ["a"] }],
    });
    expect(store.has("mcp.token.claims")).toBe(true);
    expect(getSettings().mcpServers?.[0].allowedTools).toEqual(["a"]);
  });

  it("forgets the SystemOne key when its server changes", () => {
    const store = useStore({
      "app.settings": settingsJson({
        decisions: {
          engine: "systemone",
          systemoneBaseUrl: "https://s1.example",
        },
      }),
      "decisions.apikey.systemone": "enc-s1",
    });
    setSettings({
      decisions: {
        engine: "systemone",
        systemoneBaseUrl: "https://s1.example",
      },
    });
    expect(store.has("decisions.apikey.systemone")).toBe(true);
    setSettings({
      decisions: {
        engine: "systemone",
        systemoneBaseUrl: "https://other.example",
      },
    });
    expect(store.has("decisions.apikey.systemone")).toBe(false);
  });

  it("refuses to store user keys behind Linux's fixed-password fallback", () => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    Object.defineProperty(process, "platform", { value: "linux" });
    try {
      const store = useStore({ "app.settings": natCatSettings("verisk-li") });
      mocks.safeStorage.getSelectedStorageBackend.mockReturnValue("basic_text");
      expect(() => setLlmApiKey("openai", "k")).toThrow(KEYCHAIN_WEAK);
      expect(() => setNatCatApiKey("verisk-li", "k")).toThrow(KEYCHAIN_WEAK);
      expect(() => setMcpServerToken("claims", "t")).toThrow(KEYCHAIN_WEAK);
      expect(store.has("llm.apikey.openai")).toBe(false);
      // The gateway token is generated and replaceable: still allowed.
      expect(ensureGatewayToken().length).toBeGreaterThan(20);
      mocks.safeStorage.getSelectedStorageBackend.mockReturnValue(
        "gnome_libsecret",
      );
      setLlmApiKey("openai", "k");
      expect(store.has("llm.apikey.openai")).toBe(true);
    } finally {
      Object.defineProperty(process, "platform", platform);
      mocks.safeStorage.getSelectedStorageBackend.mockReturnValue(undefined);
    }
  });

  it("validates CatNet keys and persists encrypted values", () => {
    expect(() => setNatCatApiKey("swissre-catnet", "  ")).toThrow(
      "cannot be empty",
    );

    useStore({ "app.settings": natCatSettings("swissre-catnet") });
    mocks.safeStorage.encryptString.mockReturnValue(Buffer.from("catnet"));
    setNatCatApiKey("swissre-catnet", "catnet-key");
    expect(mocks.safeStorage.encryptString).toHaveBeenCalledWith("catnet-key");
  });

  it("stores one key per hazard API provider", () => {
    const store = useStore({ "app.settings": natCatSettings("verisk-li") });
    mocks.safeStorage.encryptString.mockReturnValue(Buffer.from("verisk"));
    setNatCatApiKey("verisk-li", "verisk-key");
    expect(store.get("natcat.apikey.verisk-li")).toBe(
      Buffer.from("verisk").toString("base64"),
    );
  });

  it("sends a hazard API key only to the address it was saved for", () => {
    const store = useStore({ "app.settings": natCatSettings("verisk-li") });
    expect(() => setNatCatApiKey("munichre-lri", "k")).toThrow(
      "endpoint before its API key",
    );
    setNatCatApiKey("verisk-li", "verisk-key");
    expect(getNatCatApiKey("verisk-li")).toBe("verisk-key");

    // Another path of the same server keeps the key, another server does not.
    connectNatCat("verisk-li", "https://verisk-li.example/v2");
    expect(getNatCatApiKey("verisk-li")).toBe("verisk-key");
    const moved = connectNatCat("verisk-li", "https://other.example/v1");
    expect(moved.natCat?.connectors?.["verisk-li"]?.hasApiKey).toBe(false);
    expect(getNatCatApiKey("verisk-li")).toBeNull();
    expect(natCatKeyOtherOrigin("verisk-li")).toBe("https://verisk-li.example");

    // Back at its own address the key works again.
    connectNatCat("verisk-li", "https://verisk-li.example/v1");
    expect(getNatCatApiKey("verisk-li")).toBe("verisk-key");
    expect(natCatKeyOtherOrigin("verisk-li")).toBeNull();

    deleteNatCatApiKey("verisk-li");
    expect([...store.keys()].filter((k) => k.startsWith("natcat."))).toEqual(
      [],
    );
  });

  it("keeps a hazard API key from an earlier version at its address", () => {
    const store = useStore({
      "app.settings": natCatSettings("verisk-li"),
      "natcat.apikey.verisk-li": Buffer.from("old-key").toString("base64"),
      // Saved without ever having an address: no server may inherit it.
      "natcat.apikey.munichre-lri": Buffer.from("loose").toString("base64"),
    });
    expect(getNatCatApiKey("verisk-li")).toBe("old-key");

    connectNatCat("verisk-li", "https://other.example/v1");
    expect(getNatCatApiKey("verisk-li")).toBeNull();
    expect(natCatKeyOtherOrigin("verisk-li")).toBe("https://verisk-li.example");
    expect(store.has("natcat.apikey.munichre-lri")).toBe(false);
  });

  it("uses the CatNet environment fallback only for CatNet", () => {
    vi.stubEnv("SWISSRE_CATNET_API_KEY", "env-catnet");
    mocks.statement.get.mockReturnValue(undefined);
    expect(getNatCatApiKey("verisk-li")).toBeNull();
  });

  it("uses the environment fallback for CatNet when the keychain is unavailable", () => {
    vi.stubEnv("SWISSRE_CATNET_API_KEY", "env-catnet");
    mocks.statement.get.mockReturnValue({ value: "invalid-base64" });
    mocks.safeStorage.decryptString.mockImplementation(() => {
      throw new Error("keychain unavailable");
    });

    expect(getNatCatApiKey("swissre-catnet")).toBe("env-catnet");
  });
});

describe("environment keys under the machine-wide policy", () => {
  afterEach(() => {
    setPolicyForTests(null);
    vi.unstubAllEnvs();
  });

  it("sends the generic key to Google only when Gemini is the AI provider", () => {
    useStore({});
    vi.stubEnv("LLM_API_KEY", "some-other-vendor");
    // The site questions must not hand it to Google unasked.
    expect(getDecisionApiKey("google")).toBeNull();
  });

  it("uses the stored Gemini key of the AI settings for Google's decisions", () => {
    const store = useStore({
      "app.settings": JSON.stringify({
        language: "de",
        llm: { provider: "gemini", model: "gemini-helium" },
      }),
    });
    setLlmApiKey("gemini", "g-stored");
    expect(getDecisionApiKey("google")).toBe("g-stored");
    // Saved for a proxy, it goes nowhere else.
    store.set("llm.apikey.gemini.origin", "https://proxy.example");
    expect(getDecisionApiKey("google")).toBeNull();
  });

  it("ignores every environment key when the policy forbids them", () => {
    useStore({});
    vi.stubEnv("GEMINI_API_KEY", "g-env");
    vi.stubEnv("OPENAI_API_KEY", "o-env");
    vi.stubEnv("SWISSRE_CATNET_API_KEY", "c-env");
    expect(getDecisionApiKey("google")).toBe("g-env");
    setPolicyForTests({ environmentKeys: false });
    expect(getDecisionApiKey("google")).toBeNull();
    expect(getLlmApiKey("openai", "https://api.openai.com/v1")).toBeNull();
    expect(getNatCatApiKey("swissre-catnet")).toBeNull();
  });
});
