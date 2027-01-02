import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

/**
 * The invoke channels outside the AI layer (./handlers/ai.test.ts) through
 * their registration: what reaches the service, what the window gets back,
 * what is refused, and what main pushes to the window. The services are
 * faked; the memory of exported files is real.
 */

type Listener = (event: unknown, input: unknown) => Promise<unknown>;

const electron = vi.hoisted(() => ({
  handlers: new Map<
    string,
    (event: unknown, input: unknown) => Promise<unknown>
  >(),
  mainWindow: {
    webContents: {
      destroyed: false,
      isDestroyed(): boolean {
        return this.destroyed;
      },
      send: vi.fn(),
    },
  },
  window: { open: true },
  showOpenDialog: vi.fn(),
  showMessageBox: vi.fn(),
  writeText: vi.fn(),
  showItemInFolder: vi.fn(),
  relaunch: vi.fn(),
  exit: vi.fn(),
  clearStorageData: vi.fn(async () => undefined),
  clearCache: vi.fn(async () => undefined),
}));

vi.mock("electron", () => ({
  app: {
    isPackaged: false,
    getPath: () => "user-data",
    getAppPath: () => "app",
    getVersion: () => "0.0.0-test",
    getLocale: () => "de",
    on: () => undefined,
    once: () => undefined,
    whenReady: () => Promise.resolve(),
    relaunch: electron.relaunch,
    exit: electron.exit,
  },
  BrowserWindow: {
    fromWebContents: (sender: { window?: unknown }) => sender.window ?? null,
    getAllWindows: () => [],
  },
  ipcMain: {
    handle: (channel: string, fn: Listener) => {
      electron.handlers.set(channel, fn);
    },
    on: () => undefined,
  },
  clipboard: { writeText: electron.writeText },
  dialog: {
    showOpenDialog: electron.showOpenDialog,
    showMessageBox: electron.showMessageBox,
  },
  session: {
    defaultSession: {
      clearStorageData: electron.clearStorageData,
      clearCache: electron.clearCache,
    },
  },
  shell: { showItemInFolder: electron.showItemInFolder },
  safeStorage: { isEncryptionAvailable: () => false },
  utilityProcess: {},
  net: {},
  nativeImage: {},
}));

vi.mock("../close-flush");
vi.mock("../db/conversations.repo");
vi.mock("../db/dashboards.repo");
vi.mock("../db/database");
vi.mock("../db/sessions.repo");
vi.mock("../services/ai/agent-gateway/gateway.service");
vi.mock("../services/ai/huggingface.service");
vi.mock("../services/ai/llm.service");
vi.mock("../services/analysis/analysis-jobs");
vi.mock("../services/analysis/analyze.service");
vi.mock("../services/analysis/natcat.service");
vi.mock("../services/analysis/recompute.service");
vi.mock("../services/analysis/risk.service");
vi.mock("../services/boundary/boundary.service");
vi.mock("../services/boundary/overpass-client");
vi.mock("../services/core/backup.service");
vi.mock("../services/core/data-reset.service");
vi.mock("../services/core/diagnostics.service");
vi.mock("../services/core/policy.service");
vi.mock("../services/core/proxy-auth.service");
vi.mock("../services/core/settings.service");
vi.mock("../services/core/update.service");
vi.mock("../services/imagery/custom-imagery.service");
vi.mock("../services/imagery/detection.service");
vi.mock("../services/imagery/detection/roof-mask.service");
vi.mock("../services/imagery/imagery-source.service");
vi.mock("../services/imagery/model.service");
vi.mock("../services/imagery/stock-series");
vi.mock("../services/imagery/tiles.service");
vi.mock("../services/imagery/wayback.service");
vi.mock("../services/io/csv.service");
vi.mock("../services/io/event-export.service");
vi.mock("../services/io/export.service", async (original) => {
  const actual =
    await original<typeof import("../services/io/export.service")>();
  return {
    selectSites: actual.selectSites,
    captureMap: vi.fn(),
    exportComparison: vi.fn(),
    exportPortfolioFile: vi.fn(),
    exportReadonlyView: vi.fn(),
    exportReport: vi.fn(),
    importPortfolioFile: vi.fn(),
  };
});
vi.mock("../services/io/location-report.service");
vi.mock("../services/io/xlsx-import.service");
vi.mock("../services/parcels/parcel-picker.service");
vi.mock("../services/search/dealer-directory.service");
vi.mock("../services/search/geocoding.service");
vi.mock("../services/search/osmDetails.service");
vi.mock("../services/search/places.service");

import type { AnalysisJobEvent } from "@shared/analysis-job";
import { DRM_DASHBOARD_CATALOG_ID } from "@shared/a2ui";
import { IPC } from "@shared/ipc-channels";
import { DEFAULT_RISK_PARAMETERS } from "@shared/parameters";
import type {
  AnalyzedDealership,
  BoundaryResult,
  Conversation,
  Dashboard,
  ImportResult,
  Session,
  Settings,
} from "@shared/types";
import { APP_ENTRY_URL } from "../app-protocol";
import { rendererFlushed } from "../close-flush";
import * as conversations from "../db/conversations.repo";
import * as dashboards from "../db/dashboards.repo";
import { closeDb } from "../db/database";
import * as sessions from "../db/sessions.repo";
import { syncAgentGateway } from "../services/ai/agent-gateway/gateway.service";
import * as huggingface from "../services/ai/huggingface.service";
import * as llm from "../services/ai/llm.service";
import { analysisJobs } from "../services/analysis/analysis-jobs";
import * as analyze from "../services/analysis/analyze.service";
import * as natcat from "../services/analysis/natcat.service";
import { scoreSites } from "../services/analysis/recompute.service";
import { scoreRisk } from "../services/analysis/risk.service";
import { detectBoundary } from "../services/boundary/boundary.service";
import { configureCustomOverpass } from "../services/boundary/overpass-client";
import * as backup from "../services/core/backup.service";
import { scheduleDataReset } from "../services/core/data-reset.service";
import { exportDiagnostics } from "../services/core/diagnostics.service";
import { getPolicyStatus } from "../services/core/policy.service";
import { answerProxyAuth } from "../services/core/proxy-auth.service";
import * as settingsService from "../services/core/settings.service";
import * as updates from "../services/core/update.service";
import { testCustomImagery } from "../services/imagery/custom-imagery.service";
import * as detection from "../services/imagery/detection.service";
import { selectImageryForView } from "../services/imagery/imagery-source.service";
import { importCustomModel } from "../services/imagery/model.service";
import * as stock from "../services/imagery/stock-series";
import { prefetchContextImagery } from "../services/imagery/tiles.service";
import * as wayback from "../services/imagery/wayback.service";
import { parseCsvWithReport } from "../services/io/csv.service";
import * as eventExport from "../services/io/event-export.service";
import * as exports from "../services/io/export.service";
import * as locationReport from "../services/io/location-report.service";
import { parseXlsxIsolated } from "../services/io/xlsx-import.service";
import * as parcels from "../services/parcels/parcel-picker.service";
import * as directory from "../services/search/dealer-directory.service";
import { clearGeocodingCache } from "../services/search/geocoding.service";
import { getOsmDetails } from "../services/search/osmDetails.service";
import { placesAutocomplete } from "../services/search/places.service";
import { registerIpcHandlers } from "./index";

