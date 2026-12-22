import { describe, expect, it } from "vitest";
import i18n from "@renderer/i18n";

/**
 * The delete button and dialog of a saved hailstorm name it by its list
 * label, which for a named storm already carries quotes (CL-16).
 */
describe("hail event delete texts", () => {
  it.each(["de", "en", "fr"])("quotes a named storm only once (%s)", (lang) => {
    const t = i18n.getFixedT(lang);
    const label = t("hailReplay.presetAndreas", { date: "28.07.2013" });
    for (const key of [
      "hailReplay.deleteEventNamed",
      "hailReplay.deleteConfirmTitle",
    ]) {
      const text = t(key, { name: label });
      expect(text).toContain(label);
      // The label's own quotes plus none from the template.
      const quotes = (s: string): number => (s.match(/[„“”«»"]/g) ?? []).length;
      expect(quotes(text)).toBe(quotes(label));
    }
  });
});
