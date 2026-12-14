import { describe, expect, it } from "vitest";
import {
  CONTEXT_BUDGET_CAP,
  capabilitiesFor,
  contextBudgetFor,
  modelServes,
  type LlmCapabilities,
} from "./llm-capabilities";

const probed: LlmCapabilities = {
  provider: "local",
  model: "qwen3:1.7b",
  checkedAt: "2026-12-14T10:00:00.000Z",
  contextTokens: 4096,
  contextSource: "default",
  vision: "no",
  json: "yes",
};

describe("contextBudgetFor", () => {
  it("keeps the full context without a probe result", () => {
    expect(contextBudgetFor(undefined)).toEqual(CONTEXT_BUDGET_CAP);
    expect(contextBudgetFor(null)).toEqual(CONTEXT_BUDGET_CAP);
  });

  it("caps a large window at the IPC bound and 100 locations", () => {
    expect(contextBudgetFor(200_000)).toEqual(CONTEXT_BUDGET_CAP);
  });

  it("sends a small model only the top locations", () => {
    const small = contextBudgetFor(4096);
    expect(small.maxChars).toBeLessThan(5_000);
    expect(small.maxLocations).toBeGreaterThanOrEqual(5);
    expect(small.maxLocations).toBeLessThan(20);
  });

  it("grows with the window", () => {
    const a = contextBudgetFor(8_192);
    const b = contextBudgetFor(16_384);
    expect(b.maxChars).toBeGreaterThan(a.maxChars);
    expect(b.maxLocations).toBeGreaterThan(a.maxLocations);
  });
});

describe("capabilitiesFor and modelServes", () => {
  it("applies only to the model that was probed", () => {
    expect(
      capabilitiesFor(probed, { provider: "local", model: "qwen3:1.7b" }),
    ).toBe(probed);
    expect(
      capabilitiesFor(probed, { provider: "local", model: "gemma3:4b" }),
    ).toBeNull();
    expect(
      capabilitiesFor(probed, {
        provider: "local",
        model: "qwen3:1.7b",
        baseUrl: "http://localhost:1234/v1",
      }),
    ).toBeNull();
  });

  it("hides only what the probe found the model cannot do", () => {
    expect(modelServes(probed, "vision")).toBe(false);
    expect(modelServes(probed, "json")).toBe(true);
    expect(modelServes({ ...probed, vision: "unknown" }, "vision")).toBe(true);
    expect(modelServes(null, "vision")).toBe(true);
  });
});
