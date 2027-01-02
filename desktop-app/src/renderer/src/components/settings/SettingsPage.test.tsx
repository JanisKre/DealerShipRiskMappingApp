// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { Settings } from "@shared/types";
import {
  click,
  expectToast,
  NO_AI,
  renderApp,
  route,
  settle,
  type,
  unfold,
  type DrmApi,
  type FakeApi,
} from "@renderer/test/settingsFixtures";
import { useDealerDirectoryStore } from "@renderer/store/dealerDirectoryStore";
import { useFoldStore } from "@renderer/store/foldStore";
import { SettingsPage } from "./SettingsPage";

const scrolledTo: string[] = [];

beforeEach(() => {
  vi.stubGlobal("__APP_VERSION__", "1.0.0");
  useDealerDirectoryStore.setState(
    useDealerDirectoryStore.getInitialState(),
    true,
  );
  scrolledTo.length = 0;
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
    function (this: HTMLElement) {
      scrolledTo.push(this.textContent ?? "");
    },
  );
});

async function show(
  options: {
    at?: string;
    settings?: Partial<Settings>;
    api?: Partial<DrmApi>;
  } = {},
): Promise<FakeApi> {
  let stored: Settings = { ...NO_AI, ...options.settings };
  const { api } = renderApp(<SettingsPage />, {
    at: options.at ?? "/settings",
    api: {
      getSettings: async () => stored,
      setSettings: async (partial) => (stored = { ...stored, ...partial }),
      getPolicy: async () => ({ state: "none", path: "", policy: {} }),
      updateStatus: async () => ({
        state: "idle",
        currentVersion: "1.0.0",
        canAutoInstall: false,
      }),
      onUpdateStatus: () => () => {},
      decisionEngine: async () => ({ engine: null, model: "", local: false }),
      modelStatus: async () => ({
        available: true,
        installDir: "models",
        downloadConfigured: true,
        active: null,
        recommended: { name: "test-model", version: "1" },
      }),
      dealerDirectoryStatus: async () => null,
      dealerDirectoryUpdate: async () => null,
      listAiLog: async () => ({ entries: [], total: 0 }),
      listLlmModels: async () => ({ models: [] }),
      ...options.api,
    },
  });
  await settle();
  return api;
}

const tab = (name: string): HTMLElement => screen.getByRole("tab", { name });
const selected = (): string | undefined =>
  screen
    .getAllByRole("tab")
    .find((el) => el.getAttribute("aria-selected") === "true")
    ?.textContent?.trim();

/** Cards with the coloured frame that draws the eye. */
const highlighted = (): number =>
  document.querySelectorAll(".ring-2.ring-primary").length;

describe("the settings page", () => {
  it("shows one tab at a time and keeps it in the address", async () => {
    await show();
    expect(selected()).toBe("Allgemein");
    expect(screen.getByText("App & Support")).toBeTruthy();
    fireEvent.mouseDown(tab("Datenquellen"), { button: 0 });
    await settle();
    expect(route()).toBe("/settings?section=data&via=tab");
    expect(screen.getByText("Hagel-Datenquelle")).toBeTruthy();
    expect(screen.queryByText("App & Support")).toBeNull();
  });

  it("opens on the tab of a link; an unknown one leads to the first", async () => {
    await show({ at: "/settings?section=nonsense" });
    expect(selected()).toBe("Allgemein");
  });

  it("leads a link for the AI setup to its card, a click on the tab does not", async () => {
    await show({ at: "/settings?section=ai" });
    expect(selected()).toBe("KI (optional)");
    expect(scrolledTo).toHaveLength(1);
    expect(scrolledTo[0]).toContain("Zugangsschlüssel (API-Key)");
    expect(highlighted()).toBe(1);

    scrolledTo.length = 0;
    fireEvent.mouseDown(tab("Allgemein"), { button: 0 });
    fireEvent.mouseDown(tab("KI (optional)"), { button: 0 });
    await settle();
    expect(selected()).toBe("KI (optional)");
    expect(scrolledTo).toHaveLength(0);
    expect(highlighted()).toBe(0);
  });

  it("offers another try when the settings cannot be read", async () => {
    await show({
      api: { getSettings: () => Promise.reject(new Error("database locked")) },
    });
    expect(screen.getByText("database locked")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Erneut versuchen" }),
    ).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
  });
});

describe("general settings", () => {
  it("switches the look of the app", async () => {
    await show();
    click("radio", "Dunkel");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    click("radio", "Hell");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("switches the language at once", async () => {
    const api = await show();
    click("radio", "English");
    await settle();
    expect(api.setSettings).toHaveBeenCalledWith({ language: "en" });
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
  });

  it("says when a change could not be stored", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await show({
      api: { setSettings: () => Promise.reject(new Error("disk full")) },
    });
    click("radio", "English");
    await expectToast("Speichern fehlgeschlagen", "disk full");
    expect(
      screen
        .getByRole("radio", { name: "Deutsch" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });
});

describe("an own Overpass server", () => {
  const open = async (settings?: Partial<Settings>): Promise<FakeApi> => {
    unfold("settings.osm");
    return show({ at: "/settings?section=data", settings });
  };
  const address = (): HTMLElement =>
    screen.getByLabelText("Eigener Overpass-Server (optional)");

  it("is stored when the field is left", async () => {
    const api = await open();
    expect(screen.getByText("Öffentliche Server")).toBeTruthy();
    type(address(), "https://overpass.example.com/api/interpreter");
    fireEvent.blur(address());
    await settle();
    expect(api.setSettings).toHaveBeenCalledWith({
      overpassUrl: "https://overpass.example.com/api/interpreter",
    });
    expect(screen.getByText("Eigener Server")).toBeTruthy();
  });

  it("is not stored with an invalid address", async () => {
    const api = await open();
    type(address(), "http://overpass.example.com/api");
    expect(screen.getByText(/^Nur HTTPS, oder HTTP auf/)).toBeTruthy();
    fireEvent.blur(address());
    await settle();
    expect(api.setSettings).not.toHaveBeenCalled();
  });

  it("is removed by emptying the field", async () => {
    const api = await open({
      overpassUrl: "https://overpass.example.com/api/interpreter",
    });
    type(address(), " ");
    fireEvent.blur(address());
    await settle();
    expect(api.setSettings).toHaveBeenCalledWith({ overpassUrl: "" });
    expect(screen.getByText("Öffentliche Server")).toBeTruthy();
  });
});

describe("the cards of the data tab", () => {
  it("start folded except for the lead card", async () => {
    await show({ at: "/settings?section=data" });
    expect(useFoldStore.getState().open).toEqual({});
    const expanded = (name: RegExp): string | null =>
      screen.getByRole("button", { name }).getAttribute("aria-expanded");
    expect(expanded(/^Hagel-Datenquelle/)).toBe("true");
    expect(expanded(/^Luftbildquelle/)).toBe("false");
  });

  it("read the state of the dealer directory when shown", async () => {
    const api = await show({
      at: "/settings?section=data",
      api: {
        dealerDirectoryStatus: async () => ({
          release: "2026-02",
          retrievedAt: "2026-03-02T09:00:00.000Z",
          count: 44_000,
        }),
      },
    });
    expect(api.dealerDirectoryStatus).toHaveBeenCalledTimes(1);
    expect(screen.getByText("44.000 Händler")).toBeTruthy();
  });
});