const AT = "2026-12-01T10:00:00.000Z";
const frame = { url: APP_ENTRY_URL };
const appEvent = {
  sender: { window: electron.mainWindow, mainFrame: frame },
  senderFrame: frame,
};

/** Calls a channel the way the app's own window does. */
function call(channel: string, input?: unknown): Promise<unknown> {
  const handler = electron.handlers.get(channel);
  if (!handler) throw new Error(`No handler for ${channel}`);
  return handler(
    electron.window.open
      ? appEvent
      : { sender: { mainFrame: frame }, senderFrame: frame },
    input,
  );
}

const polygon: BoundaryResult["polygon"] = {
  type: "Polygon",
  coordinates: [
    [
      [11, 48],
      [11.001, 48],
      [11.001, 48.001],
      [11, 48],
    ],
  ],
};
const boundary: BoundaryResult = {
  source: "osm",
  areaSqm: 4000,
  confidence: 0.8,
  polygon,
};
const site = (id: string): AnalyzedDealership => ({
  id,
  name: `Autohaus ${id}`,
  lat: 48,
  lon: 11,
});
const portfolio: Session = {
  id: "p1",
  name: "Testportfolio",
  createdAt: AT,
  updatedAt: AT,
  dealerships: [site("a"), site("b")],
};
const settings: Settings = { language: "de", editorShortName: "TST" };
const parameters = DEFAULT_RISK_PARAMETERS;
const thresholds = undefined;

let mismatches: unknown[] = [];
let pushJobEvent: (event: AnalysisJobEvent) => void;
let pushScanProgress: Parameters<typeof stock.onStockScanProgress>[0];

beforeAll(() => {
  registerIpcHandlers(
    () => (electron.window.open ? electron.mainWindow : null) as never,
  );
  pushJobEvent = vi.mocked(analysisJobs.onEvent).mock.calls[0][0];
  pushScanProgress = vi.mocked(stock.onStockScanProgress).mock.calls[0][0];
});

beforeEach(() => {
  electron.window.open = true;
  electron.mainWindow.webContents.destroyed = false;
  mismatches = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    mismatches.push(args);
  });
  vi.mocked(settingsService.getSettings).mockReturnValue(settings);
});

afterEach(() => {
  // Every faked result above fits its channel's response schema.
  expect(mismatches).toEqual([]);
  vi.useRealTimers();
  vi.resetAllMocks();
  electron.clearStorageData.mockResolvedValue(undefined);
  electron.clearCache.mockResolvedValue(undefined);
});

