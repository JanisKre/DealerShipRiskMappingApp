// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type { Settings } from "@shared/types";
import i18n from "@renderer/i18n";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { NatCatSettingsCard } from "./NatCatSettingsCard";

const connected: Settings = {
  language: "de",
  natCat: {
    provider: "screening",
    connectors: {
      "verisk-li": { endpoint: "https://verisk.example/v1", hasApiKey: true },
    },
  },
} as Settings;

function mount(setSettings: () => Promise<Settings>): string[] {
  const calls: string[] = [];
  renderWithProviders(
    <NatCatSettingsCard settings={connected} onSettingsChange={() => {}} />,
    {
      api: {
        setSettings: async () => {
          calls.push("settings");
          return setSettings();
        },
        setNatCatApiKey: async () => {
          calls.push("key");
        },
        getSettings: async () => connected,
      } as never,
    },
  );
  for (const button of screen.queryAllByRole("button", { expanded: false }))
    if (button.textContent !== i18n.t("settings.natCat.connector.connect"))
      fireEvent.click(button);
  const edit = screen.queryByRole("button", {
    name: i18n.t("settings.natCat.connector.edit"),
  });
  if (edit) fireEvent.click(edit);
  return calls;
}

const endpoint = (): HTMLInputElement =>
  screen.getByDisplayValue("https://verisk.example/v1");
const key = (): HTMLInputElement =>
  screen.getByLabelText(i18n.t("settings.natCat.connector.key"));

describe("connecting a hazard data provider", () => {
  it("saves the address before the key that belongs to it", async () => {
    const calls = mount(async () => connected);
    fireEvent.change(key(), { target: { value: "new-key" } });
    fireEvent.submit(key().closest("form")!);
    await waitFor(() => expect(calls).toEqual(["settings", "key"]));
  });

  it("stores no key when the address could not be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const calls = mount(async () => {
      throw new Error("disk full");
    });
    fireEvent.change(key(), { target: { value: "new-key" } });
    fireEvent.submit(key().closest("form")!);
    await waitFor(() => expect(key().value).toBe(""));
    expect(calls).toEqual(["settings"]);
  });

  it("says that a stored key does not move to another address", () => {
    mount(async () => connected);
    const hint = i18n.t("settings.natCat.connector.keyOtherAddress", {
      host: "verisk.example",
    });
    const field = endpoint();
    fireEvent.change(field, {
      target: { value: "https://verisk.example/v2" },
    });
    expect(screen.queryByText(hint)).toBeNull();
    fireEvent.change(field, { target: { value: "https://other.example/v1" } });
    expect(screen.getByText(hint)).toBeTruthy();
  });
});
