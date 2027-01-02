// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  DRM_DASHBOARD_CATALOG_ID,
  type A2uiComponent,
  type A2uiFilter,
  type A2uiSurface,
  type A2uiTableColumn,
} from "@shared/a2ui";
import type { AnalyzedDealership } from "@shared/types";
import {
  makeBoundary,
  makeDetection,
  makeHailDetail,
  makeRisk,
  makeSite,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { A2uiSurfaceView } from "./A2uiSurfaceView";

const risk = (eal: number, zone: 2 | 3 | 5): AnalyzedDealership["risk"] =>
  makeRisk(eal, {
    exposureEur: eal * 1_000,
    ealBreakdown: {
      hail: eal,
      total: eal,
      hailDetail: makeHailDetail({ zone }),
    },
  });
const SITES = [
  makeSite("nord", {
    insured: true,
    salesPartner: "Agentur Eins",
    group: "Gruppe Blau",
    risk: risk(1_000, 2),
    detection: makeDetection({ vehicleCount: 10 }),
  }),
  makeSite("sued", {
    address: "Südweg 1, 80331 München",
    subPortfolio: "Süddeutschland",
    salesPartner: "Agentur Eins",
    risk: risk(3_000, 5),
    boundary: makeBoundary({ reviewRequired: true }),
    detection: makeDetection({ vehicleCount: 30 }),
  }),
  makeSite("west", {
    address: "Westweg 1, 50667 Köln",
    risk: risk(2_000, 3),
    detection: makeDetection({ vehicleCount: 20 }),
  }),
];

const surface = (
  parts: A2uiComponent[],
  title = "Mein Dashboard",
): A2uiSurface => ({
  surfaceId: "s",
  catalogId: DRM_DASHBOARD_CATALOG_ID,
  title,
  components: [
    { id: "root", component: "Column", children: parts.map((p) => p.id) },
    ...parts,
  ],
});

function show(
  parts: A2uiComponent[] | A2uiSurface,
  props: Partial<Parameters<typeof A2uiSurfaceView>[0]> = {},
): { onOpenLocation: ReturnType<typeof vi.fn> } {
  const onOpenLocation = vi.fn();
  renderDashboard(
    <A2uiSurfaceView
      surface={Array.isArray(parts) ? surface(parts) : parts}
      dealerships={SITES}
      onOpenLocation={onOpenLocation}
      {...props}
    />,
  );
  return { onOpenLocation };
}
const bars = (): Element[] => [
  ...document.querySelectorAll(".recharts-bar-rectangle"),
];
const axis = (): string[] =>
  [...document.querySelectorAll(".recharts-cartesian-axis-tick-value")].map(
    // Each word of a label is an element of its own.
    (tick) => [...tick.children].map((word) => pageText(word)).join(" "),
  );
async function hover(target: Element, at: [number, number]): Promise<string> {
  fireEvent.mouseMove(target, { clientX: at[0], clientY: at[1] });
  await settle(250);
  return pageText(document.querySelector(".recharts-tooltip-wrapper")!);
}

describe("the selection of a dashboard", () => {
  const kpi = (id: string, filter?: A2uiFilter): A2uiComponent => ({
    id,
    component: "KpiCard",
    title: id,
    value: { "@call": "aggregate", args: { measure: "count", filter } },
  });
  const card = (title: string): string =>
    pageText(screen.getByText(title).parentElement!);

  it("is stated once when all parts share it", () => {
    show([kpi("Eins", { minHailZone: 3 }), kpi("Zwei", { minHailZone: 3 })]);
    expect(screen.getAllByText(/Zone ≥ 3/)).toHaveLength(1);
    expect(pageText()).toContain("2 von 3");
    expect(card("Eins")).toBe("Eins2");
  });

  it.each<[A2uiFilter, string, number]>([
    [{ maxHailZone: 3 }, "Zone ≤ 3", 2],
    [{ minHailZone: 5, maxHailZone: 5 }, "Zone 5", 1],
    [{ minHailZone: 2, maxHailZone: 3 }, "Zone 2–3", 2],
    [{ business: "existing" }, "Bestandsgeschäft", 1],
    [{ business: "new" }, "Neugeschäft", 2],
    [{ salesPartner: "Agentur Eins" }, "Agentur Eins", 2],
    [{ subPortfolio: "Süddeutschland" }, "Süddeutschland", 1],
    [{ group: "Gruppe Blau" }, "Gruppe Blau", 1],
    [{ city: "Köln" }, "Köln", 1],
    [{ postcodePrefix: "80" }, "80", 1],
    [{ boundaryReview: true }, "Grenze", 1],
  ])("is written out on a card of its own (%o)", (filter, text, count) => {
    show([kpi("Alle"), kpi("Auswahl", filter)]);
    expect(card("Alle")).toContain("Alle3Gesamtes Portfolio");
    expect(card("Auswahl")).toContain(`Auswahl${count}`);
    expect(card("Auswahl")).toContain(text);
  });

  it("names the filter of the page next to its own", () => {
    show([kpi("Alle"), kpi("Auswahl", { minHailZone: 3 })], {
      narrowed: true,
    });
    expect(card("Auswahl")).toContain("Zone ≥ 3 · Aktueller Filter");
  });

  it("says when nothing matches", () => {
    show([kpi("Alle"), kpi("Auswahl", { city: "Nirgendwo" })]);
    expect(card("Auswahl")).toMatch(/^Auswahl0Keine/);
  });
});

describe("headings and texts", () => {
  const heading = (text: string): A2uiComponent => ({
    id: "h",
    component: "Heading",
    text,
  });
  const text: A2uiComponent = {
    id: "t",
    component: "Text",
    text: "Nur zur Übersicht.",
  };

  it("are shown, unless the heading only repeats the title", () => {
    show(surface([heading("Lage"), text], "Mein Dashboard"));
    expect(screen.getByRole("heading", { name: "Lage" })).toBeTruthy();
    expect(screen.getByText("Nur zur Übersicht.")).toBeTruthy();
  });

  it("drop a heading that repeats the title", () => {
    show(surface([heading(" mein  DASHBOARD"), text], "Mein Dashboard"));
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByText("Nur zur Übersicht.")).toBeTruthy();
  });
});