describe("finding and judging one site", () => {
  it("passes a place search on with the map's position", async () => {
    const found = {
      suggestions: [{ label: "Musterstadt", lat: 48, lon: 11 }],
      onlineUnavailable: false,
      proxySignInMissing: false,
    };
    vi.mocked(placesAutocomplete).mockResolvedValue(found);
    const near = { lat: 48, lon: 11, zoom: 12 };
    await expect(
      call(IPC.placesAutocomplete, { query: "Muster", near }),
    ).resolves.toEqual(found);
    expect(placesAutocomplete).toHaveBeenCalledWith("Muster", near);
  });

  it("detects a boundary with the portfolio's own parameters", async () => {
    vi.mocked(detectBoundary).mockResolvedValue(boundary);
    await expect(
      call(IPC.detectBoundary, {
        lat: 48,
        lon: 11,
        name: "Autohaus Muster",
        address: "Musterweg 1",
        parameters,
      }),
    ).resolves.toEqual(boundary);
    expect(detectBoundary).toHaveBeenCalledWith(
      48,
      11,
      "Autohaus Muster",
      "Musterweg 1",
      parameters,
    );
  });

  it("looks up parcels around a point and for an address", async () => {
    const none = { status: "empty" as const, parcels: [] };
    vi.mocked(parcels.parcelsAround).mockResolvedValue(none);
    await expect(
      call(IPC.parcelsAround, { lat: 48, lon: 11 }),
    ).resolves.toEqual(none);

    vi.mocked(parcels.parcelsForAddress).mockResolvedValue({
      status: "invalid",
      parcels: [],
    });
    await call(IPC.parcelsForAddress, {
      address: " Musterweg 4 ",
      lat: 48,
      lon: 11,
    });
    await call(IPC.parcelsForAddress, {
      address: "Musterweg 4",
      lat: 48,
      lon: 11,
      siteAddress: "99999 Musterstadt",
    });
    expect(vi.mocked(parcels.parcelsForAddress).mock.calls).toEqual([
      ["Musterweg 4", { lat: 48, lon: 11 }],
      ["Musterweg 4", { lat: 48, lon: 11, address: "99999 Musterstadt" }],
    ]);
  });

  it("recounts one image and sweeps the thresholds over it", async () => {
    const count = { vehicleCount: 4, confidence: 0.9, model: "test-model" };
    vi.mocked(analyze.recountVehicles).mockResolvedValue(count);
    const wayback = { release: 5, publishedAt: "2024-01-01" };
    const request = { lat: 48, lon: 11, boundary, parameters, wayback };
    await expect(call(IPC.detectVehicles, request)).resolves.toEqual(count);
    expect(analyze.recountVehicles).toHaveBeenCalledWith(
      48,
      11,
      boundary,
      parameters,
      wayback,
      undefined,
    );

    const sweep = { thresholds: [0.3], threshold: 0.3, boxes: [], counts: [4] };
    vi.mocked(analyze.sweepVehiclesOnImage).mockResolvedValue(sweep);
    await expect(call(IPC.detectVehiclesSweep, request)).resolves.toEqual(
      sweep,
    );
  });

  it("scores a site on the postcode zone and contract terms it was given", async () => {
    vi.mocked(scoreRisk).mockResolvedValue({
      overallScore: 40,
      perils: [],
      eal: 1200,
      computedAt: AT,
    });
    await expect(
      call(IPC.scoreRisk, {
        lat: 48,
        lon: 11,
        assetValue: 500_000,
        parameters,
        hailZone: 4,
        hailPostalCode: "99999",
        terms: { deductibleEur: 1000 },
      }),
    ).resolves.toMatchObject({ eal: 1200 });
    expect(scoreRisk).toHaveBeenCalledWith(
      48,
      11,
      500_000,
      undefined,
      undefined,
      4,
      parameters,
      undefined,
      "99999",
      { deductibleEur: 1000 },
    );
  });

  it("answers null where no hazard provider is connected", async () => {
    vi.mocked(natcat.resolveNatCat).mockResolvedValue(undefined);
    await expect(
      call(IPC.resolveNatCat, { lat: 48, lon: 11 }),
    ).resolves.toBeNull();

    vi.mocked(natcat.testNatCatConnector).mockResolvedValue({
      ok: true,
      perils: ["hail"],
      latencyMs: 12,
    });
    await expect(
      call(IPC.testNatCatConnector, { provider: "custom-api" }),
    ).resolves.toMatchObject({ ok: true });
    expect(natcat.testNatCatConnector).toHaveBeenCalledWith("custom-api");
  });

  it("analyses a site within its portfolio and reads its OSM details", async () => {
    vi.mocked(analyze.analyzeDealership).mockResolvedValue(site("a"));
    const dealership = { id: "a", name: "Autohaus a" };
    await expect(
      call(IPC.analyzeDealership, { dealership, parameters, sessionId: "p1" }),
    ).resolves.toEqual(site("a"));
    expect(analyze.analyzeDealership).toHaveBeenCalledWith(
      dealership,
      parameters,
      undefined,
      "p1",
    );

    vi.mocked(getOsmDetails).mockResolvedValue({ brand: "Testmarke" });
    await expect(
      call(IPC.osmDetails, { lat: 48, lon: 11, name: "Autohaus a" }),
    ).resolves.toEqual({ brand: "Testmarke" });
    expect(getOsmDetails).toHaveBeenCalledWith(48, 11, "Autohaus a", undefined);
  });

  it("refuses a point that is not on the globe", async () => {
    await expect(
      call(IPC.analyzeDealership, {
        dealership: { id: "a", name: "A", lat: 999, lon: 11 },
      }),
    ).rejects.toThrow();
    await expect(
      call(IPC.parcelsAround, { lat: 48, lon: 181 }),
    ).rejects.toThrow();
    expect(analyze.analyzeDealership).not.toHaveBeenCalled();
    expect(parcels.parcelsAround).not.toHaveBeenCalled();
  });
});

describe("the vehicle stock over time", () => {
  const where = { sessionId: "p1", siteId: "a" };
  const outlines = { current: null, periods: [] };
  const progress = {
    ...where,
    state: "scanning" as const,
    done: 1,
    total: 3,
    failed: 0,
  };

  it("starts, stops and resets the scan of one site", async () => {
    vi.mocked(stock.startStockScan).mockResolvedValue(progress);
    const request = { ...where, lat: 48, lon: 11, outlines };
    await expect(call(IPC.stockSeriesScan, request)).resolves.toEqual(progress);
    expect(stock.startStockScan).toHaveBeenCalledWith(request);
    await call(IPC.stockSeriesCancel, where);
    expect(stock.cancelStockScan).toHaveBeenCalledWith(where);
    await call(IPC.stockSeriesReset, where);
    expect(stock.resetStockSeries).toHaveBeenCalledWith(where);
  });

  it("reads the series, an image's vehicles and the used area", async () => {
    vi.mocked(stock.stockSeries).mockResolvedValue({
      scenes: [],
      discoveredAt: null,
      job: null,
    });
    await expect(
      call(IPC.stockSeriesGet, { ...where, lat: 48, lon: 11, outlines }),
    ).resolves.toMatchObject({ scenes: [] });
    expect(stock.stockSeries).toHaveBeenCalledWith(where, 48, 11, outlines);

    vi.mocked(stock.stockSceneBoxes).mockResolvedValue(null);
    await expect(
      call(IPC.stockSeriesBoxes, { ...where, key: "k1", outlines }),
    ).resolves.toBeNull();
    expect(stock.stockSceneBoxes).toHaveBeenCalledWith(where, "k1", outlines);

    const area = {
      cellM: 5,
      originLat: 48,
      originLon: 11,
      images: 2,
      cells: [{ i: 0, j: 1, hits: 2 }],
    };
    vi.mocked(stock.stockUsedArea).mockResolvedValue(area);
    await call(IPC.stockSeriesUsedArea, {
      ...where,
      lat: 48,
      lon: 11,
      outlines,
      threshold: 0.4,
    });
    expect(stock.stockUsedArea).toHaveBeenCalledWith(
      where,
      48,
      11,
      outlines,
      0.4,
    );
  });

  it("stores a review, lists scanned sites and returns the range", async () => {
    const review = { excluded: "obstructed" as const, reviewedAt: AT };
    await call(IPC.stockSeriesReview, { ...where, key: "k1", review });
    expect(stock.reviewStockScene).toHaveBeenCalledWith(where, "k1", review);

    vi.mocked(stock.scannedStockSites).mockReturnValue(["a"]);
    await expect(
      call(IPC.stockSeriesSites, { sessionId: "p1" }),
    ).resolves.toEqual(["a"]);

    vi.mocked(stock.stockRange).mockResolvedValue(null);
    await expect(
      call(IPC.stockSeriesStockRange, { ...where, boundary }),
    ).resolves.toBeNull();
    expect(stock.stockRange).toHaveBeenCalledWith(where, boundary);
  });

  it("pushes scan progress to the open window only", () => {
    const { webContents } = electron.mainWindow;
    pushScanProgress(progress);
    expect(webContents.send).toHaveBeenCalledWith(
      IPC.stockSeriesProgress,
      progress,
    );
    webContents.send.mockClear();
    webContents.destroyed = true;
    pushScanProgress(progress);
    electron.window.open = false;
    pushScanProgress(progress);
    expect(webContents.send).not.toHaveBeenCalled();
  });
});

