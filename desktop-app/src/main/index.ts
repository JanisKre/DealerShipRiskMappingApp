import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  net,
  shell,
  nativeImage,
  session,
} from "electron";
import { externalUrl } from "./external-links";
import { join } from "path";
import {
  APP_ENTRY_URL,
  APP_ORIGIN,
  registerAppScheme,
  serveRenderer,
} from "./app-protocol";
import { registerIpcHandlers } from "./ipc";
import { denyWindowPermissions } from "./permissions";
import { saveBeforeClose } from "./close-flush";
import { startRadarHailBackgroundSync } from "./services/hail/hail-history/radar-hail.service";
import { checkDealerDirectoryUpdate } from "./services/search/dealer-directory.service";
import { warmUpDetector } from "./services/imagery/detection.service";
import { serveStateTile } from "./services/imagery/state-tiles.service";
import { pruneExpiredTiles } from "./services/imagery/tiles.service";
import { configureCustomOverpass } from "./services/boundary/overpass-client";
import { getSettings } from "./services/core/settings.service";
import {
  BASEMAP_IMAGE_HOST_SUFFIXES,
  BASEMAP_IMAGE_HOSTS,
  customTemplateHost,
  isAllowedRendererImageUrl,
} from "@shared/renderer-image-hosts";
import { closeDb, getDb, reclaimDatabaseSpace } from "./db/database";
import { closeCacheDb } from "./db/cache-database";
import { restrictDataFiles } from "./db/file-mode";
import { insertAiLogEntry } from "./db/ai-log.repo";
import { configureAiLog } from "./services/ai/ai-log.service";
import { effectiveAiLogRetention } from "@shared/ai-log";
import {
  setAgentControlWindow,
  stopAgentGateway,
  syncAgentGateway,
} from "./services/ai/agent-gateway/gateway.service";
import { configuredEgressHosts } from "@shared/egress-hosts";
import { IPC } from "@shared/ipc-channels";
import { applyPendingDataReset } from "./services/core/data-reset.service";
import {
  electronNetTransport,
  fetchWithResilience,
  setHttpTransport,
  setUserAgent,
} from "./services/core/http.service";
import { setConfiguredEgressHosts } from "./services/core/egress";
import { installFileLogging, logToFile } from "./services/core/log.service";
import { startUpdateChecks } from "./services/core/update.service";
import {
  applyProxyPolicy,
  getPolicy,
  loadPolicy,
  policyWindowHosts,
  proxyPromptAllowed,
} from "./services/core/policy.service";
import {
  configureProxyAuth,
  currentProxyAuth,
} from "./services/core/proxy-auth.service";
import {
  electronSignInRequest,
  ProxySignInScheduler,
  signInToProxy,
  withProxySignIn,
} from "./services/core/proxy-signin.service";
import { ProxyAuthPushSchema } from "@shared/proxy-auth";
import { applyPendingRestore } from "./services/core/backup.service";
import { pruneGeocodingCache } from "./services/search/geocoding.service";

// Unpackaged dev runs are an unsigned generic "Electron", so macOS re-asks for
// the Keychain password on every start. A mock keychain avoids that; it is
// never enabled in packaged builds, which keep the real OS keychain. Keys
// saved in dev are therefore not readable by a packaged build.
if (process.platform === "darwin" && !app.isPackaged) {
  app.commandLine.appendSwitch("use-mock-keychain");
}

// End-to-end tests start the built app against a throw-away profile so they
// never read or change the user's portfolios. Unpackaged runs only.
const e2eUserData = process.env["DRM_E2E_USER_DATA"];
if (!app.isPackaged && e2eUserData) {
  app.setPath("userData", e2eUserData);
}
// They also run without a visible window by default, so a test run does not
// take the screen and keyboard focus from whoever works on the machine
// (DRM_E2E_SHOW=1 in the tests shows it). Unpackaged runs only.
const e2eHidden = !app.isPackaged && process.env["DRM_E2E_HIDDEN"] === "1";
// No Dock icon and never the active app, from the first moment on: set only
// once the app was ready, the icon appeared in the Dock at every test start.
if (e2eHidden && process.platform === "darwin") {
  app.setActivationPolicy("accessory");
}

