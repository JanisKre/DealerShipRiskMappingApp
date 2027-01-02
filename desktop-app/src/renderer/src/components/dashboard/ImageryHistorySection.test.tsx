// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StockScanProgress, StockSeriesScene } from "@shared/stock-series";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { useMapStore } from "@renderer/store/mapStore";
import {
  choose,
  currentPath,
  makeDetection,
  makeImage,
  makeScene,
  makeSite,
  pageText,
  renderDashboard,
  settle,
} from "@renderer/test/dashboardFixtures";
import { ImageryHistorySection } from "./ImageryHistorySection";

const job = (more: Partial<StockScanProgress> = {}): StockScanProgress => ({
  sessionId: "s1",
  siteId: "a",
  state: "scanning",
  done: 1,
  total: 4,
  failed: 0,
  ...more,
});

/** Four comparable images in two years, the newest with the most vehicles. */
const SERIES = [
  makeScene("2026-06-10", 100),
  makeScene("2026-03-02", 90),
  makeScene("2024-08-05", 60),
  makeScene("2024-04-05", 50),
];

interface Options {
  site?: AnalyzedDealership;
  running?: StockScanProgress | null;
  api?: Partial<Window["api"]>;
}
async function open(
  scenes: StockSeriesScene[],
  { site = makeSite(), running = null, api = {} }: Options = {},
): Promise<ReturnType<typeof renderDashboard> & { onClose: () => void }> {
  useAppStore.setState({ sessionId: "s1", dealerships: [site] });
  const onClose = vi.fn();
  const view = renderDashboard(
    <ImageryHistorySection d={site} onClose={onClose} />,
    {
      stockSeries: async () => ({ scenes, discoveredAt: null, job: running }),
      ...api,
    },
  );
  await settle(1000); // the archive lookup waits a moment
  return { ...view, onClose };
}
/** Unfolds the image list and returns the row of a date. */
function rowOf(date: string): HTMLElement {
  const list = screen.getByRole("button", { name: /Alle Bilder/ });
  if (list.getAttribute("aria-expanded") === "false") fireEvent.click(list);
  return screen.getByRole("row", { name: new RegExp(date) });
}
const figure = (label: string): string =>
  pageText(screen.getByText(label, { selector: "dt" }).parentElement!);

describe("a site without a scan", () => {
  it("lists what the archive has and scans all of it", async () => {
    const { api } = await open([], {
      api: {
        imageryTimeline: async () => ({
          candidates: [makeImage("2025-05-01"), makeImage("2023-05-01")],
          zoom: 19,
          truncated: false,
        }),
        scanStockSeries: async () => job({ state: "discovering", done: 0 }),
      },
    });
    expect(
      screen.getByText("2 Archivbilder gefunden, noch nicht gezählt."),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Alle Bilder scannen" }),
    );
    await settle();
    expect(api.scanStockSeries).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: "s1", siteId: "a", lat: 51 }),
    );
    expect(api.scanStockSeries.mock.calls[0][0]).not.toHaveProperty("keys");
    expect(screen.getByText("Suche Archivbilder…")).toBeTruthy();
  });

  it("says when the archive has nothing", async () => {
    await open([], {
      api: {
        imageryTimeline: async () => ({
          candidates: [],
          zoom: 19,
          truncated: false,
        }),
      },
    });
    expect(screen.getByText(/keine archivierten Esri-Bilder/)).toBeTruthy();
  });

  it("needs the detection model", async () => {
    await open([], {
      site: makeSite("a", {
        detection: makeDetection({ model: "stub-area-heuristic" }),
      }),
    });
    expect(
      screen.getByRole("button", { name: "Alle Bilder scannen" }),
    ).toHaveProperty("disabled", true);
    expect(
      screen.getByText("Erfordert die Fahrzeugerkennung (Erkennungsmodell)."),
    ).toBeTruthy();
  });

  it.each([
    ["STOCK_SCAN_NEEDS_MODEL: none", "Erfordert die Fahrzeugerkennung"],
    ["STOCK_SCAN_NO_IMAGES: none", "Das Bildarchiv hat für diesen Standort"],
    ["socket hang up", "Die Archivbilder konnten nicht geladen werden."],
  ])("explains a refused scan (%s)", async (message, text) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await open([], {
      api: {
        scanStockSeries: async () => {
          throw new Error(message);
        },
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Alle Bilder scannen" }),
    );
    await settle();
    expect(screen.getByText("Scan der Bildreihe fehlgeschlagen")).toBeTruthy();
    expect(screen.getByText(new RegExp(text))).toBeTruthy();
  });
});

