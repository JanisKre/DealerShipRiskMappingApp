import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "@shared/types";
import type { AiLogDetail } from "@shared/ai-log";

const mocks = vi.hoisted(() => ({
  settings: { language: "en" } as Settings,
}));
vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
  getLlmApiKey: () => null,
  getDecisionApiKey: () => null,
}));

import { setPolicyForTests } from "../core/policy.service";
import { configureAiLog } from "./ai-log.service";
import { engineStaysLocal, testDecisionEngine } from "./decision.service";
import { chatComplete, chatCompleteStream } from "./llm-client";
import {
  clearRemoteModelCache,
  remoteModelOrigin,
  remoteOriginOf,
} from "./ollama-cloud.service";

const OLLAMA = "http://localhost:11434/v1";
const fetchMock = vi.fn<typeof fetch>();
const logged: Array<Omit<AiLogDetail, "id">> = [];

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status });

const paths = (): string[] =>
  fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname);

function useModel(model: string): void {
  mocks.settings = { language: "en", llm: { provider: "local", model } };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  clearRemoteModelCache();
  setPolicyForTests(null);
  logged.length = 0;
  configureAiLog(
    (entry) => void logged.push(entry),
    () => true,
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  setPolicyForTests(null);
  configureAiLog(null);
});

describe("where a model of a local server runs", () => {
  it("knows cloud models by name without asking", async () => {
    expect(await remoteModelOrigin(OLLAMA, "gemma4:cloud")).toBe(
      "https://ollama.com",
    );
    expect(await remoteModelOrigin(OLLAMA, "gpt-oss:20b-cloud")).toBe(
      "https://ollama.com",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks Ollama about any other name and remembers the answer", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ remote_host: "https://ollama.com:443", remote_model: "gemma4" }),
    );
    expect(await remoteModelOrigin(OLLAMA, "my-copy")).toBe(
      "https://ollama.com",
    );
    expect(await remoteModelOrigin(OLLAMA, "my-copy")).toBe(
      "https://ollama.com",
    );
    expect(paths()).toEqual(["/api/show"]);
  });

  it("a local model, another runtime and a cloud provider stay as they are", async () => {
    fetchMock.mockResolvedValueOnce(json({ model_info: {} }));
    expect(await remoteModelOrigin(OLLAMA, "qwen3:8b")).toBeNull();
    fetchMock.mockResolvedValueOnce(json({}, 404));
    expect(
      await remoteModelOrigin("http://localhost:1234/v1", "gemma"),
    ).toBeNull();
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await remoteModelOrigin("http://localhost:8080/v1", "x")).toBeNull();
    const asked = fetchMock.mock.calls.length;
    expect(
      await remoteModelOrigin("https://api.openai.com/v1", "gpt-6-luna"),
    ).toBeNull();
    expect(fetchMock.mock.calls.length).toBe(asked);
  });

  it("reads the remote fields of a model description", () => {
    expect(
      remoteOriginOf({ remote_host: "http://127.0.0.1:11435" }),
    ).toBeNull();
    expect(remoteOriginOf({ remote_host: "not a url" })).toBe(
      "https://ollama.com",
    );
    expect(remoteOriginOf({ remote_model: "gemma4" })).toBe(
      "https://ollama.com",
    );
    expect(remoteOriginOf({ remote_host: "", remote_model: "" })).toBeNull();
    expect(remoteOriginOf(null)).toBeNull();
  });
});

describe("cloud models of a local Ollama", () => {
  const question = [{ role: "user" as const, content: "secret portfolio" }];

  it("are blocked under local-only before any text is sent", async () => {
    setPolicyForTests({ ai: { mode: "local-only" } });
    useModel("gemma4:cloud");
    await expect(chatComplete(question)).rejects.toThrow(
      /AI_BLOCKED_BY_POLICY.*ollama\.com/,
    );
    await expect(chatCompleteStream(question).next()).rejects.toThrow(
      /AI_BLOCKED_BY_POLICY/,
    );
    mocks.settings = {
      language: "en",
      decisions: { engine: "ollama", ollamaModel: "clef:cloud" },
    };
    expect(await testDecisionEngine("ollama")).toMatchObject({
      ok: false,
      error: expect.stringContaining("AI_BLOCKED_BY_POLICY"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("need ollama.com among the allowed hosts", async () => {
    useModel("gemma4:cloud");
    setPolicyForTests({
      ai: { mode: "allowed-hosts", allowedHosts: ["api.openai.com"] },
    });
    await expect(chatComplete(question)).rejects.toThrow(
      /AI_BLOCKED_BY_POLICY/,
    );
    setPolicyForTests({
      ai: { mode: "allowed-hosts", allowedHosts: ["ollama.com"] },
    });
    fetchMock.mockResolvedValueOnce(
      json({ choices: [{ message: { content: "ok" } }] }),
    );
    await expect(chatComplete(question)).resolves.toBe("ok");
  });

  it("are filed in the record book as not local", async () => {
    useModel("gemma4:cloud");
    fetchMock.mockResolvedValueOnce(
      json({ choices: [{ message: { content: "ok" } }] }),
    );
    await chatComplete(question);
    expect(logged[0]).toMatchObject({
      local: false,
      endpointHost: "ollama.com",
    });
  });

  it("do not count as an engine that keeps the image here", async () => {
    mocks.settings = {
      language: "en",
      decisions: { engine: "ollama", ollamaModel: "clef:cloud" },
    };
    expect(await engineStaysLocal("ollama", "clef:cloud")).toBe(false);
    fetchMock.mockResolvedValueOnce(json({ model_info: {} }));
    expect(await engineStaysLocal("ollama", "d1:2b")).toBe(true);
    expect(await engineStaysLocal("openai", "gpt-6-luna")).toBe(false);
  });
});
