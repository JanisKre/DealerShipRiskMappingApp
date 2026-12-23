import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "@shared/types";

const mocks = vi.hoisted(() => ({
  settings: { language: "en" } as Settings,
  saved: [] as Array<Partial<Settings>>,
}));

// Where a local model runs is tested in ollama-cloud.service.test.ts.
vi.mock("./ollama-cloud.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./ollama-cloud.service")>()),
  remoteModelOrigin: async () => null,
  assertModelDestinationAllowed: async () => null,
}));
vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
  getLlmApiKey: () => "sk-test",
  setSettings: (partial: Partial<Settings>) => {
    mocks.saved.push(partial);
    return mocks.settings;
  },
}));
vi.mock("../core/policy.service", () => ({
  assertAiEndpointAllowed: () => {},
}));

import {
  llamaCppFacts,
  lmStudioFacts,
  lmStudioV1Facts,
  ollamaFacts,
  ollamaLoadedContext,
  probeLlmCapabilities,
  testLlmConnection,
} from "./llm.service";

const fetchMock = vi.fn<typeof fetch>();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function answer(content: string): Response {
  return json({ choices: [{ message: { content } }] });
}

function url(call: number): string {
  return String(fetchMock.mock.calls[call][0]);
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  mocks.saved = [];
});
afterEach(() => vi.unstubAllGlobals());

describe("what local servers report", () => {
  it("Ollama: the Modelfile's num_ctx, capped by the trained window", () => {
    expect(
      ollamaFacts({
        model_info: { "qwen3.context_length": 40_960 },
        parameters: "num_ctx 8192\nstop <|im_end|>",
        capabilities: ["completion", "tools"],
      }),
    ).toEqual({ contextTokens: 8192, vision: "no" });
  });

  it("Ollama: its default window when the Modelfile sets none", () => {
    expect(
      ollamaFacts({
        model_info: { "gemma3.context_length": 131_072 },
        modelfile: "FROM gemma3:4b",
        capabilities: ["completion", "vision"],
      }),
    ).toEqual({ contextTokens: 4096, vision: "yes" });
  });

  it("Ollama: the window the model was loaded with wins", () => {
    const ps = {
      models: [
        { name: "other:1b", context_length: 8_192 },
        { name: "gemma3:latest", context_length: 32_768 },
      ],
    };
    expect(ollamaLoadedContext(ps, "gemma3")).toBe(32_768);
    expect(ollamaLoadedContext(ps, "qwen3:8b")).toBeUndefined();
    expect(ollamaLoadedContext(null, "gemma3")).toBeUndefined();
    expect(
      ollamaFacts({ model_info: { "gemma3.context_length": 131_072 } }, 32_768),
    ).toEqual({ contextTokens: 32_768 });
  });

  it("Ollama: a cloud model runs with its full window", () => {
    expect(
      ollamaFacts({
        remote_host: "https://ollama.com:443",
        model_info: { "gemma4.context_length": 262_144 },
      }),
    ).toEqual({ contextTokens: 262_144 });
  });

  it("LM Studio v1: finds the model by key, variant or loaded instance", () => {
    const list = {
      models: [
        {
          key: "google/gemma-4",
          variants: ["google/gemma-4@q4_k_m"],
          loaded_instances: [
            { id: "gemma-long", config: { context_length: 65_536 } },
          ],
          max_context_length: 262_144,
          capabilities: { vision: true },
        },
        {
          key: "deepseek-r1",
          loaded_instances: [],
          max_context_length: 131_072,
          capabilities: { vision: false },
        },
      ],
    };
    const gemma = { contextTokens: 65_536, vision: "yes" };
    expect(lmStudioV1Facts(list, "google/gemma-4")).toEqual(gemma);
    expect(lmStudioV1Facts(list, "google/gemma-4@q4_k_m")).toEqual(gemma);
    expect(lmStudioV1Facts(list, "gemma-long")).toEqual(gemma);
    expect(lmStudioV1Facts(list, "deepseek-r1")).toEqual({
      contextTokens: 4096,
      vision: "no",
    });
    expect(lmStudioV1Facts(list, "unknown")).toBeNull();
  });

  it("LM Studio: the loaded window, else the default below the maximum", () => {
    expect(lmStudioFacts({ type: "vlm", max_context_length: 32_768 })).toEqual({
      contextTokens: 4096,
      vision: "yes",
    });
    expect(
      lmStudioFacts({
        type: "llm",
        max_context_length: 32_768,
        loaded_context_length: 16_384,
      }),
    ).toEqual({ contextTokens: 16_384, vision: "no" });
  });

  it("llama.cpp: the slot window and the vision modality", () => {
    expect(
      llamaCppFacts({
        default_generation_settings: { n_ctx: 8192 },
        modalities: { vision: false },
      }),
    ).toEqual({ contextTokens: 8192, vision: "no" });
    expect(llamaCppFacts({ total_slots: 1 })).toEqual({});
  });
});

