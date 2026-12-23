import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@shared/ipc-schema";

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
    getPath: (name: string) =>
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
}));
vi.mock("electron-updater", () => ({ autoUpdater }));
vi.mock("./policy.service", () => ({ updateChecksPolicy: () => undefined }));
vi.mock("./settings.service", () => ({ getSettings: () => ({}) }));
const downloadInstaller = vi.hoisted(() => vi.fn());
vi.mock("./update-download", () => ({ downloadInstaller }));
const macInstall = vi.hoisted(() => ({
  replaceableBundle: vi.fn(),
  stageFromDiskImage: vi.fn(),
  swapBundle: vi.fn(),
}));
vi.mock("./update-mac-install", () => macInstall);

const SHA = "54ce7adcfe701e66e13d8f0e5f92a4625c1dca5e18482697b4f70ed74efa6c3a";
const asset = (
  arch: string,
  digest: string | null = `sha256:${SHA}`,
): Record<string, unknown> => ({
  name: `dealership-risk-desktop-mac-${arch}.dmg`,
  size: 1000,
  digest,
});

function latestRelease(assets: unknown[]): void {
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async () => new Response(JSON.stringify({ tag_name: "v0.9.0", assets })),
  );
}

async function loadService(
  platform: NodeJS.Platform,
  arch = "arm64",
): Promise<typeof import("./update.service")> {
  vi.resetModules();
  Object.defineProperty(process, "platform", { value: platform });
  Object.defineProperty(process, "arch", { value: arch });
  return import("./update.service");
}

describe("update service on macOS", () => {
  const original = { platform: process.platform, arch: process.arch };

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
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(process, "platform", { value: original.platform });
    Object.defineProperty(process, "arch", { value: original.arch });
  });

  it("downloads the disk image for this architecture and opens the checked file", async () => {
    latestRelease([asset("arm64"), asset("x64")]);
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
    latestRelease([asset("arm64"), asset("x64")]);
    downloadInstaller.mockResolvedValue("/tmp/x.dmg");
    electron.app.runningUnderARM64Translation = true;
    const service = await loadService("darwin", "x64");
    await service.checkForUpdates();
    await service.downloadUpdate();
    expect(downloadInstaller.mock.calls[0]?.[0]).toMatchObject({
      name: "dealership-risk-desktop-mac-arm64.dmg",
    });
  });

  it("only links to the release when GitHub lists no checksum", async () => {
    latestRelease([asset("arm64", null)]);
    const service = await loadService("darwin");
    const offered = await service.checkForUpdates();
    expect(offered).toMatchObject({ state: "available", canDownload: false });
    expect((await service.downloadUpdate()).state).toBe("available");
    expect(downloadInstaller).not.toHaveBeenCalled();
    expect(service.installUpdate()).toBe(false);
  });

  it("opens nothing when the download fails its check", async () => {
    latestRelease([asset("arm64")]);
    downloadInstaller.mockRejectedValue(
      new Error("The download does not match the release's checksum"),
    );
    const service = await loadService("darwin");
    await service.checkForUpdates();
    const failed = await service.downloadUpdate();
    expect(failed).toMatchObject({
      state: "error",
      message: "The download does not match the release's checksum",
      // The release page stays reachable from the settings.
      releaseUrl:
        "https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.9.0",
    });
    expect(electron.shell.openPath).not.toHaveBeenCalled();
    expect(service.installUpdate()).toBe(false);
  });

  it("prepares the new app and swaps it in when the app quits", async () => {
    latestRelease([asset("arm64")]);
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

  it("starts unchanged when the swap fails at quit", async () => {
    latestRelease([asset("arm64")]);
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
    latestRelease([asset("arm64")]);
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
    latestRelease([asset("arm64"), asset("x64")]);
    const service = await loadService("linux", "x64");
    const offered = await service.checkForUpdates();
    expect(offered).toMatchObject({ state: "available", canDownload: false });
    expect((await service.downloadUpdate()).state).toBe("available");
    expect(downloadInstaller).not.toHaveBeenCalled();
  });
});

describe("update service on Windows", () => {
  const original = process.platform;
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // By name: the service also sets plain options on this object.
    autoUpdater.setFeedURL.mockReset();
    autoUpdater.checkForUpdates.mockReset();
    autoUpdater.downloadUpdate.mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(process, "platform", { value: original });
  });

  it("downloads from the release it offered", async () => {
    latestRelease([]);
    autoUpdater.checkForUpdates.mockResolvedValue({
      updateInfo: { version: "0.9.0" },
    });
    const service = await loadService("win32", "x64");
    expect((await service.checkForUpdates()).state).toBe("available");
    expect((await service.downloadUpdate()).state).toBe("ready");
    expect(autoUpdater.setFeedURL).toHaveBeenCalledExactlyOnceWith({
      provider: "generic",
      url: "https://github.com/JanisKre/DealerShipRiskMappingApp/releases/download/v0.9.0/",
      useMultipleRangeRequest: false,
    });
    expect(autoUpdater.setFeedURL.mock.invocationCallOrder[0]).toBeLessThan(
      autoUpdater.checkForUpdates.mock.invocationCallOrder[0],
    );
  });

  it("downloads nothing when the files name another version", async () => {
    latestRelease([]);
    autoUpdater.checkForUpdates.mockResolvedValue({
      updateInfo: { version: "0.9.1" },
    });
    const service = await loadService("win32", "x64");
    await service.checkForUpdates();
    expect((await service.downloadUpdate()).state).toBe("error");
    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
  });
});