describe("the batch analysis", () => {
  const job = {
    jobId: "j1",
    sessionId: "p1",
    state: "running" as const,
    total: 1,
    done: 0,
    failed: 0,
    running: ["a"],
    startedAt: 1,
  };

  it("starts, steers and ends a job", async () => {
    vi.mocked(analysisJobs.start).mockReturnValue(job);
    const request = { sessionId: "p1", inputs: [], parameters };
    await expect(call(IPC.analysisJobStart, request)).resolves.toEqual(job);
    expect(analysisJobs.start).toHaveBeenCalledWith(request);

    vi.mocked(analysisJobs.attach).mockReturnValue({ job, outcomes: [] });
    await expect(
      call(IPC.analysisJobAttach, { sessionId: "p1" }),
    ).resolves.toEqual({ job, outcomes: [] });
    await call(IPC.analysisJobAck, { jobId: "j1", ids: ["a"] });
    expect(analysisJobs.acknowledge).toHaveBeenCalledWith("j1", ["a"]);
    await call(IPC.analysisJobParameters, { jobId: "j1", parameters });
    expect(analysisJobs.setParameters).toHaveBeenCalledWith("j1", parameters);
    await call(IPC.analysisJobCancel, { jobId: "j1" });
    expect(analysisJobs.cancel).toHaveBeenCalledWith("j1");
  });

  it("returns the score or the error of every rescored site", async () => {
    const results = [{ id: "a", error: "no zone" }];
    vi.mocked(scoreSites).mockResolvedValue(results);
    await expect(
      call(IPC.scoreSites, { sites: [], parameters }),
    ).resolves.toEqual({ results });
  });

  it("pushes job events to the window, but no malformed one", () => {
    const { webContents } = electron.mainWindow;
    pushJobEvent({ job });
    expect(webContents.send).toHaveBeenCalledWith(IPC.analysisJobEvent, {
      job,
    });
    webContents.send.mockClear();

    pushJobEvent({ job: { ...job, done: -1 } });
    expect(mismatches).toEqual([
      ["Analysis job event does not match its schema"],
    ]);
    mismatches = [];
    webContents.destroyed = true;
    pushJobEvent({ job });
    electron.window.open = false;
    pushJobEvent({ job });
    expect(webContents.send).not.toHaveBeenCalled();
  });
});

describe("stored portfolios, conversations and dashboards", () => {
  it("lists, loads, saves and deletes portfolios", async () => {
    const entry = { id: "p1", name: "Testportfolio", updatedAt: AT };
    vi.mocked(sessions.listSessions).mockReturnValue([entry]);
    await expect(call(IPC.listSessions)).resolves.toEqual([entry]);
    vi.mocked(sessions.loadSession).mockReturnValue(null);
    await expect(call(IPC.loadSession, { id: "gone" })).resolves.toBeNull();
    vi.mocked(sessions.saveSession).mockReturnValue({ revision: 4 });
    await expect(
      call(IPC.saveSession, { session: portfolio }),
    ).resolves.toEqual({ ok: true, revision: 4 });
    expect(sessions.saveSession).toHaveBeenCalledWith(portfolio);
    await expect(call(IPC.deleteSession, { id: "p1" })).resolves.toEqual({
      ok: true,
    });
    expect(sessions.deleteSession).toHaveBeenCalledWith("p1");
  });

  it("answers a partial save on an outdated state with a refusal", async () => {
    vi.mocked(sessions.saveSessionChanges).mockReturnValue({ ok: false });
    const { dealerships: _sites, ...session } = portfolio;
    const changes = {
      session,
      baseRevision: 3,
      order: ["a"],
      upserts: [site("a")],
      removed: ["b"],
    };
    await expect(call(IPC.saveSessionChanges, changes)).resolves.toEqual({
      ok: false,
    });
    expect(sessions.saveSessionChanges).toHaveBeenCalledWith(changes);
  });

  it("keeps conversations", async () => {
    const conversation: Conversation = {
      id: "c1",
      name: "Frage",
      createdAt: AT,
      updatedAt: AT,
      messages: [],
    };
    vi.mocked(conversations.listConversations).mockReturnValue([]);
    vi.mocked(conversations.loadConversation).mockReturnValue(conversation);
    await expect(call(IPC.listConversations)).resolves.toEqual([]);
    await expect(call(IPC.loadConversation, { id: "c1" })).resolves.toEqual(
      conversation,
    );
    await expect(call(IPC.saveConversation, { conversation })).resolves.toEqual(
      { ok: true },
    );
    expect(conversations.saveConversation).toHaveBeenCalledWith(conversation);
    await call(IPC.deleteConversation, { id: "c1" });
    expect(conversations.deleteConversation).toHaveBeenCalledWith("c1");
  });

  it("keeps AI dashboards", async () => {
    const dashboard: Dashboard = {
      id: "d1",
      name: "EAL",
      createdAt: AT,
      updatedAt: AT,
      prompt: "EAL je Stadt",
      surface: {
        surfaceId: "main",
        catalogId: DRM_DASHBOARD_CATALOG_ID,
        title: "EAL",
        components: [{ id: "root", component: "Text", text: "Hallo" }],
      },
    };
    vi.mocked(dashboards.listDashboards).mockReturnValue([]);
    vi.mocked(dashboards.loadDashboard).mockReturnValue(null);
    await expect(call(IPC.listDashboards)).resolves.toEqual([]);
    await expect(call(IPC.loadDashboard, { id: "d1" })).resolves.toBeNull();
    await expect(call(IPC.saveDashboard, { dashboard })).resolves.toEqual({
      ok: true,
    });
    expect(dashboards.saveDashboard).toHaveBeenCalledWith(dashboard);
    await call(IPC.deleteDashboard, { id: "d1" });
    expect(dashboards.deleteDashboard).toHaveBeenCalledWith("d1");
  });
});

