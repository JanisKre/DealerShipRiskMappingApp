import { join } from "path";
import { app, shell } from "electron";
import { autoUpdater } from "electron-updater";
import type { UpdateStatus } from "@shared/ipc-schema";
import { fetchWithResilience } from "./http.service";
import { updateChecksPolicy } from "./policy.service";
import { getSettings } from "./settings.service";
import { downloadInstaller } from "./update-download";
import {
  evaluateLatestRelease,
  LATEST_RELEASE_API,
  type MacArch,
  type ReleaseInstaller,
} from "./update-release";

/**
 * App updates from the GitHub releases of this repository.
 *
 * Every platform asks GitHub's API for the latest release (version and tag
 * only; no user data is sent). The Windows installer build can then download
 * the update with electron-updater, which checks the file's SHA-512 against
 * the release's `latest.yml`, and install it on restart. macOS builds are not
 * signed, and Squirrel.Mac only installs signed updates. There the app
 * downloads the disk image for its architecture, checks it against the size
 * and SHA-256 in GitHub's release listing (update-download.ts) and opens it;
 * the user drags the app into the Applications folder. On Linux, and when a
 * release lists no checksum, the update is a link to the release page.
 *
 * Development builds never check. The check can be switched off in the
 * settings (`autoUpdateCheck: false`); a manual check stays possible. A
 * machine-wide policy (`updateChecks`, policy.service.ts) beats the setting:
 * false stops every check, manual ones included, true keeps the automatic
 * check on.
 */

const FIRST_CHECK_DELAY_MS = 30_000;
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

type Listener = (status: UpdateStatus) => void;

let listener: Listener = () => {};
let status: UpdateStatus | null = null;
let updaterConfigured = false;
/** macOS: the disk image of the offered release, and where it was saved. */
let diskImage: ReleaseInstaller | null = null;
let diskImagePath: string | null = null;

function canAutoInstall(): boolean {
  return app.isPackaged && process.platform === "win32";
}

function canDownloadDiskImage(): boolean {
  return app.isPackaged && process.platform === "darwin";
}

/** An Intel build under Rosetta moves to the native build with the update. */
function macArch(): MacArch {
  return process.arch === "arm64" || app.runningUnderARM64Translation
    ? "arm64"
    : "x64";
}

/** The app's own folder for the download; update-download.ts clears it. */
function diskImageDirectory(): string {
  return join(app.getPath("temp"), "dealership-risk-update");
}

function baseStatus(): UpdateStatus {
  return {
    state: app.isPackaged ? "idle" : "unsupported",
    currentVersion: app.getVersion(),
    canAutoInstall: canAutoInstall(),
  };
}

function setStatus(next: UpdateStatus): UpdateStatus {
  status = next;
  listener(next);
  return next;
}

export function getUpdateStatus(): UpdateStatus {
  return status ?? (status = baseStatus());
}

