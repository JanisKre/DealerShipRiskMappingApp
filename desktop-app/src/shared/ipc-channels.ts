/**
 * Central IPC channel names as constants — no magic strings.
 * Naming convention: 'domain:action'.
 */
export const IPC = {
  // CSV / Import
  parseCsv: "csv:parse",
  parseXlsx: "xlsx:parse",

  // Geocoding
  geocode: "geocode:search",

  // Places — address autocomplete (Photon / OpenStreetMap)
  placesAutocomplete: "places:autocomplete",

  // Boundary
  detectBoundary: "boundary:detect",
  // Boundary editor: parcels to tap in and out, parcels of a further address
  parcelsAround: "parcels:around",
  parcelsForAddress: "parcels:forAddress",

  // Additional OSM info for a location (website, phone, opening hours, ...)
  osmDetails: "osm:details",
  hailHistory: "hail:history",
  // Radar hail cells (DWD KONRAD3D), local archive; context only
  radarHail: "hail:radar",
  // Hail events for the map replay: radar archive + imported footprints
  hailEventsList: "hailEvents:list",
  hailEventsGet: "hailEvents:get",
  hailEventsImport: "hailEvents:import",
  hailEventsDelete: "hailEvents:delete",
  // Historic storm day from the DWD radar climatology (RADKLIM)
  hailEventsLoadHistoric: "hailEvents:loadHistoric",
  // Generated or drawn storm saved as a scenario
  hailEventsSave: "hailEvents:save",
  // Stored real storm days applied to the portfolio (stress test)
  hailEventsAsIf: "hailEvents:asIf",
  // Days worth loading for the as-if history (DWD station hail days)
  hailEventsSuggestDays: "hailEvents:suggestDays",

  // Hail model (λ, p and S per location, storm-based accumulation); its files
  // are installed from a folder into userData, never shipped with the app
  hailModelStatus: "hailModel:status",
  hailModelInstall: "hailModel:install", // opens a folder dialog in main
  hailModelRemove: "hailModel:remove",
  hailModelPortfolio: "hailModel:portfolio", // the existing business
  hailModelAssess: "hailModel:assess", // new business against it
  // Simulation progress (main -> renderer)
  hailModelProgress: "hailModel:progress",

  // Vehicle detection
  detectVehicles: "detect:vehicles",
  detectVehiclesSweep: "detect:vehiclesSweep",
  // Image series of a site: every archived image counted once, vehicles
  // kept (shared/stock-series.ts). A scan runs in main and pushes its
  // progress over `stockSeries:progress` (main -> renderer).
  stockSeriesScan: "stockSeries:scan",
  stockSeriesCancel: "stockSeries:cancel",
  stockSeriesReset: "stockSeries:reset",
  stockSeriesGet: "stockSeries:get",
  stockSeriesBoxes: "stockSeries:boxes",
  stockSeriesReview: "stockSeries:review",
  stockSeriesUsedArea: "stockSeries:usedArea",
  stockSeriesSites: "stockSeries:sites",
  stockSeriesStockRange: "stockSeries:stockRange",
  stockSeriesProgress: "stockSeries:progress",

  // Weather / Risk
  fetchWeather: "weather:fetch",
  scoreRisk: "risk:score",
  // Resolves the routed NatCat sources for one location (refresh button)
  resolveNatCat: "natcat:resolve",
  testNatCatConnector: "natcat:testConnector",

  // Complete analysis pipeline run for one dataset
  analyzeDealership: "analyze:dealership",
  // Batch analysis as a main-process job (shared/analysis-job.ts): start
  // (or add sites to the running job), cancel, new parameters, acknowledge
  // stored results, and attach after a window (re)load. Progress and each
  // site's outcome are pushed over `analysisJob:event` (main -> renderer).
  analysisJobStart: "analysisJob:start",
  analysisJobCancel: "analysisJob:cancel",
  analysisJobParameters: "analysisJob:parameters",
  analysisJobAck: "analysisJob:ack",
  analysisJobAttach: "analysisJob:attach",
  analysisJobEvent: "analysisJob:event",
  // Rescores many sites in one call (parameter change), without geometry
  scoreSites: "risk:scoreSites",

  // Reveal a file this run exported in the file manager
  showExportedFile: "file:showExported",

  // Sessions (SQLite)
  listSessions: "sessions:list",
  loadSession: "sessions:load",
  saveSession: "sessions:save",
  saveSessionChanges: "sessions:saveChanges",
  deleteSession: "sessions:delete",

  // Conversations / chat history (SQLite)
  listConversations: "conversations:list",
  loadConversation: "conversations:load",
  saveConversation: "conversations:save",
  deleteConversation: "conversations:delete",

  // AI dashboards (SQLite) + A2UI surface generation (invoke)
  llmDashboardSurface: "llm:dashboardSurface",
  llmChatIntent: "llm:chatIntent",
  // Optional AI layer over deterministic features (docs/ai-features.md)
  llmReviewPlan: "llm:reviewPlan", // reorders the review queue, notes per location
  llmColumnMapping: "llm:columnMapping", // suggests fields for unused import columns
  llmAddressRepair: "llm:addressRepair", // proposes addresses for import rows not found
  llmChatTools: "llm:chatTools", // picks read-only lookups before a chat answer
  llmScenarioDraft: "llm:scenarioDraft", // places, width and intensity from one sentence
  listDashboards: "dashboards:list",
  loadDashboard: "dashboards:load",
  saveDashboard: "dashboards:save",
  deleteDashboard: "dashboards:delete",

  // File export/import (replaces share token)
  exportPortfolioFile: "portfolio:export",
  importPortfolioFile: "portfolio:import",
  exportReport: "report:export", // CSV/PDF/Excel
  exportLocationReport: "report:location", // one-page PDF per location
  exportReadonlyView: "report:readonlyView", // standalone HTML bundle
  exportComparison: "report:comparison", // portfolio comparison as Excel
  exportHailEvent: "report:hailEvent", // locations a hail event reached, Excel/CSV
  exportAsIfHistory: "report:asIfHistory", // as-if history per day, Excel/CSV
  exportLocationReports: "report:locations", // one site report per site, into a folder

  llmTestConnection: "llm:testConnection", // minimal request with the saved config
  llmListModels: "llm:listModels", // live model list of the configured provider
  llmDetectLocal: "llm:detectLocal", // which local runtimes answer on default ports

  // Local models: Hugging Face GGUF discovery + install via Ollama
  hfSearchModels: "hf:searchModels",
  hfModelFiles: "hf:modelFiles",
  // Streaming like model:download (send/receive) — multi-GB pulls with progress.
  ollamaPull: "ollama:pull", // renderer -> main (start)
  ollamaPullCancel: "ollama:pull:cancel",

  // LLM — streaming (not via invoke; see streaming pattern in ipc/index.ts)
  llmStream: "llm:stream", // generic start channel (renderer -> main)
  // Sub-actions of the streaming channel (payload.kind): LLM_STREAM_KINDS

  // Settings
  getSettings: "settings:get",
  setSettings: "settings:set",
  setLlmApiKey: "settings:setLlmApiKey", // -> safeStorage
  deleteLlmApiKey: "settings:deleteLlmApiKey",
  setNatCatApiKey: "settings:setNatCatApiKey", // -> safeStorage, per provider
  deleteNatCatApiKey: "settings:deleteNatCatApiKey",

  // Map screenshot (Electron capturePage)
  mapCapture: "map:capture",

  // Plain text to the clipboard (chat "copy answer"). The renderer's
  // navigator.clipboard is blocked because every permission request is
  // denied, so the main process writes it.
  clipboardWriteText: "clipboard:writeText",

  // Imagery source for the map view (Esri vs. state orthophoto) incl. capture dates
  imagerySelect: "imagery:select",
  // One sample tile of the saved custom tile source ("Test connection")
  imageryTestCustom: "imagery:testCustom",
  // Dated Esri World Imagery Wayback versions at a point (history of the image)
  imageryTimeline: "imagery:timeline",
  // The image one Wayback version shows at a point and zoom
  imageryWaybackImage: "imagery:waybackImage",
  imageryPrefetch: "imagery:prefetch", // invoke -> null (fire and forget)

  // Postcode outlines coloured by hail zone for the map overlay (downloaded once)
  hailZoneOverlay: "hailZones:overlay",
  // Building footprints of the roof mask around the selected site
  buildingOverlay: "buildings:overlay",

  // Vehicle detection model: status + install wizard download
  modelStatus: "model:status", // invoke -> { available: boolean }
  // Streaming like llm:stream (send/receive), not invoke — long downloads with progress.
  modelDownload: "model:download", // renderer -> main (start)
  // Takes over an own ONNX model; the main process asks for the file itself.
  modelImport: "model:import",

  // Local Overture Maps car-dealer directory (searched next to OSM/Photon)
  dealerDirectoryStatus: "dealerDirectory:status", // invoke -> status | null
  // Newest Overture release vs. the local copy; checked at most once a day.
  dealerDirectoryUpdate: "dealerDirectory:update", // invoke -> update | null
  // Streaming like model:download — a multi-minute download with progress.
  dealerDirectoryRefresh: "dealerDirectory:refresh", // renderer -> main (start)
  dealerDirectoryRefreshCancel: "dealerDirectory:refresh:cancel",

  // App updates (GitHub releases). Status changes are pushed over
  // `update:changed` (main -> renderer); the rest is invoke.
  updateStatus: "update:status",
  updateCheck: "update:check",
  // Windows: download in the background. macOS: download the disk image,
  // check it and open it.
  updateDownload: "update:download",
  // Windows: restart into the installer. macOS: open the disk image again.
  updateInstall: "update:install",
  updateChanged: "update:changed",

  // Closing the window: main asks the renderer to save pending changes
  // (`app:flushRequest`, main -> renderer) and closes once it answers over
  // `app:flushDone` (invoke) or after a short timeout.
  appFlushRequest: "app:flushRequest",
  appFlushDone: "app:flushDone",

  // Support: diagnostics report (versions, settings, recent log; no portfolios)
  diagnosticsExport: "diagnostics:export",
  // Deletes all local data on the next start and restarts the app
  dataResetAll: "data:resetAll",
  // Machine-wide policy set by IT (read-only, shared/policy.ts)
  policyGet: "policy:get",
  // Database backup to a chosen file; restore from one (restarts the app)
  backupCreate: "backup:create",
  backupRestore: "backup:restore",
  // Removes cached geocoding answers (addresses, dealership names)
  geocodingCacheClear: "geocoding:clearCache",
  // Open-Meteo customer API key -> safeStorage
  weatherSetApiKey: "weather:setApiKey",

  // AI record book: every request sent to an AI provider (local only)
  aiLogList: "aiLog:list",
  aiLogGet: "aiLog:get",
  aiLogClear: "aiLog:clear",
  aiLogExport: "aiLog:export",
  aiRunUsage: "ai:runUsage", // what one run has sent to an AI provider

  // Local agent gateway (MCP server + MCP App, A2A, AG-UI); off by default
  gatewayStatus: "gateway:status",
  gatewayRotateToken: "gateway:rotateToken",
  // Copies setup text with the token filled in; the token stays in main.
  gatewayCopySetup: "gateway:copySetup",
  // Writes the extension file for Claude Desktop (.mcpb, without the token).
  gatewaySaveDesktopPackage: "gateway:saveDesktopPackage",
  // Remote control through the gateway's MCP server (off by default): the
  // main process sends a validated command (`agent:command`, main ->
  // renderer); the window carries it out and answers over
  // `agent:commandResult` (invoke).
  agentCommand: "agent:command",
  agentCommandResult: "agent:commandResult",

  // External MCP servers the user connected (read-only tools)
  mcpServerTools: "mcp:serverTools", // connects and lists the tools
  mcpSetServerToken: "mcp:setServerToken", // -> safeStorage
  mcpChatLookup: "mcp:chatLookup", // optional external lookups before a chat answer

  // Optional AI layer, second batch (docs/ai-features.md)
  llmSiteCheck: "llm:siteCheck", // vision: hail protection on the aerial image
  llmBoundaryOpinion: "llm:boundaryOpinion", // vision: second opinion on the lot outline
  decisionsAnswer: "decisions:answer", // site questions on the aerial image
  decisionsTest: "decisions:test", // one test question to the chosen engine
  decisionsEngine: "decisions:engine", // which engine answers, and is it local
  decisionsLocalModels: "decisions:localModels", // models in the local Ollama
  decisionsSetKey: "decisions:setKey", // key of a decision endpoint (keychain)
  decisionsExamples: "decisions:examples", // example images of the site questions
  decisionsSetExample: "decisions:setExample", // keep a location as the example
  decisionsRemoveExample: "decisions:removeExample", // forget an example
  llmEvidenceMemo: "llm:evidenceMemo", // note whose figures are checked against the facts
  llmReplyPhotos: "llm:replyPhotos", // photos of a dealership reply -> findings per question
  llmQuestionnaireAnswers: "llm:questionnaireAnswers", // dealership reply -> answers with quotes
  llmCancel: "llm:cancel", // aborts an invoke-based AI request by its request id
  llmPortfolioQuery: "llm:portfolioQuery", // chat question -> validated filter/aggregation
  llmGoalPlan: "llm:goalPlan", // goal in one sentence -> steps of the app and a filter

  // Proxy credential prompt (Basic/Digest): main pushes the challenge to the
  // focused window (`proxy:authRequest`, main -> renderer); the window
  // answers once over `proxy:authAnswer` (invoke). Nothing is stored.
  proxyAuthRequest: "proxy:authRequest",
  proxyAuthAnswer: "proxy:authAnswer",
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];

/** Streaming actions that run over the `llm:stream` channel. */
export const LLM_STREAM_KINDS = ["chat", "explain"] as const;
export type LlmStreamKind = (typeof LLM_STREAM_KINDS)[number];