describe("importing and exporting files", () => {
  const imported: ImportResult = {
    rows: [{ id: "r1", name: "Autohaus Muster" }],
    report: {
      format: "csv",
      totalRows: 1,
      importedRows: 1,
      skippedRows: 0,
      duplicateRows: 0,
      columnMapping: { Name: "name" },
      issues: [],
      warnings: [],
      createdAt: AT,
    },
  };

  it("parses a list with the columns assigned by hand", async () => {
    vi.mocked(parseCsvWithReport).mockReturnValue(imported);
    await expect(
      call(IPC.parseCsv, { content: "A\nx", overrides: { name: "A" } }),
    ).resolves.toEqual(imported);
    expect(parseCsvWithReport).toHaveBeenCalledWith("A\nx", { name: "A" });

    vi.mocked(parseXlsxIsolated).mockResolvedValue(imported);
    await call(IPC.parseXlsx, { base64: "UEs=", sheet: "Tabelle2" });
    expect(parseXlsxIsolated).toHaveBeenCalledWith(
      "UEs=",
      undefined,
      "Tabelle2",
    );
  });

  it("refuses one column for two fields", async () => {
    await expect(
      call(IPC.parseCsv, { content: "A", overrides: { name: "A", city: "A" } }),
    ).rejects.toThrow("only one field");
    expect(parseCsvWithReport).not.toHaveBeenCalled();
  });

  it("exports the whole stored portfolio and opens it from a file", async () => {
    vi.mocked(sessions.loadSession).mockReturnValue(portfolio);
    vi.mocked(exports.exportPortfolioFile).mockResolvedValue("p-export.json");
    await expect(
      call(IPC.exportPortfolioFile, {
        sessionId: "p1",
        locale: "de",
        includeNotes: true,
      }),
    ).resolves.toEqual({ path: "p-export.json" });
    expect(exports.exportPortfolioFile).toHaveBeenCalledWith(portfolio, "de", {
      includeNotes: true,
      siteIds: undefined,
    });
    vi.mocked(exports.importPortfolioFile).mockResolvedValue(null);
    await expect(call(IPC.importPortfolioFile)).resolves.toBeNull();
    await call(IPC.importPortfolioFile, { locale: "fr" });
    expect(vi.mocked(exports.importPortfolioFile).mock.calls).toEqual([
      [undefined],
      ["fr"],
    ]);
  });

  it("refuses to export a portfolio that is not stored", async () => {
    vi.mocked(sessions.loadSessionForReport).mockReturnValue(null);
    await expect(
      call(IPC.exportReport, { sessionId: "gone", format: "pdf" }),
    ).rejects.toThrow(/^PORTFOLIO_NOT_SAVED/);
    expect(exports.exportReport).not.toHaveBeenCalled();
  });

  it("writes a report of the selected sites, against the whole portfolio", async () => {
    vi.mocked(sessions.loadSessionForReport).mockReturnValue(portfolio);
    vi.mocked(exports.exportReport).mockResolvedValue("report.pdf");
    await expect(
      call(IPC.exportReport, {
        sessionId: "p1",
        format: "pdf",
        locale: "en",
        siteIds: ["b"],
      }),
    ).resolves.toEqual({ path: "report.pdf" });
    expect(exports.exportReport).toHaveBeenCalledWith(
      { ...portfolio, dealerships: [site("b")] },
      "pdf",
      "en",
      thresholds,
      {
        includeNotes: undefined,
        portfolio: portfolio.dealerships,
        author: "TST",
      },
    );

    vi.mocked(exports.exportReadonlyView).mockResolvedValue("view.html");
    await expect(
      call(IPC.exportReadonlyView, { sessionId: "p1" }),
    ).resolves.toEqual({ path: "view.html" });
    expect(exports.exportReadonlyView).toHaveBeenCalledWith(
      portfolio,
      undefined,
      undefined,
      { author: "TST", thresholds },
    );
  });

  it("compares two stored states", async () => {
    const before = { ...portfolio, id: "p0" };
    vi.mocked(sessions.loadSessionForReport).mockImplementation((id) =>
      id === "p0" ? before : portfolio,
    );
    vi.mocked(exports.exportComparison).mockResolvedValue(null);
    await expect(
      call(IPC.exportComparison, { currentId: "p1", baselineId: "p0" }),
    ).resolves.toEqual({ path: null });
    expect(exports.exportComparison).toHaveBeenCalledWith(
      portfolio,
      before,
      undefined,
    );
  });

  it("exports a hail event and the as-if history of the stored sites", async () => {
    vi.mocked(sessions.loadSessionForReport).mockReturnValue(portfolio);
    vi.mocked(eventExport.exportHailEvent).mockResolvedValue("event.xlsx");
    const event = { id: "radar-20260601" };
    const shift = { eastKm: 0, northKm: 0 };
    await expect(
      call(IPC.exportHailEvent, {
        sessionId: "p1",
        format: "excel",
        locale: "de",
        event,
        shift,
        radiusKm: 1,
        includeNewBusiness: false,
      }),
    ).resolves.toEqual({ path: "event.xlsx" });
    expect(eventExport.exportHailEvent).toHaveBeenCalledWith(
      portfolio,
      event,
      { shift, radiusKm: 1, includeNewBusiness: false },
      "excel",
      "de",
    );

    vi.mocked(eventExport.exportAsIfHistory).mockResolvedValue("asif.csv");
    await call(IPC.exportAsIfHistory, {
      sessionId: "p1",
      format: "csv",
      radiusKm: 2,
      siteIds: ["a"],
    });
    expect(eventExport.exportAsIfHistory).toHaveBeenCalledWith(
      portfolio,
      2,
      ["a"],
      "csv",
      undefined,
    );
  });

  describe("site reports", () => {
    const items = [{ dealership: site("a"), reviewNotes: ["Grenze prüfen"] }];

    it("writes one report with the site's own image series", async () => {
      vi.mocked(locationReport.exportLocationReport).mockResolvedValue("a.pdf");
      await expect(
        call(IPC.exportLocationReport, {
          ...items[0],
          locale: "de",
          sessionId: "p1",
        }),
      ).resolves.toEqual({ path: "a.pdf" });
      expect(stock.reportStockSeries).toHaveBeenCalledWith("p1", site("a"));
      vi.mocked(stock.reportStockSeries).mockClear();
      await call(IPC.exportLocationReport, { ...items[0], locale: "de" });
      expect(stock.reportStockSeries).not.toHaveBeenCalled();
      expect(
        vi.mocked(locationReport.exportLocationReport).mock.calls[1][1],
      ).toBeNull();
    });

    it("writes one file per site, or one combined file", async () => {
      vi.mocked(locationReport.exportLocationReports).mockImplementation(
        async (inputs, seriesFor) => {
          for (const input of inputs) await seriesFor?.(input);
          return { folder: "reports", count: inputs.length };
        },
      );
      const request = { items, locale: "de", sessionId: "p1" };
      await expect(call(IPC.exportLocationReports, request)).resolves.toEqual({
        path: "reports",
        count: 1,
      });
      expect(stock.reportStockSeries).toHaveBeenCalledWith("p1", site("a"));

      vi.mocked(
        locationReport.exportCombinedLocationReport,
      ).mockResolvedValueOnce({ file: "all.pdf", count: 1 });
      await expect(
        call(IPC.exportLocationReports, { ...request, combined: true }),
      ).resolves.toEqual({ path: "all.pdf", count: 1 });
    });

    it("reports nothing written when the dialog was closed", async () => {
      const request = { items, locale: "de" };
      vi.mocked(locationReport.exportLocationReports).mockImplementation(
        async (inputs, seriesFor) => {
          // Without a stored portfolio there is no series to print.
          expect(await seriesFor?.(inputs[0])).toBeNull();
          return null;
        },
      );
      vi.mocked(locationReport.exportCombinedLocationReport).mockResolvedValue(
        null,
      );
      const nothing = { path: null, count: 0 };
      await expect(call(IPC.exportLocationReports, request)).resolves.toEqual(
        nothing,
      );
      await expect(
        call(IPC.exportLocationReports, { ...request, combined: true }),
      ).resolves.toEqual(nothing);
    });
  });

  it("reveals only files this run has exported", async () => {
    await expect(
      call(IPC.showExportedFile, { path: "secrets.txt" }),
    ).resolves.toEqual({ ok: false });
    expect(electron.showItemInFolder).not.toHaveBeenCalled();

    vi.mocked(exports.captureMap).mockResolvedValue({
      ok: true,
      path: "map-shot.png",
    });
    const rect = { x: 0, y: 0, width: 10, height: 10 };
    await expect(
      call(IPC.mapCapture, { rect, mode: "save", locale: "de" }),
    ).resolves.toEqual({ ok: true, path: "map-shot.png" });
    expect(exports.captureMap).toHaveBeenCalledWith(rect, "save", "de");
    await expect(
      call(IPC.showExportedFile, { path: "map-shot.png" }),
    ).resolves.toEqual({ ok: true });
    expect(electron.showItemInFolder).toHaveBeenCalledWith("map-shot.png");
  });

  it("puts plain text on the clipboard, but no empty one", async () => {
    await expect(
      call(IPC.clipboardWriteText, { text: "EAL 1.200" }),
    ).resolves.toEqual({ ok: true });
    expect(electron.writeText).toHaveBeenCalledWith("EAL 1.200");
    await expect(call(IPC.clipboardWriteText, { text: "" })).rejects.toThrow();
  });
});

