import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  session,
} from "electron";
import { join } from "path";
import { z } from "zod";
import { IPC } from "@shared/ipc-channels";
import {
  ipcRequest,
  ipcResponse,
  type IpcRequest,
  type IpcResponse,
  LlmStreamEnvelopeSchema,
  LlmStreamRequestSchema,
  DealerDirectoryRefreshEnvelopeSchema,
  ModelDownloadEnvelopeSchema,
  OllamaPullEnvelopeSchema,
  StreamCancelSchema,
  type DealerDirectoryChunk,
  type LlmStreamChunk,
  type ModelDownloadChunk,
  type OllamaPullChunk,
} from "@shared/ipc-schema";
import {
  analyzeDealership,
  recountVehicles,
  sweepVehiclesOnImage,
} from "../services/analyze.service";
import { analysisJobs } from "../services/analysis-jobs";
import { scoreSites } from "../services/recompute.service";
import { AnalysisJobEventSchema } from "@shared/analysis-job";
import type { Session } from "@shared/types";
import {
  AGENT_PROMPT_IDS,
  explainStream,
  draftScenario,
  extractQuestionnaireAnswers,
  planChatTools,
  proposeReviewOrder,
  suggestColumnMapping,
  translatePortfolioQuery,
  writeEvidenceMemo,
} from "../services/llm-agents.service";
import { closeDb } from "../db/database";
import { clearAiLog, getAiLogEntry, listAiLog } from "../db/ai-log.repo";
import { withAiFeature, withAiSite } from "../services/ai-log.service";
import { captureAiModel } from "../services/llm-client";
import { cancelLlmRequest, withCancellable } from "../services/llm-cancel";
import { suggestAddressRepairs } from "../services/address-repair.service";
import { exportAiLog } from "../services/ai-log-export.service";
import {
  agentGatewayStatus,
  answerAgentCommand,
  copyGatewaySetup,
  rotateAgentGatewayToken,
  syncAgentGateway,
} from "../services/agent-gateway/gateway.service";
import {
  listMcpServerTools,
  mcpChatLookup,
} from "../services/mcp-client.service";
import { boundaryOpinion, checkSite } from "../services/site-check.service";
import {
  answerSiteQuestions,
  currentEngine,
  engineTarget,
  localDecisionModels,
  testDecisionEngine,
} from "../services/decision.service";
import { isLocalEngine } from "@shared/decision-engines";
import { scheduleDataReset } from "../services/data-reset.service";
import { exportDiagnostics } from "../services/diagnostics.service";
import { createBackup, requestRestore } from "../services/backup.service";
import { getPolicyStatus } from "../services/policy.service";
import { clearGeocodingCache } from "../services/geocoding.service";
import {
  checkForUpdates,
  downloadUpdate,
  getUpdateStatus,
  installUpdate,
} from "../services/update.service";
import {
  checkDealerDirectoryUpdate,
  dealerDirectoryStatus,
  refreshDealerDirectory,
} from "../services/dealer-directory.service";
import { detectBoundary } from "../services/boundary.service";
import { isModelAvailable, modelsDir } from "../services/detection.service";
import {
  downloadModel,
  MODEL_DOWNLOAD_URL,
  MODEL_INSTALL_FILENAME,
  ModelDownloadUnavailableError,
} from "../services/model.service";
import {
  exportPortfolioFile,
  exportReport,
  exportReadonlyView,
  exportComparison,
  selectSites,
  importPortfolioFile,
  captureMap,
} from "../services/export.service";
import { geocode } from "../services/geocoding.service";
import {
  exportLocationReport,
  exportCombinedLocationReport,
  exportLocationReports,
  type LocationReportInput,
} from "../services/location-report.service";
import { rememberExport, showExportInFolder } from "../services/exported-files";
import { getHailZoneOverlay } from "../services/hail-zone-overlay/overlay.service";
import { buildingOverlayAt } from "../services/detection/roof-mask.service";
import { getOsmDetails } from "../services/osmDetails.service";
import {
  parcelsAround,
  parcelsForAddress,
} from "../services/parcel-picker.service";
import { getHailHistory } from "../services/hail-history/hail-history.service";
import { radarHailAt } from "../services/hail-history/radar-hail.service";
import {
  deleteImportedEvent,
  hailEventDetail,
  importFootprint,
  listHailEvents,
  loadHistoricDay,
  saveScenario,
} from "../services/hail-history/hail-events.service";
import {
  asIfHistory,
  suggestHistoricDays,
} from "../services/hail-history/as-if-history.service";
import { placesAutocomplete } from "../services/places.service";
import { parseCsvWithReport } from "../services/csv.service";
import { parseXlsxIsolated } from "../services/xlsx-import.service";
import { resolveNatCat, testNatCatConnector } from "../services/natcat.service";
import {
  classifyChatIntent,
  generateDashboardSurface,
  detectLocalRuntimes,
  listLlmModels,
  portfolioChatStream,
  testLlmConnection,
} from "../services/llm.service";
import {
  getGgufFiles,
  searchGgufModels,
} from "../services/huggingface.service";
import {
  OllamaUnreachableError,
  pullOllamaModel,
} from "../services/ollama.service";
import { scoreRisk } from "../services/risk.service";
import {
  getSettings,
  deleteLlmApiKey,
  deleteNatCatApiKey,
  setDecisionApiKey,
  setLlmApiKey,
  setMcpServerToken,
  setNatCatApiKey,
  setSettings,
  setWeatherApiKey,
} from "../services/settings.service";
import { prefetchContextImagery } from "../services/tiles.service";
import { configureCustomOverpass } from "../services/boundary/overpass-client";
import { fetchWeather } from "../services/weather.service";
import { selectImageryForView } from "../services/imagery-source.service";
import { testCustomImagery } from "../services/custom-imagery.service";
import {
  WAYBACK_QUICK_METADATA_MS,
  waybackSiteHistory,
  waybackTimeline,
  waybackVersionImage,
} from "../services/wayback.service";
import {
  cancelStockScan,
  onStockScanProgress,
  reportStockSeries,
  reviewStockScene,
  scannedStockSites,
  startStockScan,
  stockRange,
  stockSceneBoxes,
  stockSeries,
  stockUsedArea,
} from "../services/stock-series";
import {
  deleteSession,
  listSessions,
  loadSession,
  saveSession,
  saveSessionChanges,
} from "../db/sessions.repo";
import {
  deleteConversation,
  listConversations,
  loadConversation,
  saveConversation,
} from "../db/conversations.repo";
import {
  deleteDashboard,
  listDashboards,
  loadDashboard,
  saveDashboard,
} from "../db/dashboards.repo";
import { rendererFlushed } from "../close-flush";
import { isAppRendererUrl } from "../app-protocol";

