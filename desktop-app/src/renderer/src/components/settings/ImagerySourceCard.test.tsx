// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { ImagerySourceTest } from "@shared/ipc-schema";
import type { Settings } from "@shared/types";
import {
  click,
  deferred,
  renderCard,
  settle,
  site,
  type,
  unfold,
  type DrmApi,
} from "@renderer/test/settingsFixtures";
import { useAppStore } from "@renderer/store/appStore";
import { ImagerySourceCard } from "./ImagerySourceCard";

const TILES = "https://tiles.example.com/{z}/{x}/{y}.png";
const CONNECTED: Partial<Settings> = {
  wmsTileUrl: TILES,
  customImagery: {
    name: "Testbilder",
    attribution: "© Testamt",
    resolutionM: 0.2,
  },
};
const RECEIVED: ImagerySourceTest = {
  ok: true,
  code: "ok",
  preview: "data:image/png;base64,AAAA",
  lat: 50,
  lon: 8,
  zoom: 19,
  latencyMs: 84,
};

beforeEach(() => unfold("settings.imagery"));

const show = (
  settings: Partial<Settings> = {},
  api: Partial<DrmApi> = {},
): ReturnType<typeof renderCard> =>
  renderCard((props) => <ImagerySourceCard {...props} />, { settings, api });
const radio = (name: RegExp): HTMLElement =>
  screen.getByRole("radio", { name });
const field = (name: string): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>(name);
const button = (name: string): HTMLButtonElement =>
  screen.getByRole<HTMLButtonElement>("button", { name });
/** What the list of sources says about one of them. */
const source = (name: string): string =>
  screen
    .getAllByText(name)
    .map((el) => el.closest("li")?.textContent)
    .find((text) => text != null) ?? "";

describe("the source of the aerial images", () => {
  it("is chosen automatically at first", () => {
    const { onUpdate } = show();
    expect(radio(/^Automatisch/).getAttribute("aria-checked")).toBe("true");
    expect(source("Esri World Imagery")).toContain("Aktiv");
    click("radio", /^Esri World Imagery/);
    expect(onUpdate).toHaveBeenCalledWith({ satelliteProvider: "esri" });
    expect(
      source("Amtliche Luftbilder der Bundesländer (Orthophotos)"),
    ).toContain("Nicht verwendet");
  });

  it("cannot be an own service before one is connected", () => {
    show();
    expect(radio(/^Eigene Quelle/)).toHaveProperty("disabled", true);
    expect(screen.getByText(/^Zuerst unten unter Quellen/)).toBeTruthy();
  });

  it("can be the own service then, with the others as a fallback", () => {
    const { onUpdate } = show(CONNECTED);
    expect(source("Testbilder")).toContain("nicht in Verwendung");
    click("radio", /^Eigene Quelle/);
    expect(onUpdate).toHaveBeenCalledWith({ satelliteProvider: "wms" });
    expect(source("Testbilder")).toContain("Aktiv");
    expect(source("Testbilder")).not.toContain("nicht in Verwendung");
    expect(source("Esri World Imagery")).toContain("Ersatz");
  });

  it("lists the states with an official service", () => {
    show();
    click("button", /^Länder \(\d+\)/);
    expect(source("DOP20 Bayern")).toMatch(/^DOP20 Bayern20 cm · /);
  });
});

