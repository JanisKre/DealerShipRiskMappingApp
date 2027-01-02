// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ScenarioDraft } from "@shared/scenario-draft";
import { useAppStore } from "@renderer/store/appStore";
import { settle } from "@renderer/test/renderMap";
import { renderWithProviders } from "@renderer/test/renderWithProviders";
import { ScenarioFromSentence } from "./ScenarioFromSentence";

const draft: ScenarioDraft = {
  name: "Zug über Musterland",
  places: ["Astadt", "Bedorf"],
  widthKm: 12,
  intensityLevel: "HIGH",
};
const known: Record<string, { lat: number; lon: number; label: string }> = {
  Astadt: { lat: 51, lon: 10, label: "Astadt, Musterland" },
  Bedorf: { lat: 51.5, lon: 11, label: "Bedorf, Musterland" },
};

const show = (
  api: Partial<Window["api"]> = {},
): ReturnType<typeof renderWithProviders> =>
  renderWithProviders(<ScenarioFromSentence />, {
    api: {
      draftScenario: async () => draft,
      geocode: (async (place: string) =>
        known[place] ? [known[place]] : []) as Window["api"]["geocode"],
      ...api,
    },
  });
const button = (name: string): HTMLElement =>
  screen.getByRole("button", { name });
const describeStorm = async (sentence: string): Promise<void> => {
  fireEvent.change(
    screen.getByRole("textbox", { name: "Szenario beschreiben" }),
    { target: { value: sentence } },
  );
  fireEvent.click(button("Entwerfen"));
  await settle();
};
const text = (): string => document.body.textContent ?? "";

describe("a hailstorm from one sentence", () => {
  it("shows the draft and applies it only on request", async () => {
    const { api } = show();
    expect(button("Entwerfen")).toHaveProperty("disabled", true);
    await describeStorm("  Hagelzug von Astadt nach Bedorf  ");
    expect(api.draftScenario).toHaveBeenCalledWith({
      description: "Hagelzug von Astadt nach Bedorf",
      fallbackName: "Hagelkorridor",
    });
    expect(text()).toContain("Zug über Musterland");
    expect(text()).toContain("Astadt, Musterland → Bedorf, Musterland");
    expect(text()).toContain("Breite 12 km · Intensität Hoch");
    expect(useAppStore.getState().scenario).toBeNull();

    fireEvent.click(button("Übernehmen"));
    expect(useAppStore.getState().scenario).toMatchObject({
      name: "Zug über Musterland",
      pathCoordinates: [
        [10, 51],
        [11, 51.5],
      ],
      widthKm: 12,
      intensityLevel: "HIGH",
    });
    expect(screen.getByRole("textbox")).toHaveProperty("value", "");
  });

  it("discards a draft without a trace", async () => {
    show();
    await describeStorm("Astadt nach Bedorf");
    fireEvent.click(button("Verwerfen"));
    expect(text()).not.toContain("Zug über Musterland");
    expect(useAppStore.getState().scenario).toBeNull();
  });

  it("names the places it could not find", async () => {
    show({
      draftScenario: async () => ({
        ...draft,
        places: ["Astadt", "Nirgendwo", "Fehlstadt"],
      }),
      geocode: (async (place: string) => {
        if (place === "Fehlstadt") throw new Error("timeout");
        return known[place] ? [known[place]] : [];
      }) as Window["api"]["geocode"],
    });
    await describeStorm("Astadt nach Nirgendwo");
    expect(text()).toContain("Nicht gefunden: Nirgendwo, Fehlstadt.");
    expect(screen.queryByRole("button", { name: "Übernehmen" })).toBeNull();
  });

  it("says why no draft was possible and lets the user try again", async () => {
    show({
      draftScenario: async () => {
        throw new Error("model is busy");
      },
    });
    await describeStorm("Astadt nach Bedorf");
    expect(screen.getByRole("alert").textContent).toMatch(
      /^Kein Entwurf möglich: ./,
    );
    expect(button("Entwerfen")).toHaveProperty("disabled", false);
  });
});
