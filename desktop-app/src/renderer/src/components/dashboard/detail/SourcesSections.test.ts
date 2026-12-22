import { describe, expect, it } from "vitest";
import i18n from "@renderer/i18n";
import { localizedRiskText } from "./SourcesSections";

describe("localizedRiskText: NatCat provider with scores only (AK-19)", () => {
  const stored =
    "munichre-lri provides hazard classes/scores only; without frequency or loss data the EAL remains a screening model";
  const legacy =
    "munichre-lri liefert Hazard-Klassen/Scores; die EAL bleibt ohne Frequenz- oder Verlustdaten ein Screening-Modell";

  it("translates the stored English sentence, and the older German one", async () => {
    await i18n.changeLanguage("de");
    const de = i18n.getFixedT("de");
    expect(localizedRiskText(de, stored)).toBe(
      "munichre-lri liefert nur Hazard-Klassen/Scores; die EAL bleibt ohne Frequenz- oder Verlustdaten ein Screening-Modell",
    );
    const en = i18n.getFixedT("en");
    expect(localizedRiskText(en, legacy)).toBe(stored);
  });
});
