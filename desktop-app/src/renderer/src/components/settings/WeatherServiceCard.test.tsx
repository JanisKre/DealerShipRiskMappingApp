// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import {
  click,
  expectToast,
  renderCard,
  settle,
  type,
  unfold,
} from "@renderer/test/settingsFixtures";
import { WeatherServiceCard } from "./WeatherServiceCard";

const KEY = /^API-Key für die Kunden-API/;
const card = (
  props: React.ComponentProps<typeof WeatherServiceCard>,
): React.JSX.Element => <WeatherServiceCard {...props} />;

beforeEach(() => unfold("settings.weather"));

describe("WeatherServiceCard", () => {
  it("switches the weather service off", async () => {
    const { onUpdate } = renderCard(card, {
      settings: { weather: { hasApiKey: false } },
    });
    await settle();
    expect(screen.getByText("Kostenlose API")).toBeTruthy();
    click("switch", "Open-Meteo verwenden");
    await settle();
    expect(onUpdate).toHaveBeenCalledWith({
      weather: { hasApiKey: false, openMeteo: false },
    });
    expect(screen.getByText("Aus")).toBeTruthy();
  });

  it("stores the key of the customer API", async () => {
    const { api, onUpdate } = renderCard(card);
    await settle();
    expect(
      screen.getByRole("button", { name: "Key speichern" }),
    ).toHaveProperty("disabled", true);
    type(screen.getByLabelText(KEY), " test-key ");
    click("button", "Key speichern");
    await expectToast("Open-Meteo-Key gespeichert");
    expect(api.setWeatherApiKey).toHaveBeenCalledWith("test-key");
    expect(screen.getByLabelText(KEY)).toHaveProperty("value", "");
    // The page reads back that there is a key now.
    expect(onUpdate).toHaveBeenCalledWith({});
  });

  it("removes a stored key", async () => {
    const { api } = renderCard(card, {
      settings: { weather: { hasApiKey: true } },
    });
    await settle();
    expect(screen.getByText("Kunden-API")).toBeTruthy();
    click("button", "Key entfernen");
    await expectToast("Open-Meteo-Key entfernt");
    expect(api.setWeatherApiKey).toHaveBeenCalledWith("");
  });

  it("keeps a typed key that could not be stored", async () => {
    renderCard(card, {
      api: { setWeatherApiKey: () => Promise.reject(new Error("no keychain")) },
    });
    await settle();
    type(screen.getByLabelText(KEY), "test-key");
    click("button", "Key speichern");
    await expectToast("no keychain");
    expect(screen.getByLabelText(KEY)).toHaveProperty("value", "test-key");
    expect(
      screen.getByRole("button", { name: "Key speichern" }),
    ).toHaveProperty("disabled", false);
  });
});
