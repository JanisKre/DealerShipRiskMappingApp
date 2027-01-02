// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { HailHistory, HailHistoryStation } from "@shared/types";
import {
  makeSite,
  NOW,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { HailHistorySection } from "./HailHistorySection";

/** A station observed without a gap in 2001–2026, with two hail years. */
function station(more: Partial<HailHistoryStation> = {}): HailHistoryStation {
  return {
    stationId: "00001",
    name: "Musterstadt",
    distanceKm: 4.2,
    firstYear: 2001,
    lastYear: 2026,
    yearsObserved: 26,
    hailDays: 3,
    hailDaysPerYear: 0.1,
    recentHailDates: ["2024-06-20", "2024-06-03", "2010-07-09"],
    hailDaysByYear: Array.from({ length: 26 }, (_, i) => ({
      year: 2001 + i,
      days: i === 23 ? 2 : i === 9 ? 1 : 0,
    })),
    hailDates: ["2010-07-09", "2024-06-03", "2024-06-20"],
    ...more,
  };
}

const historyOf = (stations: HailHistoryStation[]): HailHistory => ({
  stations,
  searchRadiusKm: 30,
  evidence: {
    source: "DWD",
    retrievedAt: NOW,
    method: "observed",
    confidence: 1,
    fallbackUsed: false,
    limitations: [],
  },
});

// The section remembers a place for the session: every test uses its own.
let place = 47;
async function open(
  stations: HailHistoryStation[],
): Promise<ReturnType<typeof renderDashboard>> {
  place += 0.1;
  const view = renderDashboard(
    <HailHistorySection d={makeSite("a", { lat: place, lon: 10 })} />,
    { hailHistory: async () => historyOf(stations) },
  );
  await settle();
  fireEvent.click(screen.getByRole("button", { name: /Hagelhistorie/ }));
  await settle();
  return view;
}
/** The drawn bars, oldest first; a year or month without hail has none. */
const bars = (): NodeListOf<Element> =>
  document.querySelectorAll(".recharts-bar-rectangle");
const days = (): string[] =>
  screen.queryAllByRole("listitem").flatMap((li) => {
    const text = li.textContent ?? "";
    return /^\d\d\.\d\d\.\d{4}$/.test(text) ? [text] : [];
  });

describe("the folded row", () => {
  it("names the station, its period and the mean", async () => {
    const { api } = await open([station()]);
    expect(api.hailHistory).toHaveBeenCalledWith(place, 10);
    expect(pageText()).toContain(
      "Musterstadt (4,2 km) · 2001–2026 · Ø 0,1 Hageltage/Jahr",
    );
  });

  it("says that no station is near", async () => {
    await open([]);
    expect(
      screen.getAllByText(
        "Keine DWD-Station mit langer Hagelbeobachtung im Umkreis von 30 km.",
      ),
    ).toHaveLength(2);
  });

  it("offers another try after a failure and then shows the data", async () => {
    place += 0.1;
    let calls = 0;
    renderDashboard(
      <HailHistorySection d={makeSite("a", { lat: place, lon: 10 })} />,
      {
        hailHistory: async () => {
          if (calls++ === 0) throw new Error("offline");
          return historyOf([station()]);
        },
      },
    );
    expect(screen.getByText("lädt…")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Hagelhistorie/ }));
    expect(screen.getByText(/Lade Beobachtungen/)).toBeTruthy();
    await settle();
    expect(screen.getByRole("alert").textContent).toContain(
      "Hagelhistorie konnte nicht geladen werden.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pageText()).toContain("Musterstadt (4,2 km)");
  });

  it("asks once for a place it has seen", async () => {
    const { api, unmount } = await open([station()]);
    unmount();
    const again = renderDashboard(
      <HailHistorySection d={makeSite("b", { lat: place, lon: 10 })} />,
    );
    await settle();
    expect(pageText()).toContain("Musterstadt (4,2 km)");
    expect(api.hailHistory).toHaveBeenCalledTimes(1);
    expect(again.api.hailHistory).not.toHaveBeenCalled();
  });
});

describe("the figures", () => {
  it("show mean, years with hail, peak and last hail day", async () => {
    await open([station()]);
    const text = pageText();
    expect(text).toContain("2 von 26 Jahren");
    expect(text).toContain("8 %");
    expect(text).toContain("2 Hageltage");
    expect(text).toContain("im Jahr 2024");
    expect(text).toContain("20.06.2024");
    expect(text).toContain("meist Juni");
  });

  it("stay empty for a station without hail", async () => {
    await open([
      station({
        hailDaysPerYear: 0,
        hailDays: 0,
        recentHailDates: [],
        hailDates: [],
        hailDaysByYear: [{ year: 2001, days: 0 }],
        yearsObserved: 0,
      }),
    ]);
    expect(screen.getAllByText("—")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /Höchstwert/ })).toBeNull();
    expect(pageText()).toContain("0 %");
  });

  it("say when hail is spread over the year", async () => {
    const hailDates = [2, 4, 6, 8, 10, 11, 12].map(
      (m) => `2020-${String(m).padStart(2, "0")}-05`,
    );
    await open([station({ hailDates })]);
    expect(pageText()).toContain("über das Jahr verteilt");
  });

  it("explain where they come from and that the EAL ignores them", async () => {
    await open([station()]);
    fireEvent.click(
      screen.getByRole("button", { name: /Woher die Zahlen kommen/ }),
    );
    await settle();
    expect(screen.getByRole("dialog").textContent).toContain(
      "die Werte fließen nicht in die Hagel-EAL ein",
    );
  });
});

