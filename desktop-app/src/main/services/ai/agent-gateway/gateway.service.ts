import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { app, clipboard, dialog, type BrowserWindow } from "electron";
import { IPC } from "@shared/ipc-channels";
import {
  DEFAULT_GATEWAY_SETTINGS,
  GATEWAY_TOKEN_PLACEHOLDER,
  type AgentGatewaySettings,
  type AgentGatewayStatus,
} from "@shared/agent-gateway";
import { listSessions, loadSession } from "../../../db/sessions.repo";
import { recordToolCall, withAiFeature } from "../ai-log.service";
import {
  hailEventDetail,
  radarEventSummaries,
  storedEvent,
  storedEventIds,
} from "../../hail/hail-history/hail-events.service";
import {
  archiveSpan,
  cellsNear,
  hailDaysAt,
  radarHailEvidence,
  radarHailSyncing,
} from "../../hail/hail-history/radar-hail.service";
import { RADAR_HAIL_RADIUS_KM, type RadarHailResult } from "@shared/radar-hail";
import type { HailEventSummary } from "@shared/hail-events";
import { portfolioChatStream } from "../llm.service";
import {
  ensureGatewayToken,
  getGatewayToken,
  getSettings,
  hasGatewayToken,
} from "../../core/settings.service";
import { claudeDesktopPackage } from "./claude-desktop-package";
import { WindowAppControl } from "./app-control";
import { AnalysisTaskStore } from "./mcp-tasks";
import { AgentGatewayServer } from "./server";
import { agentGatewayAllowed } from "../../core/policy.service";

/**
 * Starts and stops the agent gateway according to the settings. Off by
 * default; the bearer token is created the first time the user enables it
 * and kept in the OS keychain.
 */

let windowProvider: () => BrowserWindow | null = () => null;

/** The window remote-control commands go to (set once at start-up). */
export function setAgentControlWindow(
  provider: () => BrowserWindow | null,
): void {
  windowProvider = provider;
}

/**
 * Remote control of the app window. Commands reach the window only through
 * the MCP route, and only while the user has `agentGateway.control` on.
 */
const appControl = new WindowAppControl((request) => {
  const window = windowProvider();
  if (!window || window.isDestroyed() || window.webContents.isDestroyed()) {
    return false;
  }
  window.webContents.send(IPC.agentCommand, request);
  return true;
});

/** Kept here so a restart of the server (a changed setting) keeps the tasks. */
const analysisTasks = new AnalysisTaskStore();

/** The window's answer to a command (`agent:commandResult`). */
export function answerAgentCommand(id: string, result: unknown): boolean {
  return appControl.answer(id, result);
}

/**
 * Radar hail at a point from the local archive only. Unlike the window's
 * lookup it never syncs with DWD: a gateway call downloads nothing.
 */
function archivedRadarHail(lat: number, lon: number): RadarHailResult {
  const span = archiveSpan();
  return {
    days: hailDaysAt(lat, lon, cellsNear(lat, lon, RADAR_HAIL_RADIUS_KM)),
    archiveFrom: span.from,
    archiveTo: span.to,
    steps: span.steps,
    radiusKm: RADAR_HAIL_RADIUS_KM,
    synced: false,
    syncing: radarHailSyncing(),
    evidence: radarHailEvidence(span.from),
  };
}

/** Stored events (imports, historic days) and radar events, no download. */
function storedHailEvents(): HailEventSummary[] {
  const stored = storedEventIds().flatMap((id) => {
    const event = storedEvent(id);
    return event ? [event.summary] : [];
  });
  return [...stored, ...radarEventSummaries()];
}

let server: AgentGatewayServer | null = null;
let running: AgentGatewaySettings | null = null;
let lastError: string | undefined;

function configured(): AgentGatewaySettings {
  const settings = {
    ...DEFAULT_GATEWAY_SETTINGS,
    ...getSettings().agentGateway,
  };
  // A machine-wide policy can forbid the gateway (policy.service.ts).
  return agentGatewayAllowed() ? settings : { ...settings, enabled: false };
}

function sameSettings(
  a: AgentGatewaySettings,
  b: AgentGatewaySettings,
): boolean {
  return (
    a.port === b.port &&
    a.mcp === b.mcp &&
    a.control === b.control &&
    a.a2a === b.a2a &&
    a.agUi === b.agUi
  );
}

/** Brings the server in line with the settings; `restart` forces a new start. */
export async function syncAgentGateway(restart = false): Promise<void> {
  const settings = configured();
  if (
    server &&
    (restart || !settings.enabled || !sameSettings(settings, running!))
  ) {
    await server.stop();
    appControl.cancelAll();
    server = null;
    running = null;
  }
  if (!settings.enabled) {
    lastError = undefined;
    return;
  }
  if (server) return;
  try {
    const next = new AgentGatewayServer(settings, {
      data: {
        listPortfolios: listSessions,
        loadPortfolio: loadSession,
        radarHail: archivedRadarHail,
        hailEvents: storedHailEvents,
        hailEvent: hailEventDetail,
        radarArchive: () => {
          const { to } = archiveSpan();
          return {
            to: to ? Date.parse(to) : null,
            syncing: radarHailSyncing(),
          };
        },
      },
      token: ensureGatewayToken(),
      appVersion: app.getVersion(),
      chat: (messages, context, signal) =>
        portfolioChatStream(messages, context, signal),
      withFeature: withAiFeature,
      control: appControl,
      tasks: analysisTasks,
      recordToolCall,
    });
    await next.start();
    server = next;
    running = settings;
    lastError = undefined;
  } catch (error) {
    lastError = (error instanceof Error ? error.message : String(error)).slice(
      0,
      300,
    );
    console.warn("Agent gateway could not start:", error);
  }
}

export function agentGatewayStatus(): AgentGatewayStatus {
  return {
    running: server != null,
    port: server?.boundPort ?? configured().port,
    ...(lastError ? { error: lastError } : {}),
    hasToken: hasGatewayToken(),
    requests: server?.requests ?? 0,
  };
}

/**
 * Copies setup text from the window (a command, a config entry, the token
 * alone) with the placeholder replaced by the token. The token goes from
 * the keychain to the clipboard without passing through the window.
 */
export function copyGatewaySetup(text: string): boolean {
  const token = getGatewayToken();
  if (!token || !text.includes(GATEWAY_TOKEN_PLACEHOLDER)) return false;
  clipboard.writeText(text.split(GATEWAY_TOKEN_PLACEHOLDER).join(token));
  return true;
}

/** Asks where to save the extension file for Claude Desktop; null: cancelled. */
export async function saveClaudeDesktopPackage(
  win: BrowserWindow | null,
): Promise<string | null> {
  const options = {
    defaultPath: join(app.getPath("downloads"), "dealership-risk-mapping.mcpb"),
    filters: [{ name: "Claude Desktop", extensions: ["mcpb"] }],
  };
  const { canceled, filePath } = win
    ? await dialog.showSaveDialog(win, options)
    : await dialog.showSaveDialog(options);
  if (canceled || !filePath) return null;
  await writeFile(
    filePath,
    claudeDesktopPackage(agentGatewayStatus().port, app.getVersion()),
  );
  return filePath;
}

/** New token; running clients must be given the new one. */
export async function rotateAgentGatewayToken(): Promise<AgentGatewayStatus> {
  ensureGatewayToken(true);
  await syncAgentGateway(true);
  return agentGatewayStatus();
}

export async function stopAgentGateway(): Promise<void> {
  await server?.stop();
  appControl.cancelAll();
  server = null;
  running = null;
}
