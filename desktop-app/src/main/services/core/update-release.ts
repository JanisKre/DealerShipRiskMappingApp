import { z } from "zod";

/**
 * Pure part of the update check: reading GitHub's "latest release" answer
 * and comparing versions. Kept free of Electron so it can be unit-tested.
 */

export const RELEASE_REPOSITORY = "JanisKre/DealerShipRiskMappingApp";
export const LATEST_RELEASE_API = `https://api.github.com/repos/${RELEASE_REPOSITORY}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${RELEASE_REPOSITORY}/releases`;

/**
 * File names of the macOS disk images, as electron-builder writes them
 * (`artifactName` in electron-builder.json with the package name;
 * update-release.test.ts fails when the two drift apart).
 */
export const MAC_ARCHS = ["arm64", "x64"] as const;
export type MacArch = (typeof MAC_ARCHS)[number];
export function macDiskImageName(arch: MacArch): string {
  return `dealership-risk-desktop-mac-${arch}.dmg`;
}

/** No installer of this app is anywhere near this size. */
export const MAX_INSTALLER_BYTES = 1024 ** 3;

const GithubAssetSchema = z.object({
  name: z.string().max(200),
  size: z.number().int().positive().max(MAX_INSTALLER_BYTES),
  /** `sha256:<hex>`, computed by GitHub when the file was uploaded. */
  digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});

const GithubReleaseSchema = z.object({
  tag_name: z.string().max(100),
  html_url: z.string().max(500).optional(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
  // Read leniently: a release is still offered (as a link) when the file
  // list is missing or has a shape this version does not know.
  assets: z.array(z.unknown()).max(500).optional().catch(undefined),
});

type Version = readonly [number, number, number];

/** `v1.2.3` / `1.2.3` → [1, 2, 3]; anything else (incl. pre-releases) → null. */
export function parseVersion(raw: string): Version | null {
  const match = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(raw.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

/** Folder of a release's files; ends with a slash, as a base URL has to. */
export function releaseDownloadBase(version: string): string {
  return `${RELEASES_PAGE}/download/v${version}/`;
}

/** A release file the app may download itself. */
export interface ReleaseInstaller {
  /** The release it belongs to, `1.2.3`. */
  version: string;
  name: string;
  /** Always a file of this repository's release, never a remote-chosen URL. */
  url: string;
  size: number;
  /** Lower-case hex; the download must match it before it is opened. */
  sha256: string;
}

export interface ReleaseCheck {
  latestVersion: string;
  available: boolean;
  /** Always a page of this repository's releases, never a remote-chosen URL. */
  releaseUrl: string;
  /**
   * The macOS disk images of the release that carry a size and a SHA-256.
   * An architecture is missing when its file is not in the release or
   * GitHub lists it without a digest; the update is then a link only.
   */
  macDiskImages: Partial<Record<MacArch, ReleaseInstaller>>;
}

function macDiskImages(
  assets: readonly unknown[] | undefined,
  version: string,
): ReleaseCheck["macDiskImages"] {
  const found: ReleaseCheck["macDiskImages"] = {};
  for (const arch of MAC_ARCHS) {
    const name = macDiskImageName(arch);
    const matches = (assets ?? []).filter(
      (asset) =>
        typeof asset === "object" &&
        asset !== null &&
        "name" in asset &&
        asset.name === name,
    );
    // GitHub keeps file names unique within a release.
    if (matches.length !== 1) continue;
    const parsed = GithubAssetSchema.safeParse(matches[0]);
    if (!parsed.success) continue;
    found[arch] = {
      version,
      name,
      url: `${releaseDownloadBase(version)}${name}`,
      size: parsed.data.size,
      sha256: parsed.data.digest.slice("sha256:".length),
    };
  }
  return found;
}

/**
 * Evaluates the GitHub API response. Returns null for drafts, pre-releases
 * and tags other than `v<version>`, so they are never offered.
 */
export function evaluateLatestRelease(
  currentVersion: string,
  body: unknown,
): ReleaseCheck | null {
  const parsed = GithubReleaseSchema.safeParse(body);
  if (!parsed.success) return null;
  const release = parsed.data;
  if (release.draft || release.prerelease) return null;
  const version = parseVersion(release.tag_name);
  if (!version) return null;
  const latestVersion = version.join(".");
  // Exactly the tag this repository's release workflow publishes. `0.9.0`
  // or `v0.09.0` would name a release that nobody built from a `v` tag.
  if (release.tag_name !== `v${latestVersion}`) return null;
  const tagPage = `${RELEASES_PAGE}/tag/v${latestVersion}`;
  return {
    latestVersion,
    available: isNewerVersion(latestVersion, currentVersion),
    releaseUrl: release.html_url === tagPage ? release.html_url : tagPage,
    macDiskImages: macDiskImages(release.assets, latestVersion),
  };
}
