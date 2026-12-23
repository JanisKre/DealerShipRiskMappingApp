import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@shared/ipc-schema";
import { signManifest } from "../../../../scripts/sign-update.mjs";

// A folder that does not exist: the service clears its update folder after
// a swap, and a test must not delete anything real.
const TEMP = "/nonexistent-drm-update-test";
// Built with `join`, as the service builds them: the tests also run on
// Windows, where the separator differs.
const UPDATE_DIR = join(TEMP, "dealership-risk-update");
const DISK_IMAGE = join(UPDATE_DIR, "checked.dmg");
const BUNDLE = "/Applications/Dealership Risk Mapping.app";
const STAGED = join(UPDATE_DIR, "staged", "Dealership Risk Mapping.app");

const electron = vi.hoisted(() => ({
  app: {
    isPackaged: true,
    runningUnderARM64Translation: false,
    getVersion: () => "0.8.0",
    getPath: (name: string): string =>
      name === "exe"
        ? "/Applications/Dealership Risk Mapping.app/Contents/MacOS/Dealership Risk Mapping"
        : "/nonexistent-drm-update-test",
    once: vi.fn(),
    relaunch: vi.fn(),
    quit: vi.fn(),
  },
  shell: { openPath: vi.fn(async () => "") },
}));
vi.mock("electron", () => electron);
const autoUpdater = vi.hoisted(() => ({
  on: vi.fn(),
  setFeedURL: vi.fn(),
  checkForUpdates: vi.fn(),
  downloadUpdate: vi.fn(),
  quitAndInstall: vi.fn(),
}));
vi.mock("electron-updater", () => ({ autoUpdater }));
vi.mock("./policy.service", () => ({ updateChecksPolicy: () => undefined }));
vi.mock("./settings.service", () => ({ getSettings: () => ({}) }));
const downloadInstaller = vi.hoisted(() => vi.fn());
const isVerifiedCopy = vi.hoisted(() => vi.fn());
vi.mock("./update-download", () => ({ downloadInstaller, isVerifiedCopy }));
const macInstall = vi.hoisted(() => ({
  replaceableBundle: vi.fn(),
  stageFromDiskImage: vi.fn(),
  swapBundle: vi.fn(),
}));
vi.mock("./update-mac-install", () => macInstall);

const SHA = "54ce7adcfe701e66e13d8f0e5f92a4625c1dca5e18482697b4f70ed74efa6c3a";
const MAC = "dealership-risk-desktop-mac-arm64.dmg";
const WINDOWS = "dealership-risk-desktop-win-x64.exe";
const maintainer = generateKeyPairSync("ed25519");

/** GitHub's answers: the latest release and the signature file for it. */
function latestRelease(
  names: string[],
  options: { tag?: string; signature?: Response } = {},
): void {
  const signature = signManifest(
    maintainer.privateKey,
    "0.9.0",
    names.map((name) => ({ name, size: 1000, sha256: SHA })),
  );
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
    String(input).endsWith("/releases/latest")
      ? new Response(JSON.stringify({ tag_name: options.tag ?? "v0.9.0" }))
      : (options.signature ?? new Response(JSON.stringify(signature))),
  );
}

async function loadService(
  platform: NodeJS.Platform,
  arch = "arm64",
): Promise<typeof import("./update.service")> {
  vi.resetModules();
  const publicKey = maintainer.publicKey
    .export({ format: "der", type: "spki" })
    .toString("base64");
  vi.doMock("./update-keys.json", () => ({
    default: { keys: [{ id: "test", publicKey }] },
  }));
  Object.defineProperty(process, "platform", { value: platform });
  Object.defineProperty(process, "arch", { value: arch });
  return import("./update.service");
}

const original = { platform: process.platform, arch: process.arch };
function restore(): void {
  vi.restoreAllMocks();
  Object.defineProperty(process, "platform", { value: original.platform });
  Object.defineProperty(process, "arch", { value: original.arch });
}