/**
 * Registers all IPC handlers. Each handler validates its input at the
 * boundary with the associated Zod schema before service code runs.
 */

/** Channels answered over invoke: a request and a response schema each. */
type InvokeChannel = keyof typeof ipcRequest & keyof typeof ipcResponse;

/**
 * A handler must return the channel's response type: a service whose result
 * drifts from `ipcResponse` fails the typecheck here, not in the renderer.
 */
type Handler<K extends InvokeChannel> = (
  input: IpcRequest[K],
) => IpcResponse[K] | Promise<IpcResponse[K]>;

type MainWindowProvider = () => BrowserWindow | null;
let mainWindowProvider: MainWindowProvider = () => null;

/**
 * A message counts only from the main window's top frame while it shows
 * the app's own page: not from an embedded frame, and not after the
 * window was somehow navigated elsewhere.
 */
/** A saved portfolio for an export; refused when it is not stored. */
function storedSession(id: string): Session {
  const session = loadSession(id);
  if (!session) throw new Error("The portfolio to export is not saved.");
  return session;
}

function isTrustedSender(event: {
  sender: Electron.WebContents;
  senderFrame: Electron.WebFrameMain | null;
}): boolean {
  if (BrowserWindow.fromWebContents(event.sender) !== mainWindowProvider())
    return false;
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) return false;
  const devUrl = app.isPackaged
    ? undefined
    : process.env["ELECTRON_RENDERER_URL"];
  return isAppRendererUrl(frame.url, devUrl);
}

/**
 * The request schemas typed per channel. Checked key by key here, so a
 * generic handler gets its parsed input without a cast.
 */
const requestSchemas: { [K in InvokeChannel]: z.ZodType<IpcRequest[K]> } =
  ipcRequest;

/**
 * Checks a handler's result against the channel's response schema and logs
 * a structured error on a mismatch. It never throws and never changes the
 * result: a response that drifted from its schema is a bug to fix, not a
 * reason to fail the user's action. The handler types already enforce the
 * shape at compile time; this catches what types cannot (a service that
 * casts, `NaN` where a finite number is required, a string too long).
 */
