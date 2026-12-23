import { describe, expect, it } from "vitest";
import { isPast, modelShutdown, recommendedModel } from "./model-advice";

describe("model advice", () => {
  it("knows the shutdown of an alias and its dated snapshots", () => {
    const end = {
      date: "2027-01-14",
      replacement: "gpt-6-luna",
      effect: "off",
    };
    expect(modelShutdown("openai", "gpt-4o")).toEqual(end);
    expect(modelShutdown("openai", "gpt-4o-2024-08-06")).toEqual(end);
    // A snapshot with a day of its own.
    expect(modelShutdown("openai", "gpt-4o-2024-05-13")?.date).toBe(
      "2026-10-23",
    );
    expect(modelShutdown("claude", "claude-opus-4-5-20251101")?.date).toBe(
      "2027-01-22",
    );
    expect(modelShutdown("claude", "claude-opus-4-20250514")?.date).toBe(
      "2026-06-15",
    );
  });

  it("says nothing about current models and other vendors' names", () => {
    expect(modelShutdown("openai", "gpt-6-luna")).toBeNull();
    expect(modelShutdown("claude", "claude-opus-4-8")).toBeNull();
    expect(modelShutdown("claude", "gpt-4o")).toBeNull();
  });

  it("applies to the vendor's own API only", () => {
    // Azure, a proxy and Amazon Bedrock have dates of their own.
    expect(
      modelShutdown("openai", "gpt-4o", "https://llm.example/v1"),
    ).toBeNull();
    expect(modelShutdown("custom", "gpt-4o")).toBeNull();
    expect(
      modelShutdown("openai", "gpt-4o", "https://eu.api.openai.com/v1"),
    ).not.toBeNull();
  });

  it("tells a rerouted model from one that is off", () => {
    expect(modelShutdown("gemini", "gemini-2.5-pro")).toMatchObject({
      effect: "rerouted",
      replacement: "gemini-3.8-flash",
    });
  });

  it("counts the day itself as past", () => {
    const end = modelShutdown("openai", "gpt-4o")!;
    expect(isPast(end, new Date("2027-01-13T23:59:00Z"))).toBe(false);
    expect(isPast(end, new Date("2027-01-14T00:00:00Z"))).toBe(true);
  });

  it("recommends only what the provider lists", () => {
    expect(recommendedModel("openai", ["gpt-4o", "gpt-6-luna"])).toBe(
      "gpt-6-luna",
    );
    expect(recommendedModel("gemini", ["gemini-4-neon"])).toBe("gemini-4-neon");
    expect(recommendedModel("openai", ["gpt-9"])).toBeNull();
    expect(recommendedModel("local", ["gpt-6-luna"])).toBeNull();
  });

  it("never recommends a model with a shutdown date", () => {
    for (const provider of ["openai", "claude", "gemini"] as const) {
      const listed = [
        "gpt-6-luna",
        "gpt-6.2-sol",
        "claude-sonnet-5-6",
        "claude-sonnet-5-5",
        "gemini-helium",
        "gemini-4-neon",
      ];
      const pick = recommendedModel(provider, listed)!;
      expect(modelShutdown(provider, pick)).toBeNull();
    }
  });
});