describe("the chart", () => {
  it("lists the days of a clicked year, newest first, and closes again", async () => {
    await open([station()]);
    expect(bars()).toHaveLength(2);
    fireEvent.click(bars()[1]);
    expect(days()).toEqual(["20.06.2024", "03.06.2024"]);
    fireEvent.click(bars()[0]);
    expect(days()).toEqual(["09.07.2010"]);
    fireEvent.click(bars()[0]); // the same bar again closes it
    expect(days()).toEqual([]);
    fireEvent.click(bars()[0]);
    fireEvent.click(screen.getByRole("button", { name: "Details schließen" }));
    expect(days()).toEqual([]);
  });

  it("opens the peak year from its figure", async () => {
    await open([station()]);
    fireEvent.click(screen.getByRole("radio", { name: "Nach Monat" }));
    fireEvent.click(screen.getByRole("button", { name: /Höchstwert/ }));
    expect(
      screen
        .getByRole("radio", { name: "Nach Jahr" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(days()).toEqual(["20.06.2024", "03.06.2024"]);
  });

  it("counts by month and lists its days over all years", async () => {
    await open([station()]);
    fireEvent.click(screen.getByRole("radio", { name: "Nach Monat" }));
    fireEvent.click(bars()[0]);
    expect(pageText()).toContain("Juni2 Hageltage in 1 Jahr");
    expect(days()).toEqual(["20.06.2024", "03.06.2024"]);
    fireEvent.click(bars()[0]);
    expect(days()).toEqual([]);
  });

  it("says in the tooltip what a bar stands for", async () => {
    await open([
      station({
        // 2003 was not observed.
        yearsObserved: 25,
        hailDaysByYear: station().hailDaysByYear.filter((e) => e.year !== 2003),
      }),
    ]);
    const tip = async (index: number, of: number): Promise<string> => {
      const chart = document.querySelector(".recharts-wrapper")!;
      // The plot runs from the axis (44 px) to the margin on the right.
      const right = of === 12 ? 8 : 44;
      const x = 44 + ((800 - 44 - right) * (index + 0.5)) / of;
      fireEvent.mouseMove(chart, { clientX: x, clientY: 60 });
      await settle(250);
      return pageText(document.querySelector(".recharts-tooltip-wrapper")!);
    };
    expect(await tip(23, 26)).toBe("20242 Hageltage03.06.2024, 20.06.2024");
    expect(await tip(1, 26)).toBe("2002Kein Hagel beobachtet");
    expect(await tip(2, 26)).toBe("2003Nicht ausreichend beobachtet");
    fireEvent.click(screen.getByRole("radio", { name: "Nach Monat" }));
    expect(await tip(5, 12)).toBe("Juni2 Hageltage67 % aller Hageltage");
  });

  it("narrows a long record to the last 30 years", async () => {
    await open([
      station({
        firstYear: 1951,
        yearsObserved: 76,
        hailDaysByYear: Array.from({ length: 76 }, (_, i) => ({
          year: 1951 + i,
          days: 1,
        })),
      }),
    ]);
    expect(bars()).toHaveLength(76);
    fireEvent.click(screen.getByRole("radio", { name: "Letzte 30 Jahre" }));
    expect(bars()).toHaveLength(30);
    fireEvent.click(screen.getByRole("radio", { name: "1951–2026" }));
    expect(bars()).toHaveLength(76);
  });

  it("holds back a long list until it is asked for", async () => {
    const hailDates = Array.from(
      { length: 15 },
      (_, i) => `2024-05-${String(i + 10)}`,
    );
    await open([
      station({ hailDates, hailDaysByYear: [{ year: 2024, days: 15 }] }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Höchstwert/ }));
    expect(days()).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: "+ 3 weitere" }));
    expect(days()).toHaveLength(15);
  });
});

describe("what limits the figures", () => {
  const old = station({
    stationId: "00002",
    name: "Altstadt",
    distanceKm: 2,
    firstYear: 1990,
    lastYear: 2004,
    yearsObserved: 12,
    hailDaysByYear: [{ year: 1990, days: 1 }],
    hailDates: ["1990-05-05"],
  });

  it("is said for an old, short record with gaps, with a newer station offered", async () => {
    await open([old, station()]);
    const picker = screen.getByRole("radiogroup", {
      name: "Wetterstation wählen",
    });
    // The one whose record ends latest is shown first.
    expect(
      within(picker)
        .getByRole("radio", { name: /Musterstadt/ })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(pageText()).not.toContain("Die Beobachtung endet");
    fireEvent.click(within(picker).getByRole("radio", { name: /Altstadt/ }));
    const text = pageText();
    expect(text).toContain("Die Beobachtung endet 2004 (vor 23 Jahren)");
    expect(text).toContain(
      "Neuere Daten bis 2026 hat die Station Musterstadt.",
    );
    expect(text).toContain("Nur 12 Beobachtungsjahre");
    expect(text).toContain("3 Jahre im Zeitraum ohne ausreichende Beobachtung");
    fireEvent.click(screen.getByRole("button", { name: "Station anzeigen" }));
    expect(pageText()).not.toContain("Die Beobachtung endet");
  });

  it("is said for a station far away, without a choice of one", async () => {
    await open([station({ distanceKm: 17.6 })]);
    expect(pageText()).toContain("Die Station liegt 18 km entfernt");
    expect(
      screen.queryByRole("radiogroup", { name: "Wetterstation wählen" }),
    ).toBeNull();
  });
});