export function checkIpcResponse(
  channel: InvokeChannel,
  result: unknown,
): boolean {
  const checked = ipcResponse[channel].safeParse(result);
  if (checked.success) return true;
  console.error("IPC response does not match its schema", {
    event: "ipc-response-mismatch",
    channel,
    issues: checked.error.issues.slice(0, 10).map((issue) => ({
      path: issue.path.map(String).join("."),
      code: issue.code,
      message: issue.message,
    })),
  });
  return false;
}

/**
 * Response checks run in development builds and in tests, not in a
 * packaged build: they would parse every response a second time (whole
 * portfolios, detection boxes) for a check that only logs, and the types
 * already hold the shape. Tests and daily development surface a drift.
 */
function shouldCheckResponses(): boolean {
  return !app.isPackaged;
}

function handle<K extends InvokeChannel>(channel: K, fn: Handler<K>): void {
  const schema = requestSchemas[channel];
  ipcMain.handle(channel, async (event, rawInput) => {
    if (!isTrustedSender(event)) throw new Error("Rejected IPC sender");
    const parsed = schema.parse(rawInput);
    // AI requests made while handling this call are filed under the channel.
    const result = await withAiFeature(channel, () => fn(parsed));
    if (shouldCheckResponses()) checkIpcResponse(channel, result);
    return result;
  });
}

