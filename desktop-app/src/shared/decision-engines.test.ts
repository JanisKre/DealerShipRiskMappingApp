import { describe, expect, it } from "vitest";
import {
  DecisionSettingsSchema,
  isLocalDecisionModel,
  isLocalEngine,
  localModelMemory,
  resolveEngine,
  validateDecisionEndpoint,
  validateOllamaOrigin,
} from "./decision-engines";

describe("decision engines", () => {
  it("accepts HTTPS servers and HTTP on this computer only", () => {
    expect(validateDecisionEndpoint("https://api.typesafe.ai/")).toEqual({
      ok: true,
      url: "https://api.typesafe.ai",
    });
    expect(validateDecisionEndpoint("http://localhost:30000")).toMatchObject({
      ok: true,
    });
    expect(validateDecisionEndpoint("http://example.com")).toEqual({
      ok: false,
      problem: "insecure",
    });
    expect(validateDecisionEndpoint("https://user:pw@api.typesafe.ai")).toEqual(
      { ok: false, problem: "credentials" },
    );
    expect(validateDecisionEndpoint("file:///etc/passwd")).toEqual({
      ok: false,
      problem: "scheme",
    });
  });

  it("keeps Ollama on this computer", () => {
    expect(validateOllamaOrigin("http://127.0.0.1:11434/v1")).toEqual({
      ok: true,
      url: "http://127.0.0.1:11434",
    });
    expect(validateOllamaOrigin("https://ollama.example.com")).toEqual({
      ok: false,
      problem: "insecure",
    });
  });

  it("follows the AI provider when set to automatic", () => {
    const base = {
      decisions: undefined,
      hasOpenAiKey: false,
      hasGoogleKey: false,
    };
    expect(resolveEngine({ ...base, llmProvider: null })).toBeNull();
    expect(
      resolveEngine({ ...base, llmProvider: "openai", hasOpenAiKey: true }),
    ).toBe("openai");
    // A Claude user gets the AI model as fallback, no other vendor.
    expect(resolveEngine({ ...base, llmProvider: "claude" })).toBe("llm");
    expect(resolveEngine({ ...base, llmProvider: "gemini" })).toBe("llm");
    expect(
      resolveEngine({ ...base, llmProvider: "gemini", hasGoogleKey: true }),
    ).toBe("google");
    // A Google key alone does not move another provider's user to Google.
    expect(
      resolveEngine({ ...base, llmProvider: "claude", hasGoogleKey: true }),
    ).toBe("llm");
    // A local setup stays local.
    expect(resolveEngine({ ...base, llmProvider: "local" })).toBe("llm");
    expect(
      resolveEngine({
        ...base,
        llmProvider: "local",
        decisions: { engine: "auto", ollamaModel: "d1:2b" },
      }),
    ).toBe("ollama");
    expect(
      resolveEngine({
        ...base,
        llmProvider: "openai",
        hasOpenAiKey: true,
        decisions: { engine: "google" },
      }),
    ).toBe("google");
  });

  it("says when the image stays here", () => {
    expect(isLocalEngine("ollama", { llmProvider: null })).toBe(true);
    expect(isLocalEngine("openai", { llmProvider: "openai" })).toBe(false);
    expect(isLocalEngine("llm", { llmProvider: "local" })).toBe(true);
    expect(
      isLocalEngine("systemone", {
        llmProvider: null,
        systemoneBaseUrl: "http://localhost:8000",
      }),
    ).toBe(true);
    expect(
      isLocalEngine("systemone", {
        llmProvider: null,
        systemoneBaseUrl: "https://api.typesafe.ai",
      }),
    ).toBe(false);
  });

  it("reads Ollama's refusal of a model too large for the memory", () => {
    // As Ollama 0.40.17 answered for clef-flash on a 16 GB Mac.
    expect(
      localModelMemory(
        'Decisions 500: {"error":"model requires 11.5 GiB but only 11.3 GiB are available (after 512.0 MiB overhead)"}',
      ),
    ).toEqual({ need: 11.5, free: 11.3 });
    expect(localModelMemory("Decisions 500: model not found")).toBeNull();
  });

  it("offers only listed open models for download and rejects odd model names", () => {
    expect(isLocalDecisionModel("d1:2b")).toBe(true);
    expect(isLocalDecisionModel("llama3")).toBe(false);
    expect(
      DecisionSettingsSchema.safeParse({
        engine: "ollama",
        ollamaModel: "d1:2b",
      }).success,
    ).toBe(true);
    expect(
      DecisionSettingsSchema.safeParse({ ollamaModel: "../../etc" }).success,
    ).toBe(false);
  });
});
