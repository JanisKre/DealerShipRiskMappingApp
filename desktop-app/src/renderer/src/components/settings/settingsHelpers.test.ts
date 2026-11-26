import { describe, expect, it } from "vitest";
import i18n from "@renderer/i18n";
import { aiFeatureLabel } from "./AiIntegrationsCards";
import { isUnfilteredModel } from "./HuggingFaceModelBrowser";
import { testDetail } from "./LlmSettingsCard";

describe("connection test detail", () => {
  const failed = {
    ok: false,
    code: "error",
    latencyMs: 0,
  } as const;

  it("never shows an internal code to the user", () => {
    expect(
      testDetail({ ...failed, detail: "LLM_NOT_CONFIGURED: no API key" }),
    ).toBeNull();
    expect(
      testDetail({
        ...failed,
        code: "not_configured",
        detail: "model missing",
      }),
    ).toBeNull();
    expect(
      testDetail({ ...failed, detail: "UPSTREAM_ERROR: rate limited" }),
    ).toBe("rate limited");
  });

  it("keeps a plain technical reason", () => {
    expect(testDetail({ ...failed, detail: "LLM 500: overloaded" })).toBe(
      "LLM 500: overloaded",
    );
    expect(testDetail({ ok: true, code: "ok", latencyMs: 12 })).toBeNull();
  });
});

describe("AI record book feature names", () => {
  it("translates channel ids and falls back for unknown ones", async () => {
    await i18n.changeLanguage("en");
    expect(aiFeatureLabel("llm:chatTools")).toBe("Chat: lookups");
    expect(aiFeatureLabel("llm:stream:chat")).toBe("Chat");
    expect(aiFeatureLabel("llm:dashboardSurface")).toBe(
      "Dashboard from a sentence",
    );
    expect(aiFeatureLabel("something:new")).toBe("Other request");
    await i18n.changeLanguage("de");
    expect(aiFeatureLabel("llm:testConnection")).toBe("Verbindungstest");
  });
});

describe("Hugging Face models without safety training", () => {
  it("recognises them by name", () => {
    expect(isUnfilteredModel("someone/Llama-3-8B-Uncensored-GGUF")).toBe(true);
    expect(isUnfilteredModel("x/Qwen3-abliterated-GGUF")).toBe(true);
    expect(isUnfilteredModel("x/Gemma-3-12B-OBLITERATED-GGUF")).toBe(true);
    expect(isUnfilteredModel("x/Hellfire-7B-GGUF")).toBe(true);
    expect(isUnfilteredModel("x/Mistral-Unfiltered-GGUF")).toBe(true);
    expect(isUnfilteredModel("x/Llama-Jailbreak-GGUF")).toBe(true);
    expect(isUnfilteredModel("x/Qwen-Heretic-GGUF")).toBe(true);
    expect(isUnfilteredModel("x/model-NSFW-GGUF")).toBe(true);
    expect(isUnfilteredModel("bartowski/Llama-3.2-3B-Instruct-GGUF")).toBe(
      false,
    );
  });
});
