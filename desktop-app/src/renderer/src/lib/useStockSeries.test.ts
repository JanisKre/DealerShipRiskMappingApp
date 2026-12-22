// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { StockScanProgress, StockSeries } from "@shared/stock-series";
import type { AnalyzedDealership } from "@shared/types";
import { useAppStore } from "@renderer/store/appStore";
import { installFakeApi } from "@renderer/test/renderWithProviders";
import {
  startStockScan,
  useStockScanStore,
  useStockSeries,
} from "./useStockSeries";

const site = { id: "a", name: "Autohaus", lat: 51, lon: 13 } as never;
const siteA = site as AnalyzedDealership;

function progress(
  sessionId: string,
  state: StockScanProgress["state"],
  done = 0,
): StockScanProgress {
  return { sessionId, siteId: "a", state, done, total: 3, failed: 0 };
}

let emit: (progress: StockScanProgress) => void = () => {};
let job: StockScanProgress | null = null;
const refreshStockRange = vi.fn(async () => {});
const recordHandCounts = vi.fn(async () => {});

beforeAll(() => {
  installFakeApi({
    onStockScanProgress: ((listener: (p: StockScanProgress) => void) => {
      emit = listener;
      return () => {};
    }) as never,
    scanStockSeries: (async (request: { sessionId: string }) =>
      progress(request.sessionId, "discovering")) as never,
    stockSeries: (async (): Promise<StockSeries> => ({
      scenes: [],
      discoveredAt: null,
      job,
    })) as never,
  });
});

beforeEach(() => {
  job = null;
  refreshStockRange.mockClear();
  recordHandCounts.mockClear();
  useStockScanStore.setState({ progress: {}, revision: {} });
  useAppStore.setState({
    sessionId: "A",
    dealerships: [siteA],
    refreshStockRange,
    recordHandCounts,
  });
});

describe("image series scan across portfolio switches", () => {
  it("settles a scan that ended while another portfolio was open", async () => {
    await startStockScan(siteA);
    emit(progress("A", "scanning", 1));
    expect(useStockScanStore.getState().progress.a?.state).toBe("scanning");

    // Portfolio B shares the site id (a saved state): it shows no scan.
    useAppStore.setState({ sessionId: "B" });
    expect(useStockScanStore.getState().progress.a).toBeUndefined();
    emit(progress("A", "done", 3));
    expect(useStockScanStore.getState().progress.a).toBeUndefined();
    expect(refreshStockRange).not.toHaveBeenCalled();

    useAppStore.setState({ sessionId: "A" });
    await waitFor(() => expect(refreshStockRange).toHaveBeenCalledWith("a"));
    await waitFor(() => expect(recordHandCounts).toHaveBeenCalled());

    // Main's finished job is shown when the site is opened, and the run is
    // not settled a second time.
    job = progress("A", "done", 3);
    const { result } = renderHook(() => useStockSeries(siteA));
    await waitFor(() => expect(result.current.progress?.state).toBe("done"));
    expect(refreshStockRange).toHaveBeenCalledTimes(1);
  });

  it("takes main's ended job over a run the store still shows", async () => {
    useStockScanStore.setState({
      progress: { a: progress("A", "scanning", 1) },
    });
    job = progress("A", "done", 3);
    const { result } = renderHook(() => useStockSeries(siteA));
    await waitFor(() => expect(result.current.progress?.state).toBe("done"));
    expect(refreshStockRange).toHaveBeenCalledWith("a");
  });

  it("shows a job that ended earlier without settling it again", async () => {
    job = progress("A", "done", 3);
    const { result } = renderHook(() => useStockSeries(siteA));
    await waitFor(() => expect(result.current.progress?.state).toBe("done"));
    expect(refreshStockRange).not.toHaveBeenCalled();
  });
});
