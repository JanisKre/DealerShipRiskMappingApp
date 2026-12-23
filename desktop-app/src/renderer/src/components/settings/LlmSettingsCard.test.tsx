// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { Settings } from "@shared/types";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { LlmSettingsCard } from "./LlmSettingsCard";

function show(
  model: string,
  listed: string[],
): { setSettings: ReturnType<typeof vi.fn> } {
  const settings = {
    language: "de",
    llm: { provider: "openai", model, hasApiKey: true },
  } as Settings;
  const setSettings = vi.fn(async () => settings);
  const api = {
    listLlmModels: async () => ({ models: listed.map((id) => ({ id })) }),
    testLlmConnection: async () => ({ ok: true, code: "ok", latencyMs: 1 }),
    setSettings,
  };
  renderWithProviders(
    <LlmSettingsCard
      settings={settings}
      onSettingsChange={() => {}}
      highlight={false}
    />,
    { api: api as never },
  );
  return { setSettings };
}

describe("LlmSettingsCard", () => {
  // The notice's wording depends on the day.
  beforeEach(() =>
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23") }),
  );
  afterEach(() => vi.useRealTimers());

  it("recommends a listed model while none is chosen", async () => {
    const { setSettings } = show("", ["gpt-4o", "gpt-6-luna"]);
    expect(await screen.findByText(/Empfehlung: gpt-6-luna/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Verwenden" }));
    await waitFor(() =>
      expect(setSettings).toHaveBeenCalledWith({
        llm: expect.objectContaining({ model: "gpt-6-luna" }),
      }),
    );
  });

  it("says when the chosen model ends, and offers its successor", async () => {
    const { setSettings } = show("gpt-4o", ["gpt-4o", "gpt-6-luna"]);
    expect(await screen.findByText(/gpt-4o am 14\.01\.2027 ab/)).toBeTruthy();
    expect(screen.queryByText(/Empfehlung:/)).toBeNull();
    fireEvent.click(
      await screen.findByRole("button", { name: "gpt-6-luna verwenden" }),
    );
    await waitFor(() =>
      expect(setSettings).toHaveBeenCalledWith({
        llm: expect.objectContaining({ model: "gpt-6-luna" }),
      }),
    );
  });

  it("stays quiet about a current model", async () => {
    show("gpt-6-luna", ["gpt-6-luna"]);
    await screen.findByRole("combobox");
    expect(screen.queryByText(/schaltet|Empfehlung:/)).toBeNull();
  });
});
