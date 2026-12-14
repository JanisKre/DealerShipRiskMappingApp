import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "@shared/types";

const mocks = vi.hoisted(() => ({
  settings: { language: "en" } as Settings,
  saved: [] as Array<Partial<Settings>>,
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
  ollamaFacts,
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
    expect(fetchMock).toHaveBeenCalledTimes(2);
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
      String(fetchMock.mock.calls[3][1]?.body),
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
      .mockResolvedValueOnce(answer("red"))
      .mockResolvedValueOnce(answer('{"ok":true,"count":3}'));

    const result = await testLlmConnection();

    expect(result).toMatchObject({
      ok: true,
      capabilities: { vision: "yes", json: "yes", contextTokens: 4096 },
    });
    expect(mocks.saved[0].llmCapabilities).toMatchObject({ vision: "yes" });
  });
});
