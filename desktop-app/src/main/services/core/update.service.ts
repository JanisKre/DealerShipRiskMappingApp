import { rmSync } from "fs";
import { basename, join } from "path";
import { app, shell } from "electron";
import { autoUpdater } from "electron-updater";
import type { UpdateStatus } from "@shared/ipc-schema";
import { fetchWithResilience } from "./http.service";
import { updateChecksPolicy } from "./policy.service";
import { getSettings } from "./settings.service";
import { downloadInstaller } from "./update-download";
import {
  replaceableBundle,
  stageFromDiskImage,
  swapBundle,
} from "./update-mac-install";
import {
  evaluateLatestRelease,
  LATEST_RELEASE_API,
  releaseDownloadBase,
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
 * downloads the disk image for its architecture and checks it against the
 * size and SHA-256 in GitHub's release listing (update-download.ts). Where
 * the user owns the app and may write its folder, the app copies the new
 * version out of the image and swaps itself for it on restart
 * (update-mac-install.ts); elsewhere, or when that fails, it opens the image
 * and the user drags the app into the Applications folder. On Linux, and
 * when a release lists no checksum, the update is a link to the release page.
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
/**
 * macOS: this app's bundle when it may replace itself, the new app copied
 * out of the disk image, and whether the swap is set up for this quit.
 */
let ownBundle: string | null = null;
let stagedApp: string | null = null;
let swapAtQuit = false;

/** Windows installer builds update through electron-updater. */
function usesElectronUpdater(): boolean {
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
    canAutoInstall: usesElectronUpdater(),
  };
}

/** macOS: this app's bundle if it may replace itself, else null (logged). */
function findOwnBundle(): string | null {
  const found = replaceableBundle(app.getPath("exe"), app.getPath("temp"));
  if (found.bundle) return found.bundle;
  console.warn(
    `The update is offered as a disk image: ${found.reason ?? "unknown"}.`,
  );
  return null;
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
    ownBundle = diskImage ? findOwnBundle() : null;
    return setStatus({
      ...baseStatus(),
      state: "available",
      latestVersion: release.latestVersion,
      releaseUrl: release.releaseUrl,
      canAutoInstall: usesElectronUpdater() || ownBundle !== null,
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
 * macOS: downloads the offered disk image and checks it. Then either the
 * new app is copied out of it, ready to take this app's place on restart,
 * or (where the app cannot replace itself, or the copy fails) the image is
 * opened for the user. The window passes nothing in: the file and its
 * checksum come from the last release check.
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
  stagedApp = null;
  if (ownBundle) {
    try {
      stagedApp = await stageFromDiskImage({
        diskImage: diskImagePath,
        version: installer.version,
        stagingDir: join(diskImageDirectory(), "staged"),
        mountRoot: app.getPath("temp"),
      });
    } catch (error) {
      console.warn(
        "Preparing the update failed; it is offered as a disk image:",
        error,
      );
    }
  }
  if (stagedApp) return setStatus({ ...current, state: "ready", progress: 1 });
  const ready = setStatus({
    ...current,
    state: "ready",
    progress: 1,
    canAutoInstall: false,
  });
  openDiskImage();
  return ready;
}

/**
 * macOS: quits, puts the prepared app in this app's place and starts it.
 * The swap runs in the `quit` event, after the windows saved and the
 * database closed; the relauncher waits for this process to end and then
 * starts the executable at the same path, which is the new version's.
 */
function restartIntoStagedApp(bundle: string, staged: string): boolean {
  if (swapAtQuit) return true;
  swapAtQuit = true;
  app.once("quit", () => {
    try {
      swapBundle(
        bundle,
        staged,
        join(diskImageDirectory(), "replaced", basename(bundle)),
      );
    } catch (error) {
      // The old bundle is back in place and starts again unchanged.
      console.warn("Installing the update failed:", error);
      return;
    }
    // The old version and the disk image: about a gigabyte.
    try {
      rmSync(diskImageDirectory(), { recursive: true, force: true });
    } catch {
      // Left to the next download, which clears the folder.
    }
  });
  app.relaunch();
  setImmediate(() => app.quit());
  return true;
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
  if (!usesElectronUpdater()) return current;
  configureUpdater();
  setStatus({ ...current, state: "downloading", progress: 0 });
  try {
    // The files of the release that was checked and offered, not of whatever
    // is the latest one by now.
    autoUpdater.setFeedURL({
      provider: "generic",
      url: releaseDownloadBase(current.latestVersion ?? ""),
      useMultipleRangeRequest: false,
    });
    const result = await autoUpdater.checkForUpdates();
    const offered = result?.updateInfo.version;
    // electron-updater reads latest.yml itself; it must name that version.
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
 * macOS: restarts into the prepared app, or opens the downloaded disk image
 * again where the user installs it.
 */
export function installUpdate(): boolean {
  const current = getUpdateStatus();
  if (current.state !== "ready") return false;
  if (canDownloadDiskImage()) {
    return current.canAutoInstall && ownBundle && stagedApp
      ? restartIntoStagedApp(ownBundle, stagedApp)
      : openDiskImage();
  }
  if (!usesElectronUpdater()) return false;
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