describe("aerial imagery", () => {
  const candidate = {
    id: "esri:z19",
    kind: "esri" as const,
    label: "Testbild",
    capturedAt: null,
    dateSource: "none" as const,
    resolutionM: 0.3,
    zoom: 19,
    attribution: "Test",
  };
  const view = { lat: 48, lon: 11, zoom: 19 };

  it("selects the source of a view and tests the own one", async () => {
    const selection = {
      mode: "auto" as const,
      chosen: candidate,
      reason: "only-option" as const,
      candidates: [candidate],
      toleranceDays: 365,
      resolvedAt: AT,
    };
    vi.mocked(selectImageryForView).mockResolvedValue(selection);
    await expect(call(IPC.imagerySelect, view)).resolves.toEqual(selection);
    expect(selectImageryForView).toHaveBeenCalledWith(48, 11, 19);

    vi.mocked(testCustomImagery).mockResolvedValue({
      ok: false,
      code: "not-configured",
      lat: 48,
      lon: 11,
      zoom: 18,
      latencyMs: 0,
    });
    await expect(call(IPC.imageryTestCustom, {})).resolves.toMatchObject({
      code: "not-configured",
    });
    expect(testCustomImagery).toHaveBeenCalledWith(undefined);
  });

  it("asks for the versions of a view, or every image of a site", async () => {
    const timeline = { candidates: [candidate], zoom: 19, truncated: false };
    vi.mocked(wayback.waybackTimeline).mockResolvedValue(timeline);
    vi.mocked(wayback.waybackSiteHistory).mockResolvedValue(timeline);
    await expect(call(IPC.imageryTimeline, view)).resolves.toEqual(timeline);
    await call(IPC.imageryTimeline, { ...view, quick: true });
    expect(vi.mocked(wayback.waybackTimeline).mock.calls).toEqual([
      [48, 11, 19, undefined, undefined],
      [48, 11, 19, undefined, wayback.WAYBACK_QUICK_METADATA_MS],
    ]);
    await call(IPC.imageryTimeline, { ...view, site: true });
    expect(wayback.waybackSiteHistory).toHaveBeenCalledWith(48, 11, undefined);
  });

  it("resolves a pinned version and loads context tiles ahead", async () => {
    vi.mocked(wayback.waybackVersionImage).mockResolvedValue(null);
    const version = { release: 9, publishedAt: "2023-05-01" };
    await expect(
      call(IPC.imageryWaybackImage, { ...view, version }),
    ).resolves.toBeNull();
    expect(wayback.waybackVersionImage).toHaveBeenCalledWith(
      version,
      48,
      11,
      19,
    );
    await expect(
      call(IPC.imageryPrefetch, { lat: 48, lon: 11 }),
    ).resolves.toBeNull();
    expect(prefetchContextImagery).toHaveBeenCalledWith(48, 11);
  });
});

