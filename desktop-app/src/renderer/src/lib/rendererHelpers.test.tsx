// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LlmStreamChunk, LlmStreamRequest } from "@shared/ipc-schema";
import type {
  ImageryCandidate,
  ImagerySelection,
} from "@shared/imagery-sources";
import type { RadarHailResult } from "@shared/radar-hail";
import type { StockScanProgress, StockSeries } from "@shared/stock-series";
import type { HailHistory, RiskEvidence } from "@shared/types";
import i18n from "@renderer/i18n";
import { useAppStore } from "@renderer/store/appStore";
import {
  AT,
  analysedSite,
  bareSite,
  boundary,
  deferred,
  detection,
  resetAppStore,
  risk,
  watchToasts,
  type ShownToast,
} from "@renderer/test/coreFixtures";
import { installFakeApi } from "@renderer/test/renderWithProviders";
import { isTextEntry } from "./boundaryUndo";
import { runChatLookups, type LookupApi } from "./chatLookups";
import { saveComparisonSnapshot } from "./comparisonSnapshot";
import { contractValueText } from "./contractValue";
import { useDismissedHint } from "./dismissedHints";
import { exportIncludesNotes, useExportIncludesNotes } from "./exportOptions";
import {
  captureDate,
  formatDateTime,
  formatTime,
  isoDate,
  monthName,
} from "./format";
import { imageryDisplayName } from "./imageryFormat";
import { errorReason, notify } from "./notify";
import { notifyReviewed } from "./reviewUndo";
import { useFilteredDealerships } from "./useFilteredDealerships";
import { useLlmStream } from "./useLlmStream";
import {
  cancelStockScan,
  forgetStockScan,
  reviewStockScene,
  startStockScan,
  syncHandCounts,
  useScannedSites,
  useStockScanStore,
  useStockSeries,
} from "./useStockSeries";
import { useWaybackVersionImage } from "./useWaybackVersionImage";

