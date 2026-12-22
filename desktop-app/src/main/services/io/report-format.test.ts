import { describe, expect, it } from "vitest";
import {
  excelDate,
  localIsoDate,
  localizeIsoDates,
  reportDate,
  reportDateTime,
  wholeEur,
} from "./report-format";

describe("report dates", () => {
  // Built from local parts, so the test holds in every time zone.
  const lateEvening = new Date(2026, 11, 20, 23, 30).toISOString();
  const earlyMorning = new Date(2026, 11, 21, 0, 30).toISOString();

  it("uses the local calendar day, not the UTC one", () => {
    expect(localIsoDate(lateEvening)).toBe("2026-12-20");
    expect(localIsoDate(earlyMorning)).toBe("2026-12-21");
  });

  it("formats for the locale", () => {
    expect(reportDate("2026-04-10", "de")).toBe("10.04.2026");
    expect(reportDate("2026-04-10", "fr")).toBe("10/04/2026");
    expect(reportDateTime(earlyMorning, "de")).toBe("21.12.2026, 00:30");
    expect(localizeIsoDates("Bild vom 2026-04-10.", "de")).toBe(
      "Bild vom 10.04.2026.",
    );
  });

  it("gives Excel the local time as a date value", () => {
    const value = excelDate(earlyMorning) as Date;
    // ExcelJS writes the UTC fields of a Date.
    expect(value.toISOString()).toBe("2026-12-21T00:30:00.000Z");
  });

  it("rounds to whole euros and keeps empty values empty", () => {
    expect(wholeEur(22671.6)).toBe(22672);
    expect(wholeEur(undefined) ?? null).toBeNull();
  });
});