// The renderer's own scheme must be known before the app is ready.
registerAppScheme();

// One instance per profile: two windows on the same database overwrote each
// other's portfolio. A second start brings the running window to the front.
// Checked before anything touches the profile (the data reset below).
if (!app.requestSingleInstanceLock()) {
  process.exit(0);
}

// "Delete all data" from the previous session runs before any file is open.
const userDataDir = app.getPath("userData");
const dataReset = applyPendingDataReset(userDataDir);

// Main-process console output also goes to <userData>/logs/main.log.
installFileLogging(join(userDataDir, "logs"));
console.info(
  `Dealership Risk Mapping ${app.getVersion()} starting (${process.platform} ${process.arch}, Electron ${process.versions.electron}, packaged: ${app.isPackaged})`,
);
if (dataReset.applied) console.info("Local data deleted as requested.");
if (dataReset.failed.length > 0) {
  console.error("Deleting local data failed for:", dataReset.failed);
}
// A backup restore confirmed in the previous session, before the database
// is opened (backup.service.ts).
const restore = applyPendingRestore(userDataDir);
if (restore.applied) {
  console.info(
    `Database backup restored; previous database kept as ${restore.keptAs}`,
  );
} else if (restore.problem) {
  console.error(`Database backup not restored (${restore.problem}).`);
}

// Machine-wide policy (docs/admin-guide.md), read once before the network
// stack starts: integrated-auth switches must be on the command line.
loadPolicy();
applyProxyPolicy((name, value) => app.commandLine.appendSwitch(name, value));
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});
// Observes without replacing Electron's default crash dialog.
process.on("uncaughtExceptionMonitor", (error) => {
  logToFile("error", "Uncaught exception:", error);
});
app.on("render-process-gone", (_event, _contents, details) => {
  console.error("Renderer process gone:", details.reason, details.exitCode);
});
app.on("child-process-gone", (_event, details) => {
  console.error(
    "Child process gone:",
    details.type,
    details.reason,
    details.name ?? "",
    details.exitCode,
  );
});

function isRendererUrl(
  rawUrl: string,
  rendererUrl: string | undefined,
): boolean {
  try {
    if (rendererUrl)
      return new URL(rawUrl).origin === new URL(rendererUrl).origin;
    // The router keeps its route in the hash ("index.html#/settings"): a
    // reload of the app's own page from any route is the app's page.
    const target = new URL(rawUrl);
    target.hash = "";
    return target.origin === APP_ORIGIN && target.toString() === APP_ENTRY_URL;
  } catch {
    return false;
  }
}

/**
 * A crashed or hung renderer used to leave an empty window behind. The
 * user is told and can reload the page; the portfolio comes back from the
 * last save (autosave and the analysis checkpoints).
 */
function watchRenderer(window: BrowserWindow): void {
  let asking = false;
  const offerReload = async (
    message: string,
    detail: string,
  ): Promise<void> => {
    if (asking || window.isDestroyed()) return;
    asking = true;
    try {
      const { response } = await dialog.showMessageBox(window, {
        type: "error",
        buttons: ["Reload", "Quit"],
        defaultId: 0,
        cancelId: 1,
        message,
        detail: `${detail}\n\nChanges since the last automatic save may be missing. Log: ${join(app.getPath("userData"), "logs", "main.log")}`,
      });
      if (window.isDestroyed()) return;
      if (response === 0) window.webContents.reload();
      else app.quit();
    } finally {
      asking = false;
    }
  };
  window.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit") return;
    void offerReload(
      "The window stopped working",
      `Reason: ${details.reason} (exit code ${details.exitCode}).`,
    );
  });
  window.on("unresponsive", () => {
    console.warn("Renderer unresponsive");
  });
}

/** Set once a quit started, so a window held for saving resumes it. */
let quitting = false;