describe("probeLlmCapabilities", () => {
  it("reads Ollama, skips the image for a text model and checks JSON", async () => {
    mocks.settings = {
      language: "en",
      llm: { provider: "local", model: "qwen3:1.7b" },
    };
    fetchMock
      .mockResolvedValueOnce(
        json({
          model_info: { "qwen3.context_length": 40_960 },
          capabilities: ["completion"],
        }),
      )
      .mockResolvedValueOnce(json({ models: [] })) // /api/ps
      .mockResolvedValueOnce(answer('{"ok":true,"count":3}'));

    const caps = await probeLlmCapabilities();

    expect(caps).toMatchObject({
      provider: "local",
      model: "qwen3:1.7b",
      contextTokens: 4096,
      contextSource: "reported",
      vision: "no",
      json: "yes",
    });
    expect(url(0)).toBe("http://localhost:11434/api/show");
    expect(url(1)).toBe("http://localhost:11434/api/ps");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("asks an unknown server about the test image and finds no JSON", async () => {
    mocks.settings = {
      language: "en",
      llm: {
        provider: "local",
        model: "tiny",
        baseUrl: "http://127.0.0.1:9999/v1",
      },
    };
    fetchMock
      .mockResolvedValueOnce(json({}, 404)) // /api/show
      .mockResolvedValueOnce(json({}, 404)) // /api/v1/models
      .mockResolvedValueOnce(json({}, 404)) // /api/v0/models/tiny
      .mockResolvedValueOnce(json({}, 404)) // /props
      .mockResolvedValueOnce(answer("Red.")) // image question
      .mockResolvedValueOnce(answer("Sure! Here it is: ok"));

    const caps = await probeLlmCapabilities();

    expect(caps).toMatchObject({
      contextTokens: 4096,
      contextSource: "default",
      vision: "yes",
      json: "no",
      baseUrl: "http://127.0.0.1:9999/v1",
    });
    const imageRequest = JSON.parse(
      String(fetchMock.mock.calls[4][1]?.body),
    ) as { messages: Array<{ content: unknown }> };
    expect(JSON.stringify(imageRequest.messages)).toContain(
      "data:image/png;base64,",
    );
  });

  it("reads the window of a Claude model from the Models API", async () => {
    mocks.settings = {
      language: "en",
      llm: { provider: "claude", model: "claude-x" },
    };
    fetchMock
      .mockResolvedValueOnce(
        json({ id: "claude-x", max_input_tokens: 1_000_000 }),
      )
      .mockResolvedValueOnce(json({ content: [{ type: "text", text: "red" }] }))
      .mockResolvedValueOnce(
        json({ content: [{ type: "text", text: '{"ok":true,"count":3}' }] }),
      );

    const caps = await probeLlmCapabilities();

    expect(url(0)).toBe("https://api.anthropic.com/v1/models/claude-x");
    expect(caps).toMatchObject({
      contextTokens: 1_000_000,
      contextSource: "reported",
      vision: "yes",
      json: "yes",
    });
  });

  it("reads the window of a Gemini model from Google's own API", async () => {
    mocks.settings = {
      language: "en",
      llm: { provider: "gemini", model: "gemini-helium" },
    };
    const said = (content: string): Response =>
      json({ choices: [{ message: { content } }] });
    fetchMock
      .mockResolvedValueOnce(json({ inputTokenLimit: 1_048_576 }))
      .mockResolvedValueOnce(said("red"))
      .mockResolvedValueOnce(said('{"ok":true,"count":3}'));

    const caps = await probeLlmCapabilities();

    expect(url(0)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-helium",
    );
    expect(caps).toMatchObject({
      contextTokens: 1_048_576,
      contextSource: "reported",
    });
  });

  it("a server that refuses the image marks the model as text only", async () => {
    mocks.settings = {
      language: "en",
      llm: {
        provider: "custom",
        model: "m",
        baseUrl: "https://llm.example/v1",
      },
    };
    fetchMock
      .mockResolvedValueOnce(json({ error: "image input not supported" }, 400))
      .mockResolvedValueOnce(answer('{"ok":true,"count":3}'));

    const caps = await probeLlmCapabilities();

    // A custom endpoint is not asked for runtime metadata.
    expect(url(0)).toBe("https://llm.example/v1/chat/completions");
    expect(caps).toMatchObject({
      contextTokens: 8192,
      contextSource: "default",
      vision: "no",
      json: "yes",
    });
  });
});

describe("testLlmConnection with the probe", () => {
  it("returns and saves what the model can serve", async () => {
    mocks.settings = {
      language: "en",
      llm: { provider: "local", model: "qwen3:1.7b" },
    };
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n',
        ),
      )
      .mockResolvedValueOnce(
        json({ model_info: {}, capabilities: ["completion", "vision"] }),
      )
      .mockResolvedValueOnce(
        json({ models: [{ name: "qwen3:1.7b", context_length: 32_768 }] }),
      )
      .mockResolvedValueOnce(answer("red"))
      .mockResolvedValueOnce(answer('{"ok":true,"count":3}'));

    const result = await testLlmConnection();

    expect(result).toMatchObject({
      ok: true,
      capabilities: { vision: "yes", json: "yes", contextTokens: 32_768 },
    });
    expect(mocks.saved[0].llmCapabilities).toMatchObject({ vision: "yes" });
  });
});