describe("a scan", () => {
  it("shows its progress and the image at work, and can be stopped", async () => {
    const { api } = await open(
      [...SERIES, makeScene("2022-04-05", 0, { status: "queued" })],
      { running: job({ current: "2022-04-05|maxar" }) },
    );
    expect(screen.getByText("Bild 1 von 4")).toBeTruthy();
    expect(
      within(rowOf("05.04.2022")).getByLabelText("Bilder werden gezählt"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Anhalten" }));
    expect(api.cancelStockScan).toHaveBeenCalledWith({
      sessionId: "s1",
      siteId: "a",
    });
  });

  it("counts only what is missing or outdated", async () => {
    const { api } = await open(
      [
        ...SERIES.slice(1),
        makeScene("2026-06-10", 100, { stale: true }),
        makeScene("2022-04-05", 0, { status: "queued" }),
      ],
      { api: { scanStockSeries: async () => job() } },
    );
    expect(pageText()).toContain("5 Bilder · 4 gezählt · 3 vergleichbar");
    expect(pageText()).toContain("1 veraltet");
    expect(rowOf("05.04.2022").textContent).toContain("Noch nicht gezählt.");
    fireEvent.click(screen.getByRole("button", { name: "2 Bilder zählen" }));
    await settle();
    expect(api.scanStockSeries).toHaveBeenCalledTimes(1);
  });

  it("tries a failed image again, with the list already open", async () => {
    const failed = makeScene("2022-04-05", 0, {
      status: "failed",
      counts: undefined,
    });
    const { api } = await open([...SERIES, failed], {
      api: { scanStockSeries: async () => job() },
    });
    fireEvent.click(screen.getByRole("button", { name: "Erneut" }));
    await settle();
    expect(api.scanStockSeries).toHaveBeenCalledWith(
      expect.objectContaining({ keys: [failed.key] }),
    );
  });
});

describe("the figures", () => {
  it("summarise the comparable images", async () => {
    await open(SERIES);
    expect(screen.getByRole("status").textContent).toBe("Alle Bilder gezählt");
    expect(figure("Typischer Bestand")).toContain("75");
    expect(figure("Typischer Bestand")).toContain("Spanne 50–100");
    expect(figure("Höchste Zählung")).toContain("100");
    expect(figure("Höchste Zählung")).toContain("bestätigt");
    expect(figure("Entwicklung")).toContain("+67 %");
    expect(figure("Entwicklung")).toContain("2024: 60 → 2026: 100");
    expect(figure("Belastbarkeit")).toContain("Hinweis");
    expect(figure("Belastbarkeit")).toContain("über 2,2 Jahre");
  });

  it.each([
    [[100, 99, 101], "Gleichbleibend"],
    [[40, 60, 100], "−60 %"],
    [[30, 0, 0], "Anstieg von 0"],
  ])("name the trend of %j", async ([now, before, first], text) => {
    await open([
      makeScene("2026-06-10", now),
      makeScene("2025-06-10", before),
      makeScene("2024-06-10", first),
    ]);
    expect(figure("Entwicklung")).toContain(text);
  });

  it("promise nothing from a single image", async () => {
    await open([makeScene("2026-06-10", 100)]);
    expect(figure("Höchste Zählung")).toContain("zu wenige Bilder");
    expect(figure("Entwicklung")).toContain("Braucht mindestens 3");
    expect(figure("Belastbarkeit")).toContain("1 vergleichbares Bild");
  });

  it("stay empty when no image is comparable", async () => {
    await open([makeScene("2026-06-10", 100, { tileCoverage: 0.5 })]);
    expect(figure("Typischer Bestand")).toContain("–");
    expect(figure("Höchste Zählung")).toContain(
      "Kein vergleichbares Bild gezählt",
    );
    expect(figure("Belastbarkeit")).toContain(
      "Noch keine vergleichbaren Bilder",
    );
  });

  it("call a lonely maximum what it is", async () => {
    await open([
      makeScene("2026-06-10", 200),
      makeScene("2025-06-10", 50),
      makeScene("2024-06-10", 60),
    ]);
    expect(figure("Höchste Zählung")).toContain("Einzelbeobachtung");
  });
});

describe("the image list", () => {
  it("says what stands behind each image", async () => {
    const survey = makeImage("2021-03-01", {
      esri: {
        provider: "esri",
        capturedAt: "2021-03-01",
        source: "Geobasis Musterland",
        collection: "Ortho",
        resolutionM: 0.2,
        accuracyM: 4,
      } as never,
    });
    await open(
      [
        makeScene("2026-06-10", 100, {
          edgeM: 3,
          edgeLow: [95, 90, 85],
          edgeHigh: [120, 110, 100],
        }),
        makeScene("2025-06-10", 80, {
          review: { correctedCount: 77, reviewedAt: "2026-12-01" },
        }),
        makeScene("2024-06-10", 60, {
          review: { excluded: "construction", reviewedAt: "2026-12-01" },
        }),
        makeScene("2023-06-10", 55, {
          roofMask: null,
          captureZoom: 18,
          outline: { kind: "period", until: "2024-01-01" },
        }),
        makeScene("2022-06-10", 52, { duplicateOf: "2023-06-10|maxar" }),
        makeScene("2020-06-10", 52, { duplicateOf: "2020-06-11|survey:NW" }),
        makeScene("2021-03-01", 50, { image: survey, edgeM: 4 }),
        makeScene(null, 40, {
          key: "release:7:z19",
          image: makeImage(null, { resolutionM: 0.6, wayback: undefined }),
          tileCoverage: 0.5,
        }),
      ],
      {
        site: makeSite("a", {
          detection: makeDetection({
            imagery: {
              mode: "auto",
              chosen: makeImage("2026-06-10", {
                esri: { source: "Maxar" } as never,
              }),
              reason: "newest",
              candidates: [],
              toleranceDays: 183,
              resolvedAt: "2026-12-01T00:00:00Z",
            },
          }),
        }),
      },
    );
    const text = (date: string): string => pageText(rowOf(date));
    expect(text("10.06.2026")).toContain("Zählgrundlage");
    expect(text("10.06.2026")).toContain("Höchstwert");
    expect(text("10.06.2026")).toContain("angenommen");
    expect(text("10.06.2026")).toContain("vergleichbar");
    expect(text("10.06.2025")).toContain("von Hand");
    expect(text("10.06.2025")).toContain("die Erkennung fand 80");
    expect(text("10.06.2024")).toContain("ausgeschlossen");
    expect(text("10.06.2024")).toContain("Von dir ausgeschlossen: Baustelle.");
    expect(text("10.06.2023")).toContain("Ohne Dachmaske gezählt");
    expect(text("10.06.2023")).toContain("nur in Zoomstufe 18");
    expect(text("10.06.2023")).toContain(
      "Gezählt in der Grenze, die für Bilder vor dem 01.01.2024 gilt.",
    );
    expect(text("10.06.2023")).toContain("grob");
    expect(text("10.06.2022")).toContain("Dasselbe Bild wie ein neueres");
    expect(text("10.06.2020")).toContain("Esris Kopie eines Landesflugs");
    expect(text("März 2021|Mär")).toContain("Ortho · Geobasis Musterland");
    expect(text("März 2021|Mär")).toContain("Nominelles Datum (2021-03-01)");
    expect(text("März 2021|Mär")).toContain("Angegebene Lagegenauigkeit 4 m");
    expect(text("März 2021|Mär")).toContain("(angegebene Lagegenauigkeit");
    expect(text("Aufnahmedatum unbekannt")).toContain("Auflösung 0,6 m");
    expect(text("Aufnahmedatum unbekannt")).toContain("Nur 50 % des Bildes");
    expect(text("Aufnahmedatum unbekannt")).toContain("nur Anzeige");
  });

  it("opens an image on the map with its vehicles", async () => {
    const { onClose } = await open(SERIES);
    fireEvent.click(
      within(rowOf("05.08.2024")).getByRole("button", {
        name: "Dieses Bild auf der Karte zeigen",
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useMapStore.getState()).toMatchObject({
      pinnedWayback: { release: 1 },
      pinnedForSite: "a",
      basemap: "satellite",
      layers: { detections: true },
    });
    expect(useAppStore.getState().selectedId).toBe("a");
    expect(currentPath()).toBe("/");
  });

  it("opens an image of a state archive too", async () => {
    const image = makeImage("2019-06-10", {
      id: "dop:NW:2019",
      kind: "state-dop",
      state: "NW",
      archive: true,
      wayback: undefined,
    });
    await open([makeScene("2019-06-10", 30, { image })]);
    fireEvent.click(rowOf("10.06.2019"));
    // Both in the row and next to the chart.
    const [beside] = screen.getAllByRole("button", {
      name: "Dieses Bild auf der Karte zeigen",
    });
    fireEvent.click(beside);
    expect(useMapStore.getState().pinnedArchive?.id).toBe("dop:NW:2019");
  });

  it("shows the counts at another threshold and returns to the standard", async () => {
    await open(SERIES);
    rowOf("10.06.2026");
    fireEvent.click(screen.getByRole("button", { name: /Erweitert/ }));
    fireEvent.keyDown(screen.getByRole("slider"), { key: "End" });
    expect(useMapStore.getState().stockViewThreshold).toBe(0.5);
    expect(figure("Höchste Zählung")).toContain("95");
    fireEvent.click(screen.getByRole("button", { name: "Standard (0,40)" }));
    expect(useMapStore.getState().stockViewThreshold).toBeNull();
    expect(figure("Höchste Zählung")).toContain("100");
  });
});

describe("the chart by year", () => {
  const scenes = [
    makeScene("2026-06-10", 100),
    makeScene("2026-03-02", 90),
    makeScene("2024-08-05", 60),
    makeScene("2023-08-05", 40, { roofMask: null }),
  ];
  const tip = async (index: number): Promise<string> => {
    const chart = document.querySelector(".recharts-wrapper")!;
    fireEvent.mouseMove(chart, {
      clientX: 4 + (792 * (index + 0.5)) / 4,
      clientY: 60,
    });
    await settle(250);
    return pageText(document.querySelector(".recharts-tooltip-wrapper")!);
  };

  it("selects the image a bar stands for", async () => {
    await open(scenes);
    const bars = document.querySelectorAll(".recharts-bar-rectangle");
    expect(bars).toHaveLength(3); // 2025 has no image
    fireEvent.click(bars[2]);
    await settle();
    expect(
      screen.getByRole("region", { name: "Prüfung des Bilds vom 10.06.2026" }),
    ).toBeTruthy();
    expect(rowOf("10.06.2026").getAttribute("data-state")).toBe("selected");
  });

  it("explains the bar of each year", async () => {
    await open(scenes);
    expect(pageText()).toContain("Nur weniger scharfe Bilder");
    expect(pageText()).toContain("Üblich: 90");
    expect(await tip(0)).toBe(
      "20231 weniger scharfes Bild, nicht in den Kennzahlen · 40 Fahrzeuge",
    );
    expect(await tip(1)).toBe("202460 Fahrzeuge1 vergleichbares Bild");
    expect(await tip(3)).toBe(
      "202690 bis 100 Fahrzeuge2 vergleichbare BilderHöchste Zählung",
    );
  });
});

describe("the review of an image", () => {
  const review = (): HTMLElement =>
    screen.getByRole("region", { name: /Prüfung des Bilds/ });
  const input = (label: string): HTMLInputElement =>
    within(review()).getByLabelText(label);
  async function openReview(
    scene: StockSeriesScene,
    api: Partial<Window["api"]> = {},
  ): ReturnType<typeof open> {
    const view = await open([scene, ...SERIES.slice(1)], { api });
    fireEvent.click(rowOf("10.06.2026"));
    await settle();
    return view;
  }

  it("takes an image out of the figures, with the reason", async () => {
    const { api } = await openReview(SERIES[0]);
    choose(
      within(review()).getByRole("combobox", { name: "In den Kennzahlen" }),
      "Ausgeschlossen: Baustelle",
    );
    await settle();
    expect(api.reviewStockScene).toHaveBeenCalledWith({
      sessionId: "s1",
      siteId: "a",
      key: SERIES[0].key,
      review: {
        excluded: "construction",
        reviewedAt: expect.stringMatching(/^2027-01-02T10:00/),
      },
    });
  });

  it("puts it back", async () => {
    const { api } = await openReview({
      ...SERIES[0],
      review: {
        excluded: "construction",
        note: "Umbau",
        reviewedAt: "2026-12-01",
      },
    });
    choose(
      within(review()).getByRole("combobox", { name: "In den Kennzahlen" }),
      "Wird mitgezählt",
    );
    await settle();
    expect(api.reviewStockScene.mock.calls[0][0].review).toEqual({
      note: "Umbau",
      reviewedAt: expect.any(String),
    });
  });

  it("saves a count by hand, once and only a whole number", async () => {
    const { api } = await openReview(SERIES[0]);
    const count = input("Von Hand gezählt");
    expect(count.placeholder).toBe("Erkennung: 100");
    for (const wrong of ["12,5", "-3", "viele", "100001"]) {
      fireEvent.change(count, { target: { value: wrong } });
      fireEvent.blur(count);
      expect(count.getAttribute("aria-invalid")).toBe("true");
      expect(pageText(review())).toContain("Bitte eine ganze Zahl ab 0");
    }
    expect(api.reviewStockScene).not.toHaveBeenCalled();
    fireEvent.change(count, { target: { value: " 93 " } });
    expect(count.getAttribute("aria-invalid")).toBeNull();
    fireEvent.keyDown(count, { key: "Enter" });
    await settle();
    expect(api.reviewStockScene).toHaveBeenCalledTimes(1);
    expect(api.reviewStockScene.mock.calls[0][0].review).toMatchObject({
      correctedCount: 93,
    });
  });

  it("clears a count by hand and keeps an unchanged one unsaved", async () => {
    const { api } = await openReview({
      ...SERIES[0],
      review: { correctedCount: 93, reviewedAt: "2026-12-01" },
    });
    const count = input("Von Hand gezählt");
    expect(count.value).toBe("93");
    fireEvent.blur(count);
    await settle();
    expect(api.reviewStockScene).not.toHaveBeenCalled();
    fireEvent.change(count, { target: { value: "" } });
    fireEvent.blur(count);
    await settle();
    expect(api.reviewStockScene.mock.calls[0][0].review).toEqual({
      reviewedAt: expect.any(String),
    });
  });

  it("saves a changed note and says when that fails", async () => {
    const { api } = await openReview(SERIES[0], {
      reviewStockScene: async () => {
        throw new Error("disk full");
      },
    });
    const note = input("Notiz");
    fireEvent.blur(note);
    expect(api.reviewStockScene).not.toHaveBeenCalled();
    fireEvent.change(note, { target: { value: "Schatten " } });
    fireEvent.keyDown(note, { key: "Enter" });
    await settle();
    expect(api.reviewStockScene.mock.calls[0][0].review).toMatchObject({
      note: "Schatten",
    });
    expect(
      screen.getByText("Die Prüfung konnte nicht gespeichert werden"),
    ).toBeTruthy();
    expect(screen.getByText("disk full")).toBeTruthy();
  });
});