// Resolved once and reused for both the BrowserWindow icon (title bar on
// Windows/Linux) and the macOS Dock icon set below — on macOS, Electron's
// `BrowserWindow` `icon` option only affects the window itself, never the
// Dock/Cmd+Tab icon, which otherwise falls back to the generic Electron
// logo while running unpackaged (a packaged build already gets the right
// icon from `electron-builder.json`'s `mac.icon`, baked into the bundle).
const appIcon = nativeImage.createFromPath(
  join(__dirname, "../../resources/icon.png"),
);

/**
 * Main process: app lifecycle + window. Security baseline:
 * contextIsolation on, sandbox on, nodeIntegration off. The renderer reaches
 * Node exclusively via the IPC channels exposed in the preload.
 */
function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 940,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: "Dealership Risk Mapping",
    icon: appIcon,
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // Release builds have no developer tools: they would give whoever
      // sits at the window (or a shortcut) a console in the app's origin.
      devTools: !app.isPackaged,
      // A window that is never shown would otherwise throttle timers and
      // animation frames like a background tab.
      backgroundThrottling: !e2eHidden,
    },
  });

  mainWindow.on("ready-to-show", () => {
    if (!e2eHidden) mainWindow.show();
  });
  watchRenderer(mainWindow);
  // Save pending changes before the window goes; a quit that was held for
  // this is resumed afterwards (macOS keeps the app open otherwise).
  saveBeforeClose(mainWindow, () => {
    if (quitting) setImmediate(() => app.quit());
  });

  // Renderer warnings and errors are part of the support log as well.
  mainWindow.webContents.on("console-message", (details) => {
    if (details.level !== "warning" && details.level !== "error") return;
    logToFile(
      details.level === "error" ? "error" : "warn",
      `[renderer] ${details.message} (${details.sourceId}:${details.lineNumber})`,
    );
  });

  // External links: https and mailto only (see external-links.ts).
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const target = externalUrl(url);
    if (target) void shell.openExternal(target);
    return { action: "deny" };
  });

  const rendererUrl = !app.isPackaged
    ? process.env["ELECTRON_RENDERER_URL"]
    : undefined;
  // The page never navigates away, and nothing opens because it tried: a
  // redirect in injected markup needs no click. Links use target="_blank"
  // and go through the handler above.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isRendererUrl(url, rendererUrl)) event.preventDefault();
  });

  if (!app.isPackaged && process.env["ELECTRON_RENDERER_URL"]) {
    mainWindow.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    mainWindow.loadURL(APP_ENTRY_URL);
  }

  return mainWindow;
}

/**
 * Menu of release builds: Electron's default menu offers "Toggle Developer
 * Tools" and "Force Reload". This one keeps what the window needs, the
 * macOS app menu, editing (copy and paste in text fields on macOS) and
 * zoom, and nothing that opens the page's internals.
 */
function releaseMenu(): Menu {
  const view: Electron.MenuItemConstructorOptions = {
    label: "View",
    submenu: [
      { role: "resetZoom" },
      { role: "zoomIn" },
      { role: "zoomOut" },
      { type: "separator" },
      { role: "togglefullscreen" },
    ],
  };
  return Menu.buildFromTemplate(
    process.platform === "darwin"
      ? [
          { role: "appMenu" },
          { role: "editMenu" },
          view,
          { role: "windowMenu" },
        ]
      : [{ role: "editMenu" }, view],
  );
}

/** Hosts reported once each when a window request to them is blocked. */
const blockedHosts = new Set<string>();
let extraHostsCache: { at: number; hosts: string[] } | null = null;

/** The custom tile server, policy hosts and, in dev runs, the dev server. */
function extraWindowHosts(): string[] {
  const now = Date.now();
  if (extraHostsCache && now - extraHostsCache.at < 2_000)
    return extraHostsCache.hosts;
  // Hosts the administrator allowed in the machine-wide policy.
  const hosts: string[] = [...policyWindowHosts()];
  try {
    const custom = customTemplateHost(getSettings().wmsTileUrl);
    if (custom) hosts.push(custom);
  } catch {
    // Unreadable settings: the fixed hosts only.
  }
  const dev = !app.isPackaged
    ? process.env["ELECTRON_RENDERER_URL"]
    : undefined;
  if (dev) {
    try {
      hosts.push(new URL(dev).hostname.toLowerCase());
    } catch {
      // Not a URL: no dev server.
    }
  }
  extraHostsCache = { at: now, hosts };
  return hosts;
}