describe("connecting an own service", () => {
  it("stores what was entered", async () => {
    const { onUpdate } = show();
    click("button", "Anbinden");
    expect(button("Speichern").disabled).toBe(true);
    type(field("Name"), " Testbilder ");
    type(field("Kachel-Vorlage"), TILES);
    type(field("Quellenhinweis"), "© Testamt");
    type(field("Auflösung (m pro Pixel)"), "0,2");
    click("button", "Speichern");
    await settle();
    expect(onUpdate).toHaveBeenCalledWith(CONNECTED);
    // The form shows the stored values and can be tested now.
    expect(field("Name").value).toBe("Testbilder");
    expect(field("Auflösung (m pro Pixel)").value).toBe("0,2");
    expect(button("Verbindung testen").disabled).toBe(false);
    click("button", "Schließen");
    expect(screen.queryByLabelText("Kachel-Vorlage")).toBeNull();
  });

  it.each([
    ["http://tiles.example.com/{z}/{x}/{y}.png", "Nur HTTPS-Adressen"],
    ["https://tiles.example.com/map.png", "Es fehlen {z}/{x}/{y}"],
  ])("refuses the address %s", (value, text) => {
    show();
    click("button", "Anbinden");
    type(field("Kachel-Vorlage"), value);
    expect(screen.getByText(text, { exact: false })).toBeTruthy();
    expect(button("Speichern").disabled).toBe(true);
  });

  it.each(["abc", "0", "101"])("refuses the resolution %s", (value) => {
    show();
    click("button", "Anbinden");
    type(field("Kachel-Vorlage"), TILES);
    type(field("Auflösung (m pro Pixel)"), value);
    expect(screen.getByText(/^Bitte eine Zahl über 0/)).toBeTruthy();
    expect(button("Speichern").disabled).toBe(true);
  });

  it("goes back to automatic when the service in use is removed", async () => {
    const { onUpdate } = show({ ...CONNECTED, satelliteProvider: "wms" });
    click("button", "Bearbeiten");
    click("button", "Trennen");
    await settle();
    expect(onUpdate).toHaveBeenCalledWith({
      wmsTileUrl: "",
      satelliteProvider: "auto",
    });
  });

  it("keeps the chosen source when an unused service is removed", async () => {
    const { onUpdate } = show({ ...CONNECTED, satelliteProvider: "esri" });
    click("button", "Bearbeiten");
    click("button", "Trennen");
    await settle();
    expect(onUpdate).toHaveBeenCalledWith({ wmsTileUrl: "" });
  });
});

describe("the sample tile", () => {
  it("is asked for where the portfolio is", async () => {
    useAppStore.setState({
      dealerships: [site("s1", "Autohaus Musterfeld", { lat: 48.5, lon: 9.1 })],
    });
    const answer = deferred<ImagerySourceTest>();
    const { api } = show(CONNECTED, {
      testCustomImagery: () => answer.promise,
    });
    click("button", "Bearbeiten");
    click("button", "Verbindung testen");
    expect(button("Verbindung testen").disabled).toBe(true);
    expect(api.testCustomImagery).toHaveBeenCalledWith({ lat: 48.5, lon: 9.1 });
    await answer.resolve(RECEIVED);
    expect(screen.getByText("Bild erhalten in 84 ms.")).toBeTruthy();
    expect(
      screen.getByText("Testkachel am Standort „Autohaus Musterfeld“."),
    ).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Testkachel der eigenen Quelle" }),
    ).toBeTruthy();
  });

  it("is asked for in Berlin without a location", async () => {
    const { api } = show(CONNECTED, {
      testCustomImagery: async () => ({
        ...RECEIVED,
        ok: false,
        code: "http-error",
        status: 403,
        preview: undefined,
      }),
    });
    click("button", "Bearbeiten");
    click("button", "Verbindung testen");
    await settle();
    expect(api.testCustomImagery).toHaveBeenCalledWith(undefined);
    expect(screen.getByText("Der Dienst antwortet mit HTTP 403.")).toBeTruthy();
    expect(screen.getByText(/^Testkachel in Berlin/)).toBeTruthy();
    expect(screen.queryByRole("img", { name: /^Testkachel/ })).toBeNull();
  });

  it("says when the request itself failed", async () => {
    show(CONNECTED, {
      testCustomImagery: () => Promise.reject(new Error("no route")),
    });
    click("button", "Bearbeiten");
    click("button", "Verbindung testen");
    await settle();
    expect(
      screen.getByText("Der Dienst ist nicht erreichbar: no route"),
    ).toBeTruthy();
    expect(screen.queryByText(/^Testkachel/)).toBeNull();
  });

  it("checks what is stored, so an edit is saved first", () => {
    show(CONNECTED);
    click("button", "Bearbeiten");
    type(field("Name"), "Anderer Name");
    expect(button("Verbindung testen").disabled).toBe(true);
    expect(button("Speichern").disabled).toBe(false);
  });
});
