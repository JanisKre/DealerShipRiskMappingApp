import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiLogDetail } from "@shared/ai-log";
import type { Settings } from "@shared/types";

const mocks = vi.hoisted(() => ({
  settings: { language: "en" } as Settings,
  apiKey: null as string | null,
}));

// Where a local model runs is tested in ollama-cloud.service.test.ts.
vi.mock("./ollama-cloud.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./ollama-cloud.service")>()),
  remoteModelOrigin: async () => null,
  assertModelDestinationAllowed: async () => null,
}));
vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
  getLlmApiKey: () => mocks.apiKey,
}));
// The machine-wide AI policy (another module) allows everything here.
vi.mock("../core/policy.service", () => ({
  assertAiEndpointAllowed: () => {},
}));

import {
  JSON_TEMPERATURE,
  REASONING_HEADROOM_TOKENS,
  captureAiModel,
  chatComplete,
  chatCompleteStream,
  resetRefusedFields,
  SchemaNotMetError,
} from "./llm-client";
import {
  configureAiLog,
  withAiFeature,
  withAiPrompt,
  withAiSite,
} from "./ai-log.service";

const fetchMock = vi.fn<typeof fetch>();
let logged: Array<Omit<AiLogDetail, "id">> = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sse(events: unknown[]): Response {
  const body = events
    .map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`)
    .join("");
  return new Response(body, { status: 200 });
}

function sentBody(call = 0): Record<string, unknown> {
  return JSON.parse(String(fetchMock.mock.calls[call][1]?.body)) as Record<
    string,
    unknown
  >;
}

async function drain(
  stream: AsyncGenerator<string, { model: string }, unknown>,
): Promise<{ text: string; model: string }> {
  let text = "";
  for (;;) {
    const step = await stream.next();
    if (step.done) return { text, model: step.value.model };
    text += step.value;
  }
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  logged = [];
  configureAiLog((entry) => logged.push(entry));
  mocks.apiKey = "sk-test";
  resetRefusedFields();
});

afterEach(() => {
  configureAiLog(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("OpenAI-compatible requests", () => {
  beforeEach(() => {
    mocks.settings = {
      language: "en",
      llm: { provider: "openai", model: "gpt-alias" },
    };
  });

  it("files tokens, the reported model, prompt and location", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        model: "gpt-alias-2026-10-01",
        choices: [{ message: { content: "{}" }, finish_reason: "stop" }],
        usage: {
          prompt_tokens: 1500,
          completion_tokens: 40,
          prompt_tokens_details: { cached_tokens: 1024 },
        },
      }),
    );
    const { result, model } = await captureAiModel(() =>
      withAiFeature("llm:evidenceMemo", () =>
        withAiSite("site-1", () =>
          withAiPrompt("evidenceMemo@1", () =>
            chatComplete(
              [
                { role: "system", content: "rules" },
                { role: "user", content: "facts" },
              ],
              100,
            ),
          ),
        ),
      ),
    );
    expect(result).toBe("{}");
    expect(model).toBe("gpt-alias-2026-10-01");
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      kind: "model",
      feature: "llm:evidenceMemo",
      model: "gpt-alias",
      resolvedModel: "gpt-alias-2026-10-01",
      inputTokens: 1500,
      outputTokens: 40,
      cachedInputTokens: 1024,
      promptId: "evidenceMemo@1",
      siteId: "site-1",
      status: "ok",
    });
    expect(logged[0].promptHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("sends no temperature to OpenAI's own API (reasoning models refuse it)", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ choices: [{ message: { content: "x" } }] }),
    );
    await chatComplete([{ role: "user", content: "q" }], 10, [], {
      temperature: JSON_TEMPERATURE,
    });
    expect(sentBody()).not.toHaveProperty("temperature");
  });

  it("never sends app-side message fields to the provider", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ choices: [{ message: { content: "x" } }] }),
    );
    await chatComplete(
      [
        { role: "user", content: "q" },
        { role: "assistant", content: "a", source: "app", model: "m" },
        { role: "user", content: "q2" },
      ],
      10,
    );
    expect(sentBody().messages).toEqual([
      { role: "user", content: "q" },
      { role: "assistant", content: "a" },
      { role: "user", content: "q2" },
    ]);
  });

  it("asks once more after 429 and 503, and not a third time", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({ error: "busy" }, 429))
      .mockResolvedValueOnce(json({ error: "busy" }, 503));
    const done = chatComplete([{ role: "user", content: "q" }], 10).catch(
      (error: unknown) => error,
    );
    await vi.runAllTimersAsync();
    const error = await done;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/^LLM 503/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("succeeds on the repeat after a 429", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({ error: "busy" }, 429))
      .mockResolvedValueOnce(
        json({ choices: [{ message: { content: "ok" } }] }),
      );
    const done = chatComplete([{ role: "user", content: "q" }], 10);
    await vi.runAllTimersAsync();
    await expect(done).resolves.toBe("ok");
  });

  it("passes the abort signal on and files the request as aborted", async () => {
    const controller = new AbortController();
    let seen: AbortSignal | null | undefined;
    fetchMock.mockImplementationOnce((_url, init) => {
      // The HTTP layer combines the caller's signal with its timeout.
      seen = init?.signal;
      controller.abort();
      return Promise.reject(
        new DOMException("The operation was aborted.", "AbortError"),
      );
    });
    await expect(
      chatComplete([{ role: "user", content: "q" }], 10, [], {
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(seen?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logged[0].status).toBe("aborted");
  });

  it("reads usage and model from a stream and returns the model", async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        {
          model: "gpt-alias-2026-10-01",
          choices: [{ delta: { content: "He" } }],
        },
        {
          model: "gpt-alias-2026-10-01",
          choices: [{ delta: { content: "y" } }],
        },
        { choices: [], usage: { prompt_tokens: 300, completion_tokens: 2 } },
        "[DONE]",
      ]),
    );
    const result = await drain(
      chatCompleteStream([{ role: "user", content: "q" }], undefined, 50, {
        promptId: "portfolioChat@2",
      }),
    );
    expect(result).toEqual({ text: "Hey", model: "gpt-alias-2026-10-01" });
    expect(sentBody().stream_options).toEqual({ include_usage: true });
    expect(logged[0]).toMatchObject({
      inputTokens: 300,
      outputTokens: 2,
      resolvedModel: "gpt-alias-2026-10-01",
      promptId: "portfolioChat@2",
    });
  });

  it("files a stream under the location it was started for", async () => {
    fetchMock.mockResolvedValueOnce(
      sse([{ choices: [{ delta: { content: "Ok" } }] }, "[DONE]"]),
    );
    await drain(
      chatCompleteStream([{ role: "user", content: "q" }], undefined, 50, {
        promptId: "explain/challenge@1",
        siteId: "site-7",
      }),
    );
    expect(logged[0]).toMatchObject({
      promptId: "explain/challenge@1",
      siteId: "site-7",
    });
  });
});

describe("local and custom servers", () => {
  it("get the low temperature of a JSON answer", async () => {
    mocks.settings = {
      language: "en",
      llm: { provider: "local", model: "qwen3:1.7b" },
    };
    fetchMock.mockResolvedValueOnce(
      json({ choices: [{ message: { content: "{}" } }] }),
    );
    await chatComplete([{ role: "user", content: "q" }], 10, [], {
      temperature: JSON_TEMPERATURE,
    });
    expect(sentBody().temperature).toBe(JSON_TEMPERATURE);
  });

  it("fall back to the configured model when none is reported", async () => {
    mocks.settings = {
      language: "en",
      llm: { provider: "local", model: "qwen3:1.7b" },
    };
    fetchMock.mockResolvedValueOnce(sse(["[DONE]"]));
    fetchMock.mockResolvedValueOnce(
      sse([{ choices: [{ delta: { content: "a" } }] }, "[DONE]"]),
    );
    // First stream: nothing reported, nothing written.
    await drain(chatCompleteStream([{ role: "user", content: "q" }])).catch(
      () => undefined,
    );
    const second = await drain(
      chatCompleteStream([{ role: "user", content: "q" }]),
    );
    expect(second.model).toBe("qwen3:1.7b");
    expect(logged.at(-1)).not.toHaveProperty("resolvedModel");
  });
});

describe("Claude", () => {
  beforeEach(() => {
    mocks.settings = {
      language: "en",
      llm: { provider: "claude", model: "claude-alias" },
    };
  });

  it("caches the stable start of the system prompt and sends no temperature", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        model: "claude-alias-snapshot",
        content: [{ type: "text", text: "ok" }],
        stop_reason: "end_turn",
        usage: {
          input_tokens: 20,
          output_tokens: 3,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 4000,
        },
      }),
    );
    await chatComplete(
      [
        { role: "system", content: "RULES+DATA|lookups" },
        { role: "user", content: "q" },
      ],
      100,
      [],
      { cachePrefixChars: "RULES+DATA".length, temperature: 0.1 },
    );
    const body = sentBody();
    expect(body.system).toEqual([
      {
        type: "text",
        text: "RULES+DATA",
        cache_control: { type: "ephemeral" },
      },
      { type: "text", text: "|lookups" },
    ]);
    expect(body).not.toHaveProperty("temperature");
    expect(logged[0]).toMatchObject({
      resolvedModel: "claude-alias-snapshot",
      // Uncached rest + cache reads (+ cache writes) = the whole input.
      inputTokens: 4020,
      cachedInputTokens: 4000,
      outputTokens: 3,
    });
  });

  it("keeps a plain system string without a stable prefix", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ content: [{ type: "text", text: "ok" }] }),
    );
    await chatComplete(
      [
        { role: "system", content: "rules" },
        { role: "user", content: "q" },
      ],
      100,
    );
    expect(sentBody().system).toBe("rules");
  });

  it("repeats a request Anthropic answered with 529 (overloaded)", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({ type: "error" }, 529))
      .mockResolvedValueOnce(json({ content: [{ type: "text", text: "ok" }] }));
    const done = chatComplete([{ role: "user", content: "q" }], 10);
    await vi.runAllTimersAsync();
    await expect(done).resolves.toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reads model and usage from the stream events", async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        {
          type: "message_start",
          message: {
            model: "claude-alias-snapshot",
            usage: {
              input_tokens: 10,
              cache_creation_input_tokens: 2000,
              cache_read_input_tokens: 0,
              output_tokens: 1,
            },
          },
        },
        {
          type: "content_block_delta",
          delta: { type: "text_delta", text: "Hi" },
        },
        {
          type: "message_delta",
          delta: { stop_reason: "end_turn" },
          usage: { output_tokens: 7 },
        },
        { type: "message_stop" },
      ]),
    );
    const result = await drain(
      chatCompleteStream(
        [
          { role: "system", content: "stable|rest" },
          { role: "user", content: "q" },
        ],
        undefined,
        100,
        { cachePrefixChars: 6 },
      ),
    );
    expect(result).toEqual({ text: "Hi", model: "claude-alias-snapshot" });
    expect((sentBody().system as unknown[])[0]).toMatchObject({
      cache_control: { type: "ephemeral" },
    });
    expect(logged[0]).toMatchObject({
      inputTokens: 2010,
      outputTokens: 7,
      resolvedModel: "claude-alias-snapshot",
    });
  });
});

describe("OpenAI's regional addresses", () => {
  it("get the parameters of OpenAI's own API; a proxy keeps the common ones", async () => {
    const ask = async (baseUrl: string): Promise<Record<string, unknown>> => {
      mocks.settings = {
        language: "en",
        llm: { provider: "openai", model: "gpt-6-luna", baseUrl },
      };
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(
        json({ choices: [{ message: { content: "ok" } }] }),
      );
      await chatComplete([{ role: "user", content: "hi" }], 100);
      return sentBody();
    };
    const eu = await ask("https://eu.api.openai.com/v1");
    expect(eu.max_completion_tokens).toBeGreaterThan(100);
    expect(eu).not.toHaveProperty("max_tokens");
    const proxy = await ask("https://proxy.example/v1");
    expect(proxy.max_tokens).toBe(100);
  });
});

describe("structured outputs and effort", () => {
  const QUESTION = [{ role: "user" as const, content: "map" }];
  const jsonSchema = { type: "object", properties: {}, required: [] };
  const openAiAnswer = (): Response =>
    json({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }] });
  const use = (llm: Settings["llm"]): void => {
    mocks.settings = { language: "en", llm };
  };

  it("go to OpenAI as response_format and reasoning_effort", async () => {
    use({ provider: "openai", model: "gpt-alias" });
    fetchMock.mockResolvedValueOnce(openAiAnswer());
    await chatComplete(QUESTION, 50, [], { jsonSchema, effort: "low" });
    expect(sentBody()).toMatchObject({
      response_format: {
        type: "json_schema",
        json_schema: { name: "answer", strict: true, schema: jsonSchema },
      },
      reasoning_effort: "low",
    });
  });

  it("go to Claude as output_config", async () => {
    use({ provider: "claude", model: "claude-alias" });
    fetchMock.mockResolvedValueOnce(
      json({ content: [{ type: "text", text: "{}" }] }),
    );
    await chatComplete(QUESTION, 50, [], { jsonSchema, effort: "medium" });
    expect(sentBody().output_config).toEqual({
      format: { type: "json_schema", schema: jsonSchema },
      effort: "medium",
    });
  });

  it("a local server gets the schema but no effort", async () => {
    use({ provider: "local", model: "llama" });
    fetchMock.mockResolvedValueOnce(openAiAnswer());
    await chatComplete(QUESTION, 50, [], { jsonSchema, effort: "low" });
    expect(sentBody()).toHaveProperty("response_format");
    expect(sentBody()).not.toHaveProperty("reasoning_effort");
  });

  it("drops only the field the model names, and remembers it", async () => {
    use({ provider: "openai", model: "gpt-old" });
    fetchMock
      .mockResolvedValueOnce(
        json({ error: "Unsupported parameter: 'reasoning_effort'" }, 400),
      )
      .mockImplementation(async () => openAiAnswer());
    await chatComplete(QUESTION, 50, [], { jsonSchema, effort: "low" });
    await chatComplete(QUESTION, 50, [], { jsonSchema, effort: "low" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const call of [1, 2]) {
      expect(sentBody(call)).toHaveProperty("response_format");
      expect(sentBody(call)).not.toHaveProperty("reasoning_effort");
    }
    // The refused request has its own line in the record book.
    expect(logged.map((l) => l.status)).toEqual(["error", "ok", "ok"]);
  });

  it("drops both when the message names neither", async () => {
    use({ provider: "claude", model: "claude-old" });
    fetchMock
      .mockResolvedValueOnce(json({ error: "invalid request" }, 400))
      .mockResolvedValueOnce(json({ content: [{ type: "text", text: "{}" }] }));
    await chatComplete(QUESTION, 50, [], { jsonSchema, effort: "low" });
    expect(sentBody(1)).not.toHaveProperty("output_config");
  });

  it("an error with another reason is reported and nothing is remembered", async () => {
    use({ provider: "openai", model: "gpt-alias" });
    fetchMock
      .mockResolvedValueOnce(json({ error: "context too long" }, 400))
      .mockResolvedValueOnce(json({ error: "context too long" }, 400))
      .mockResolvedValueOnce(openAiAnswer());
    await expect(
      chatComplete(QUESTION, 50, [], { effort: "low" }),
    ).rejects.toThrow("LLM 400");
    await chatComplete(QUESTION, 50, [], { effort: "low" });
    expect(sentBody(2)).toHaveProperty("reasoning_effort", "low");
  });

  it("a rejected key is not asked twice", async () => {
    use({ provider: "openai", model: "gpt-alias" });
    fetchMock.mockResolvedValueOnce(json({ error: "bad key" }, 401));
    await expect(
      chatComplete(QUESTION, 50, [], { jsonSchema, effort: "low" }),
    ).rejects.toThrow("LLM 401");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a stream refused for its effort starts again without", async () => {
    use({ provider: "claude", model: "claude-old" });
    fetchMock
      .mockResolvedValueOnce(json({ error: "effort is not supported" }, 400))
      .mockResolvedValueOnce(
        sse([
          {
            type: "content_block_delta",
            delta: { type: "text_delta", text: "Hi" },
          },
        ]),
      );
    const { text } = await drain(
      chatCompleteStream(QUESTION, undefined, 50, { effort: "medium" }),
    );
    expect(text).toBe("Hi");
    expect(sentBody(0)).toHaveProperty("output_config.effort", "medium");
    expect(sentBody(1)).not.toHaveProperty("output_config");
    expect(logged).toHaveLength(2);
  });

  it("reports an answer Claude discarded and a refusal as errors", async () => {
    use({ provider: "claude", model: "claude-alias" });
    fetchMock.mockResolvedValueOnce(
      json({ content: [], stop_reason: "schema_enforcement_failed" }),
    );
    await expect(
      chatComplete(QUESTION, 50, [], { jsonSchema }),
    ).rejects.toBeInstanceOf(SchemaNotMetError);
    use({ provider: "openai", model: "gpt-alias" });
    fetchMock.mockResolvedValueOnce(
      json({ choices: [{ message: { content: null, refusal: "No." } }] }),
    );
    await expect(
      chatComplete(QUESTION, 50, [], { jsonSchema }),
    ).rejects.toThrow("declined");
  });
});

describe("Gemini through Google's OpenAI-compatible interface", () => {
  beforeEach(() => {
    mocks.settings = {
      language: "en",
      llm: { provider: "gemini", model: "gemini-helium" },
    };
  });

  it("asks with effort and room to reason", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ choices: [{ message: { content: "ok" } }] }),
    );
    await chatComplete([{ role: "user", content: "q" }], 100, [], {
      effort: "low",
      temperature: 0.1,
    });
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    );
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as Record<
      string,
      unknown
    >;
    expect(sent).toMatchObject({
      model: "gemini-helium",
      reasoning_effort: "low",
      max_tokens: 100 + REASONING_HEADROOM_TOKENS,
    });
    expect(sent).not.toHaveProperty("temperature");
  });
});

describe("a model the vendor has switched off", () => {
  const ask = (): Promise<string> =>
    chatComplete([{ role: "user", content: "q" }], 100);
  const notFound = (): Response => json({ error: "not found" }, 404);

  it("is named with its replacement", async () => {
    mocks.settings = {
      language: "en",
      llm: { provider: "claude", model: "claude-sonnet-4-5" },
    };
    fetchMock.mockResolvedValueOnce(notFound());
    await expect(ask()).rejects.toThrow(
      /^LLM_MODEL_RETIRED: claude-sonnet-4-5 .*claude-sonnet-5-6/,
    );
  });

  it("is not assumed for a mistyped name", async () => {
    mocks.settings = {
      language: "en",
      llm: { provider: "claude", model: "claude-sonet" },
    };
    fetchMock.mockResolvedValueOnce(notFound());
    await expect(ask()).rejects.toThrow(/^Claude 404/);
  });
});

describe("reasoning before the answer", () => {
  async function run(
    provider: "claude" | "local",
    events: unknown[],
  ): Promise<{ text: string; thinking: number }> {
    mocks.settings = { language: "en", llm: { provider, model: "m-1" } };
    fetchMock.mockResolvedValueOnce(sse(events));
    let thinking = 0;
    let text = "";
    for await (const token of chatCompleteStream(
      [{ role: "user", content: "q" }],
      undefined,
      100,
      { onThinking: () => thinking++ },
    ))
      text += token;
    return { text, thinking };
  }

  it("is reported by Claude when the block starts, without its text", async () => {
    const result = await run("claude", [
      { type: "message_start", message: { model: "m-1" } },
      { type: "content_block_start", content_block: { type: "thinking" } },
      {
        type: "content_block_delta",
        delta: { type: "thinking_delta", thinking: "about 7,777 euros" },
      },
      { type: "content_block_start", content_block: { type: "text" } },
      { type: "content_block_delta", delta: { type: "text_delta", text: "A" } },
      { type: "message_delta", delta: { stop_reason: "end_turn" } },
    ]);
    expect(result).toEqual({ text: "A", thinking: 1 });
  });

  it("is reported by local servers in either field", async () => {
    const result = await run("local", [
      { choices: [{ delta: { reasoning: "hm" } }] },
      { choices: [{ delta: { reasoning_content: "hm" } }] },
      { choices: [{ delta: { content: "A" } }] },
      "[DONE]",
    ]);
    expect(result).toEqual({ text: "A", thinking: 2 });
  });
});