describe("settings and keys", () => {
  it("saves settings and applies the Overpass server at once", async () => {
    vi.mocked(settingsService.setSettings).mockReturnValue({
      ...settings,
      overpassUrl: "https://overpass.example.com",
    });
    await expect(
      call(IPC.setSettings, {
        settings: { overpassUrl: "https://overpass.example.com" },
      }),
    ).resolves.toMatchObject({ language: "de" });
    // An update names only what it changes: no language slipped in.
    expect(settingsService.setSettings).toHaveBeenCalledWith({
      overpassUrl: "https://overpass.example.com",
    });
    expect(configureCustomOverpass).toHaveBeenCalledWith(
      "https://overpass.example.com",
    );
    expect(syncAgentGateway).not.toHaveBeenCalled();
  });

  it("restarts the agent gateway when its settings changed", async () => {
    vi.mocked(settingsService.setSettings).mockReturnValue(settings);
    await call(IPC.setSettings, { settings: { agentGateway: {} } });
    expect(syncAgentGateway).toHaveBeenCalledOnce();
    await expect(call(IPC.getSettings)).resolves.toEqual(settings);
  });

  it("stores and deletes keys without ever returning them", async () => {
    const ok = { ok: true };
    await expect(
      call(IPC.setLlmApiKey, { provider: "claude", apiKey: "test-key" }),
    ).resolves.toEqual(ok);
    expect(settingsService.setLlmApiKey).toHaveBeenCalledWith(
      "claude",
      "test-key",
    );
    await expect(
      call(IPC.deleteLlmApiKey, { provider: "claude" }),
    ).resolves.toEqual(ok);
    expect(settingsService.deleteLlmApiKey).toHaveBeenCalledWith("claude");
    await expect(
      call(IPC.setNatCatApiKey, { provider: "custom-api", apiKey: "test-key" }),
    ).resolves.toEqual(ok);
    expect(settingsService.setNatCatApiKey).toHaveBeenCalledWith(
      "custom-api",
      "test-key",
    );
    await expect(
      call(IPC.deleteNatCatApiKey, { provider: "custom-api" }),
    ).resolves.toEqual(ok);
    expect(settingsService.deleteNatCatApiKey).toHaveBeenCalledWith(
      "custom-api",
    );
    await expect(call(IPC.weatherSetApiKey, { apiKey: "" })).resolves.toEqual(
      ok,
    );
    expect(settingsService.setWeatherApiKey).toHaveBeenCalledWith("");
  });

  it("refuses a key for a provider the app does not know", async () => {
    await expect(
      call(IPC.setLlmApiKey, { provider: "made-up", apiKey: "test-key" }),
    ).rejects.toThrow();
    expect(settingsService.setLlmApiKey).not.toHaveBeenCalled();
  });

  it("tests the AI provider and lists its models", async () => {
    vi.mocked(llm.testLlmConnection).mockResolvedValue({
      ok: false,
      code: "auth",
      latencyMs: 3,
    });
    await expect(call(IPC.llmTestConnection)).resolves.toMatchObject({
      code: "auth",
    });
    vi.mocked(llm.listLlmModels).mockResolvedValue({
      models: [{ id: "made-up-model" }],
    });
    await expect(call(IPC.llmListModels)).resolves.toEqual({
      models: [{ id: "made-up-model" }],
    });
    vi.mocked(llm.detectLocalRuntimes).mockResolvedValue([]);
    await expect(call(IPC.llmDetectLocal)).resolves.toEqual([]);
  });

  it("searches installable models by name and repository", async () => {
    vi.mocked(huggingface.searchGgufModels).mockResolvedValue([]);
    await call(IPC.hfSearchModels, { query: " tiny ", sort: "likes" });
    expect(huggingface.searchGgufModels).toHaveBeenCalledWith("tiny", "likes");
    vi.mocked(huggingface.getGgufFiles).mockResolvedValue({
      repoId: "example/model",
      gated: false,
      quants: [],
    });
    await call(IPC.hfModelFiles, { repoId: "example/model" });
    expect(huggingface.getGgufFiles).toHaveBeenCalledWith("example/model");
  });
});

