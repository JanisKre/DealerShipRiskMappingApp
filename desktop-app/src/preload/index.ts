import { contextBridge, ipcRenderer } from "electron";
import { IPC } from "@shared/ipc-channels";
import type { HailProgress } from "@shared/hail-engine/contract";
import type { AgentCommandRequest } from "@shared/agent-control";
import type { ProxyAuthPush } from "@shared/proxy-auth";
import type { AnalysisJobEvent } from "@shared/analysis-job";
import type { InstallableModelId } from "@shared/model-catalog";
import type {
  DealerDirectoryChunk,
  IpcRequest,
  IpcResponse,
  LlmStreamChunk,
  LlmStreamRequest,
  ModelDownloadChunk,
  OllamaPullChunk,
  UpdateStatus,
} from "@shared/ipc-schema";

/**
 * Exposes a typed, whitelisted API to the renderer. The renderer gets no
 * direct ipcRenderer access — only these methods.
 */
const api = {
  parseCsv: (
    content: string,
    overrides?: IpcRequest["csv:parse"]["overrides"],
  ): Promise<IpcResponse["csv:parse"]> =>
    ipcRenderer.invoke(IPC.parseCsv, {
      content,
      overrides,
    } satisfies IpcRequest["csv:parse"]),

  parseXlsx: (
    base64: string,
    overrides?: IpcRequest["xlsx:parse"]["overrides"],
    sheet?: IpcRequest["xlsx:parse"]["sheet"],
  ): Promise<IpcResponse["xlsx:parse"]> =>
    ipcRenderer.invoke(IPC.parseXlsx, {
      base64,
      overrides,
      sheet,
    } satisfies IpcRequest["xlsx:parse"]),

  geocode: (
    query: string,
    name?: string,
  ): Promise<IpcResponse["geocode:search"]> =>
    ipcRenderer.invoke(IPC.geocode, {
      query,
      ...(name ? { name } : {}),
    } satisfies IpcRequest["geocode:search"]),

  placesAutocomplete: (
    query: string,
    near?: IpcRequest["places:autocomplete"]["near"],
  ): Promise<IpcResponse["places:autocomplete"]> =>
    ipcRenderer.invoke(IPC.placesAutocomplete, {
      query,
      near,
    } satisfies IpcRequest["places:autocomplete"]),

  detectBoundary: (
    lat: number,
    lon: number,
    name?: string,
    address?: string,
    parameters?: IpcRequest["boundary:detect"]["parameters"],
  ): Promise<IpcResponse["boundary:detect"]> =>
    ipcRenderer.invoke(IPC.detectBoundary, {
      lat,
      lon,
      name,
      address,
      parameters,
    } satisfies IpcRequest["boundary:detect"]),

  detectVehicles: (
    lat: number,
    lon: number,
    boundary?: IpcRequest["detect:vehicles"]["boundary"],
    parameters?: IpcRequest["detect:vehicles"]["parameters"],
    wayback?: IpcRequest["detect:vehicles"]["wayback"],
    capture?: IpcRequest["detect:vehicles"]["capture"],
  ): Promise<IpcResponse["detect:vehicles"]> =>
    ipcRenderer.invoke(IPC.detectVehicles, {
      lat,
      lon,
      boundary,
      parameters,
      wayback,
      capture,
    } satisfies IpcRequest["detect:vehicles"]),

  /** Starts (queues) the scan of a site's archived images. */
  scanStockSeries: (
    request: IpcRequest["stockSeries:scan"],
  ): Promise<IpcResponse["stockSeries:scan"]> =>
    ipcRenderer.invoke(IPC.stockSeriesScan, request),
  /** Stops a site's scan after the image being counted. */
  cancelStockScan: (
    request: IpcRequest["stockSeries:cancel"],
  ): Promise<IpcResponse["stockSeries:cancel"]> =>
    ipcRenderer.invoke(IPC.stockSeriesCancel, request),
  /** Removes a site's image series and its reviews (the site moved). */
  resetStockSeries: (
    request: IpcRequest["stockSeries:reset"],
  ): Promise<IpcResponse["stockSeries:reset"]> =>
    ipcRenderer.invoke(IPC.stockSeriesReset, request),
  /** The site's image series with each image's count on the lot. */
  stockSeries: (
    request: IpcRequest["stockSeries:get"],
  ): Promise<IpcResponse["stockSeries:get"]> =>
    ipcRenderer.invoke(IPC.stockSeriesGet, request),
  /** One image's vehicles on the lot at every threshold, for the map. */
  stockSceneBoxes: (
    request: IpcRequest["stockSeries:boxes"],
  ): Promise<IpcResponse["stockSeries:boxes"]> =>
    ipcRenderer.invoke(IPC.stockSeriesBoxes, request),
  /** Where vehicles stood on the lot over the series' orthophotos. */
  stockUsedArea: (
    request: IpcRequest["stockSeries:usedArea"],
  ): Promise<IpcResponse["stockSeries:usedArea"]> =>
    ipcRenderer.invoke(IPC.stockSeriesUsedArea, request),
  /** Ids of the portfolio's sites with at least one counted image. */
  scannedStockSites: (
    request: IpcRequest["stockSeries:sites"],
  ): Promise<IpcResponse["stockSeries:sites"]> =>
    ipcRenderer.invoke(IPC.stockSeriesSites, request),
  /** Stores the user's review of one image (excluded, counted by hand). */
  reviewStockScene: (
    request: IpcRequest["stockSeries:review"],
  ): Promise<IpcResponse["stockSeries:review"]> =>
    ipcRenderer.invoke(IPC.stockSeriesReview, request),
  /** The stock range the hail EAL reads, from the series' counted images. */
  stockRangeFromSeries: (
    request: IpcRequest["stockSeries:stockRange"],
  ): Promise<IpcResponse["stockSeries:stockRange"]> =>
    ipcRenderer.invoke(IPC.stockSeriesStockRange, request),
  /** Calls `onProgress` on every step of any scan; returns the unsubscribe. */
  onStockScanProgress: (
    onProgress: (progress: IpcResponse["stockSeries:scan"]) => void,
  ): (() => void) => {
    const listener = (
      _e: unknown,
      progress: IpcResponse["stockSeries:scan"],
    ): void => onProgress(progress);
    ipcRenderer.on(IPC.stockSeriesProgress, listener);
    return () => {
      ipcRenderer.removeListener(IPC.stockSeriesProgress, listener);
    };
  },

  /** One image at every detection threshold, for the map's preview. */
  sweepVehiclesOnImage: (
    lat: number,
    lon: number,
    boundary?: IpcRequest["detect:vehiclesSweep"]["boundary"],
    parameters?: IpcRequest["detect:vehiclesSweep"]["parameters"],
    wayback?: IpcRequest["detect:vehiclesSweep"]["wayback"],
    capture?: IpcRequest["detect:vehiclesSweep"]["capture"],
  ): Promise<IpcResponse["detect:vehiclesSweep"]> =>
    ipcRenderer.invoke(IPC.detectVehiclesSweep, {
      lat,
      lon,
      boundary,
      parameters,
      wayback,
      capture,
    } satisfies IpcRequest["detect:vehiclesSweep"]),

  parcelsAround: (
    lat: number,
    lon: number,
  ): Promise<IpcResponse["parcels:around"]> =>
    ipcRenderer.invoke(IPC.parcelsAround, {
      lat,
      lon,
    } satisfies IpcRequest["parcels:around"]),

  parcelsForAddress: (
    address: string,
    lat: number,
    lon: number,
    siteAddress?: string,
  ): Promise<IpcResponse["parcels:forAddress"]> =>
    ipcRenderer.invoke(IPC.parcelsForAddress, {
      address,
      lat,
      lon,
      ...(siteAddress ? { siteAddress } : {}),
    } satisfies IpcRequest["parcels:forAddress"]),

  getOsmDetails: (
    lat: number,
    lon: number,
    name?: string,
    address?: string,
  ): Promise<IpcResponse["osm:details"]> =>
    ipcRenderer.invoke(IPC.osmDetails, {
      lat,
      lon,
      name,
      address,
    } satisfies IpcRequest["osm:details"]),

  hailHistory: (
    lat: number,
    lon: number,
  ): Promise<IpcResponse["hail:history"]> =>
    ipcRenderer.invoke(IPC.hailHistory, {
      lat,
      lon,
    } satisfies IpcRequest["hail:history"]),

  radarHail: (lat: number, lon: number): Promise<IpcResponse["hail:radar"]> =>
    ipcRenderer.invoke(IPC.radarHail, {
      lat,
      lon,
    } satisfies IpcRequest["hail:radar"]),

  hailEventsList: (): Promise<IpcResponse["hailEvents:list"]> =>
    ipcRenderer.invoke(IPC.hailEventsList),

  hailEventsGet: (id: string): Promise<IpcResponse["hailEvents:get"]> =>
    ipcRenderer.invoke(IPC.hailEventsGet, {
      id,
    } satisfies IpcRequest["hailEvents:get"]),

  hailEventsImport: (
    name: string,
    content: string,
  ): Promise<IpcResponse["hailEvents:import"]> =>
    ipcRenderer.invoke(IPC.hailEventsImport, {
      name,
      content,
    } satisfies IpcRequest["hailEvents:import"]),

  hailEventsDelete: (id: string): Promise<IpcResponse["hailEvents:delete"]> =>
    ipcRenderer.invoke(IPC.hailEventsDelete, {
      id,
    } satisfies IpcRequest["hailEvents:delete"]),

  hailEventsLoadHistoric: (
    day: string,
  ): Promise<IpcResponse["hailEvents:loadHistoric"]> =>
    ipcRenderer.invoke(IPC.hailEventsLoadHistoric, {
      day,
    } satisfies IpcRequest["hailEvents:loadHistoric"]),

  hailEventsSave: (
    request: IpcRequest["hailEvents:save"],
  ): Promise<IpcResponse["hailEvents:save"]> =>
    ipcRenderer.invoke(IPC.hailEventsSave, request),

  hailEventsAsIf: (
    request: IpcRequest["hailEvents:asIf"],
  ): Promise<IpcResponse["hailEvents:asIf"]> =>
    ipcRenderer.invoke(IPC.hailEventsAsIf, request),

  hailEventsSuggestDays: (
    sites: IpcRequest["hailEvents:suggestDays"]["sites"],
  ): Promise<IpcResponse["hailEvents:suggestDays"]> =>
    ipcRenderer.invoke(IPC.hailEventsSuggestDays, {
      sites,
    } satisfies IpcRequest["hailEvents:suggestDays"]),

  hailModelStatus: (): Promise<IpcResponse["hailModel:status"]> =>
    ipcRenderer.invoke(IPC.hailModelStatus),
  hailModelInstall: (): Promise<IpcResponse["hailModel:install"]> =>
    ipcRenderer.invoke(IPC.hailModelInstall),
  hailModelRemove: (): Promise<IpcResponse["hailModel:remove"]> =>
    ipcRenderer.invoke(IPC.hailModelRemove),
  hailModelPortfolio: (
    sites: IpcRequest["hailModel:portfolio"]["sites"],
  ): Promise<IpcResponse["hailModel:portfolio"]> =>
    ipcRenderer.invoke(IPC.hailModelPortfolio, {
      sites,
    } satisfies IpcRequest["hailModel:portfolio"]),
  hailModelAssess: (
    request: IpcRequest["hailModel:assess"],
  ): Promise<IpcResponse["hailModel:assess"]> =>
    ipcRenderer.invoke(IPC.hailModelAssess, request),
  /** Calls `onProgress` while sites are simulated; returns the unsubscribe. */
  onHailModelProgress: (
    onProgress: (progress: HailProgress) => void,
  ): (() => void) => {
    const listener = (_e: unknown, progress: HailProgress): void =>
      onProgress(progress);
    ipcRenderer.on(IPC.hailModelProgress, listener);
    return () => {
      ipcRenderer.removeListener(IPC.hailModelProgress, listener);
    };
  },

  fetchWeather: (
    lat: number,
    lon: number,
  ): Promise<IpcResponse["weather:fetch"]> =>
    ipcRenderer.invoke(IPC.fetchWeather, {
      lat,
      lon,
    } satisfies IpcRequest["weather:fetch"]),

  scoreRisk: (
    lat: number,
    lon: number,
    assetValue?: number,
    detection?: IpcRequest["risk:score"]["detection"],
    boundary?: IpcRequest["risk:score"]["boundary"],
    parameters?: IpcRequest["risk:score"]["parameters"],
    natCat?: IpcRequest["risk:score"]["natCat"],
    hailZone?: IpcRequest["risk:score"]["hailZone"],
    hailPostalCode?: IpcRequest["risk:score"]["hailPostalCode"],
    terms?: IpcRequest["risk:score"]["terms"],
  ): Promise<IpcResponse["risk:score"]> =>
    ipcRenderer.invoke(IPC.scoreRisk, {
      lat,
      lon,
      assetValue,
      detection,
      boundary,
      parameters,
      natCat,
      hailZone,
      hailPostalCode,
      terms,
    } satisfies IpcRequest["risk:score"]),

  /** Re-resolves the hail source chosen in the settings for one location. */
  resolveNatCat: (
    lat: number,
    lon: number,
  ): Promise<IpcResponse["natcat:resolve"]> =>
    ipcRenderer.invoke(IPC.resolveNatCat, {
      lat,
      lon,
    } satisfies IpcRequest["natcat:resolve"]),

  testNatCatConnector: (
    provider: IpcRequest["natcat:testConnector"]["provider"],
  ): Promise<IpcResponse["natcat:testConnector"]> =>
    ipcRenderer.invoke(IPC.testNatCatConnector, {
      provider,
    } satisfies IpcRequest["natcat:testConnector"]),

  analyzeDealership: (
    dealership: IpcRequest["analyze:dealership"]["dealership"],
    parameters?: IpcRequest["analyze:dealership"]["parameters"],
    sessionId?: IpcRequest["analyze:dealership"]["sessionId"],
  ): Promise<IpcResponse["analyze:dealership"]> =>
    ipcRenderer.invoke(IPC.analyzeDealership, {
      dealership,
      parameters,
      ...(sessionId ? { sessionId } : {}),
    } satisfies IpcRequest["analyze:dealership"]),

  /** Scores many sites in one call (counts and areas, no geometry). */
  scoreSites: (
    request: IpcRequest["risk:scoreSites"],
  ): Promise<IpcResponse["risk:scoreSites"]> =>
    ipcRenderer.invoke(
      IPC.scoreSites,
      request satisfies IpcRequest["risk:scoreSites"],
    ),

  /** Starts a batch analysis in main, or adds sites to the running one. */
  startAnalysisJob: (
    request: IpcRequest["analysisJob:start"],
  ): Promise<IpcResponse["analysisJob:start"]> =>
    ipcRenderer.invoke(
      IPC.analysisJobStart,
      request satisfies IpcRequest["analysisJob:start"],
    ),
  /** Stops the job; the sites in flight are aborted. */
  cancelAnalysisJob: (
    jobId: string,
  ): Promise<IpcResponse["analysisJob:cancel"]> =>
    ipcRenderer.invoke(IPC.analysisJobCancel, {
      jobId,
    } satisfies IpcRequest["analysisJob:cancel"]),
  /** New parameters for the sites the job has not started yet. */
  setAnalysisJobParameters: (
    jobId: string,
    parameters: IpcRequest["analysisJob:parameters"]["parameters"],
  ): Promise<IpcResponse["analysisJob:parameters"]> =>
    ipcRenderer.invoke(IPC.analysisJobParameters, {
      jobId,
      parameters,
    } satisfies IpcRequest["analysisJob:parameters"]),
  /** These outcomes are stored in the portfolio; main drops them. */
  acknowledgeAnalysisJob: (
    jobId: string,
    ids: string[],
  ): Promise<IpcResponse["analysisJob:ack"]> =>
    ipcRenderer.invoke(IPC.analysisJobAck, {
      jobId,
      ids,
    } satisfies IpcRequest["analysisJob:ack"]),
  /** The session's job and the outcomes not stored yet (after a load). */
  attachAnalysisJob: (
    sessionId: string,
  ): Promise<IpcResponse["analysisJob:attach"]> =>
    ipcRenderer.invoke(IPC.analysisJobAttach, {
      sessionId,
    } satisfies IpcRequest["analysisJob:attach"]),
  /** Calls `onEvent` on every change of any analysis job; returns the unsubscribe. */
  onAnalysisJobEvent: (
    onEvent: (event: AnalysisJobEvent) => void,
  ): (() => void) => {
    const listener = (_e: unknown, event: AnalysisJobEvent): void =>
      onEvent(event);
    ipcRenderer.on(IPC.analysisJobEvent, listener);
    return () => {
      ipcRenderer.removeListener(IPC.analysisJobEvent, listener);
    };
  },

  listSessions: (): Promise<IpcResponse["sessions:list"]> =>
    ipcRenderer.invoke(IPC.listSessions),

  loadSession: (id: string): Promise<IpcResponse["sessions:load"]> =>
    ipcRenderer.invoke(IPC.loadSession, {
      id,
    } satisfies IpcRequest["sessions:load"]),

  saveSession: (
    session: IpcRequest["sessions:save"]["session"],
  ): Promise<IpcResponse["sessions:save"]> =>
    ipcRenderer.invoke(IPC.saveSession, {
      session,
    } satisfies IpcRequest["sessions:save"]),

  saveSessionChanges: (
    changes: IpcRequest["sessions:saveChanges"],
  ): Promise<IpcResponse["sessions:saveChanges"]> =>
    ipcRenderer.invoke(
      IPC.saveSessionChanges,
      changes satisfies IpcRequest["sessions:saveChanges"],
    ),

  deleteSession: (id: string): Promise<IpcResponse["sessions:delete"]> =>
    ipcRenderer.invoke(IPC.deleteSession, {
      id,
    } satisfies IpcRequest["sessions:delete"]),

  listConversations: (): Promise<IpcResponse["conversations:list"]> =>
    ipcRenderer.invoke(IPC.listConversations),

  loadConversation: (id: string): Promise<IpcResponse["conversations:load"]> =>
    ipcRenderer.invoke(IPC.loadConversation, {
      id,
    } satisfies IpcRequest["conversations:load"]),

  saveConversation: (
    conversation: IpcRequest["conversations:save"]["conversation"],
  ): Promise<IpcResponse["conversations:save"]> =>
    ipcRenderer.invoke(IPC.saveConversation, {
      conversation,
    } satisfies IpcRequest["conversations:save"]),

  deleteConversation: (
    id: string,
  ): Promise<IpcResponse["conversations:delete"]> =>
    ipcRenderer.invoke(IPC.deleteConversation, {
      id,
    } satisfies IpcRequest["conversations:delete"]),

  classifyChatIntent: (
    request: IpcRequest["llm:chatIntent"],
  ): Promise<IpcResponse["llm:chatIntent"]> =>
    ipcRenderer.invoke(
      IPC.llmChatIntent,
      request satisfies IpcRequest["llm:chatIntent"],
    ),

  /** Optional AI draft of a hailstorm scenario from one sentence. */
  draftScenario: (
    request: IpcRequest["llm:scenarioDraft"],
  ): Promise<IpcResponse["llm:scenarioDraft"]> =>
    ipcRenderer.invoke(
      IPC.llmScenarioDraft,
      request satisfies IpcRequest["llm:scenarioDraft"],
    ),

  /** Optional AI choice of read-only lookups before a chat answer. */
  planChatTools: (
    request: IpcRequest["llm:chatTools"],
  ): Promise<IpcResponse["llm:chatTools"]> =>
    ipcRenderer.invoke(
      IPC.llmChatTools,
      request satisfies IpcRequest["llm:chatTools"],
    ),

  /** Optional AI suggestion for unused import columns (names and hints only). */
  suggestColumnMapping: (
    request: IpcRequest["llm:columnMapping"],
  ): Promise<IpcResponse["llm:columnMapping"]> =>
    ipcRenderer.invoke(
      IPC.llmColumnMapping,
      request satisfies IpcRequest["llm:columnMapping"],
    ),

  /**
   * Optional AI addresses for import rows the geocoder did not find (address
   * text only; a cloud provider needs `consentOrigin`, the run's opt-in).
   */
  suggestAddressRepairs: (
    request: IpcRequest["llm:addressRepair"],
  ): Promise<IpcResponse["llm:addressRepair"]> =>
    ipcRenderer.invoke(
      IPC.llmAddressRepair,
      request satisfies IpcRequest["llm:addressRepair"],
    ),

  /** Optional AI order for the review queue (the fixed queue always works). */
  proposeReviewOrder: (
    request: IpcRequest["llm:reviewPlan"],
  ): Promise<IpcResponse["llm:reviewPlan"]> =>
    ipcRenderer.invoke(
      IPC.llmReviewPlan,
      request satisfies IpcRequest["llm:reviewPlan"],
    ),

  generateDashboard: (
    request: IpcRequest["llm:dashboardSurface"],
  ): Promise<IpcResponse["llm:dashboardSurface"]> =>
    ipcRenderer.invoke(
      IPC.llmDashboardSurface,
      request satisfies IpcRequest["llm:dashboardSurface"],
    ),

  listDashboards: (): Promise<IpcResponse["dashboards:list"]> =>
    ipcRenderer.invoke(IPC.listDashboards),

  loadDashboard: (id: string): Promise<IpcResponse["dashboards:load"]> =>
    ipcRenderer.invoke(IPC.loadDashboard, {
      id,
    } satisfies IpcRequest["dashboards:load"]),

  saveDashboard: (
    dashboard: IpcRequest["dashboards:save"]["dashboard"],
  ): Promise<IpcResponse["dashboards:save"]> =>
    ipcRenderer.invoke(IPC.saveDashboard, {
      dashboard,
    } satisfies IpcRequest["dashboards:save"]),

  deleteDashboard: (id: string): Promise<IpcResponse["dashboards:delete"]> =>
    ipcRenderer.invoke(IPC.deleteDashboard, {
      id,
    } satisfies IpcRequest["dashboards:delete"]),

  /**
   * Exports the saved portfolio `sessionId` (save it first), or the sites
   * `siteIds` of it; notes only with `includeNotes`.
   */
  exportPortfolioFile: (
    sessionId: string,
    locale?: IpcRequest["portfolio:export"]["locale"],
    options?: Pick<IpcRequest["portfolio:export"], "includeNotes" | "siteIds">,
  ): Promise<IpcResponse["portfolio:export"]> =>
    ipcRenderer.invoke(IPC.exportPortfolioFile, {
      sessionId,
      locale,
      ...options,
    } satisfies IpcRequest["portfolio:export"]),

  importPortfolioFile: (
    locale?: NonNullable<IpcRequest["portfolio:import"]>["locale"],
  ): Promise<IpcResponse["portfolio:import"]> =>
    ipcRenderer.invoke(IPC.importPortfolioFile, {
      locale,
    } satisfies IpcRequest["portfolio:import"]),

  /** Reveals a file this run exported (main refuses any other path). */
  showExportedFile: (path: string): Promise<IpcResponse["file:showExported"]> =>
    ipcRenderer.invoke(IPC.showExportedFile, {
      path,
    } satisfies IpcRequest["file:showExported"]),

  /** Report of the saved portfolio `sessionId`, or of the sites `siteIds`. */
  exportReport: (
    sessionId: string,
    format: IpcRequest["report:export"]["format"],
    locale?: IpcRequest["report:export"]["locale"],
    options?: Pick<IpcRequest["report:export"], "includeNotes" | "siteIds">,
  ): Promise<IpcResponse["report:export"]> =>
    ipcRenderer.invoke(IPC.exportReport, {
      sessionId,
      format,
      locale,
      ...options,
    } satisfies IpcRequest["report:export"]),

  /** The comparison with a baseline portfolio as an Excel workbook. */
  exportComparison: (
    request: IpcRequest["report:comparison"],
  ): Promise<IpcResponse["report:comparison"]> =>
    ipcRenderer.invoke(
      IPC.exportComparison,
      request satisfies IpcRequest["report:comparison"],
    ),

  /** The locations a hail event reached, as Excel or CSV. */
  exportHailEvent: (
    request: IpcRequest["report:hailEvent"],
  ): Promise<IpcResponse["report:hailEvent"]> =>
    ipcRenderer.invoke(
      IPC.exportHailEvent,
      request satisfies IpcRequest["report:hailEvent"],
    ),

  /** The as-if history per storm day, as Excel or CSV. */
  exportAsIfHistory: (
    request: IpcRequest["report:asIfHistory"],
  ): Promise<IpcResponse["report:asIfHistory"]> =>
    ipcRenderer.invoke(
      IPC.exportAsIfHistory,
      request satisfies IpcRequest["report:asIfHistory"],
    ),

  /** One site report per selected site, into a folder the user picks. */
  exportLocationReports: (
    request: IpcRequest["report:locations"],
  ): Promise<IpcResponse["report:locations"]> =>
    ipcRenderer.invoke(
      IPC.exportLocationReports,
      request satisfies IpcRequest["report:locations"],
    ),

  exportLocationReport: (
    request: IpcRequest["report:location"],
  ): Promise<IpcResponse["report:location"]> =>
    ipcRenderer.invoke(
      IPC.exportLocationReport,
      request satisfies IpcRequest["report:location"],
    ),

  exportReadonlyView: (
    sessionId: string,
    locale?: IpcRequest["report:readonlyView"]["locale"],
    siteIds?: IpcRequest["report:readonlyView"]["siteIds"],
  ): Promise<IpcResponse["report:readonlyView"]> =>
    ipcRenderer.invoke(IPC.exportReadonlyView, {
      sessionId,
      locale,
      ...(siteIds ? { siteIds } : {}),
    } satisfies IpcRequest["report:readonlyView"]),

  /**
   * Starts an LLM stream. The main process sends chunks over a dedicated
   * response channel `llm:stream:<id>`. Returns a `stop()` function that
   * removes the listener (abort/cleanup). `onChunk` receives every chunk
   * immediately.
   */
  llmStream: (
    req: LlmStreamRequest,
    onChunk: (chunk: LlmStreamChunk) => void,
  ): (() => void) => {
    const streamId = globalThis.crypto.randomUUID();
    const responseChannel = `${IPC.llmStream}:${streamId}`;
    const listener = (_e: unknown, chunk: LlmStreamChunk): void =>
      onChunk(chunk);
    ipcRenderer.on(responseChannel, listener);
    ipcRenderer.send(IPC.llmStream, { streamId, req });
    return () => {
      ipcRenderer.removeListener(responseChannel, listener);
      ipcRenderer.send(`${IPC.llmStream}:cancel`, { streamId });
    };
  },

  /** Minimal request with the saved LLM configuration. */
  testLlmConnection: (): Promise<IpcResponse["llm:testConnection"]> =>
    ipcRenderer.invoke(IPC.llmTestConnection),

  /** Live model list of the configured provider. */
  listLlmModels: (): Promise<IpcResponse["llm:listModels"]> =>
    ipcRenderer.invoke(IPC.llmListModels),

  /** Which local runtimes (Ollama, LM Studio, llama.cpp) are running. */
  detectLocalRuntimes: (): Promise<IpcResponse["llm:detectLocal"]> =>
    ipcRenderer.invoke(IPC.llmDetectLocal),

  searchHfModels: (
    query: string,
    sort: IpcRequest["hf:searchModels"]["sort"],
  ): Promise<IpcResponse["hf:searchModels"]> =>
    ipcRenderer.invoke(IPC.hfSearchModels, {
      query,
      sort,
    } satisfies IpcRequest["hf:searchModels"]),

  hfModelFiles: (repoId: string): Promise<IpcResponse["hf:modelFiles"]> =>
    ipcRenderer.invoke(IPC.hfModelFiles, {
      repoId,
    } satisfies IpcRequest["hf:modelFiles"]),

  /**
   * Installs a Hugging Face GGUF model into the local Ollama. Same streaming
   * pattern as `downloadModel`: `onChunk` receives progress/result, the
   * returned function aborts the pull.
   */
  pullOllamaModel: (
    model: string,
    onChunk: (chunk: OllamaPullChunk) => void,
  ): (() => void) => {
    const streamId = globalThis.crypto.randomUUID();
    const responseChannel = `${IPC.ollamaPull}:${streamId}`;
    const listener = (_e: unknown, chunk: OllamaPullChunk): void =>
      onChunk(chunk);
    ipcRenderer.on(responseChannel, listener);
    ipcRenderer.send(IPC.ollamaPull, { streamId, model });
    return () => {
      ipcRenderer.removeListener(responseChannel, listener);
      ipcRenderer.send(IPC.ollamaPullCancel, { streamId });
    };
  },

  getSettings: (): Promise<IpcResponse["settings:get"]> =>
    ipcRenderer.invoke(IPC.getSettings),

  setSettings: (
    settings: IpcRequest["settings:set"]["settings"],
  ): Promise<IpcResponse["settings:set"]> =>
    ipcRenderer.invoke(IPC.setSettings, {
      settings,
    } satisfies IpcRequest["settings:set"]),

  setLlmApiKey: (
    provider: IpcRequest["settings:setLlmApiKey"]["provider"],
    apiKey: string,
  ): Promise<IpcResponse["settings:setLlmApiKey"]> =>
    ipcRenderer.invoke(IPC.setLlmApiKey, {
      provider,
      apiKey,
    } satisfies IpcRequest["settings:setLlmApiKey"]),

  deleteLlmApiKey: (
    provider: IpcRequest["settings:deleteLlmApiKey"]["provider"],
  ): Promise<IpcResponse["settings:deleteLlmApiKey"]> =>
    ipcRenderer.invoke(IPC.deleteLlmApiKey, {
      provider,
    } satisfies IpcRequest["settings:deleteLlmApiKey"]),

  setNatCatApiKey: (
    provider: IpcRequest["settings:setNatCatApiKey"]["provider"],
    apiKey: string,
  ): Promise<IpcResponse["settings:setNatCatApiKey"]> =>
    ipcRenderer.invoke(IPC.setNatCatApiKey, {
      provider,
      apiKey,
    } satisfies IpcRequest["settings:setNatCatApiKey"]),

  deleteNatCatApiKey: (
    provider: IpcRequest["settings:deleteNatCatApiKey"]["provider"],
  ): Promise<IpcResponse["settings:deleteNatCatApiKey"]> =>
    ipcRenderer.invoke(IPC.deleteNatCatApiKey, {
      provider,
    } satisfies IpcRequest["settings:deleteNatCatApiKey"]),

  writeClipboardText: (
    text: string,
  ): Promise<IpcResponse["clipboard:writeText"]> =>
    ipcRenderer.invoke(IPC.clipboardWriteText, {
      text,
    } satisfies IpcRequest["clipboard:writeText"]),

  captureMap: (
    rect: IpcRequest["map:capture"]["rect"],
    mode: IpcRequest["map:capture"]["mode"],
    locale?: IpcRequest["map:capture"]["locale"],
  ): Promise<IpcResponse["map:capture"]> =>
    ipcRenderer.invoke(IPC.mapCapture, {
      rect,
      mode,
      locale,
    } satisfies IpcRequest["map:capture"]),

  selectImagery: (
    lat: number,
    lon: number,
    zoom: number,
  ): Promise<IpcResponse["imagery:select"]> =>
    ipcRenderer.invoke(IPC.imagerySelect, {
      lat,
      lon,
      zoom,
    } satisfies IpcRequest["imagery:select"]),

  testCustomImagery: (
    point?: IpcRequest["imagery:testCustom"]["point"],
  ): Promise<IpcResponse["imagery:testCustom"]> =>
    ipcRenderer.invoke(IPC.imageryTestCustom, {
      point,
    } satisfies IpcRequest["imagery:testCustom"]),

  /**
   * Dated Wayback versions at a point. With `quick`, the versions come at
   * once and those still waiting for their capture date are in `pendingIds`.
   */
  imageryTimeline: (
    lat: number,
    lon: number,
    zoom: number,
    quick?: boolean,
    site?: boolean,
  ): Promise<IpcResponse["imagery:timeline"]> =>
    ipcRenderer.invoke(IPC.imageryTimeline, {
      lat,
      lon,
      zoom,
      quick,
      site,
    } satisfies IpcRequest["imagery:timeline"]),

  /** The image one Wayback version shows at a point and zoom (null: none). */
  waybackImage: (
    lat: number,
    lon: number,
    zoom: number,
    version: { release: number; publishedAt: string },
  ): Promise<IpcResponse["imagery:waybackImage"]> =>
    ipcRenderer.invoke(IPC.imageryWaybackImage, {
      lat,
      lon,
      zoom,
      version,
    } satisfies IpcRequest["imagery:waybackImage"]),

  /** Loads the context image of a location into the tile cache, in the background. */
  prefetchImagery: (
    lat: number,
    lon: number,
  ): Promise<IpcResponse["imagery:prefetch"]> =>
    ipcRenderer.invoke(IPC.imageryPrefetch, {
      lat,
      lon,
    } satisfies IpcRequest["imagery:prefetch"]),

  hailZoneOverlay: (): Promise<IpcResponse["hailZones:overlay"]> =>
    ipcRenderer.invoke(IPC.hailZoneOverlay),
  buildingOverlay: (
    request: IpcRequest["buildings:overlay"],
  ): Promise<IpcResponse["buildings:overlay"]> =>
    ipcRenderer.invoke(IPC.buildingOverlay, {
      lat: request.lat,
      lon: request.lon,
      vehicles: request.vehicles,
      have: request.have,
      waitMs: request.waitMs,
      radiusM: request.radiusM,
    } satisfies IpcRequest["buildings:overlay"]),
  modelStatus: (): Promise<IpcResponse["model:status"]> =>
    ipcRenderer.invoke(IPC.modelStatus),

  /** Lets the user pick an own ONNX model; the main process shows the file dialog. */
  importModel: (): Promise<IpcResponse["model:import"]> =>
    ipcRenderer.invoke(IPC.modelImport),

  /**
   * Starts the model download for the install wizard. Same streaming pattern
   * as `llmStream`: `onChunk` receives progress/result, the returned function
   * aborts the download.
   */
  downloadModel: (
    model: InstallableModelId,
    onChunk: (chunk: ModelDownloadChunk) => void,
  ): (() => void) => {
    const streamId = globalThis.crypto.randomUUID();
    const responseChannel = `${IPC.modelDownload}:${streamId}`;
    const listener = (_e: unknown, chunk: ModelDownloadChunk): void =>
      onChunk(chunk);
    ipcRenderer.on(responseChannel, listener);
    ipcRenderer.send(IPC.modelDownload, { streamId, model });
    return () => {
      ipcRenderer.removeListener(responseChannel, listener);
      ipcRenderer.send(`${IPC.modelDownload}:cancel`, { streamId });
    };
  },

  dealerDirectoryStatus: (): Promise<IpcResponse["dealerDirectory:status"]> =>
    ipcRenderer.invoke(IPC.dealerDirectoryStatus),

  /** Whether Overture has a newer release than the local directory (checked daily). */
  dealerDirectoryUpdate: (): Promise<IpcResponse["dealerDirectory:update"]> =>
    ipcRenderer.invoke(IPC.dealerDirectoryUpdate),

  /**
   * Downloads the Overture dealer directory. Same streaming pattern as
   * `downloadModel`: `onChunk` receives progress/result, the returned function
   * aborts the download.
   */
  refreshDealerDirectory: (
    onChunk: (chunk: DealerDirectoryChunk) => void,
  ): (() => void) => {
    const streamId = globalThis.crypto.randomUUID();
    const responseChannel = `${IPC.dealerDirectoryRefresh}:${streamId}`;
    const listener = (_e: unknown, chunk: DealerDirectoryChunk): void =>
      onChunk(chunk);
    ipcRenderer.on(responseChannel, listener);
    ipcRenderer.send(IPC.dealerDirectoryRefresh, { streamId });
    return () => {
      ipcRenderer.removeListener(responseChannel, listener);
      ipcRenderer.send(IPC.dealerDirectoryRefreshCancel, { streamId });
    };
  },

  updateStatus: (): Promise<IpcResponse["update:status"]> =>
    ipcRenderer.invoke(IPC.updateStatus),
  checkForUpdates: (): Promise<IpcResponse["update:check"]> =>
    ipcRenderer.invoke(IPC.updateCheck),
  downloadUpdate: (): Promise<IpcResponse["update:download"]> =>
    ipcRenderer.invoke(IPC.updateDownload),
  installUpdate: (): Promise<IpcResponse["update:install"]> =>
    ipcRenderer.invoke(IPC.updateInstall),
  /** Calls `onChange` on every update status change; returns the unsubscribe. */
  onUpdateStatus: (onChange: (status: UpdateStatus) => void): (() => void) => {
    const listener = (_e: unknown, status: UpdateStatus): void =>
      onChange(status);
    ipcRenderer.on(IPC.updateChanged, listener);
    return () => {
      ipcRenderer.removeListener(IPC.updateChanged, listener);
    };
  },

  /**
   * Calls `onRequest` when the window is about to close; the renderer saves
   * pending changes and then calls `flushDone`. Returns the unsubscribe.
   */
  onFlushRequest: (onRequest: () => void): (() => void) => {
    const listener = (): void => onRequest();
    ipcRenderer.on(IPC.appFlushRequest, listener);
    return () => {
      ipcRenderer.removeListener(IPC.appFlushRequest, listener);
    };
  },
  flushDone: (): Promise<IpcResponse["app:flushDone"]> =>
    ipcRenderer.invoke(IPC.appFlushDone),

  /** Saves a diagnostics report (no portfolios) where the user picks. */
  exportDiagnostics: (): Promise<IpcResponse["diagnostics:export"]> =>
    ipcRenderer.invoke(IPC.diagnosticsExport),

  /** Deletes all local data and restarts the app. */
  resetAllData: (): Promise<IpcResponse["data:resetAll"]> =>
    ipcRenderer.invoke(IPC.dataResetAll, {
      confirm: "delete-all-data",
    } satisfies IpcRequest["data:resetAll"]),

  /** The machine-wide policy set by IT (read-only). */
  getPolicy: (): Promise<IpcResponse["policy:get"]> =>
    ipcRenderer.invoke(IPC.policyGet),

  /** Writes a database backup where the user picks; null path if cancelled. */
  createBackup: (): Promise<IpcResponse["backup:create"]> =>
    ipcRenderer.invoke(IPC.backupCreate),

  /** Picks, checks and (after a native confirmation) restores a backup. */
  restoreBackup: (): Promise<IpcResponse["backup:restore"]> =>
    ipcRenderer.invoke(IPC.backupRestore, {
      confirm: "restore-backup",
    } satisfies IpcRequest["backup:restore"]),

  /** Removes cached geocoding answers. */
  clearGeocodingCache: (): Promise<IpcResponse["geocoding:clearCache"]> =>
    ipcRenderer.invoke(IPC.geocodingCacheClear),

  /** Stores the Open-Meteo customer API key; empty removes it. */
  setWeatherApiKey: (
    apiKey: string,
  ): Promise<IpcResponse["weather:setApiKey"]> =>
    ipcRenderer.invoke(IPC.weatherSetApiKey, {
      apiKey,
    } satisfies IpcRequest["weather:setApiKey"]),

  // --- AI record book ------------------------------------------------------
  listAiLog: (offset = 0): Promise<IpcResponse["aiLog:list"]> =>
    ipcRenderer.invoke(IPC.aiLogList, {
      offset,
    } satisfies IpcRequest["aiLog:list"]),
  getAiLogEntry: (id: number): Promise<IpcResponse["aiLog:get"]> =>
    ipcRenderer.invoke(IPC.aiLogGet, { id } satisfies IpcRequest["aiLog:get"]),
  clearAiLog: (): Promise<IpcResponse["aiLog:clear"]> =>
    ipcRenderer.invoke(IPC.aiLogClear, {
      confirm: "clear-ai-log",
    } satisfies IpcRequest["aiLog:clear"]),
  /** Saves the record book as JSON or CSV where the user picks. */
  exportAiLog: (
    format: NonNullable<IpcRequest["aiLog:export"]>["format"] = "json",
  ): Promise<IpcResponse["aiLog:export"]> =>
    ipcRenderer.invoke(IPC.aiLogExport, {
      format,
    } satisfies IpcRequest["aiLog:export"]),

  // --- Agent gateway (MCP, A2A, AG-UI) -------------------------------------
  gatewayStatus: (): Promise<IpcResponse["gateway:status"]> =>
    ipcRenderer.invoke(IPC.gatewayStatus),
  rotateGatewayToken: (): Promise<IpcResponse["gateway:rotateToken"]> =>
    ipcRenderer.invoke(IPC.gatewayRotateToken),
  /**
   * Copies `text` with GATEWAY_TOKEN_PLACEHOLDER replaced by the token;
   * the window never sees the token itself.
   */
  copyGatewaySetup: (text: string): Promise<IpcResponse["gateway:copySetup"]> =>
    ipcRenderer.invoke(IPC.gatewayCopySetup, {
      text,
    } satisfies IpcRequest["gateway:copySetup"]),
  /** Saves the extension file for Claude Desktop through a save dialog. */
  saveClaudeDesktopPackage: (): Promise<
    IpcResponse["gateway:saveDesktopPackage"]
  > => ipcRenderer.invoke(IPC.gatewaySaveDesktopPackage),
  /**
   * Calls `onCommand` for every remote-control command the main process
   * validated and passed on (only while the user has remote control
   * switched on). The window answers with `agentCommandResult`. Returns
   * the unsubscribe.
   */
  onAgentCommand: (
    onCommand: (request: AgentCommandRequest) => void,
  ): (() => void) => {
    const listener = (_e: unknown, request: AgentCommandRequest): void =>
      onCommand(request);
    ipcRenderer.on(IPC.agentCommand, listener);
    return () => {
      ipcRenderer.removeListener(IPC.agentCommand, listener);
    };
  },
  agentCommandResult: (
    request: IpcRequest["agent:commandResult"],
  ): Promise<IpcResponse["agent:commandResult"]> =>
    ipcRenderer.invoke(
      IPC.agentCommandResult,
      request satisfies IpcRequest["agent:commandResult"],
    ),

  // --- Proxy credential prompt ----------------------------------------------
  /**
   * Calls `onPush` when a proxy asks for a user name and password (`open`)
   * and when such a prompt ended without an answer (`close`). The window
   * answers an `open` once with `answerProxyAuth`. Returns the unsubscribe.
   */
  onProxyAuth: (onPush: (push: ProxyAuthPush) => void): (() => void) => {
    const listener = (_e: unknown, push: ProxyAuthPush): void => onPush(push);
    ipcRenderer.on(IPC.proxyAuthRequest, listener);
    return () => {
      ipcRenderer.removeListener(IPC.proxyAuthRequest, listener);
    };
  },
  answerProxyAuth: (
    request: IpcRequest["proxy:authAnswer"],
  ): Promise<IpcResponse["proxy:authAnswer"]> =>
    ipcRenderer.invoke(
      IPC.proxyAuthAnswer,
      request satisfies IpcRequest["proxy:authAnswer"],
    ),

  // --- External MCP servers ------------------------------------------------
  /** Connects to a saved server and lists its tools. */
  mcpServerTools: (serverId: string): Promise<IpcResponse["mcp:serverTools"]> =>
    ipcRenderer.invoke(IPC.mcpServerTools, {
      serverId,
    } satisfies IpcRequest["mcp:serverTools"]),
  setMcpServerToken: (
    serverId: string,
    token: string,
  ): Promise<IpcResponse["mcp:setServerToken"]> =>
    ipcRenderer.invoke(IPC.mcpSetServerToken, {
      serverId,
      token,
    } satisfies IpcRequest["mcp:setServerToken"]),
  /** Optional lookups on connected servers before a chat answer. */
  mcpChatLookup: (question: string): Promise<IpcResponse["mcp:chatLookup"]> =>
    ipcRenderer.invoke(IPC.mcpChatLookup, {
      question,
    } satisfies IpcRequest["mcp:chatLookup"]),

  // --- Optional AI layer, second batch -------------------------------------
  /** Vision model looks at the aerial image for hail protection. */
  checkSite: (
    request: IpcRequest["llm:siteCheck"],
  ): Promise<IpcResponse["llm:siteCheck"]> =>
    ipcRenderer.invoke(
      IPC.llmSiteCheck,
      request satisfies IpcRequest["llm:siteCheck"],
    ),
  /** Vision model's second opinion on the lot boundary. */
  boundaryOpinion: (
    request: IpcRequest["llm:boundaryOpinion"],
  ): Promise<IpcResponse["llm:boundaryOpinion"]> =>
    ipcRenderer.invoke(
      IPC.llmBoundaryOpinion,
      request satisfies IpcRequest["llm:boundaryOpinion"],
    ),
  /** Site questions on the aerial image, answered by the chosen engine. */
  answerSiteQuestions: (
    request: IpcRequest["decisions:answer"],
  ): Promise<IpcResponse["decisions:answer"]> =>
    ipcRenderer.invoke(
      IPC.decisionsAnswer,
      request satisfies IpcRequest["decisions:answer"],
    ),
  /** What a run has really sent to an AI provider so far. */
  aiRunUsage: (runId: string): Promise<IpcResponse["ai:runUsage"]> =>
    ipcRenderer.invoke(IPC.aiRunUsage, {
      runId,
    } satisfies IpcRequest["ai:runUsage"]),
  /** One test question to an engine (settings). */
  testDecisionEngine: (
    engine?: IpcRequest["decisions:test"]["engine"],
  ): Promise<IpcResponse["decisions:test"]> =>
    ipcRenderer.invoke(IPC.decisionsTest, {
      engine,
    } satisfies IpcRequest["decisions:test"]),
  /** Which engine answers the site questions, and whether it is local. */
  decisionEngine: (): Promise<IpcResponse["decisions:engine"]> =>
    ipcRenderer.invoke(IPC.decisionsEngine),
  /** Models installed in the local Ollama. */
  localDecisionModels: (): Promise<IpcResponse["decisions:localModels"]> =>
    ipcRenderer.invoke(IPC.decisionsLocalModels),
  /** Stores (or with "" removes) the key of a decision endpoint. */
  setDecisionKey: (
    kind: IpcRequest["decisions:setKey"]["kind"],
    key: string,
  ): Promise<IpcResponse["decisions:setKey"]> =>
    ipcRenderer.invoke(IPC.decisionsSetKey, {
      kind,
      key,
    } satisfies IpcRequest["decisions:setKey"]),
  /** Example images sent along with the protection questions (OpenAI). */
  siteQuestionExamples: (): Promise<IpcResponse["decisions:examples"]> =>
    ipcRenderer.invoke(IPC.decisionsExamples),
  setSiteQuestionExample: (
    request: IpcRequest["decisions:setExample"],
  ): Promise<IpcResponse["decisions:setExample"]> =>
    ipcRenderer.invoke(
      IPC.decisionsSetExample,
      request satisfies IpcRequest["decisions:setExample"],
    ),
  removeSiteQuestionExample: (
    question: IpcRequest["decisions:removeExample"]["question"],
  ): Promise<IpcResponse["decisions:removeExample"]> =>
    ipcRenderer.invoke(IPC.decisionsRemoveExample, {
      question,
    } satisfies IpcRequest["decisions:removeExample"]),
  /** Note whose figures were checked against the app's facts. */
  writeEvidenceMemo: (
    request: IpcRequest["llm:evidenceMemo"],
  ): Promise<IpcResponse["llm:evidenceMemo"]> =>
    ipcRenderer.invoke(
      IPC.llmEvidenceMemo,
      request satisfies IpcRequest["llm:evidenceMemo"],
    ),
  /** A chat question as a validated portfolio query (the app computes it). */
  translatePortfolioQuery: (
    request: IpcRequest["llm:portfolioQuery"],
  ): Promise<IpcResponse["llm:portfolioQuery"]> =>
    ipcRenderer.invoke(
      IPC.llmPortfolioQuery,
      request satisfies IpcRequest["llm:portfolioQuery"],
    ),
  /** Translates a goal into steps the app offers; the user starts each one. */
  translateGoal: (
    request: IpcRequest["llm:goalPlan"],
  ): Promise<IpcResponse["llm:goalPlan"]> =>
    ipcRenderer.invoke(
      IPC.llmGoalPlan,
      request satisfies IpcRequest["llm:goalPlan"],
    ),
  /** Aborts an AI request started with this `requestId` (cancel button). */
  cancelLlmRequest: (requestId: string): Promise<IpcResponse["llm:cancel"]> =>
    ipcRenderer.invoke(IPC.llmCancel, {
      requestId,
    } satisfies IpcRequest["llm:cancel"]),
  /** Assigns passages of a dealership's reply to the questions asked. */
  extractQuestionnaireAnswers: (
    request: IpcRequest["llm:questionnaireAnswers"],
  ): Promise<IpcResponse["llm:questionnaireAnswers"]> =>
    ipcRenderer.invoke(
      IPC.llmQuestionnaireAnswers,
      request satisfies IpcRequest["llm:questionnaireAnswers"],
    ),
  /** Says what the photos of a dealership's reply show, per question. */
  readReplyPhotos: (
    request: IpcRequest["llm:replyPhotos"],
  ): Promise<IpcResponse["llm:replyPhotos"]> =>
    ipcRenderer.invoke(
      IPC.llmReplyPhotos,
      request satisfies IpcRequest["llm:replyPhotos"],
    ),
};

export type DrmApi = typeof api;

contextBridge.exposeInMainWorld("api", api);
