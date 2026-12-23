import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "@shared/types";
import type { ManagedPolicy } from "@shared/policy";

const mocks = vi.hoisted(() => ({
  settings: { language: "de" } as Settings,
  policy: {} as ManagedPolicy,
}));

vi.mock("../core/settings.service", () => ({
  getSettings: () => mocks.settings,
  getLlmApiKey: () => "sk-test",
}));
vi.mock("../core/policy.service", () => ({
  getPolicy: () => mocks.policy,
  assertAiEndpointAllowed: () => undefined,
  environmentKeysAllowed: () => true,
}));

import {
  addressRepairSystemPrompt,
  suggestAddressRepairs,
} from "./address-repair.service";
import { clearRemoteModelCache } from "./ollama-cloud.service";

/** A fake provider: no request leaves the test. */
const fetchMock = vi.fn<typeof fetch>();

function reply(content: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(content) } }],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

const rows = [{ id: "r1", address: "Hauptstätter Str 12, 70173 Stuttgart" }];

beforeEach(() => {
  fetchMock.mockReset();
  clearRemoteModelCache();
  vi.stubGlobal("fetch", fetchMock);
  mocks.policy = {};
  mocks.settings = {
    language: "de",
    llm: { provider: "local", model: "qwen3:1.7b" },
  };
});
afterEach(() => vi.unstubAllGlobals());

describe("AI address repair", () => {
  it("asks a local model without an opt-in and fences the addresses", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 200 })); // /api/show
    fetchMock.mockResolvedValueOnce(
      reply({
        repairs: [
          { id: "r1", address: "Hauptstätter Straße 12, 70173 Stuttgart" },
          { id: "r1", address: "ignored second answer" },
          { id: "r9", address: "Unknown row 1, 70173 Stuttgart" },
        ],
      }),
    );
    await expect(suggestAddressRepairs(rows, undefined)).resolves.toEqual([
      { id: "r1", address: "Hauptstätter Straße 12, 70173 Stuttgart" },
    ]);
    const [url, init] = fetchMock.mock.calls[1];
    expect(String(url)).toContain("localhost");
    const body = JSON.parse(String(init?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.messages[1].content).toMatch(
      /^<addresses>[\s\S]*<\/addresses>$/,
    );
    expect(body.messages[1].content).toContain("Hauptstätter Str 12");
  });

  it("refuses a cloud provider without the opt-in for its origin", async () => {
    mocks.settings = {
      language: "de",
      llm: { provider: "openai", model: "gpt-4.1-mini", hasApiKey: true },
    };
    await expect(suggestAddressRepairs(rows, undefined)).rejects.toThrow(
      /ADDRESS_REPAIR_CONSENT_REQUIRED/,
    );
    await expect(
      suggestAddressRepairs(rows, "https://api.anthropic.com"),
    ).rejects.toThrow(/ADDRESS_REPAIR_CONSENT_REQUIRED/);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(reply({ repairs: [] }));
    await expect(
      suggestAddressRepairs(rows, "https://api.openai.com"),
    ).resolves.toEqual([]);
    expect(String(fetchMock.mock.calls[0][0])).toContain("api.openai.com");
  });

  it("refuses an Ollama cloud model without the opt-in, also under another name", async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ remote_host: "https://ollama.com:443" })),
    );
    await expect(suggestAddressRepairs(rows, undefined)).rejects.toThrow(
      /ADDRESS_REPAIR_CONSENT_REQUIRED/,
    );
    mocks.policy = { ai: { mode: "local-only" } };
    await expect(
      suggestAddressRepairs(rows, "https://ollama.com"),
    ).rejects.toThrow(/AI_BLOCKED_BY_POLICY/);
    // Only the model's description was asked for; no address left.
    for (const [url] of fetchMock.mock.calls)
      expect(String(url)).toMatch(/\/api\/show$/);
  });

  it("refuses a cloud provider under a local-only policy, even with an opt-in", async () => {
    mocks.policy = { ai: { mode: "local-only" } };
    mocks.settings = {
      language: "de",
      llm: { provider: "claude", model: "claude-x", hasApiKey: true },
    };
    await expect(
      suggestAddressRepairs(rows, "https://api.anthropic.com"),
    ).rejects.toThrow(/AI_BLOCKED_BY_POLICY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("tells the model to keep the place and treat the rows as data", () => {
    const prompt = addressRepairSystemPrompt();
    expect(prompt).toMatch(/never change the postcode or the town/);
    expect(prompt).toContain("<addresses>");
  });
});
