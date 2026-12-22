import { IPC } from "@shared/ipc-channels";
import {
  cancelStockScan,
  onStockScanProgress,
  resetStockSeries,
  reviewStockScene,
  scannedStockSites,
  startStockScan,
  stockRange,
  stockSceneBoxes,
  stockSeries,
  stockUsedArea,
} from "../../services/imagery/stock-series";
import { handle, mainWindow } from "../handle";

/** Vehicle stock over time: the image series scan, its review and ranges. */
export function registerStockSeriesHandlers(): void {
  // Scan progress goes to the window whichever view started the scan.
  onStockScanProgress((progress) => {
    const window = mainWindow();
    if (window && !window.webContents.isDestroyed()) {
      window.webContents.send(IPC.stockSeriesProgress, progress);
    }
  });
  handle(IPC.stockSeriesScan, (request) => startStockScan(request));
  handle(IPC.stockSeriesCancel, (site) => cancelStockScan(site));
  handle(IPC.stockSeriesReset, (site) => resetStockSeries(site));
  handle(IPC.stockSeriesGet, ({ lat, lon, outlines, ...site }) =>
    stockSeries(site, lat, lon, outlines),
  );
  handle(IPC.stockSeriesBoxes, ({ key, outlines, ...site }) =>
    stockSceneBoxes(site, key, outlines),
  );
  handle(
    IPC.stockSeriesUsedArea,
    ({ lat, lon, outlines, threshold, ...site }) =>
      stockUsedArea(site, lat, lon, outlines, threshold),
  );
  handle(IPC.stockSeriesSites, ({ sessionId }) => scannedStockSites(sessionId));
  handle(IPC.stockSeriesReview, ({ key, review, ...site }) =>
    reviewStockScene(site, key, review),
  );
  handle(IPC.stockSeriesStockRange, ({ boundary, ...site }) =>
    stockRange(site, boundary),
  );
}