export function registerIpcHandlers(getMainWindow: MainWindowProvider): void {
  mainWindowProvider = getMainWindow;
  handle(IPC.parseCsv, ({ content, overrides }) =>
    parseCsvWithReport(content, overrides),
  );
  // Read in a separate process: a crafted workbook cannot hang the app.
  handle(IPC.parseXlsx, ({ base64, overrides }) =>
    parseXlsxIsolated(base64, overrides),
  );
  handle(IPC.geocode, ({ query, name }) => geocode(query, name));
  handle(IPC.placesAutocomplete, ({ query, near }) =>
    placesAutocomplete(query, near),
  );
  handle(IPC.detectBoundary, ({ lat, lon, name, address, parameters }) =>
    detectBoundary(lat, lon, name, address, parameters),
  );
  handle(IPC.parcelsAround, ({ lat, lon }) => parcelsAround(lat, lon));
  handle(IPC.parcelsForAddress, ({ address, lat, lon, siteAddress }) =>
    parcelsForAddress(address, {
      lat,
      lon,
      ...(siteAddress ? { address: siteAddress } : {}),
    }),
  );
  handle(IPC.osmDetails, ({ lat, lon, name, address }) =>
    getOsmDetails(lat, lon, name, address),
  );
  handle(IPC.detectVehicles, ({ lat, lon, boundary, parameters, wayback }) =>
    recountVehicles(lat, lon, boundary, parameters, wayback),
  );
  // Scan progress goes to the window whichever view started the scan.
  onStockScanProgress((progress) => {
    const window = mainWindowProvider();
    if (window && !window.webContents.isDestroyed()) {
      window.webContents.send(IPC.stockSeriesProgress, progress);
    }
  });
  handle(IPC.stockSeriesScan, (request) => startStockScan(request));
  handle(IPC.stockSeriesCancel, (site) => cancelStockScan(site));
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
  handle(
    IPC.detectVehiclesSweep,
    ({ lat, lon, boundary, parameters, wayback }) =>
      sweepVehiclesOnImage(lat, lon, boundary, parameters, wayback),
  );
  handle(IPC.fetchWeather, ({ lat, lon }) => fetchWeather(lat, lon));
  handle(IPC.hailHistory, ({ lat, lon }) => getHailHistory(lat, lon));
  handle(IPC.radarHail, ({ lat, lon }) => radarHailAt(lat, lon));
  handle(IPC.hailEventsList, () => listHailEvents());
  handle(IPC.hailEventsGet, ({ id }) => hailEventDetail(id));
  handle(IPC.hailEventsImport, ({ name, content }) =>
    importFootprint(content, name),
  );
  handle(IPC.hailEventsDelete, ({ id }) => deleteImportedEvent(id));
  handle(IPC.hailEventsLoadHistoric, ({ day }) => loadHistoricDay(day));
  handle(IPC.hailEventsAsIf, (request) => asIfHistory(request));
  handle(IPC.hailEventsSuggestDays, ({ sites }) => suggestHistoricDays(sites));
  handle(IPC.hailEventsSave, ({ name, source, cells }) =>
    saveScenario(name, source, cells),
  );
  handle(
    IPC.scoreRisk,
    ({
      lat,
      lon,
      assetValue,
      detection,
      boundary,
      parameters,
      natCat,
      hailZone,
    }) =>
      scoreRisk(
        lat,
        lon,
        assetValue,
        detection,
        boundary,
        hailZone,
        parameters,
        natCat,
      ),
  );
  handle(
    IPC.resolveNatCat,
    async ({ lat, lon }) => (await resolveNatCat(lat, lon)) ?? null,
  );
  handle(IPC.testNatCatConnector, ({ provider }) =>
    testNatCatConnector(provider),
  );
  handle(IPC.analyzeDealership, ({ dealership, parameters }) =>
    analyzeDealership(dealership, parameters),
  );
  handle(IPC.scoreSites, async ({ sites, parameters }) => ({
    results: await scoreSites(sites, parameters),
  }));
  // Batch analysis job: its events go to the window, checked against the
  // push schema (a result that does not fit fails its site in the queue).
  analysisJobs.onEvent((event) => {
    const window = mainWindowProvider();
    if (!window || window.webContents.isDestroyed()) return;
    const checked = AnalysisJobEventSchema.safeParse(event);
    if (!checked.success) {
      console.error("Analysis job event does not match its schema");
      return;
    }
    window.webContents.send(IPC.analysisJobEvent, checked.data);
  });
  handle(IPC.analysisJobStart, (request) => analysisJobs.start(request));
  handle(IPC.analysisJobCancel, ({ jobId }) => analysisJobs.cancel(jobId));
  handle(IPC.analysisJobParameters, ({ jobId, parameters }) =>
    analysisJobs.setParameters(jobId, parameters),
  );
  handle(IPC.analysisJobAck, ({ jobId, ids }) =>
    analysisJobs.acknowledge(jobId, ids),
  );
  handle(IPC.analysisJobAttach, ({ sessionId }) =>
    analysisJobs.attach(sessionId),
  );

  handle(IPC.listSessions, () => listSessions());
  handle(IPC.loadSession, ({ id }) => loadSession(id));
  handle(IPC.saveSession, ({ session }) => ({
    ok: true,
    ...saveSession(session),
  }));
  handle(IPC.saveSessionChanges, (changes) => saveSessionChanges(changes));
  handle(IPC.deleteSession, ({ id }) => {
    deleteSession(id);
    return { ok: true };
  });

  handle(IPC.listConversations, () => listConversations());
  handle(IPC.loadConversation, ({ id }) => loadConversation(id));
  handle(IPC.saveConversation, ({ conversation }) => {
    saveConversation(conversation);
    return { ok: true };
  });
  handle(IPC.deleteConversation, ({ id }) => {
    deleteConversation(id);
    return { ok: true };
  });

  handle(IPC.llmChatIntent, async ({ message, dashboardTitle }) => ({
    intent: await classifyChatIntent(message, dashboardTitle),
  }));
  handle(IPC.llmReviewPlan, ({ items }) => proposeReviewOrder(items));
  handle(IPC.llmScenarioDraft, ({ description, fallbackName }) =>
    draftScenario(description, fallbackName),
  );
  handle(IPC.llmChatTools, async ({ question, locations, selectedId }) => ({
    calls: await planChatTools(question, locations, selectedId),
  }));
  handle(IPC.llmColumnMapping, ({ columns, requestId }) =>
    withCancellable(requestId, (signal) =>
      suggestColumnMapping(columns, signal),
    ),
  );
  handle(IPC.llmAddressRepair, ({ rows, consentOrigin, requestId }) =>
    withCancellable(requestId, (signal) =>
      suggestAddressRepairs(rows, consentOrigin, signal),
    ),
  );
  handle(IPC.llmDashboardSurface, ({ prompt, current, context }) =>
    generateDashboardSurface(prompt, current, context),
  );
  handle(IPC.listDashboards, () => listDashboards());
  handle(IPC.loadDashboard, ({ id }) => loadDashboard(id));
  handle(IPC.saveDashboard, ({ dashboard }) => {
    saveDashboard(dashboard);
    return { ok: true };
  });
  handle(IPC.deleteDashboard, ({ id }) => {
    deleteDashboard(id);
    return { ok: true };
  });

  // Exports read the saved portfolio; the window saves before it asks.
  handle(IPC.exportPortfolioFile, async ({ sessionId, locale }) => ({
    path: rememberExport(
      await exportPortfolioFile(storedSession(sessionId), locale),
    ),
  }));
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
            { includeNotes, portfolio },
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
  handle(IPC.exportLocationReports, async (request) => {
    const inputs = request.items.map((item) => ({
      ...item,
      locale: request.locale,
      includeNotes: request.includeNotes,
      sessionId: request.sessionId,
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
        input,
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
        await exportReadonlyView(session, locale, portfolio),
      ),
    };
  });

  handle(IPC.llmTestConnection, () => testLlmConnection());
  handle(IPC.llmListModels, () => listLlmModels());
  handle(IPC.llmDetectLocal, () => detectLocalRuntimes());
  handle(IPC.hfSearchModels, ({ query, sort }) =>
    searchGgufModels(query, sort),
  );
  handle(IPC.hfModelFiles, ({ repoId }) => getGgufFiles(repoId));

  handle(IPC.getSettings, () => getSettings());
  handle(IPC.setSettings, ({ settings }) => {
    const saved = setSettings(settings);
    configureCustomOverpass(saved.overpassUrl);
    if (settings.agentGateway !== undefined) void syncAgentGateway();
    return saved;
  });
  handle(IPC.setLlmApiKey, ({ provider, apiKey }) => {
    setLlmApiKey(provider, apiKey);
    return { ok: true };
  });
  handle(IPC.deleteLlmApiKey, ({ provider }) => {
    deleteLlmApiKey(provider);
    return { ok: true };
  });
  handle(IPC.setNatCatApiKey, ({ provider, apiKey }) => {
    setNatCatApiKey(provider, apiKey);
    return { ok: true };
  });
  handle(IPC.deleteNatCatApiKey, ({ provider }) => {
    deleteNatCatApiKey(provider);
    return { ok: true };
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
  handle(IPC.imagerySelect, ({ lat, lon, zoom }) =>
    selectImageryForView(lat, lon, zoom),
  );
  handle(IPC.imageryTestCustom, ({ point }) => testCustomImagery(point));
  handle(IPC.imageryTimeline, ({ lat, lon, zoom, quick, site }) => {
    const within = quick ? WAYBACK_QUICK_METADATA_MS : undefined;
    return site
      ? waybackSiteHistory(lat, lon, within)
      : waybackTimeline(lat, lon, zoom, undefined, within);
  });
  handle(IPC.imageryWaybackImage, ({ lat, lon, zoom, version }) =>
    waybackVersionImage(version, lat, lon, zoom),
  );
  handle(IPC.imageryPrefetch, ({ lat, lon }) => {
    prefetchContextImagery(lat, lon);
    return null;
  });

  handle(IPC.modelStatus, () => ({
    available: isModelAvailable(),
    installDir: join(modelsDir(), MODEL_INSTALL_FILENAME),
    downloadConfigured: MODEL_DOWNLOAD_URL.length > 0,
  }));

  handle(IPC.hailZoneOverlay, () => getHailZoneOverlay());
  handle(IPC.buildingOverlay, (request) => buildingOverlayAt(request));

  handle(IPC.dealerDirectoryStatus, () => dealerDirectoryStatus());
  handle(IPC.dealerDirectoryUpdate, () => checkDealerDirectoryUpdate());

  handle(IPC.updateStatus, () => getUpdateStatus());
  handle(IPC.updateCheck, () => checkForUpdates());
  handle(IPC.appFlushDone, () => {
    rendererFlushed();
    return { ok: true };
  });
  handle(IPC.updateDownload, () => downloadUpdate());
  handle(IPC.updateInstall, () => ({ ok: installUpdate() }));

  handle(IPC.diagnosticsExport, async () => ({
    path: await exportDiagnostics(mainWindowProvider()),
  }));
  handle(IPC.dataResetAll, async () => {
    // The window is untrusted: the main process asks once more itself, in
    // a native dialog the page cannot click or fake.
    if (!(await confirmDataReset(mainWindowProvider()))) return { ok: false };
    // The files go on the next start, before anything opens them (see
    // data-reset.service.ts); Chromium's own storage is cleared right away.
    scheduleDataReset(app.getPath("userData"));
    await session.defaultSession.clearStorageData();
    await session.defaultSession.clearCache();
    console.warn("Deleting all local data on restart, as requested.");
    setTimeout(() => {
      closeDb();
      app.relaunch();
      app.exit(0);
    }, 200);
    return { ok: true };
  });

  handle(IPC.policyGet, () => getPolicyStatus());
  handle(IPC.backupCreate, async () => ({
    path: rememberExport(await createBackup(mainWindowProvider())),
  }));
  // The main process asks once more in a native dialog (backup.service.ts).
  handle(IPC.backupRestore, () => requestRestore(mainWindowProvider()));
  handle(IPC.geocodingCacheClear, () => ({ removed: clearGeocodingCache() }));
  handle(IPC.weatherSetApiKey, ({ apiKey }) => {
    setWeatherApiKey(apiKey);
    return { ok: true };
  });

  handle(IPC.aiLogList, ({ offset }) => listAiLog(offset));
  handle(IPC.aiLogGet, ({ id }) => getAiLogEntry(id));
  handle(IPC.aiLogClear, () => {
    clearAiLog();
    return { ok: true };
  });
  handle(IPC.aiLogExport, async (request) => ({
    path: rememberExport(
      await exportAiLog(mainWindowProvider(), request?.format ?? "json"),
    ),
  }));

  handle(IPC.gatewayStatus, () => agentGatewayStatus());
  handle(IPC.gatewayRotateToken, () => rotateAgentGatewayToken());
  handle(IPC.gatewayCopySetup, ({ text }) => ({ ok: copyGatewaySetup(text) }));
  handle(IPC.agentCommandResult, ({ id, result }) => ({
    ok: answerAgentCommand(id, result),
  }));

  handle(IPC.mcpServerTools, ({ serverId }) => listMcpServerTools(serverId));
  handle(IPC.mcpSetServerToken, ({ serverId, token }) => {
    // A token belongs to a server the user connected.
    if (!(getSettings().mcpServers ?? []).some((s) => s.id === serverId))
      throw new Error("Unknown MCP server");
    setMcpServerToken(serverId, token);
    return { ok: true };
  });
  handle(IPC.mcpChatLookup, ({ question }) => mcpChatLookup(question));

  handle(IPC.llmSiteCheck, ({ siteId, lat, lon, boundary, history }) =>
    withAiSite(siteId, () => checkSite(lat, lon, boundary, history)),
  );
  handle(IPC.llmBoundaryOpinion, ({ siteId, lat, lon, boundary }) =>
    withAiSite(siteId, () => boundaryOpinion(lat, lon, boundary)),
  );
  handle(IPC.decisionsAnswer, ({ siteId, lat, lon, boundary, engine }) =>
    withAiSite(siteId, () => answerSiteQuestions(lat, lon, boundary, engine)),
  );
  handle(IPC.decisionsTest, ({ engine }) => testDecisionEngine(engine));
  handle(IPC.decisionsEngine, () => {
    const settings = getSettings();
    let engine: ReturnType<typeof currentEngine> | null;
    try {
      engine = currentEngine();
    } catch {
      engine = null;
    }
    if (!engine) return { engine: null, model: "", local: false };
    let model = "";
    try {
      model = engineTarget(engine).model;
    } catch {
      // Not set up completely; the section says so when it runs.
    }
    return {
      engine,
      model,
      local: isLocalEngine(engine, {
        llmProvider: settings.llm?.provider ?? null,
        systemoneBaseUrl: settings.decisions?.systemoneBaseUrl,
      }),
    };
  });
  handle(IPC.decisionsLocalModels, () => localDecisionModels());
  handle(IPC.decisionsSetKey, ({ kind, key }) => {
    setDecisionApiKey(kind, key);
    return { ok: true };
  });
  // The model is returned so an adopted text can name it.
  handle(IPC.llmEvidenceMemo, async ({ dealership, parameters, requestId }) => {
    const { result, model } = await captureAiModel(() =>
      withCancellable(requestId, (signal) =>
        writeEvidenceMemo(dealership, parameters, signal),
      ),
    );
    return {
      ...result,
      ...(model ? { model } : {}),
      // Stored with a commentary taken into the site report.
      promptId: AGENT_PROMPT_IDS.evidenceMemo,
    };
  });
  handle(
    IPC.llmQuestionnaireAnswers,
    async ({ siteId, questions, reply, requestId }) => {
      const { result, model } = await captureAiModel(() =>
        withAiSite(siteId, () =>
          withCancellable(requestId, (signal) =>
            extractQuestionnaireAnswers(questions, reply, signal),
          ),
        ),
      );
      return { answers: result, ...(model ? { model } : {}) };
    },
  );
  handle(IPC.llmPortfolioQuery, async ({ question, context, requestId }) => ({
    query: await withCancellable(requestId, (signal) =>
      translatePortfolioQuery(question, context, signal),
    ),
  }));
  handle(IPC.llmCancel, ({ requestId }) => ({
    ok: cancelLlmRequest(requestId),
  }));

  registerLlmStreaming();
  registerModelDownload();
  registerOllamaPull();
  registerDealerDirectoryRefresh();
}

const DATA_RESET_TEXT = {
  de: {
    message: "Alle lokalen Daten löschen?",
    detail:
      "Portfolios, Chats, Dashboards, Einstellungen, gespeicherte API-Schlüssel, Caches und Protokolle werden gelöscht, die App startet neu. Das lässt sich nicht rückgängig machen.",
    buttons: ["Abbrechen", "Alles löschen"],
  },
  en: {
    message: "Delete all local data?",
    detail:
      "Portfolios, chats, dashboards, settings, saved API keys, caches and logs are deleted and the app restarts. This cannot be undone.",
    buttons: ["Cancel", "Delete everything"],
  },
  fr: {
    message: "Supprimer toutes les données locales ?",
    detail:
      "Les portefeuilles, conversations, tableaux de bord, paramètres, clés API enregistrées, caches et journaux sont supprimés et l’application redémarre. Action irréversible.",
    buttons: ["Annuler", "Tout supprimer"],
  },
} as const;

/** Native confirmation of "delete all data"; Cancel is the default. */
async function confirmDataReset(win: BrowserWindow | null): Promise<boolean> {
  let language: keyof typeof DATA_RESET_TEXT = "en";
  try {
    const chosen = getSettings().language;
    if (chosen === "de" || chosen === "fr") language = chosen;
  } catch {
    // Unreadable settings: ask in English.
  }
  const text = DATA_RESET_TEXT[language];
  const options = {
    type: "warning" as const,
    message: text.message,
    detail: text.detail,
    buttons: [...text.buttons],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const { response } = win
    ? await dialog.showMessageBox(win, options)
    : await dialog.showMessageBox(options);
  return response === 1;
}

/**
 * Overture dealer directory download — same send/receive pattern as
 * `model:download`: `dealerDirectory:refresh` starts, progress/result come
 * over `dealerDirectory:refresh:<streamId>`, `…:cancel` aborts it.
 */
function registerDealerDirectoryRefresh(): void {
  const active = new Map<string, AbortController>();

  ipcMain.on(IPC.dealerDirectoryRefresh, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = DealerDirectoryRefreshEnvelopeSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId } = parsed.data;
    const channel = `${IPC.dealerDirectoryRefresh}:${streamId}`;
    const controller = new AbortController();
    active.set(streamId, controller);

    const send = (chunk: DealerDirectoryChunk): void => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, chunk);
    };

    refreshDealerDirectory(
      (progress) => send({ type: "progress", ...progress }),
      controller.signal,
    )
      .then((status) => send({ type: "done", status }))
      .catch((err: unknown) =>
        send({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        }),
      )
      .finally(() => {
        active.delete(streamId);
      });
  });

  ipcMain.on(IPC.dealerDirectoryRefreshCancel, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = StreamCancelSchema.safeParse(raw);
    if (!parsed.success) return;
    active.get(parsed.data.streamId)?.abort();
    active.delete(parsed.data.streamId);
  });
}