describe("releases that are not offered", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(restore);

  it.each(["darwin", "win32", "linux"] as const)(
    "is one without the maintainer's signature (%s)",
    async (platform) => {
      const service = await loadService(platform, "x64");
      latestRelease([MAC, WINDOWS], {
        signature: new Response("{}", { status: 404 }),
      });
      const missing = await service.checkForUpdates();
      expect(missing).toMatchObject({
        state: "error",
        problem: "not-signed-yet",
      });
      // No link either: nobody vouches for that release.
      expect(missing.releaseUrl).toBeUndefined();

      const foreign = signManifest(
        generateKeyPairSync("ed25519").privateKey,
        "0.9.0",
        [{ name: WINDOWS, size: 1, sha256: SHA }],
      );
      latestRelease([], { signature: new Response(JSON.stringify(foreign)) });
      expect(await service.checkForUpdates()).toMatchObject({
        state: "error",
        message: "Version 0.9.0 is not signed by the maintainer",
      });
    },
  );

  it('is one whose tag is not v1.2.3, which is not "up to date" either', async () => {
    latestRelease([MAC, WINDOWS], { tag: "0.9.0" });
    const service = await loadService("win32", "x64");
    expect((await service.checkForUpdates()).state).toBe("error");
  });
});

describe("update service on Windows", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    isVerifiedCopy.mockReset();
    autoUpdater.quitAndInstall.mockReset();
    autoUpdater.setFeedURL.mockReset();
    autoUpdater.downloadUpdate.mockClear();
    autoUpdater.checkForUpdates.mockResolvedValue({
      updateInfo: { version: "0.9.0" },
    });
    autoUpdater.downloadUpdate.mockResolvedValue(["C:\\cache\\update.exe"]);
  });
  afterEach(restore);

  it("installs the download when it is the signed file", async () => {
    latestRelease([MAC, WINDOWS]);
    isVerifiedCopy.mockResolvedValue(true);
    const service = await loadService("win32", "x64");
    expect(await service.checkForUpdates()).toMatchObject({
      state: "available",
      canAutoInstall: true,
    });
    expect((await service.downloadUpdate()).state).toBe("ready");
    expect(isVerifiedCopy).toHaveBeenCalledExactlyOnceWith(
      "C:\\cache\\update.exe",
      expect.objectContaining({ name: WINDOWS, size: 1000, sha256: SHA }),
    );
    expect(service.installUpdate()).toBe(true);
    // From the release it offered, whatever is the latest one by now.
    expect(autoUpdater.setFeedURL).toHaveBeenCalledExactlyOnceWith({
      provider: "generic",
      url: "https://github.com/JanisKre/DealerShipRiskMappingApp/releases/download/v0.9.0/",
      useMultipleRangeRequest: false,
    });
    expect(autoUpdater.setFeedURL.mock.invocationCallOrder[0]).toBeLessThan(
      autoUpdater.checkForUpdates.mock.invocationCallOrder.at(-1) ?? 0,
    );
  });

  it("downloads nothing when the files name another version", async () => {
    latestRelease([WINDOWS]);
    autoUpdater.checkForUpdates.mockResolvedValue({
      updateInfo: { version: "0.9.1" },
    });
    const service = await loadService("win32", "x64");
    await service.checkForUpdates();
    expect((await service.downloadUpdate()).state).toBe("error");
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
  });

  it("never runs another file than the signed one", async () => {
    latestRelease([MAC, WINDOWS]);
    isVerifiedCopy.mockResolvedValue(false);
    const service = await loadService("win32", "x64");
    await service.checkForUpdates();
    expect(await service.downloadUpdate()).toMatchObject({
      state: "error",
      message: "The download does not match the signed checksum",
    });
    expect(service.installUpdate()).toBe(false);
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  });

  it("only links to the release when no Windows installer is signed", async () => {
    latestRelease([MAC]);
    const service = await loadService("win32", "x64");
    expect(await service.checkForUpdates()).toMatchObject({
      state: "available",
      canAutoInstall: false,
    });
    expect((await service.downloadUpdate()).state).toBe("available");
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
  });
});

describe("a Windows app installed for all users", () => {
  beforeEach(() => {
    vi.stubEnv("ProgramFiles", "C:\\Program Files");
    autoUpdater.downloadUpdate.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    restore();
  });

  it.each([
    ["C:\\Program Files\\Dealership Risk Mapping\\app.exe", false],
    ["c:\\program files\\Dealership Risk Mapping\\app.exe", false],
    ["C:\\Program Files Old\\app.exe", true],
    ["C:\\Users\\me\\AppData\\Local\\Programs\\drm\\app.exe", true],
  ])("%s: updates itself: %s", async (executable, updatesItself) => {
    const getPath = vi
      .spyOn(electron.app, "getPath")
      .mockImplementation((name) => (name === "exe" ? executable : TEMP));
    latestRelease([MAC, WINDOWS]);
    const service = await loadService("win32", "x64");
    expect(await service.checkForUpdates()).toMatchObject({
      state: "available",
      canAutoInstall: updatesItself,
      canDownload: false,
      releaseUrl:
        "https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.9.0",
    });
    if (!updatesItself) {
      expect((await service.downloadUpdate()).state).toBe("available");
      expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
    }
    getPath.mockRestore();
  });
});

