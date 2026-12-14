import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OllamaPullChunk } from "@shared/ipc-schema";
import type { Settings } from "@shared/types";

const mocks = vi.hoisted(() => ({
  settings: { language: "en" } as Settings,
}));

vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
}));

import { setPolicyForTests } from "../core/policy.service";
import {
  OllamaUnreachableError,
  parsePullEvent,
  pullOllamaModel,
} from "./ollama.service";

const MODEL = "hf.co/owner/Model-GGUF:Q4_K_M";
const fetchMock = vi.fn<typeof fetch>();

function ndjson(lines: unknown[]): Response {
  const body = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
  return new Response(body, { status: 200 });
}

describe("Ollama pull", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    mocks.settings = { language: "en" };
    setPolicyForTests(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setPolicyForTests(null);
  });

  it("is refused when the machine-wide policy switches AI off", async () => {
    setPolicyForTests({ ai: { mode: "off" } });
    await expect(
      pullOllamaModel(MODEL, () => undefined, new AbortController().signal),
    ).rejects.toThrow(/AI_BLOCKED_BY_POLICY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still pulls on this computer under local-only", async () => {
    setPolicyForTests({ ai: { mode: "local-only" } });
    fetchMock.mockResolvedValueOnce(ndjson([{ status: "success" }]));
    const chunks: OllamaPullChunk[] = [];
    await pullOllamaModel(
      MODEL,
      (c) => chunks.push(c),
      new AbortController().signal,
    );
    expect(chunks).toEqual([{ type: "done", model: MODEL }]);
  });

  it("streams progress and finishes on success", async () => {
    fetchMock.mockResolvedValueOnce(
      ndjson([
        { status: "pulling manifest" },
        { status: "pulling abc", total: 100, completed: 50 },
        { status: "success" },
      ]),
    );
    const chunks: OllamaPullChunk[] = [];

    await pullOllamaModel(
      MODEL,
      (c) => chunks.push(c),
      new AbortController().signal,
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:11434/api/pull");
    expect(JSON.parse(String(init?.body))).toEqual({
      model: MODEL,
      stream: true,
    });
    expect(chunks.at(-1)).toEqual({ type: "done", model: MODEL });
    expect(chunks).toContainEqual({
      type: "progress",
      status: "pulling abc",
      completedBytes: 50,
      totalBytes: 100,
    });
  });

  it("surfaces Ollama's error line", async () => {
    fetchMock.mockResolvedValueOnce(
      ndjson([
        { status: "pulling manifest" },
        { error: "file does not exist" },
      ]),
    );
    await expect(
      pullOllamaModel(MODEL, () => undefined, new AbortController().signal),
    ).rejects.toThrow("file does not exist");
  });

  it("reports a missing Ollama as unreachable", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(
      pullOllamaModel(MODEL, () => undefined, new AbortController().signal),
    ).rejects.toBeInstanceOf(OllamaUnreachableError);
  });

  it("follows the local base URL but never leaves loopback", async () => {
    mocks.settings = {
      language: "en",
      llm: {
        provider: "local",
        model: "",
        baseUrl: "http://10.0.0.5:11434/v1",
      },
    };
    await expect(
      pullOllamaModel(MODEL, () => undefined, new AbortController().signal),
    ).rejects.toThrow(/localhost/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects model references outside the Hugging Face pattern", async () => {
    await expect(
      pullOllamaModel(
        "llama3.2",
        () => undefined,
        new AbortController().signal,
      ),
    ).rejects.toThrow("Invalid model reference");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores malformed NDJSON lines", () => {
    expect(parsePullEvent("not json")).toBeNull();
    expect(parsePullEvent('{"status":"x","total":-1}')).toEqual({
      status: "x",
      completed: undefined,
      total: undefined,
      error: undefined,
    });
  });

  it("pulls a listed open decision model into the Ollama set for the site questions", async () => {
    mocks.settings = {
      language: "en",
      decisions: { engine: "ollama", ollamaBaseUrl: "http://127.0.0.1:11500" },
    };
    fetchMock.mockResolvedValueOnce(
      new Response('{"status":"success"}\n', { status: 200 }),
    );
    const chunks: unknown[] = [];
    await pullOllamaModel(
      "d1:2b",
      (c) => chunks.push(c),
      new AbortController().signal,
    );
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "http://127.0.0.1:11500/api/pull",
    );
    expect(chunks).toEqual([{ type: "done", model: "d1:2b" }]);
  });
});
