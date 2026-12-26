import { afterEach, describe, expect, it } from "vitest";
import type { AiLogDetail } from "@shared/ai-log";
import {
  aiRunUsage,
  configureAiLog,
  promptHashOf,
  recordAiCall,
  recordToolCall,
  withAiFeature,
  withAiPrompt,
  withAiRun,
  withAiSite,
} from "./ai-log.service";

let logged: Array<Omit<AiLogDetail, "id">> = [];

afterEach(() => configureAiLog(null));

function capture(enabled = true): void {
  logged = [];
  configureAiLog(
    (entry) => logged.push(entry),
    () => enabled,
  );
}

describe("recordAiCall", () => {
  it("files the feature, prompt and location of the surrounding context", async () => {
    capture();
    await withAiFeature("llm:siteCheck", () =>
      withAiSite("site-9", () =>
        withAiPrompt("siteCheck@1", async () => {
          await Promise.resolve();
          recordAiCall({
            provider: "local",
            model: "gemma3:4b",
            baseUrl: "http://localhost:11434/v1",
            messages: [{ role: "user", content: "look" }],
            startedAt: Date.now(),
            response: "ok",
            usage: { inputTokens: 900, outputTokens: -1 },
          });
        }),
      ),
    );
    expect(logged[0]).toMatchObject({
      kind: "model",
      feature: "llm:siteCheck",
      siteId: "site-9",
      promptId: "siteCheck@1",
      local: true,
      inputTokens: 900,
    });
    // A count the provider did not report sensibly is left out.
    expect(logged[0]).not.toHaveProperty("outputTokens");
    expect(logged[0]).not.toHaveProperty("promptHash"); // no system prompt
  });

  it("hashes the system prompt as sent", () => {
    const a = promptHashOf([{ role: "system", content: "rules v1" }]);
    const b = promptHashOf([{ role: "system", content: "rules v2" }]);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).not.toBe(b);
  });
});

describe("recordToolCall", () => {
  it("stores the call with its size, never the result", () => {
    capture();
    recordToolCall({
      route: "gateway:mcp",
      tool: "get_location",
      caller: "claude-code/2.1",
      argsSummary: '{"locationId":"a1"}',
      resultChars: 4_321,
      startedAt: Date.now() - 12,
      endpoint: "127.0.0.1:47821",
    });
    expect(logged[0]).toMatchObject({
      kind: "tool",
      feature: "gateway:mcp:get_location",
      provider: "agent-gateway",
      model: "get_location",
      resolvedModel: "claude-code/2.1",
      endpointHost: "127.0.0.1:47821",
      local: true,
      status: "ok",
      responseChars: 4_321,
      request: 'get_location {"locationId":"a1"}',
      response: "",
    });
    expect(logged[0].durationMs).toBeGreaterThanOrEqual(0);
  });

  it("files a refused call as an error, and nothing while switched off", () => {
    capture();
    recordToolCall({
      route: "gateway:mcp",
      tool: "nope",
      argsSummary: "{}",
      resultChars: 20,
      startedAt: Date.now(),
      endpoint: "127.0.0.1:47821",
      error: "Unknown tool: nope",
    });
    expect(logged[0]).toMatchObject({
      status: "error",
      error: "Unknown tool: nope",
    });
    capture(false);
    recordToolCall({
      route: "gateway:mcp",
      tool: "x",
      argsSummary: "{}",
      resultChars: 0,
      startedAt: Date.now(),
      endpoint: "127.0.0.1:47821",
    });
    expect(logged).toHaveLength(0);
  });
});

describe("aiRunUsage", () => {
  const call = (): void =>
    recordAiCall({
      provider: "local",
      model: "m",
      baseUrl: "http://localhost:11434/v1",
      messages: [{ role: "user", content: "x" }],
      startedAt: Date.now(),
      imageCount: 1,
      usage: { inputTokens: 100, outputTokens: 10 },
    });

  it("counts every request of a run, also with the record book off", () => {
    capture(false);
    withAiRun("run-a", () => {
      call();
      call();
    });
    withAiRun("run-b", call);
    call();
    expect(logged).toEqual([]);
    expect(aiRunUsage("run-a")).toEqual({
      requests: 2,
      images: 2,
      inputTokens: 200,
      outputTokens: 20,
    });
    expect(aiRunUsage("run-b").requests).toBe(1);
    expect(aiRunUsage("unknown").requests).toBe(0);
  });

  it("files the run with the request", () => {
    capture();
    withAiRun("run-c", call);
    expect(logged[0]).toMatchObject({ runId: "run-c" });
  });
});