/**
 * Local model install — same send/receive pattern as `model:download`:
 * `ollama:pull` starts, progress/result come over `ollama:pull:<streamId>`,
 * `ollama:pull:cancel` aborts it. The model reference is validated against
 * the `hf.co/<owner>/<repo>:<quant>` pattern before anything is sent.
 */
function registerOllamaPull(): void {
  const active = new Map<string, AbortController>();

  ipcMain.on(IPC.ollamaPull, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = OllamaPullEnvelopeSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId, model } = parsed.data;
    const channel = `${IPC.ollamaPull}:${streamId}`;
    const controller = new AbortController();
    active.set(streamId, controller);

    const send = (chunk: OllamaPullChunk): void => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, chunk);
    };

    pullOllamaModel(model, send, controller.signal)
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        send({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
          code: err instanceof OllamaUnreachableError ? "unreachable" : "error",
        });
      })
      .finally(() => {
        active.delete(streamId);
      });
  });

  ipcMain.on(IPC.ollamaPullCancel, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = StreamCancelSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId } = parsed.data;
    active.get(streamId)?.abort();
    active.delete(streamId);
  });
}

/**
 * Streaming LLM does NOT run over invoke, but over a send/receive pattern:
 * the renderer sends `llm:stream` with `{ streamId, req }`; the main process streams
 * chunks back over `llm:stream:<streamId>` and finishes with `done`/`error`.
 * `llm:stream:cancel` aborts a running stream via AbortController.
 */