const t = i18n.getFixedT("de");
let toasts: ShownToast[];
beforeEach(async () => {
  await i18n.changeLanguage("de");
  localStorage.clear();
  installFakeApi();
  resetAppStore();
  toasts = watchToasts();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const image = (
  id: string,
  extra: Partial<ImageryCandidate> = {},
): ImageryCandidate => ({
  id,
  kind: "state-dop",
  label: `Luftbild ${id}`,
  capturedAt: "2024-05-01",
  dateSource: "state-flight-index",
  resolutionM: 0.2,
  zoom: 19,
  attribution: "Testamt",
  ...extra,
});
const evidence = (extra: Partial<RiskEvidence> = {}): RiskEvidence => ({
  source: "Testdienst",
  retrievedAt: AT,
  method: "Messung",
  confidence: 0.8,
  fallbackUsed: false,
  limitations: [],
  ...extra,
});

describe("dates as the app writes them", () => {
  it("are as exact as the capture date is known", () => {
    expect(captureDate("2018-07-15", "year")).toBe("2018");
    expect(captureDate("2018-07-01", "month")).toMatch(/^Juli? 2018$/);
    expect(captureDate("2018-07-15", "day")).toBe("15.07.2018");
    expect(captureDate("unbekannt", "month")).toBe("unbekannt");
  });

  it("show a dash for nothing and keep a text that is no date", () => {
    expect(isoDate("")).toBe("–");
    expect(formatDateTime(null)).toBe("–");
    expect(formatDateTime("bald")).toBe("bald");
    expect(formatTime("bald")).toBe("–");
    // Local noon, whatever the time zone of the machine.
    expect(formatTime(new Date(2026, 5, 1, 12, 5))).toBe("12:05");
    expect(monthName(0, "long")).toBe("Januar");
  });
});

describe("messages", () => {
  it("word a blocked and a redirected request", () => {
    expect(errorReason("EGRESS_BLOCKED: example.org")).toMatch(
      /^Anfrage nicht gesendet/,
    );
    expect(errorReason("REDIRECT_REFUSED: example.org")).toMatch(
      /^Der Server leitet auf eine andere Adresse um/,
    );
  });

  it("follow a long step from its start to its end", () => {
    const dismiss = vi.spyOn(toast, "dismiss").mockReturnValue("x");
    const id = notify.progress("Bericht wird erstellt", {
      description: "3 Standorte",
    });
    expect(toasts.at(-1)).toMatchObject({
      kind: "loading",
      title: "Bericht wird erstellt",
      description: "3 Standorte",
    });
    notify.dismiss(id);
    expect(dismiss).toHaveBeenCalledWith(id);
  });

  it("say that copying failed", async () => {
    installFakeApi({
      writeClipboardText: async () => {
        throw new Error("denied");
      },
    });
    await notify.copy("Text", "Kopiert");
    expect(toasts).toMatchObject([
      {
        kind: "error",
        title: "Kopieren fehlgeschlagen",
        description: "denied",
      },
    ]);
  });

  it("lead to the folder of an exported file", () => {
    const api = installFakeApi();
    notify.exported("hailReplay.saved", "/exports/bericht.pdf");
    expect(toasts.at(-1)?.title).toBe("„bericht.pdf“ gespeichert");
    toasts.at(-1)?.action?.onClick();
    expect(api.showExportedFile).toHaveBeenCalledWith("/exports/bericht.pdf");
  });

  it("offer to undo a review, and say when that failed", async () => {
    const undoReview = vi.fn(async () => undefined);
    useAppStore.setState({ undoReview });
    const before = analysedSite("Nord");
    const onUndone = vi.fn();
    notifyReviewed(t, "Geprüft", before, onUndone);
    toasts.at(-1)?.action?.onClick();
    await waitFor(() => expect(onUndone).toHaveBeenCalledOnce());
    expect(undoReview).toHaveBeenCalledWith(before);

    undoReview.mockRejectedValueOnce(new Error("disk full"));
    toasts.at(-1)?.action?.onClick();
    await waitFor(() =>
      expect(toasts.at(-1)).toMatchObject({
        kind: "error",
        title: "Speichern fehlgeschlagen",
      }),
    );
  });
});

describe("the export option for notes", () => {
  it("is off unless the settings say so", async () => {
    installFakeApi({
      getSettings: async () => {
        throw new Error("locked");
      },
    });
    expect(await exportIncludesNotes()).toBe(false);
  });

  it("is stored when it is changed", async () => {
    const api = installFakeApi({
      getSettings: async () => ({ language: "de", exportIncludeNotes: true }),
      setSettings: async () => ({ language: "de", exportIncludeNotes: false }),
    });
    const { result } = renderHook(() => useExportIncludesNotes());
    await waitFor(() => expect(result.current[0]).toBe(true));
    await act(() => result.current[1](false));
    expect(api.setSettings).toHaveBeenCalledWith({ exportIncludeNotes: false });
    expect(result.current[0]).toBe(false);
  });
});

describe("a saved state to compare with", () => {
  it("is a copy under its own name, without anything to resume", async () => {
    const api = installFakeApi({
      saveSession: async () => ({ ok: true, revision: 1 }),
    });
    resetAppStore({
      sessionName: "Bayern",
      dealerships: [analysedSite("Nord")],
      pendingAnalysis: [bareSite("Wartet")],
    });
    const saved = await saveComparisonSnapshot(t);
    expect(saved.name).toMatch(/^Bayern – Stand /);
    const copy = api.saveSession.mock.calls[0][0];
    expect(copy).toMatchObject({
      id: saved.id,
      name: saved.name,
      snapshotOf: "p1",
      dealerships: [{ id: "Nord" }],
    });
    expect(copy.pendingAnalysis).toBeUndefined();
    expect(useAppStore.getState().sessionId).toBe("p1");
  });

  it("saves a portfolio that has no id yet first", async () => {
    const api = installFakeApi({
      saveSession: async () => ({ ok: true, revision: 1 }),
    });
    resetAppStore({ sessionId: null, dealerships: [analysedSite("Nord")] });
    await saveComparisonSnapshot(t);
    const [original, copy] = api.saveSession.mock.calls.map(([s]) => s);
    expect(copy.snapshotOf).toBe(original.id);
  });
});

describe("a streamed AI answer", () => {
  const request: LlmStreamRequest = {
    kind: "chat",
    messages: [{ role: "user", content: "Hallo" }],
  };
  function stream(): {
    hook: { current: ReturnType<typeof useLlmStream> };
    send: (chunk: LlmStreamChunk) => void;
    stop: ReturnType<typeof vi.fn>;
    unmount: () => void;
  } {
    let listener!: (chunk: LlmStreamChunk) => void;
    const stop = vi.fn();
    installFakeApi({
      llmStream: (_request, onChunk) => {
        listener = onChunk;
        return stop;
      },
    });
    const { result, unmount } = renderHook(() => useLlmStream());
    act(() => result.current.start(request));
    return {
      hook: result,
      send: (chunk) => act(() => listener(chunk)),
      stop,
      unmount,
    };
  }

  it("grows token by token and names its model", () => {
    const { hook, send } = stream();
    expect(hook.current.streaming).toBe(true);
    send({ type: "thinking" });
    expect(hook.current.thinking).toBe(true);
    send({ type: "token", token: "Guten " });
    send({ type: "token", token: "Tag" });
    send({ type: "done", model: "test-model" });
    expect(hook.current).toMatchObject({
      text: "Guten Tag",
      streaming: false,
      model: "test-model",
      error: null,
    });
  });

  it("says so when it ends empty or fails", () => {
    const { hook, send } = stream();
    send({ type: "done" });
    expect(hook.current.streaming).toBe(false);
    expect(hook.current.error).toBeTruthy();
    act(() => hook.current.start(request));
    expect(hook.current.error).toBeNull();
    send({ type: "error", message: "overloaded" });
    expect(hook.current).toMatchObject({
      streaming: false,
      error: "overloaded",
    });
  });

  it("is stopped by the user, by a new one and by leaving", () => {
    const { hook, send, stop, unmount } = stream();
    send({ type: "token", token: "Halb" });
    act(() => hook.current.cancel());
    expect(stop).toHaveBeenCalledTimes(1);
    expect(hook.current).toMatchObject({ text: "Halb", streaming: false });
    act(() => hook.current.start(request));
    act(() => hook.current.start(request));
    expect(stop).toHaveBeenCalledTimes(2);
    act(() => hook.current.reset());
    expect(stop).toHaveBeenCalledTimes(3);
    expect(hook.current.text).toBe("");
    act(() => hook.current.start(request));
    unmount();
    expect(stop).toHaveBeenCalledTimes(4);
  });
});

describe("the image of a pinned Wayback version", () => {
  const version = { release: 10, publishedAt: "2022-03-16" };
  const point = { lat: 48.12345, lon: 11.98765, zoom: 18.4 };

  it("is looked up once the map has settled", async () => {
    vi.useFakeTimers();
    const found = image("w", { kind: "esri-wayback" });
    const api = installFakeApi({ waybackImage: async () => found });
    const { result } = renderHook(() =>
      useWaybackVersionImage(version, point, true),
    );
    expect(result.current).toEqual({ image: null, loading: true });
    expect(api.waybackImage).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(api.waybackImage).toHaveBeenCalledWith(48.123, 11.988, 18, version);
    expect(result.current).toEqual({ image: found, loading: false });
  });

  it("drops an answer for another view, and one that failed", async () => {
    vi.useFakeTimers();
    const slow = deferred<ImageryCandidate | null>();
    const api = installFakeApi({ waybackImage: () => slow.promise });
    const { result, rerender } = renderHook(
      ({ zoom }) => useWaybackVersionImage(version, { ...point, zoom }, true),
      { initialProps: { zoom: 18 } },
    );
    await act(() => vi.advanceTimersByTimeAsync(400));
    api.waybackImage.mockRejectedValue(new Error("offline"));
    rerender({ zoom: 17 });
    await act(async () => slow.resolve(image("alt")));
    expect(result.current).toEqual({ image: null, loading: true });
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(result.current).toEqual({ image: null, loading: false });
  });

  it("keeps the image in view when a slower, older answer comes in", async () => {
    vi.useFakeTimers();
    const slow = deferred<ImageryCandidate | null>();
    const api = installFakeApi({ waybackImage: () => slow.promise });
    const { result, rerender } = renderHook(
      ({ zoom }) => useWaybackVersionImage(version, { ...point, zoom }, true),
      { initialProps: { zoom: 18 } },
    );
    await act(() => vi.advanceTimersByTimeAsync(400));
    const current = image("neu");
    api.waybackImage.mockResolvedValue(current);
    rerender({ zoom: 17 });
    await act(() => vi.advanceTimersByTimeAsync(400));
    await act(async () => slow.resolve(image("alt")));
    expect(result.current).toEqual({ image: current, loading: false });
  });
});

describe("a hint the user closed", () => {
  it("stays closed for that portfolio only", () => {
    const { result, rerender } = renderHook(
      ({ id }) => useDismissedHint(id, "model"),
      { initialProps: { id: "p1" } },
    );
    expect(result.current[0]).toBe(false);
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    rerender({ id: "p2" });
    expect(result.current[0]).toBe(false);
    rerender({ id: "p1" });
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
  });
});

describe("small texts and checks", () => {
  it("write contract values with their unit", () => {
    expect(contractValueText(t, "insured", true)).toBe("Bestand");
    expect(contractValueText(t, "insured", false)).toBe("Neugeschäft");
    expect(contractValueText(t, "assetValue", 1_200_000)).toMatch(
      /^1\.200\.000\s€$/,
    );
    expect(contractValueText(t, "declaredVehicles", 1200)).toBe("1200");
    expect(contractValueText(t, "group", "Gruppe A")).toBe("Gruppe A");
    expect(contractValueText(t, "group", undefined)).toBe("–");
  });

  it("name an archived Esri image by its version", () => {
    expect(imageryDisplayName(image("Amt"), t, "de")).toBe("Luftbild Amt");
    expect(
      imageryDisplayName(
        image("w", {
          kind: "esri-wayback",
          wayback: { release: 10, publishedAt: "2022-03-16" },
        }),
        t,
        "de",
      ),
    ).toBe("Esri-Version vom 16.03.2022");
  });

  it("leave undo in a text field to the field", () => {
    expect(isTextEntry(document.createElement("textarea"))).toBe(true);
    expect(isTextEntry(document.createElement("button"))).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });

  it("filter the sites to one accumulation", () => {
    const near = [
      analysedSite("A"),
      analysedSite("B", { lat: 48.001 }),
      analysedSite("Fern", { lat: 53 }),
    ];
    const { result } = renderHook(() => useFilteredDealerships(near));
    expect(result.current).toHaveLength(3);
    act(() =>
      useAppStore.setState((s) => ({
        filters: { ...s.filters, clusterId: "gone" },
      })),
    );
    expect(result.current).toEqual([]);
  });
});

describe("lookups for the chat", () => {
  const nord = analysedSite("Nord", {
    notes: "GEHEIM",
    boundary: boundary({
      provider: "alkis-parcel",
      reviewRequired: true,
      evidence: evidence({
        source: "Katasteramt",
        fallbackUsed: true,
        dataVersion: "7",
        limitations: ["nur Flurstücke"],
      }),
    }),
    detection: detection(10, {
      imagery: {
        mode: "auto",
        chosen: image("alt", { capturedAt: "2022-05-01" }),
        reason: "only-option",
        candidates: [],
        toleranceDays: 0,
        resolvedAt: AT,
      },
    }),
    risk: risk(1000),
  });
  const selection = (candidates: ImageryCandidate[]): ImagerySelection => ({
    mode: "auto",
    chosen: candidates[0],
    reason: "only-option",
    candidates,
    toleranceDays: 0,
    resolvedAt: AT,
  });
  const history: HailHistory = {
    searchRadiusKm: 30,
    stations: [
      {
        stationId: "01234",
        name: "Teststation",
        distanceKm: 4.26,
        firstYear: 1990,
        lastYear: 2025,
        yearsObserved: 30,
        hailDays: 45,
        hailDaysPerYear: 1.5,
        recentHailDates: ["2025-06-01"],
        hailDaysByYear: [],
      },
    ],
    evidence: evidence({ limitations: ["Punktmessung"] }),
  };
  const radar: RadarHailResult = {
    days: [
      {
        date: "2026-06-02",
        hailClass: "large",
        firstAt: AT,
        lastAt: AT,
        distanceKm: 0,
        maxDbz: 61.4,
        steps: 2,
      },
      {
        date: "2026-06-01",
        hailClass: "hail",
        firstAt: AT,
        lastAt: AT,
        distanceKm: 3.14,
        maxDbz: 55,
        steps: 1,
      },
    ],
    archiveFrom: "2026-05-01",
    archiveTo: "2026-06-30",
    steps: 10,
    radiusKm: 5,
    synced: true,
    syncing: false,
    evidence: evidence({ limitations: ["Radar, kein Schaden"] }),
  };
  const api: LookupApi = {
    hailHistory: async () => history,
    radarHail: async () => radar,
    selectImagery: async () => selection([image("neu")]),
  };
  const ask = async (
    tool: "evidence" | "hailHistory" | "radarHail" | "imagery",
    site = nord,
    source = api,
  ): Promise<string> =>
    (await runChatLookups([{ tool, locationId: site.id }], [site], source))
      .results;

  it("name sources, doubts and the image of a count, never notes", async () => {
    const text = await ask("evidence");
    expect(text).toContain("Hail EAL 1000 EUR");
    expect(text).toContain("source osm (alkis-parcel)");
    expect(text).toContain("needs review");
    expect(text).toContain(
      "Luftbild alt, captured 2022-05-01, 0.2 m per pixel",
    );
    expect(text).toContain(
      "Katasteramt, Messung, version 7, confidence 80 %, fallback used. Limitations: nur Flurstücke",
    );
    expect(text).not.toContain("GEHEIM");
  });

  it("do not pass a missing count off as no loss", async () => {
    const text = await ask(
      "evidence",
      analysedSite("Ohne", { detection: undefined, boundary: undefined }),
    );
    expect(text).toContain("do not report it as 0 EUR");
    expect(await ask("evidence", bareSite("Neu"))).toContain(
      "Not analysed yet.",
    );
  });

  it("summarise stations and radar with their limits", async () => {
    expect(await ask("hailHistory")).toContain(
      "Teststation, 4.3 km: 45 hail days in 30 observed years (1990–2025), 1.50 per year; latest 2025-06-01",
    );
    const text = await ask("radarHail");
    expect(text).toContain("2026-06-02: large, over the site, max 61 dBZ");
    expect(text).toContain("2026-06-01: hail, 3.1 km away, max 55 dBZ");
    expect(text).toContain("Limitations: Radar, kein Schaden");
  });

  it("say when nothing was recorded", async () => {
    const empty: LookupApi = {
      ...api,
      hailHistory: async () => ({ ...history, stations: [] }),
      radarHail: async () => ({
        ...radar,
        days: [],
        archiveFrom: null,
        archiveTo: null,
      }),
    };
    expect(await ask("hailHistory", nord, empty)).toContain(
      "No station with enough records.",
    );
    expect(await ask("radarHail", nord, empty)).toContain(
      "local archive empty to empty",
    );
  });

  it("offer a newer image only when one is sharp enough", async () => {
    expect(await ask("imagery")).toContain(
      "A newer image sharp enough for vehicle counting exists: Luftbild neu from 2024-05-01",
    );
    const text = await ask("imagery", nord, {
      ...api,
      selectImagery: async () => selection([image("grob", { resolutionM: 2 })]),
    });
    expect(text).toContain("No newer image sharp enough");
    expect(await ask("imagery", bareSite("Neu"))).toContain(
      "No record of the image the vehicles were counted on.",
    );
  });
});

describe("the image series of a site", () => {
  const progress = (
    state: StockScanProgress["state"],
    siteId = "Nord",
  ): StockScanProgress => ({
    sessionId: "p1",
    siteId,
    state,
    done: 1,
    total: 3,
    failed: 0,
  });
  const empty: StockSeries = { scenes: [], discoveredAt: null, job: null };
  const nord = analysedSite("Nord");

  beforeEach(() => {
    useStockScanStore.setState({ progress: {}, revision: {} });
    resetAppStore({ dealerships: [nord] });
  });

  it("saves a new portfolio before its first scan", async () => {
    const api = installFakeApi({
      saveSession: async () => ({ ok: true, revision: 1 }),
      scanStockSeries: async () => progress("discovering"),
    });
    useAppStore.setState({ sessionId: null });
    await startStockScan(nord, ["scene-1"], [image("neu")]);
    const { sessionId } = useAppStore.getState();
    expect(api.saveSession).toHaveBeenCalledOnce();
    expect(api.scanStockSeries).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId,
        siteId: "Nord",
        keys: ["scene-1"],
        images: [image("neu")],
        outlines: { current: nord.boundary?.polygon, periods: [] },
      }),
    );
    expect(useStockScanStore.getState().progress.Nord.state).toBe(
      "discovering",
    );
  });

  it("does not scan a portfolio that could not be saved", async () => {
    const api = installFakeApi();
    useAppStore.setState({
      sessionId: null,
      saveSession: async () => undefined,
    });
    await expect(startStockScan(nord)).rejects.toThrow("could not be saved");
    expect(api.scanStockSeries).not.toHaveBeenCalled();
  });

  it("stores a review, reads the series again and can stop a scan", async () => {
    const api = installFakeApi({ stockSeries: async () => empty });
    await reviewStockScene("Nord", "scene-1", null);
    expect(api.reviewStockScene).toHaveBeenCalledWith({
      sessionId: "p1",
      siteId: "Nord",
      key: "scene-1",
      review: null,
    });
    expect(useStockScanStore.getState().revision.Nord).toBe(1);
    expect(api.stockSeries).toHaveBeenCalledOnce();
    await cancelStockScan("Nord");
    expect(api.cancelStockScan).toHaveBeenCalledWith({
      sessionId: "p1",
      siteId: "Nord",
    });
    useStockScanStore.setState({ progress: { Nord: progress("done") } });
    forgetStockScan("Nord");
    expect(useStockScanStore.getState()).toMatchObject({
      progress: {},
      revision: { Nord: 2 },
    });
  });

  it("does nothing without a saved portfolio", async () => {
    const api = installFakeApi();
    useAppStore.setState({ sessionId: null });
    await reviewStockScene("Nord", "scene-1", null);
    await cancelStockScan("Nord");
    await syncHandCounts("Nord");
    expect(api.reviewStockScene).not.toHaveBeenCalled();
    expect(api.cancelStockScan).not.toHaveBeenCalled();
    expect(api.stockSeries).not.toHaveBeenCalled();
    const { result } = renderHook(() => useStockSeries(nord));
    expect(result.current).toMatchObject({ series: null, loading: false });
  });

  it("survives a series that cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    installFakeApi({
      stockSeries: async () => {
        throw new Error("locked");
      },
    });
    await syncHandCounts("Nord");
    expect(useAppStore.getState().dealerships[0]).toBe(nord);
    const { result } = renderHook(() => useStockSeries(nord));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.series).toBeNull();
  });

  it("ranks only the sites that were scanned", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sites = [nord, analysedSite("Süd")];
    const api = installFakeApi({
      scannedStockSites: async () => ["Süd"],
      stockSeries: async () => empty,
    });
    const { result } = renderHook(() => useScannedSites(sites));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.sites.map((s) => s.d.id)).toEqual(["Süd"]);
    expect(api.stockSeries).toHaveBeenCalledOnce();

    api.scannedStockSites.mockRejectedValueOnce(new Error("locked"));
    act(() => forgetStockScan("Süd"));
    await waitFor(() => expect(result.current.failed).toBe(true));
    act(() => useAppStore.setState({ sessionId: null }));
    expect(result.current).toEqual({
      sites: [],
      loading: false,
      failed: false,
    });
  });
});
