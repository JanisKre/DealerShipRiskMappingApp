import { afterEach, describe, expect, it } from "vitest";
import i18n from "i18next";
import { replayClockLabel, spansLocalDays } from "./hailTime";

const original = i18n.language;
function setLanguage(language: string): void {
  // The formatters only read `i18n.language`; no full init needed.
  (i18n as { language: string }).language = language;
}
afterEach(() => setLanguage(original));

// Local wall-clock moments, so the tests hold in any machine time zone.
const lateEvening = new Date(2013, 6, 28, 23, 30).getTime();
const afterMidnight = new Date(2013, 6, 29, 0, 30).getTime();

describe("hail replay time labels", () => {
  it("tells a storm across local midnight from one within a day", () => {
    expect(spansLocalDays(lateEvening, afterMidnight)).toBe(true);
    expect(
      spansLocalDays(new Date(2013, 6, 28, 0, 5).getTime(), lateEvening),
    ).toBe(false);
  });

  it("shows the clock alone, or with the date across midnight", () => {
    setLanguage("");
    expect(replayClockLabel(afterMidnight)).toBe("00:30");
    expect(replayClockLabel(afterMidnight, true)).toBe("29.07., 00:30");
    setLanguage("en");
    expect(replayClockLabel(afterMidnight, true)).toMatch(/07\/29.*12:30/u);
  });
});
