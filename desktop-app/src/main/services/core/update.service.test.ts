import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@shared/ipc-schema";

const electron = vi.hoisted(() => ({
  app: {
    isPackaged: true,
    runningUnderARM64Translation: false,
    getVersion: () => "0.8.0",
    getPath: () => "/tmp",
  },
  shell: { openPath: vi.fn(async () => "") },
}));
vi.mock("electron", () => electron);
vi.mock("electron-updater", () => ({ autoUpdater: { on: vi.fn() } }));
vi.mock("./policy.service", () => ({ updateChecksPolicy: () => undefined }));
vi.mock("./settings.service", () => ({ getSettings: () => ({}) }));
const downloadInstaller = vi.hoisted(() => vi.fn());
vi.mock("./update-download", () => ({ downloadInstaller }));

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
    downloadInstaller.mockReset();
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
        return "/tmp/dealership-risk-update/checked.dmg";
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
    expect(downloadInstaller.mock.calls[0]?.[1]).toBe(
      "/tmp/dealership-risk-update",
    );
    expect(electron.shell.openPath).toHaveBeenCalledExactlyOnceWith(
      "/tmp/dealership-risk-update/checked.dmg",
    );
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
    vi.spyOn(console, "warn").mockImplementation(() => {});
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

  it("offers no in-app download on Linux", async () => {
    latestRelease([asset("arm64"), asset("x64")]);
    const service = await loadService("linux", "x64");
    const offered = await service.checkForUpdates();
    expect(offered).toMatchObject({ state: "available", canDownload: false });
    expect((await service.downloadUpdate()).state).toBe("available");
    expect(downloadInstaller).not.toHaveBeenCalled();
  });
});
