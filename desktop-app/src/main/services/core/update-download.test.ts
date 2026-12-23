import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadInstaller, installerFileName } from "./update-download";
import type { ReleaseInstaller } from "./update-release";

const CONTENT = Buffer.from("disk image bytes ".repeat(4096));
const sha256 = (data: Buffer): string =>
  createHash("sha256").update(data).digest("hex");

const INSTALLER: ReleaseInstaller = {
  version: "0.5.0",
  name: "dealership-risk-desktop-mac-arm64.dmg",
  url: "https://github.com/JanisKre/DealerShipRiskMappingApp/releases/download/v0.5.0/dealership-risk-desktop-mac-arm64.dmg",
  size: CONTENT.length,
  sha256: sha256(CONTENT),
};
const FILE_NAME = "dealership-risk-desktop-mac-arm64-0.5.0.dmg";

/** Serves `body` in several chunks, as a real download arrives. */
function serve(body: Buffer, status = 200): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let at = 0; at < body.length; at += 10_000)
          controller.enqueue(new Uint8Array(body.subarray(at, at + 10_000)));
        controller.close();
      },
    });
    return new Response(stream, { status });
  });
}

describe("downloadInstaller", () => {
  let root: string;
  let directory: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "drm-update-test-"));
    directory = join(root, "update");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it("names the local file after the version", () => {
    expect(installerFileName(INSTALLER)).toBe(FILE_NAME);
  });

  it("saves a file that matches the release and reports progress", async () => {
    const fetchMock = serve(CONTENT);
    const shares: number[] = [];
    const path = await downloadInstaller(INSTALLER, directory, (share) =>
      shares.push(share),
    );

    expect(path).toBe(join(directory, FILE_NAME));
    expect(readFileSync(path).equals(CONTENT)).toBe(true);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(INSTALLER.url);
    expect(shares.length).toBeGreaterThan(1);
    expect(shares.at(-1)).toBe(1);
    expect([...shares].sort((a, b) => a - b)).toEqual(shares);
    // No partial file is left beside the checked one.
    expect(readdirSync(directory)).toEqual([FILE_NAME]);
  });

  it("refuses a file with another checksum and leaves nothing behind", async () => {
    const tampered = Buffer.from(CONTENT);
    tampered[0] ^= 0xff;
    serve(tampered);
    await expect(downloadInstaller(INSTALLER, directory)).rejects.toThrow(
      /checksum/,
    );
    expect(readdirSync(directory)).toEqual([]);
  });

  it("refuses a download that ends early", async () => {
    serve(CONTENT.subarray(0, CONTENT.length - 1));
    await expect(downloadInstaller(INSTALLER, directory)).rejects.toThrow(
      /incomplete/,
    );
    expect(readdirSync(directory)).toEqual([]);
  });

  it("stops a download that is larger than the release lists", async () => {
    serve(Buffer.concat([CONTENT, CONTENT]));
    await expect(downloadInstaller(INSTALLER, directory)).rejects.toThrow(
      /larger/,
    );
    expect(readdirSync(directory)).toEqual([]);
  });

  it("reports a failed request", async () => {
    serve(Buffer.from("Not Found"), 404);
    await expect(downloadInstaller(INSTALLER, directory)).rejects.toThrow(
      /HTTP 404/,
    );
    expect(readdirSync(directory)).toEqual([]);
  });

  it("reuses a checked download instead of fetching it again", async () => {
    mkdirSync(directory);
    writeFileSync(join(directory, FILE_NAME), CONTENT);
    const fetchMock = serve(CONTENT);
    const path = await downloadInstaller(INSTALLER, directory);
    expect(path).toBe(join(directory, FILE_NAME));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("replaces a damaged copy and clears older downloads", async () => {
    mkdirSync(directory);
    writeFileSync(join(directory, FILE_NAME), "damaged");
    writeFileSync(join(directory, "old-0.4.0.dmg"), "old");
    writeFileSync(join(directory, `${FILE_NAME}.download`), "partial");
    serve(CONTENT);
    const path = await downloadInstaller(INSTALLER, directory);
    expect(readFileSync(path).equals(CONTENT)).toBe(true);
    expect(readdirSync(directory)).toEqual([FILE_NAME]);
  });
});