function registerLlmStreaming(): void {
  const active = new Map<string, AbortController>();

  ipcMain.on(IPC.llmStream, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsedEnvelope = LlmStreamEnvelopeSchema.safeParse(raw);
    if (!parsedEnvelope.success) {
      // A request the schema refuses (too long, say) still gets an answer:
      // without one the window waited on a spinner that never ended.
      const streamId = (raw as { streamId?: unknown } | null)?.streamId;
      if (typeof streamId === "string" && /^[\w-]{1,64}$/.test(streamId)) {
        event.sender.send(`${IPC.llmStream}:${streamId}`, {
          type: "error",
          message:
            "The request could not be sent: it is too long or incomplete.",
        } satisfies LlmStreamChunk);
      }
      return;
    }
    const { streamId, req: parsed } = parsedEnvelope.data;
    const channel = `${IPC.llmStream}:${streamId}`;
    const controller = new AbortController();
    active.set(streamId, controller);

    const send = (chunk: LlmStreamChunk): void => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, chunk);
    };

    void withAiFeature(`${IPC.llmStream}:${parsed.kind}`, () =>
      runStream(parsed, controller.signal, send),
    )
      .catch((err: unknown) => {
        send({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => {
        active.delete(streamId);
      });
  });

  ipcMain.on(`${IPC.llmStream}:cancel`, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = StreamCancelSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId } = parsed.data;
    active.get(streamId)?.abort();
    active.delete(streamId);
  });
}