/**
 * The window may fetch from its own origin only (CSP `connect-src`), but
 * images from any https host, since the user can add an own tile server.
 * Here every http(s) request a window makes is held against the hosts the
 * app actually draws tiles from, so injected markup could not send data
 * out as an image URL. Requests of the main and utility processes carry
 * no web contents and pass untouched.
 */
function restrictWindowRequests(): void {
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*"] },
    (details, callback) => {
      if (details.webContentsId == null) return callback({});
      if (isAllowedRendererImageUrl(details.url, extraWindowHosts()))
        return callback({});
      let host = details.url;
      try {
        host = new URL(details.url).host;
      } catch {
        // Keep the raw URL for the log line.
      }
      if (!blockedHosts.has(host)) {
        blockedHosts.add(host);
        console.warn(`Blocked a window request to an unlisted host: ${host}`);
      }
      callback({ cancel: true });
    },
  );
}

/**
 * Authentication challenges. Integrated authentication (NTLM, Kerberos,
 * Negotiate) is answered by Chromium itself with the signed-in user's
 * credentials, for proxies and for the servers in the policy's
 * `proxy.authServerAllowlist`; it never reaches this handler. A proxy that
 * asks for a user name and password (Basic, Digest) gets a prompt in the
 * app window (services/core/proxy-auth.service.ts): answered once, refused on
 * cancel, after two minutes, without an app window, or when the policy's
 * `proxy.prompt` is false. The password is never stored or logged
 * (docs/admin-guide.md, "Network, proxy and TLS inspection").
 *
 * The challenges come from two places: `app.on("login")` below (utility
 * processes forked with `respondToAuthRequestsFromMainProcess`, and window
 * requests that may ask), and the main process's own sign-in handshake
 * (services/core/proxy-signin.service.ts), since its `net.fetch` never raises
 * `login`. Every other challenge keeps Electron's default (refused).
 *
 * A window in the background still asks: a background analysis must be
 * able to sign in. The window is not focused by force (keystrokes meant
 * for another app must not land in a password field); it is shown if it
 * was hidden and flashes (taskbar) or bounces (Dock) until the user turns
 * to it. A hidden test run (DRM_E2E_HIDDEN) gets the prompt without being
 * shown, so a test can answer it.
 */
function handleProxyLogins(): void {
  const prompter = configureProxyAuth({
    promptAllowed: proxyPromptAllowed,
    promptTarget: () => {
      const window = mainWindow;
      // Only the app window has the prompt (and passes the IPC sender check).
      if (!window || window.isDestroyed()) return null;
      const contents = window.webContents;
      return {
        isDestroyed: () => window.isDestroyed() || contents.isDestroyed(),
        send: (push) => {
          const checked = ProxyAuthPushSchema.safeParse(push);
          if (!checked.success) return;
          contents.send(IPC.proxyAuthRequest, checked.data);
          if (checked.data.type === "open") drawAttentionTo(window);
        },
      };
    },
    log: (message, level) =>
      level === "warn" ? console.warn(message) : console.info(message),
  });
  app.on("login", (event, _webContents, details, authInfo, callback) => {
    if (!authInfo.isProxy) return;
    event.preventDefault();
    // webContents is null for a utility process; the prompt goes to the
    // app window either way.
    prompter.handle(
      {
        host: authInfo.host,
        port: authInfo.port,
        realm: authInfo.realm ?? "",
        scheme: authInfo.scheme,
      },
      callback,
      { firstAttempt: details.firstAuthAttempt },
    );
  });
  // Remembered answers live in memory until quit; open prompts are refused.
  app.on("will-quit", () => prompter.clear());
}

/** Makes a window in the background noticeable without taking the focus. */
function drawAttentionTo(window: BrowserWindow): void {
  if (window.isDestroyed() || window.isFocused() || e2eHidden) return;
  if (!window.isVisible()) window.showInactive();
  // Taskbar flash on Windows and Linux, a Dock bounce on macOS.
  window.flashFrame(true);
  window.once("focus", () => {
    if (!window.isDestroyed()) window.flashFrame(false);
  });
}

