import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import type {
  StockOutlines,
  StockScanProgress,
  StockSceneReview,
  StockSeries,
} from "@shared/stock-series";
import type { ImageryCandidate } from "@shared/imagery-sources";
import type { AnalyzedDealership } from "@shared/types";
import { handCountsFromScenes } from "@shared/review-signals";
import { useAppStore } from "@renderer/store/appStore";

/**
 * The image series of the sites (shared/stock-series.ts) in the renderer:
 * scans run in the main process and push their progress; this store keeps
 * the latest progress per site, so the detail page, the map and a toast
 * show the same scan whichever started it.
 */

interface StockScanState {
  /** Latest progress per site id (current portfolio). */
  progress: Record<string, StockScanProgress>;
  /** Bumped on every progress step of a site: its series has changed. */
  revision: Record<string, number>;
}

export const useStockScanStore = create<StockScanState>(() => ({
  progress: {},
  revision: {},
}));

let subscribed = false;

/** Listens to the main process once; later calls do nothing. */
function subscribe(): void {
  if (subscribed || typeof window === "undefined" || !window.api) return;
  subscribed = true;
  window.api.onStockScanProgress((progress) => {
    if (progress.sessionId !== useAppStore.getState().sessionId) return;
    const before = useStockScanStore.getState().progress[progress.siteId];
    useStockScanStore.setState((s) => ({
      progress: { ...s.progress, [progress.siteId]: progress },
      revision: {
        ...s.revision,
        [progress.siteId]: (s.revision[progress.siteId] ?? 0) + 1,
      },
    }));
    // A scan that counted something feeds the stock range the hail EAL
    // reads, by the rules it always had (newest sharp images).
    const ended =
      progress.state === "done" ||
      (progress.state === "cancelled" && progress.done > 0);
    if (ended && before?.state !== progress.state) {
      void useAppStore
        .getState()
        .refreshStockRange(progress.siteId)
        .catch((error: unknown) =>
          console.error(
            `Stock range update failed (${progress.siteId}):`,
            error,
          ),
        );
      // A recount changes the detector's side of the hand counts.
      void syncHandCounts(progress.siteId);
    }
  });
}

/** The outlines a site's images are counted inside: today's and earlier. */
export function outlinesOf(d: AnalyzedDealership): StockOutlines {
  return {
    current: d.boundary?.polygon ?? null,
    periods: d.boundaryPeriods ?? [],
  };
}

/** Whether a scan of the site runs or waits. */
export function isScanning(progress: StockScanProgress | undefined): boolean {
  return progress?.state === "discovering" || progress?.state === "scanning";
}

/**
 * Starts the scan of a site's archived images (all due, or `keys` only).
 * `images` are added first (the one the map shows), so counting one of
 * them needs no archive lookup. The portfolio is saved first: the series
 * is stored with it.
 */
export async function startStockScan(
  d: AnalyzedDealership,
  keys?: string[],
  images?: ImageryCandidate[],
): Promise<void> {
  subscribe();
  const app = useAppStore.getState();
  if (!app.sessionId) await app.saveSession();
  const sessionId = useAppStore.getState().sessionId;
  if (!sessionId) throw new Error("The portfolio could not be saved.");
  const progress = await window.api.scanStockSeries({
    sessionId,
    siteId: d.id,
    lat: d.lat,
    lon: d.lon,
    outlines: outlinesOf(d),
    parameters: app.parameters,
    ...(keys && keys.length > 0 ? { keys } : {}),
    ...(images && images.length > 0 ? { images } : {}),
  });
  useStockScanStore.setState((s) => ({
    progress: { ...s.progress, [d.id]: progress },
  }));
}

/**
 * Stores the user's review of one image of a site's series (null clears
 * it) and reads the series again.
 */
export async function reviewStockScene(
  siteId: string,
  key: string,
  review: StockSceneReview | null,
): Promise<void> {
  const sessionId = useAppStore.getState().sessionId;
  if (!sessionId) return;
  await window.api.reviewStockScene({ sessionId, siteId, key, review });
  useStockScanStore.setState((s) => ({
    revision: { ...s.revision, [siteId]: (s.revision[siteId] ?? 0) + 1 },
  }));
  await syncHandCounts(siteId);
}