describe("a ranking", () => {
  const ranking: A2uiComponent = {
    id: "r",
    component: "BarChart",
    title: "Höchste EAL",
    data: { "@call": "ranking", args: { measure: "eal", limit: 2 } },
  };

  it("draws the highest first and opens the site of a bar", async () => {
    const { onOpenLocation } = show([ranking]);
    expect(bars()).toHaveLength(2);
    for (const bar of bars()) fireEvent.click(bar);
    expect(onOpenLocation.mock.calls).toEqual([["sued"], ["west"]]);
    const tip = await hover(
      document.querySelector(".recharts-wrapper")!,
      [400, 60],
    );
    expect(tip).toContain("Autohaus SUED");
    expect(tip).toContain("3.000 €");
    expect(tip).not.toContain("%");
  });

  it("says when there is nothing to rank", () => {
    show([ranking], { dealerships: [] });
    expect(bars()).toHaveLength(0);
    expect(screen.getByText(/^Keine Standorte/)).toBeTruthy();
  });
});

describe("a breakdown", () => {
  const by = (
    dimension: "hailZone" | "business" | "salesPartner" | "city",
    kind: "BarChart" | "PieChart" = "BarChart",
    measure: "count" | "exposure" = "count",
  ): A2uiComponent => ({
    id: "b",
    component: kind,
    title: "Verteilung",
    data: {
      "@call": "breakdown",
      args: { measure, by: dimension, limit: 10 },
    },
  });

  it("counts sites per hail zone in bars, with their share", async () => {
    show([by("hailZone")]);
    expect(bars()).toHaveLength(3);
    expect(axis()).toEqual(
      expect.arrayContaining(["Zone 2", "Zone 3", "Zone 5"]),
    );
    const tip = await hover(
      document.querySelector(".recharts-wrapper")!,
      [200, 60],
    );
    expect(tip).toContain("Zone 2");
    expect(tip).toContain("33");
  });

  it("names the business types and sites without an entry", () => {
    show([by("business")]);
    expect(axis().join(" ")).toMatch(
      /Bestands.* Neugeschäft|Neugeschäft.* Bestands/,
    );
  });

  it("lists the slices of a pie with value and share", () => {
    show([by("salesPartner", "PieChart", "exposure")]);
    const items = screen.getAllByRole("listitem").map((li) => pageText(li));
    expect(items).toHaveLength(2);
    expect(items[0]).toMatch(/^Agentur Eins4 Mio\. € · 67 %$/);
    expect(items[1]).toMatch(/2 Mio\. € · 33 %$/);
  });

  it("explains a slice on hover", async () => {
    show([by("hailZone", "PieChart")]);
    fireEvent.mouseEnter(document.querySelector(".recharts-pie-sector")!, {
      clientX: 200,
      clientY: 60,
    });
    await settle(250);
    expect(
      pageText(document.querySelector(".recharts-tooltip-wrapper")!),
    ).toContain("Zone 2");
  });

  it.each(["BarChart", "PieChart"] as const)(
    "says when a %s has nothing to show",
    (kind) => {
      show([by("city", kind)], { dealerships: [] });
      expect(screen.getByText(/^Keine Standorte/)).toBeTruthy();
    },
  );
});