describe("update service on macOS", () => {
  beforeEach(() => {
    electron.app.runningUnderARM64Translation = false;
    electron.shell.openPath.mockClear();
    electron.app.once.mockReset();
    electron.app.relaunch.mockReset();
    electron.app.quit.mockReset();
    downloadInstaller.mockReset();
    macInstall.stageFromDiskImage.mockReset();
    macInstall.swapBundle.mockReset();
    // The disk-image tests: an app the user may not replace.
    macInstall.replaceableBundle.mockReset();
    macInstall.replaceableBundle.mockReturnValue({
      reason: "the app belongs to another user",
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(restore);

  it("downloads the disk image for this architecture and opens the checked file", async () => {
    latestRelease([MAC, WINDOWS]);
    downloadInstaller.mockImplementation(
      async (_installer, _directory, onProgress: (share: number) => void) => {
        onProgress(0.004);
        onProgress(0.5);
        onProgress(1);
        return DISK_IMAGE;
      },
    );
    const service = await loadService("darwin");
    const seen: UpdateStatus[] = [];
    service.startUpdateChecks((status) => seen.push(status));

    const offered = await service.checkForUpdates();
    expect(offered).toMatchObject({
      state: "available",
      latestVersion: "0.9.0",
      canAutoInstall: false,
      canDownload: true,
    });

    const ready = await service.downloadUpdate();
    expect(ready).toMatchObject({ state: "ready", canDownload: true });
    expect(downloadInstaller.mock.calls[0]?.[0]).toMatchObject({
      name: "dealership-risk-desktop-mac-arm64.dmg",
      version: "0.9.0",
      sha256: SHA,
    });
    expect(downloadInstaller.mock.calls[0]?.[1]).toBe(UPDATE_DIR);
    expect(electron.shell.openPath).toHaveBeenCalledExactlyOnceWith(DISK_IMAGE);
    // Progress below one percent is not worth a status message.
    expect(
      seen.filter((s) => s.state === "downloading").map((s) => s.progress),
    ).toEqual([0, 0.5, 1]);

    // "Open disk image" in the settings opens the same file again.
    expect(service.installUpdate()).toBe(true);
    expect(electron.shell.openPath).toHaveBeenCalledTimes(2);
    // A later check keeps the downloaded update.
    expect((await service.checkForUpdates()).state).toBe("ready");
  });

  it("moves an Intel build under Rosetta to the Apple silicon image", async () => {
    latestRelease([MAC, WINDOWS]);
    downloadInstaller.mockResolvedValue("/tmp/x.dmg");
    electron.app.runningUnderARM64Translation = true;
    const service = await loadService("darwin", "x64");
    await service.checkForUpdates();
    await service.downloadUpdate();
    expect(downloadInstaller.mock.calls[0]?.[0]).toMatchObject({
      name: "dealership-risk-desktop-mac-arm64.dmg",
    });
  });

  it("only links to the release when no file for this Mac is signed", async () => {
    latestRelease([WINDOWS]);
    const service = await loadService("darwin");
    const offered = await service.checkForUpdates();
    expect(offered).toMatchObject({ state: "available", canDownload: false });
    expect((await service.downloadUpdate()).state).toBe("available");
    expect(downloadInstaller).not.toHaveBeenCalled();
    expect(service.installUpdate()).toBe(false);
  });

  it("opens nothing when the download fails its check", async () => {
    latestRelease([MAC]);
    downloadInstaller.mockRejectedValue(
      new Error("The download does not match the signed checksum"),
    );
    const service = await loadService("darwin");
    await service.checkForUpdates();
    const failed = await service.downloadUpdate();
    expect(failed).toMatchObject({
      state: "error",
      message: "The download does not match the signed checksum",
      // The release page stays reachable from the settings.
      releaseUrl:
        "https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.9.0",
    });
    expect(electron.shell.openPath).not.toHaveBeenCalled();
    expect(service.installUpdate()).toBe(false);
  });

  it("prepares the new app and swaps it in when the app quits", async () => {
    latestRelease([MAC]);
    macInstall.replaceableBundle.mockReturnValue({ bundle: BUNDLE });
    macInstall.stageFromDiskImage.mockResolvedValue(STAGED);
    downloadInstaller.mockResolvedValue(DISK_IMAGE);
    const service = await loadService("darwin");

    expect(await service.checkForUpdates()).toMatchObject({
      state: "available",
      canAutoInstall: true,
    });
    expect(await service.downloadUpdate()).toMatchObject({
      state: "ready",
      canAutoInstall: true,
    });
    expect(macInstall.stageFromDiskImage).toHaveBeenCalledExactlyOnceWith({
      diskImage: DISK_IMAGE,
      version: "0.9.0",
      stagingDir: join(UPDATE_DIR, "staged"),
      mountRoot: TEMP,
    });
    // No Finder window: the image is not opened.
    expect(electron.shell.openPath).not.toHaveBeenCalled();
    // Nothing is swapped before the user asks for the restart.
    expect(electron.app.once).not.toHaveBeenCalled();

    expect(service.installUpdate()).toBe(true);
    // A second click does not set up a second swap.
    expect(service.installUpdate()).toBe(true);
    expect(electron.app.relaunch).toHaveBeenCalledTimes(1);
    expect(electron.app.once).toHaveBeenCalledExactlyOnceWith(
      "quit",
      expect.any(Function),
    );
    expect(macInstall.swapBundle).not.toHaveBeenCalled();

    const atQuit = electron.app.once.mock.calls[0]?.[1] as () => void;
    atQuit();
    expect(macInstall.swapBundle).toHaveBeenCalledExactlyOnceWith(
      BUNDLE,
      STAGED,
      join(UPDATE_DIR, "replaced", "Dealership Risk Mapping.app"),
    );
  });

  it("keeps the replaced version until the new one has run for a while", async () => {
    const temp = mkdtempSync(join(tmpdir(), "drm-update-service-test-"));
    const replaced = join(temp, "dealership-risk-update", "replaced");
    mkdirSync(replaced, { recursive: true });
    vi.useFakeTimers();
    vi.spyOn(electron.app, "getPath").mockReturnValue(temp);
    latestRelease([MAC], { tag: "v0.8.0" });
    try {
      const service = await loadService("darwin");
      service.startUpdateChecks(() => {});
      expect(existsSync(replaced)).toBe(true);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(existsSync(replaced)).toBe(false);
    } finally {
      vi.useRealTimers();
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("starts unchanged when the swap fails at quit", async () => {
    latestRelease([MAC]);
    macInstall.replaceableBundle.mockReturnValue({ bundle: BUNDLE });
    macInstall.stageFromDiskImage.mockResolvedValue(STAGED);
    macInstall.swapBundle.mockImplementation(() => {
      throw new Error("EACCES");
    });
    downloadInstaller.mockResolvedValue("/x.dmg");
    const service = await loadService("darwin");
    await service.checkForUpdates();
    await service.downloadUpdate();
    service.installUpdate();
    const atQuit = electron.app.once.mock.calls[0]?.[1] as () => void;
    expect(() => atQuit()).not.toThrow();
    // The relauncher still starts the app, which is the old one.
    expect(electron.app.relaunch).toHaveBeenCalledTimes(1);
  });

  it("falls back to the disk image when the new app cannot be prepared", async () => {
    latestRelease([MAC]);
    macInstall.replaceableBundle.mockReturnValue({ bundle: BUNDLE });
    macInstall.stageFromDiskImage.mockRejectedValue(
      new Error("hdiutil: attach failed"),
    );
    downloadInstaller.mockResolvedValue("/x.dmg");
    const service = await loadService("darwin");
    await service.checkForUpdates();

    expect(await service.downloadUpdate()).toMatchObject({
      state: "ready",
      canAutoInstall: false,
      canDownload: true,
    });
    expect(electron.shell.openPath).toHaveBeenCalledExactlyOnceWith("/x.dmg");
    // "Open disk image" opens it again; nothing restarts.
    expect(service.installUpdate()).toBe(true);
    expect(electron.shell.openPath).toHaveBeenCalledTimes(2);
    expect(electron.app.relaunch).not.toHaveBeenCalled();
    expect(electron.app.once).not.toHaveBeenCalled();
  });

  it("offers no in-app download on Linux", async () => {
    latestRelease([MAC, WINDOWS]);
    const service = await loadService("linux", "x64");
    const offered = await service.checkForUpdates();
    expect(offered).toMatchObject({ state: "available", canDownload: false });
    expect((await service.downloadUpdate()).state).toBe("available");
    expect(downloadInstaller).not.toHaveBeenCalled();
  });
});