/**
 * The window's map tiles are cross-origin images: Chromium never asks for
 * proxy credentials for them, but reuses those the main process signed in
 * with. So the main process signs in to the proxy of the basemap hosts
 * once the window has loaded (it shows the prompt), and again when a
 * window request fails at the proxy. Tiles that failed before the sign-in
 * load on the next pan or zoom.
 */
function signInForWindowImages(window: BrowserWindow): void {
  const scheduler = new ProxySignInScheduler({
    resolveProxy: (url) => session.defaultSession.resolveProxy(url),
    // A GET whose body is dropped at once: a `net.fetch` HEAD that gets a
    // proxy's 407 hangs the main process (Electron 45).
    probe: async (url) => {
      // It only has to reach the proxy; where the host points is no matter.
      const response = await fetchWithResilience(
        url,
        { redirect: "follow" },
        { retries: 0 },
      );
      await response.body?.cancel().catch(() => undefined);
    },
    // Only failures are logged: the map stays grey until the next sign-in.
    log: (message) => console.warn(message),
  });
  session.defaultSession.webRequest.onErrorOccurred(
    { urls: ["https://*/*"] },
    (details) => {
      if (details.webContentsId == null) return;
      if (!/ERR_TUNNEL_CONNECTION_FAILED|ERR_PROXY_AUTH/.test(details.error))
        return;
      void scheduler.ensure(details.url);
    },
  );
  window.webContents.once("did-finish-load", () => {
    setTimeout(() => {
      const hosts: string[] = [
        ...BASEMAP_IMAGE_HOSTS,
        ...BASEMAP_IMAGE_HOST_SUFFIXES,
      ];
      try {
        const custom = customTemplateHost(getSettings().wmsTileUrl);
        if (custom) hosts.unshift(custom);
      } catch {
        // Unreadable settings: the fixed hosts only.
      }
      // One sign-in per proxy: hosts behind the same proxy wait for it.
      void (async () => {
        for (const host of hosts) await scheduler.ensure(`https://${host}/`);
      })();
    }, PROXY_SIGNIN_DELAY_MS);
  });
}

let mainWindow: BrowserWindow | null = null;
const STARTUP_CHECK_DELAY_MS = 15_000;
/** After the window has loaded, so its prompt is listening. */
const PROXY_SIGNIN_DELAY_MS = 1_000;
/** After the window is up, so loading the model does not slow the first paint. */
const DETECTOR_WARM_UP_DELAY_MS = 1_500;