/**
 * Copies the hand counts of a site's series into the site, where the review
 * queue reads them ("deviation from the hand count",
 * shared/review-signals.ts). Logs and gives up on an error: the series
 * stays the source and the next review or scan tries again.
 */
export async function syncHandCounts(siteId: string): Promise<void> {
  const app = useAppStore.getState();
  const d = app.dealerships.find((x) => x.id === siteId);
  if (!d || !app.sessionId) return;
  try {
    const series = await window.api.stockSeries({
      sessionId: app.sessionId,
      siteId,
      lat: d.lat,
      lon: d.lon,
      outlines: outlinesOf(d),
    });
    await useAppStore
      .getState()
      .recordHandCounts(siteId, handCountsFromScenes(siteId, series.scenes));
  } catch (error: unknown) {
    console.error(`Hand count update failed (${siteId}):`, error);
  }
}

export async function cancelStockScan(siteId: string): Promise<void> {
  const sessionId = useAppStore.getState().sessionId;
  if (!sessionId) return;
  await window.api.cancelStockScan({ sessionId, siteId });
}

/**
 * The site's series, read again whenever its scan makes progress or its
 * outlines change. Null until the first answer, without a site, and for a
 * portfolio not saved yet (nothing can have been scanned).
 */
export function useStockSeries(d: AnalyzedDealership | null): {
  series: StockSeries | null;
  loading: boolean;
  progress: StockScanProgress | undefined;
} {
  subscribe();
  const sessionId = useAppStore((s) => s.sessionId);
  const id = d?.id ?? null;
  const lat = d?.lat;
  const lon = d?.lon;
  const revision = useStockScanStore((s) => (id ? (s.revision[id] ?? 0) : 0));
  const progress = useStockScanStore((s) => (id ? s.progress[id] : undefined));
  const polygon = d?.boundary?.polygon ?? null;
  const periods = d?.boundaryPeriods;
  const outlines = useMemo(
    (): StockOutlines => ({ current: polygon, periods: periods ?? [] }),
    [polygon, periods],
  );
  const [series, setSeries] = useState<StockSeries | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!sessionId || !id || lat == null || lon == null) {
      setSeries(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    window.api
      .stockSeries({ sessionId, siteId: id, lat, lon, outlines })
      .then((next) => {
        if (cancelled) return;
        setSeries(next);
        // A scan from before this window opened shows its last state.
        if (next.job && !useStockScanStore.getState().progress[id]) {
          useStockScanStore.setState((s) => ({
            progress: { ...s.progress, [id]: next.job! },
          }));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled)
          console.error("Reading the image series failed:", error);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, id, lat, lon, outlines, revision]);
  return { series, loading, progress };
}

/** A scanned site with its series' images, for the portfolio ranking. */
export interface ScannedSite {
  d: AnalyzedDealership;
  scenes: StockSeries["scenes"];
}

/**
 * The image series of the portfolio's scanned sites (at least one counted
 * image), read again whenever a scan makes progress. Sites are scanned by
 * hand, one at a time, so this reads few series.
 */
export function useScannedSites(dealerships: readonly AnalyzedDealership[]): {
  sites: ScannedSite[];
  loading: boolean;
  failed: boolean;
} {
  subscribe();
  const sessionId = useAppStore((s) => s.sessionId);
  const revision = useStockScanStore((s) => s.revision);
  const [state, setState] = useState<{
    sites: ScannedSite[];
    loading: boolean;
    failed: boolean;
  }>({ sites: [], loading: false, failed: false });
  useEffect(() => {
    if (!sessionId) {
      setState({ sites: [], loading: false, failed: false });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    void (async () => {
      try {
        const ids = new Set(await window.api.scannedStockSites({ sessionId }));
        const sites: ScannedSite[] = [];
        for (const d of dealerships) {
          if (!ids.has(d.id)) continue;
          const series = await window.api.stockSeries({
            sessionId,
            siteId: d.id,
            lat: d.lat,
            lon: d.lon,
            outlines: outlinesOf(d),
          });
          sites.push({ d, scenes: series.scenes });
        }
        if (!cancelled) setState({ sites, loading: false, failed: false });
      } catch (error: unknown) {
        console.error("Reading the scanned sites failed:", error);
        if (!cancelled) setState({ sites: [], loading: false, failed: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, dealerships, revision]);
  return state;
}
