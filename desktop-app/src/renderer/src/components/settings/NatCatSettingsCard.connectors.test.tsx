// @vitest-environment jsdom
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import type { NatCatSettings, Settings } from "@shared/types";
import {
  choose,
  click,
  expectToast,
  renderApp,
  settle,
  type,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { NatCatSettingsCard } from "./NatCatSettingsCard";

const OWN = "https://hail.example.com/v1";
const CONNECTED: NatCatSettings = {
  provider: "screening",
  primary: "custom-api",
  connectors: { "custom-api": { endpoint: OWN, hasApiKey: true } },
};

/** The card with the list of providers open. */
async function show(
  natCat?: NatCatSettings,
  api: Partial<DrmApi> = {},
): Promise<FakeApi> {
  let stored: Settings = { language: "de", natCat };
  function Page(): React.JSX.Element {
    const [settings, setSettings] = useState(stored);
    return (
      <NatCatSettingsCard settings={settings} onSettingsChange={setSettings} />
    );
  }
  const view = renderApp(<Page />, {
    api: {
      setSettings: async (partial) => (stored = { ...stored, ...partial }),
      getSettings: async () => stored,
      deleteNatCatApiKey: async () => ({ ok: true }),
      ...api,
    },
  });
  await settle();
  click("button", /^Anbieter/);
  return view.api;
}
const own = (): ReturnType<typeof within> =>
  within(
    screen
      .getAllByText("Eigene Gefahren-Schnittstelle")
      .map((el) => el.closest("li"))
      .find((li) => li !== null)!,
  );
const natCat = (api: FakeApi): NatCatSettings | undefined =>
  (api.setSettings.mock.lastCall?.[0] as Partial<Settings>).natCat;

describe("the hail source", () => {
  it("is the screening until a provider is connected", async () => {
    await show();
    expect(screen.getByText("Standard: Screening")).toBeTruthy();
    expect(screen.getByRole("combobox")).toHaveProperty("disabled", true);
    expect(screen.getByText(/^Nur das Screening ist verfügbar/)).toBeTruthy();
    expect(screen.getByText("Keiner angebunden")).toBeTruthy();
  });

  it("can be a connected provider, and the standard again", async () => {
    const api = await show({ ...CONNECTED, primary: "screening" });
    await choose(/^Hagelquelle/, "Eigene Gefahren-Schnittstelle");
    await settle();
    expect(natCat(api)).toMatchObject({ primary: "custom-api" });
    expect(screen.getByText("Lizenzdaten aktiv")).toBeTruthy();
    click("button", "Auf Standard zurücksetzen");
    await settle();
    expect(natCat(api)).toMatchObject({ primary: "screening" });
    expect(screen.getByText("Standard: Screening")).toBeTruthy();
  });

  it("still names a chosen provider that is gone", async () => {
    await show({
      provider: "screening",
      primary: "custom-api",
      connectors: {},
    });
    expect(screen.getByRole("combobox").textContent).toBe(
      "Eigene Gefahren-Schnittstelle (nicht angebunden)",
    );
  });
});

describe("connecting a provider", () => {
  it("says what is missing, then stores address and key", async () => {
    const api = await show();
    fireEvent.click(own().getByRole("button", { name: "Anbinden" }));
    const save = own().getByRole("button", { name: "Speichern" });
    expect(save).toHaveProperty("disabled", true);
    expect(own().getByText(/die Adresse des Endpunkts eingeben/)).toBeTruthy();
    const address = own().getByLabelText("Endpunkt (HTTPS)");
    type(address, "http://hail.example.com");
    expect(own().getByText(/^Der Endpunkt muss mit https/)).toBeTruthy();
    type(address, OWN);
    expect(own().getByText(/den API-Schlüssel eingeben/)).toBeTruthy();
    type(own().getByLabelText("API-Key"), "test-key");
    fireEvent.click(save);
    await settle();
    expect(natCat(api)?.connectors).toEqual({
      "custom-api": { endpoint: OWN },
    });
    expect(api.setNatCatApiKey).toHaveBeenCalledWith("custom-api", "test-key");
    expect(own().getByText("Verbunden")).toBeTruthy();
  });

  it("says when the key could not be stored", async () => {
    await show(CONNECTED, {
      setNatCatApiKey: () => Promise.reject(new Error("no keychain")),
    });
    fireEvent.click(own().getByRole("button", { name: "Bearbeiten" }));
    type(own().getByLabelText("API-Key"), "test-key");
    fireEvent.click(own().getByRole("button", { name: "Speichern" }));
    await expectToast("Speichern fehlgeschlagen", "no keychain");
  });
});

describe("testing a connection", () => {
  const run = async (
    testNatCatConnector: DrmApi["testNatCatConnector"],
  ): Promise<FakeApi> => {
    const api = await show(CONNECTED, { testNatCatConnector });
    fireEvent.click(own().getByRole("button", { name: "Bearbeiten" }));
    fireEvent.click(own().getByRole("button", { name: "Verbindung testen" }));
    await settle();
    return api;
  };

  it("shows the answer", async () => {
    const api = await run(async () => ({
      ok: true,
      perils: ["hail"],
      latencyMs: 70,
    }));
    expect(api.testNatCatConnector).toHaveBeenCalledWith("custom-api");
    expect(own().getByText(/^Verbunden – Antwort in 70 ms mit:/)).toBeTruthy();
  });

  it("shows why there was none", async () => {
    await run(() => Promise.reject(new Error("timed out")));
    expect(own().getByText("Test fehlgeschlagen: timed out")).toBeTruthy();
  });
});

describe("removing a provider", () => {
  it("deletes its key and goes back to the screening", async () => {
    const api = await show(CONNECTED);
    fireEvent.click(own().getByRole("button", { name: "Bearbeiten" }));
    fireEvent.click(own().getByRole("button", { name: "Trennen" }));
    await settle();
    expect(api.deleteNatCatApiKey).toHaveBeenCalledWith("custom-api");
    expect(natCat(api)).toMatchObject({ primary: "screening", connectors: {} });
    expect(own().getByText("Nicht verbunden")).toBeTruthy();
  });

  it("removes the address even when the key could not be deleted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const api = await show(
      {
        provider: "screening",
        primary: "screening",
        connectors: {
          "swissre-catnet": { endpoint: OWN, hasApiKey: true },
        },
      },
      { deleteNatCatApiKey: () => Promise.reject(new Error("no keychain")) },
    );
    click("button", "Bearbeiten");
    click("button", "Trennen");
    await settle();
    expect(natCat(api)?.connectors).toEqual({});
  });
});