app.whenReady().then(() => {
  serveRenderer(join(__dirname, "../renderer"), {
    serveStateTile,
    devRendererUrl: app.isPackaged
      ? undefined
      : process.env["ELECTRON_RENDERER_URL"],
  });
  // Chromium's network stack: system proxy and OS certificate store. A
  // proxy that asks for a password gets a sign-in handshake, since
  // `net.fetch` itself never raises `login` (services/core/proxy-signin.service.ts).
  const openSignInRequest = electronSignInRequest((options) =>
    net.request(options),
  );
  setHttpTransport(
    withProxySignIn(
      electronNetTransport((input, init) => net.fetch(input, init)),
      (url, signal, hooks) =>
        signInToProxy(
          url,
          { open: openSignInRequest, prompter: currentProxyAuth },
          signal,
          hooks,
        ),
    ),
  );
  // Public services ask clients to identify themselves (Nominatim policy).
  setUserAgent(
    `DealershipRiskMapping-Desktop/${app.getVersion()} (+https://github.com/JanisKre/DealerShipRiskMappingApp)`,
  );

  denyWindowPermissions(session.defaultSession);
  restrictWindowRequests();
  handleProxyLogins();

  if (app.isPackaged) Menu.setApplicationMenu(releaseMenu());

  if (process.platform === "win32") {
    app.setAppUserModelId("io.github.janiskre.dealership-risk-mapping");
  }
  if (process.platform === "darwin" && !app.isPackaged && !e2eHidden) {
    app.dock?.setIcon(appIcon);
  }

  // No page may embed a <webview> (a frame with its own preferences).
  app.on("web-contents-created", (_, contents) => {
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });

  app.on("browser-window-created", (_, window) => {
    if (!app.isPackaged) {
      window.webContents.on("before-input-event", (_, input) => {
        if (input.key === "F12") window.webContents.toggleDevTools();
        if (input.key === "F5") window.webContents.reload();
      });
    }
  });

  try {
    getDb(); // DB + Tabellen initialisieren
  } catch (error) {
    // Without a database there is no window to show an error in: say what
    // happened instead of quitting silently (newer schema after a
    // downgrade, failed migration backup, full disk, locked file).
    console.error("Opening the local database failed:", error);
    dialog.showErrorBox(
      "Local database could not be opened",
      `Dealership Risk Mapping cannot start because its database could not be opened.\n\n${error instanceof Error ? error.message : String(error)}\n\nData folder: ${userDataDir}\nLog: ${join(userDataDir, "logs", "main.log")}`,
    );
    app.exit(1);
    return;
  }
  // Databases, backups and logs: readable by this user only. The cache
  // database is opened later and sees to its own files (cache-database.ts).
  restrictDataFiles(userDataDir);
  // Requests beyond the built-in services go only to the addresses saved in
  // the settings and the policy (@shared/egress-hosts); read from the
  // database, hence installed once it is open.
  setConfiguredEgressHosts(() =>
    configuredEgressHosts(getSettings(), getPolicy(), policyWindowHosts()),
  );
  // AI record book: every provider request is written to the local database.
  configureAiLog(
    (entry) =>
      insertAiLogEntry(
        entry,
        effectiveAiLogRetention(getSettings().aiLogRetention),
      ),
    () => {
      try {
        return getSettings().aiLogEnabled !== false;
      } catch {
        return false;
      }
    },
  );
  try {
    configureCustomOverpass(getSettings().overpassUrl);
  } catch (error) {
    console.warn("Reading the Overpass setting failed:", error);
  }
  if (dataReset.failed.length > 0) {
    dialog.showErrorBox(
      "Local data not fully deleted",
      `These files could not be removed and will be retried on the next start:\n\n${dataReset.failed.join("\n")}`,
    );
  }
  mainWindow = createWindow();
  signInForWindowImages(mainWindow);
  registerIpcHandlers(() => mainWindow);
  setAgentControlWindow(() => mainWindow);
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  // GitHub release check (packaged builds, unless switched off).
  startUpdateChecks((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC.updateChanged, status);
    }
  });
  // Once the app has settled: does Overture have a newer dealer release?
  // Throttled to once a day and skipped until a directory was downloaded.
  setTimeout(() => void checkDealerDirectoryUpdate(), STARTUP_CHECK_DELAY_MS);
  // Housekeeping: expired imagery tiles only take up room in the database.
  setTimeout(() => {
    pruneExpiredTiles();
    reclaimDatabaseSpace();
  }, STARTUP_CHECK_DELAY_MS * 2);
  // Geocoding answers hold addresses: kept no longer than the retention.
  setTimeout(() => {
    try {
      const removed = pruneGeocodingCache();
      if (removed > 0)
        console.info(`Geocoding cache: ${removed} old answers removed.`);
    } catch (error) {
      console.warn("Pruning the geocoding cache failed:", error);
    }
  }, STARTUP_CHECK_DELAY_MS);
  // Load the vehicle model while the user is still looking at the map, so
  // the first analysis does not wait for the inference processes to start.
  setTimeout(() => warmUpDetector(), DETECTOR_WARM_UP_DELAY_MS);
  // DWD keeps radar hail cells for 48 h only: keep the archive filling.
  startRadarHailBackgroundSync();
  // Local agent gateway (MCP, A2A, AG-UI): only if the user enabled it.
  void syncAgentGateway();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  quitting = true;
});

// After every window has closed (and saved its portfolio), not before.
app.on("will-quit", () => {
  void stopAgentGateway();
  closeDb();
  closeCacheDb();
});
