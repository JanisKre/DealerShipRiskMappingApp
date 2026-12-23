import { clipboard } from "electron";
import { DomainError } from "@shared/domain-errors";
import { IPC } from "@shared/ipc-channels";
import type { Session } from "@shared/types";
import { loadSession, loadSessionForReport } from "../../db/sessions.repo";
import { parseCsvWithReport } from "../../services/io/csv.service";
import {
  captureMap,
  exportComparison,
  exportPortfolioFile,
  exportReadonlyView,
  exportReport,
  importPortfolioFile,
  selectSites,
} from "../../services/io/export.service";
import {
  exportAsIfHistory,
  exportHailEvent,
} from "../../services/io/event-export.service";
import {
  rememberExport,
  showExportInFolder,
} from "../../services/io/exported-files";
import {
  exportCombinedLocationReport,
  exportLocationReport,
  exportLocationReports,
  type LocationReportInput,
} from "../../services/io/location-report.service";
import { getSettings } from "../../services/core/settings.service";
import { reportStockSeries } from "../../services/imagery/stock-series";
import { parseXlsxIsolated } from "../../services/io/xlsx-import.service";
import { handle } from "../handle";

/**
 * A saved portfolio for an export; refused when it is not stored. Reports,
 * the read-only view and the comparison read no vehicle boxes or earlier
 * outlines, so they take the slim load; the portfolio file is whole.
 */
function storedSession(id: string, whole = false): Session {
  const session = whole ? loadSession(id) : loadSessionForReport(id);
  if (!session)
    throw new DomainError(
      "PORTFOLIO_NOT_SAVED",
      "The portfolio to export is not saved.",
    );
  return session;
}

/**
 * Files in and out: portfolio import (CSV, Excel, portfolio file), reports
 * and exports, the map capture, "show in folder" and the clipboard.
 */
export function registerFileHandlers(): void {
  handle(IPC.parseCsv, ({ content, overrides }) =>
    parseCsvWithReport(content, overrides),
  );
  // Read in a separate process: a crafted workbook cannot hang the app.
  handle(IPC.parseXlsx, ({ base64, overrides, sheet }) =>
    parseXlsxIsolated(base64, overrides, sheet),
  );

  // Exports read the saved portfolio; the window saves before it asks.
  handle(
    IPC.exportPortfolioFile,
    async ({ sessionId, locale, includeNotes, siteIds }) => ({
      path: rememberExport(
        await exportPortfolioFile(storedSession(sessionId, true), locale, {
          includeNotes,
          siteIds,
        }),
      ),
    }),
  );
  handle(IPC.importPortfolioFile, (request) =>
    importPortfolioFile(request?.locale),
  );
  handle(
    IPC.exportReport,
    async ({ sessionId, format, locale, includeNotes, siteIds }) => {
      const { session, portfolio } = selectSites(
        storedSession(sessionId),
        siteIds,
      );
      return {
        path: rememberExport(
          await exportReport(
            session,
            format,
            locale,
            getSettings().decisions?.thresholds,
            {
              includeNotes,
              portfolio,
              author: getSettings().editorShortName,
            },
          ),
        ),
      };
    },
  );
  handle(IPC.exportComparison, async ({ currentId, baselineId, locale }) => ({
    path: rememberExport(
      await exportComparison(
        storedSession(currentId),
        storedSession(baselineId),
        locale,
      ),
    ),
  }));
  handle(
    IPC.exportHailEvent,
    async ({ sessionId, event, format, locale, ...options }) => ({
      path: rememberExport(
        await exportHailEvent(
          storedSession(sessionId),
          event,
          options,
          format,
          locale,
        ),
      ),
    }),
  );
  handle(
    IPC.exportAsIfHistory,
    async ({ sessionId, radiusKm, siteIds, format, locale }) => ({
      path: rememberExport(
        await exportAsIfHistory(
          storedSession(sessionId),
          radiusKm,
          siteIds,
          format,
          locale,
        ),
      ),
    }),
  );
  handle(IPC.exportLocationReports, async (request) => {
    const inputs = request.items.map((item) => ({
      ...item,
      locale: request.locale,
      includeNotes: request.includeNotes,
      sessionId: request.sessionId,
      parameters: request.parameters,
      thresholds: getSettings().decisions?.thresholds,
    }));
    const seriesFor = (
      input: LocationReportInput,
    ): ReturnType<typeof reportStockSeries> | null =>
      input.sessionId
        ? reportStockSeries(input.sessionId, input.dealership)
        : null;
    if (request.combined) {
      const combined = await exportCombinedLocationReport(inputs, seriesFor);
      return {
        path: rememberExport(combined?.file ?? null),
        count: combined?.count ?? 0,
      };
    }
    const result = await exportLocationReports(inputs, seriesFor);
    return {
      path: rememberExport(result?.folder ?? null),
      count: result?.count ?? 0,
    };
  });
  handle(IPC.exportLocationReport, async (input) => ({
    path: rememberExport(
      await exportLocationReport(
        { ...input, thresholds: getSettings().decisions?.thresholds },
        input.sessionId
          ? reportStockSeries(input.sessionId, input.dealership)
          : null,
      ),
    ),
  }));
  handle(IPC.exportReadonlyView, async ({ sessionId, locale, siteIds }) => {
    const { session, portfolio } = selectSites(
      storedSession(sessionId),
      siteIds,
    );
    return {
      path: rememberExport(
        await exportReadonlyView(session, locale, portfolio, {
          author: getSettings().editorShortName,
          thresholds: getSettings().decisions?.thresholds,
        }),
      ),
    };
  });

  handle(IPC.mapCapture, async ({ rect, mode, locale }) => {
    const result = await captureMap(rect, mode, locale);
    rememberExport(result.path);
    return result;
  });
  handle(IPC.showExportedFile, ({ path }) => ({
    ok: showExportInFolder(path),
  }));
  handle(IPC.clipboardWriteText, ({ text }) => {
    clipboard.writeText(text);
    return { ok: true };
  });
}