function configureUpdater(): void {
  if (updaterConfigured) return;
  updaterConfigured = true;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = console;
  autoUpdater.on("download-progress", (progress: { percent: number }) => {
    setStatus({
      ...getUpdateStatus(),
      state: "downloading",
      progress: Math.min(1, Math.max(0, progress.percent / 100)),
    });
  });
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  const current = getUpdateStatus();
  if (!app.isPackaged) return current;
  // IT rolls out versions: GitHub is not asked at all.
  if (updateChecksPolicy() === false) return current;
  if (current.state === "checking" || current.state === "downloading")
    return current;
  if (current.state === "ready") return current;

  setStatus({ ...current, state: "checking", message: undefined });
  try {
    const response = await fetchWithResilience(
      LATEST_RELEASE_API,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": `DealershipRiskMapping/${app.getVersion()}`,
        },
      },
      { timeoutMs: 10_000 },
    );
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const release = evaluateLatestRelease(
      app.getVersion(),
      await response.json(),
    );
    const checkedAt = new Date().toISOString();
    if (!release?.available) {
      return setStatus({
        ...baseStatus(),
        state: "up-to-date",
        latestVersion: release?.latestVersion,
        checkedAt,
      });
    }
    diskImage = canDownloadDiskImage()
      ? (release.macDiskImages[macArch()] ?? null)
      : null;
    return setStatus({
      ...baseStatus(),
      state: "available",
      latestVersion: release.latestVersion,
      releaseUrl: release.releaseUrl,
      canDownload: diskImage !== null,
      checkedAt,
    });
  } catch (error) {
    console.warn("Update check failed:", error);
    return setStatus({
      ...baseStatus(),
      state: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * macOS: downloads the offered disk image, checks it and opens it. The
 * window passes nothing in: the file and its checksum come from the last
 * release check.
 */
async function downloadDiskImage(current: UpdateStatus): Promise<UpdateStatus> {
  const installer = diskImage;
  if (!installer || installer.version !== current.latestVersion) return current;
  setStatus({ ...current, state: "downloading", progress: 0 });
  let shownPercent = 0;
  try {
    diskImagePath = await downloadInstaller(
      installer,
      diskImageDirectory(),
      (share) => {
        // One status message per percent, not one per chunk.
        const percent = Math.floor(share * 100);
        if (percent === shownPercent) return;
        shownPercent = percent;
        setStatus({ ...current, state: "downloading", progress: share });
      },
    );
  } catch (error) {
    console.warn("Update download failed:", error);
    return setStatus({
      ...current,
      state: "error",
      progress: undefined,
      message: error instanceof Error ? error.message : String(error),
    });
  }
  const ready = setStatus({ ...current, state: "ready", progress: 1 });
  openDiskImage();
  return ready;
}

/** macOS: mounts the checked disk image and shows it in the Finder. */
function openDiskImage(): boolean {
  if (!diskImagePath) return false;
  void shell.openPath(diskImagePath).then((failure) => {
    if (failure) console.warn("Opening the update failed:", failure);
  });
  return true;
}

/**
 * Downloads the offered update: in the background on Windows, as a disk
 * image that is then opened on macOS.
 */
export async function downloadUpdate(): Promise<UpdateStatus> {
  const current = getUpdateStatus();
  if (current.state !== "available") return current;
  if (canDownloadDiskImage()) return downloadDiskImage(current);
  if (!canAutoInstall()) return current;
  configureUpdater();
  setStatus({ ...current, state: "downloading", progress: 0 });
  try {
    const result = await autoUpdater.checkForUpdates();
    const offered = result?.updateInfo.version;
    // electron-updater reads latest.yml itself; it must agree with the API.
    if (!offered || offered !== current.latestVersion) {
      throw new Error(
        `Release metadata does not match (${offered ?? "none"} vs ${current.latestVersion})`,
      );
    }
    await autoUpdater.downloadUpdate();
    return setStatus({ ...current, state: "ready", progress: 1 });
  } catch (error) {
    console.warn("Update download failed:", error);
    return setStatus({
      ...current,
      state: "error",
      progress: undefined,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Windows: quits and runs the downloaded installer, then restarts the app.
 * macOS: opens the downloaded disk image again.
 */
export function installUpdate(): boolean {
  if (getUpdateStatus().state !== "ready") return false;
  if (canDownloadDiskImage()) return openDiskImage();
  if (!canAutoInstall()) return false;
  // `before-quit` (closing the database) runs after the windows are closed.
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return true;
}

/** The policy first, then the user's setting. Exported for the tests. */
export function autoCheckEnabled(): boolean {
  const managed = updateChecksPolicy();
  if (managed !== undefined) return managed;
  try {
    return getSettings().autoUpdateCheck !== false;
  } catch {
    return true;
  }
}

/** Starts the background checks and forwards status changes to `onChange`. */
export function startUpdateChecks(onChange: Listener): void {
  listener = onChange;
  if (!app.isPackaged) return;
  const run = (): void => {
    if (autoCheckEnabled()) void checkForUpdates();
  };
  setTimeout(run, FIRST_CHECK_DELAY_MS);
  setInterval(run, CHECK_INTERVAL_MS).unref();
}