/** Executes a stream request and pushes chunks via `send`. */
async function runStream(
  req: z.infer<typeof LlmStreamRequestSchema>,
  signal: AbortSignal,
  send: (chunk: LlmStreamChunk) => void,
): Promise<void> {
  const stream =
    req.kind === "chat"
      ? portfolioChatStream(
          req.messages,
          req.sessionContext,
          signal,
          req.toolResults,
        )
      : explainStream(req.topic, req.facts, signal, req.siteId);
  // Read by hand: the stream's return value names the model that answered.
  for (;;) {
    const step = await stream.next();
    if (step.done) {
      const model = step.value?.model;
      send({ type: "done", ...(model ? { model } : {}) });
      return;
    }
    send({ type: "token", token: step.value });
  }
}

/**
 * Model download for the installation wizard — same send/receive pattern
 * as `llm:stream`: `model:download` starts, progress/result come over
 * `model:download:<streamId>`, `model:download:cancel` aborts it.
 */
function registerModelDownload(): void {
  const active = new Map<string, AbortController>();

  ipcMain.on(IPC.modelDownload, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = ModelDownloadEnvelopeSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId } = parsed.data;
    const channel = `${IPC.modelDownload}:${streamId}`;
    const controller = new AbortController();
    active.set(streamId, controller);

    const send = (chunk: ModelDownloadChunk): void => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, chunk);
    };

    downloadModel(
      (receivedBytes, totalBytes) =>
        send({ type: "progress", receivedBytes, totalBytes }),
      controller.signal,
    )
      .then(() => send({ type: "done" }))
      .catch((err: unknown) => {
        if (err instanceof ModelDownloadUnavailableError) {
          send({ type: "unavailable" });
        } else {
          send({
            type: "error",
            message: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .finally(() => {
        active.delete(streamId);
      });
  });

  ipcMain.on(`${IPC.modelDownload}:cancel`, (event, raw: unknown) => {
    if (!isTrustedSender(event)) return;
    const parsed = StreamCancelSchema.safeParse(raw);
    if (!parsed.success) return;
    const { streamId } = parsed.data;
    active.get(streamId)?.abort();
    active.delete(streamId);
  });
}