describe("a table of sites", () => {
  const table = (columns?: A2uiTableColumn[]): A2uiComponent => ({
    id: "t",
    component: "Table",
    title: "Standorte",
    rows: { "@call": "locations", args: { sortBy: "eal", limit: 20 } },
    columns,
  });
  const rows = (): string[][] =>
    screen
      .getAllByRole("row")
      .map((row) => [...row.children].map((cell) => pageText(cell)));

  it("shows the usual columns, the highest EAL first", () => {
    show([table()]);
    expect(rows()[0]).toEqual([
      "Standort",
      "Zone",
      "Hagel-EAL",
      "Exposure",
      "Fahrzeuge",
    ]);
    expect(
      rows()
        .slice(1)
        .map((row) => row[0]),
    ).toEqual(["Autohaus SUED", "Autohaus WEST", "Autohaus NORD"]);
    expect(rows()[1].slice(2)).toEqual(["3.000 €", "3.000.000 €", "30"]);
  });

  it("keeps the name in front and marks missing entries", () => {
    show([
      table([
        "city",
        "business",
        "salesPartner",
        "subPortfolio",
        "group",
        "name",
      ]),
    ]);
    expect(rows().slice(1)).toEqual([
      [
        "Autohaus SUED",
        "München",
        "Neugeschäft",
        "Agentur Eins",
        "Süddeutschland",
        "—",
      ],
      ["Autohaus WEST", "Köln", "Neugeschäft", "—", "—", "—"],
      [
        "Autohaus NORD",
        "Dresden",
        "Bestandsgeschäft",
        "Agentur Eins",
        "—",
        "Gruppe Blau",
      ],
    ]);
  });

  it("opens a site by click and by Enter", () => {
    const { onOpenLocation } = show([table()]);
    fireEvent.click(screen.getByRole("row", { name: /WEST/ }));
    expect(onOpenLocation).toHaveBeenLastCalledWith("west");
    fireEvent.keyDown(screen.getByRole("row", { name: /NORD/ }), {
      key: "Enter",
    });
    expect(onOpenLocation).toHaveBeenLastCalledWith("nord");
    fireEvent.keyDown(screen.getByRole("row", { name: /SUED/ }), { key: "a" });
    expect(onOpenLocation).toHaveBeenCalledTimes(2);
  });

  it("says when no site matches", () => {
    show([table()], { dealerships: [] });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText(/^Keine Standorte/)).toBeTruthy();
  });
});

describe("arranging the parts", () => {
  const PARTS: A2uiSurface = {
    ...surface([]),
    components: [
      { id: "root", component: "Column", children: ["row", "note"] },
      { id: "row", component: "Row", children: ["left", "right"] },
      { id: "left", component: "Text", text: "Links" },
      { id: "right", component: "Text", text: "Rechts" },
      { id: "note", component: "Text", text: "Unten" },
    ],
  };
  const part = (id: string): HTMLElement =>
    document.querySelector<HTMLElement>(`[data-a2ui-part="${id}"]`)!;
  const dataTransfer = (): Partial<DataTransfer> => ({ setData: vi.fn() });

  it("is off where the dashboard cannot be changed", () => {
    show(PARTS);
    expect(part("left")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("drops a part on another, and the innermost one is taken", () => {
    const onMove = vi.fn();
    show(PARTS, { onMove });
    const transfer = dataTransfer();
    fireEvent.dragStart(part("left"), { dataTransfer: transfer });
    expect(transfer.setData).toHaveBeenCalledWith("text/plain", "left");
    // `false`: the browser default is off, so the part accepts the drop.
    expect(fireEvent.dragOver(part("note"))).toBe(false);
    fireEvent.drop(part("note"));
    expect(onMove).toHaveBeenCalledWith("left", "note");
  });

  it("does nothing for a part dropped on itself, or without a drag", () => {
    const onMove = vi.fn();
    show(PARTS, { onMove });
    expect(fireEvent.dragOver(part("note"))).toBe(true);
    fireEvent.drop(part("note"));
    fireEvent.dragStart(part("left"), { dataTransfer: dataTransfer() });
    fireEvent.drop(part("left"));
    fireEvent.dragStart(part("left"), { dataTransfer: dataTransfer() });
    fireEvent.dragEnd(part("left"));
    fireEvent.drop(part("note"));
    expect(onMove).not.toHaveBeenCalled();
  });

  it("moves a part with buttons, up to the ends", () => {
    const onShift = vi.fn();
    show(PARTS, { onMove: vi.fn(), onShift });
    const buttons = within(part("right"));
    const [earlier, later] = buttons.getAllByRole("button");
    expect(later).toHaveProperty("disabled", true);
    act(() => earlier.click());
    expect(onShift).toHaveBeenCalledWith("right", -1);
    const first = within(part("left")).getAllByRole("button");
    expect(first[0]).toHaveProperty("disabled", true);
    act(() => first[1].click());
    expect(onShift).toHaveBeenLastCalledWith("left", 1);
  });
});
