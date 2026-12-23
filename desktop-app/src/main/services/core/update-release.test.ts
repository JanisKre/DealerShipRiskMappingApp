import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateLatestRelease,
  isNewerVersion,
  macDiskImageName,
  MAX_INSTALLER_BYTES,
  parseVersion,
} from "./update-release";

const TAG_PAGE =
  "https://github.com/JanisKre/DealerShipRiskMappingApp/releases/tag/v0.5.0";

describe("version comparison", () => {
  it("parses plain versions with or without a leading v", () => {
    expect(parseVersion("v1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("0.10.0")).toEqual([0, 10, 0]);
    expect(parseVersion("1.2.3-beta.1")).toBeNull();
    expect(parseVersion("latest")).toBeNull();
  });

  it("compares numerically, not as text", () => {
    expect(isNewerVersion("0.10.0", "0.9.9")).toBe(true);
    expect(isNewerVersion("0.4.0", "0.4.0")).toBe(false);
    expect(isNewerVersion("0.3.9", "0.4.0")).toBe(false);
    expect(isNewerVersion("1.0.0", "garbage")).toBe(false);
  });
});

describe("evaluateLatestRelease", () => {
  it("offers a newer release with its tag page", () => {
    expect(
      evaluateLatestRelease("0.4.0", {
        tag_name: "v0.5.0",
        html_url: TAG_PAGE,
      }),
    ).toEqual({
      latestVersion: "0.5.0",
      available: true,
      releaseUrl: TAG_PAGE,
      macDiskImages: {},
    });
  });

  it("reports the current version as not available", () => {
    expect(
      evaluateLatestRelease("0.5.0", { tag_name: "v0.5.0" })?.available,
    ).toBe(false);
  });

  it("never links to a URL chosen by the response", () => {
    expect(
      evaluateLatestRelease("0.4.0", {
        tag_name: "v0.5.0",
        html_url: "https://evil.example/download",
      })?.releaseUrl,
    ).toBe(TAG_PAGE);
  });

  it("ignores drafts, pre-releases, odd tags and malformed bodies", () => {
    expect(
      evaluateLatestRelease("0.4.0", { tag_name: "v0.5.0", draft: true }),
    ).toBeNull();
    expect(
      evaluateLatestRelease("0.4.0", { tag_name: "v0.5.0", prerelease: true }),
    ).toBeNull();
    expect(evaluateLatestRelease("0.4.0", { tag_name: "nightly" })).toBeNull();
    // Only `v<version>` is a tag of the release workflow.
    for (const tag_name of ["0.5.0", "v0.05.0", " v0.5.0", "V0.5.0"])
      expect(evaluateLatestRelease("0.4.0", { tag_name }), tag_name).toBeNull();
    expect(evaluateLatestRelease("0.4.0", { message: "Not Found" })).toBeNull();
    expect(evaluateLatestRelease("0.4.0", null)).toBeNull();
  });
});

describe("macOS disk images of a release", () => {
  const SHA =
    "54ce7adcfe701e66e13d8f0e5f92a4625c1dca5e18482697b4f70ed74efa6c3a";
  const asset = (
    name: string,
    extra: Record<string, unknown> = {},
  ): Record<string, unknown> => ({
    name,
    size: 265_952_492,
    digest: `sha256:${SHA}`,
    browser_download_url: "https://evil.example/installer.dmg",
    ...extra,
  });
  const images = (
    assets: unknown,
  ): NonNullable<ReturnType<typeof evaluateLatestRelease>>["macDiskImages"] => {
    const release = evaluateLatestRelease("0.4.0", {
      tag_name: "v0.5.0",
      assets,
    });
    if (!release) throw new Error("release was not read");
    return release.macDiskImages;
  };

  it("names the files as electron-builder writes them", () => {
    const root = resolve(__dirname, "../../../..");
    const read = (file: string): Record<string, unknown> =>
      JSON.parse(readFileSync(resolve(root, file), "utf8"));
    const artifactName = String(read("electron-builder.json").artifactName)
      .replace("${name}", String(read("package.json").name))
      .replace("${os}", "mac")
      .replace("${ext}", "dmg");
    expect(macDiskImageName("arm64")).toBe(
      artifactName.replace("${arch}", "arm64"),
    );
    expect(macDiskImageName("x64")).toBe(
      artifactName.replace("${arch}", "x64"),
    );
  });

  it("takes size and checksum from the listing, the URL from this repository", () => {
    expect(
      images([
        asset("dealership-risk-desktop-mac-arm64.dmg"),
        asset("dealership-risk-desktop-mac-arm64.dmg.blockmap"),
        asset("dealership-risk-desktop-win-x64.exe"),
      ]),
    ).toEqual({
      arm64: {
        version: "0.5.0",
        name: "dealership-risk-desktop-mac-arm64.dmg",
        url: "https://github.com/JanisKre/DealerShipRiskMappingApp/releases/download/v0.5.0/dealership-risk-desktop-mac-arm64.dmg",
        size: 265_952_492,
        sha256: SHA,
      },
    });
  });

  it("offers no download without a usable checksum or size", () => {
    const name = "dealership-risk-desktop-mac-x64.dmg";
    expect(images([asset(name, { digest: null })])).toEqual({});
    expect(images([asset(name, { digest: undefined })])).toEqual({});
    expect(images([asset(name, { digest: "sha512:abc" })])).toEqual({});
    expect(images([asset(name, { digest: `sha256:${SHA}ff` })])).toEqual({});
    expect(images([asset(name, { size: 0 })])).toEqual({});
    expect(images([asset(name, { size: MAX_INSTALLER_BYTES + 1 })])).toEqual(
      {},
    );
    // Two files of one name: neither is trusted.
    expect(images([asset(name), asset(name)])).toEqual({});
  });

  it("still offers the release when the file list is unreadable", () => {
    expect(images("not a list")).toEqual({});
    expect(images([null, 7, "text", {}])).toEqual({});
    expect(images(undefined)).toEqual({});
  });
});
