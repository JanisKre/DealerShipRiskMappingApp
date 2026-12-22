import { describe, expect, it } from "vitest";
import type { HailHistoryStation } from "./types";
import { defaultHailStation, newerStation } from "./hail-history-station";

const station: HailHistoryStation = {
  stationId: "03147",
  name: "Nearest",
  distanceKm: 18.8,
  firstYear: 1978,
  lastYear: 2004,
  yearsObserved: 27,
  hailDays: 14,
  hailDaysPerYear: 0.5,
  recentHailDates: [],
  hailDaysByYear: [],
};

describe("hail history station choice", () => {
  it("starts on the nearest station when none observed later", () => {
    const older = {
      ...station,
      stationId: "1",
      distanceKm: 25,
      lastYear: 1990,
    };
    expect(defaultHailStation([station, older])?.stationId).toBe("03147");
  });

  it("starts on the station whose record ends latest", () => {
    const newer = {
      ...station,
      stationId: "2",
      distanceKm: 22.2,
      lastYear: 2011,
    };
    const newest = {
      ...station,
      stationId: "3",
      distanceKm: 29,
      lastYear: 2020,
    };
    expect(defaultHailStation([station, newer, newest])?.stationId).toBe("3");
    expect(newerStation([station, newer], station)?.stationId).toBe("2");
  });

  it("returns nothing for an empty list", () => {
    expect(defaultHailStation([])).toBeNull();
  });
});