describe("the app itself", () => {
  it("names the installed model and where one belongs", async () => {
    vi.mocked(detection.isModelAvailable).mockReturnValue(false);
    vi.mocked(detection.modelsDir).mockReturnValue("models");
    vi.mocked(detection.installedModel).mockReturnValue(null);
    await expect(call(IPC.modelStatus)).resolves.toMatchObject({
      available: false,
      active: null,
      installDir: expect.stringMatching(/^models[\\/].+\.onnx$/),
    });
  });

  it("imports only the model file picked in the native dialog", async () => {
    electron.showOpenDialog.mockResolvedValueOnce({
      canceled: true,
      filePaths: [],
    });
    await expect(call(IPC.modelImport)).resolves.toEqual({
      ok: false,
      reason: "canceled",
    });
    expect(importCustomModel).not.toHaveBeenCalled();

    electron.showOpenDialog.mockResolvedValueOnce({
      canceled: false,
      filePaths: ["own.onnx"],
    });
    vi.mocked(importCustomModel).mockResolvedValue({
      ok: false,
      reason: "noManifest",
    });
    await expect(call(IPC.modelImport)).resolves.toEqual({
      ok: false,
      reason: "noManifest",
    });
    expect(importCustomModel).toHaveBeenCalledWith("own.onnx");
    expect(electron.showOpenDialog.mock.calls[1]?.[0]).toBe(
      electron.mainWindow,
    );
  });

  it("reports and updates the dealer directory", async () => {
    vi.mocked(directory.dealerDirectoryStatus).mockReturnValue(null);
    await expect(call(IPC.dealerDirectoryStatus)).resolves.toBeNull();
    const update = {
      latestRelease: "2026-12-17.0",
      checkedAt: AT,
      updateAvailable: true,
    };
    vi.mocked(directory.checkDealerDirectoryUpdate).mockResolvedValue(update);
    await expect(call(IPC.dealerDirectoryUpdate)).resolves.toEqual(update);
  });

  it("checks for, downloads and installs an app update", async () => {
    const status = {
      state: "available" as const,
      currentVersion: "1.0.0",
      latestVersion: "1.1.0",
      canAutoInstall: false,
    };
    vi.mocked(updates.getUpdateStatus).mockReturnValue(status);
    vi.mocked(updates.checkForUpdates).mockResolvedValue(status);
    vi.mocked(updates.downloadUpdate).mockResolvedValue({
      ...status,
      state: "downloading",
    });
    vi.mocked(updates.installUpdate).mockReturnValue(false);
    await expect(call(IPC.updateStatus)).resolves.toEqual(status);
    await expect(call(IPC.updateCheck)).resolves.toEqual(status);
    await expect(call(IPC.updateDownload)).resolves.toMatchObject({
      state: "downloading",
    });
    await expect(call(IPC.updateInstall)).resolves.toEqual({ ok: false });
  });

  it("lets the window close once it has saved", async () => {
    await expect(call(IPC.appFlushDone)).resolves.toEqual({ ok: true });
    expect(rendererFlushed).toHaveBeenCalledOnce();
  });

  it("writes diagnostics, a backup and answers the proxy prompt", async () => {
    vi.mocked(exportDiagnostics).mockResolvedValue("diag.json");
    await expect(call(IPC.diagnosticsExport)).resolves.toEqual({
      path: "diag.json",
    });
    vi.mocked(backup.createBackup).mockResolvedValue("backup.db");
    await expect(call(IPC.backupCreate)).resolves.toEqual({
      path: "backup.db",
    });
    await expect(
      call(IPC.showExportedFile, { path: "backup.db" }),
    ).resolves.toEqual({ ok: true });
    vi.mocked(answerProxyAuth).mockReturnValue(false);
    const id = "0b0e7c4e-6f0a-4a3f-8d6e-1a2b3c4d5e01";
    await expect(
      call(IPC.proxyAuthAnswer, { id, answer: null }),
    ).resolves.toEqual({ ok: false });
    expect(answerProxyAuth).toHaveBeenCalledWith(id, null);
  });

  it("restores a backup only with the explicit word", async () => {
    vi.mocked(backup.requestRestore).mockResolvedValue({ state: "cancelled" });
    await expect(call(IPC.backupRestore, {})).rejects.toThrow();
    expect(backup.requestRestore).not.toHaveBeenCalled();
    await expect(
      call(IPC.backupRestore, { confirm: "restore-backup" }),
    ).resolves.toEqual({ state: "cancelled" });
  });

  it("shows the policy and clears the address cache", async () => {
    vi.mocked(getPolicyStatus).mockReturnValue({
      state: "none",
      path: "policy.json",
      policy: {},
    });
    await expect(call(IPC.policyGet)).resolves.toMatchObject({ state: "none" });
    vi.mocked(clearGeocodingCache).mockReturnValue(12);
    await expect(call(IPC.geocodingCacheClear)).resolves.toEqual({
      removed: 12,
    });
  });
});

describe("deleting all local data", () => {
  const confirm = { confirm: "delete-all-data" };

  it("does nothing until the native dialog confirms it", async () => {
    electron.showMessageBox.mockResolvedValue({ response: 0 });
    await expect(call(IPC.dataResetAll, confirm)).resolves.toEqual({
      ok: false,
    });
    expect(electron.showMessageBox.mock.calls[0]?.[1]).toMatchObject({
      message: "Alle lokalen Daten löschen?",
      buttons: ["Abbrechen", "Alles löschen"],
      defaultId: 0,
      cancelId: 0,
    });
    expect(scheduleDataReset).not.toHaveBeenCalled();
    expect(electron.clearStorageData).not.toHaveBeenCalled();
  });

  it("asks in English when the language is unknown or unreadable", async () => {
    electron.showMessageBox.mockResolvedValue({ response: 0 });
    vi.mocked(settingsService.getSettings).mockReturnValueOnce({
      language: "en",
    });
    await call(IPC.dataResetAll, confirm);
    vi.mocked(settingsService.getSettings).mockImplementationOnce(() => {
      throw new Error("damaged");
    });
    await call(IPC.dataResetAll, confirm);
    vi.mocked(settingsService.getSettings).mockReturnValueOnce({
      language: "fr",
    });
    await call(IPC.dataResetAll, confirm);
    expect(
      electron.showMessageBox.mock.calls.map(
        (c) => (c[1] as { message: string }).message,
      ),
    ).toEqual([
      "Delete all local data?",
      "Delete all local data?",
      "Supprimer toutes les données locales ?",
    ]);
  });

  it("schedules the reset, clears the browser storage and restarts", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    electron.showMessageBox.mockResolvedValue({ response: 1 });
    await expect(call(IPC.dataResetAll, confirm)).resolves.toEqual({
      ok: true,
    });
    expect(scheduleDataReset).toHaveBeenCalledWith("user-data");
    expect(electron.clearStorageData).toHaveBeenCalledOnce();
    expect(electron.clearCache).toHaveBeenCalledOnce();
    // The answer reaches the window before the app goes down.
    expect(electron.exit).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(closeDb).toHaveBeenCalledOnce();
    expect(electron.relaunch).toHaveBeenCalledOnce();
    expect(electron.exit).toHaveBeenCalledWith(0);
  });

  it("needs the explicit word, whoever asks", async () => {
    await expect(call(IPC.dataResetAll, { confirm: true })).rejects.toThrow();
    expect(electron.showMessageBox).not.toHaveBeenCalled();
  });
});

describe("other windows", () => {
  it("gets no answer from any channel", async () => {
    for (const [channel, handler] of electron.handlers) {
      await expect(
        handler(
          {
            sender: { window: { id: 2 }, mainFrame: frame },
            senderFrame: frame,
          },
          undefined,
        ),
        channel,
      ).rejects.toThrow("Rejected IPC sender");
    }
  });
});
