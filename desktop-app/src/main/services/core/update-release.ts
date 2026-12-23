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

/** The only installer electron-updater may run on Windows. */
export const WINDOWS_INSTALLER_NAME = "dealership-risk-desktop-win-x64.exe";

/**
 * Folder of a release's files, always in this repository; ends with a slash,
 * as a base URL has to.
 */
export function releaseDownloadBase(version: string): string {
  return `${RELEASES_PAGE}/download/v${version}/`;
}

/** No installer of this app is anywhere near this size. */
export const MAX_INSTALLER_BYTES = 1024 ** 3;

const GithubReleaseSchema = z.object({
  tag_name: z.string().max(100),
  html_url: z.string().max(500).optional(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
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

/** A signed release file (update-signature.ts) the app may download itself. */
export interface ReleaseInstaller {
  /** The release it belongs to, `1.2.3`. */
  version: string;
  name: string;
  /** Below `releaseDownloadBase`, never a remote-chosen URL. */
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
}

/**
 * Evaluates the GitHub API response. Returns null for drafts, pre-releases
 * and tags that are not `v1.2.3`, so they are never offered.
 */
export function evaluateLatestRelease(
  currentVersion: string,
  body: unknown,
): ReleaseCheck | null {
  const parsed = GithubReleaseSchema.safeParse(body);
  if (!parsed.success) return null;
  const release = parsed.data;
  if (release.draft || release.prerelease) return null;
  // Exactly `v1.2.3`, as release.yml publishes it: every other name of the
  // same version would be another tag, with other files.
  const version = parseVersion(release.tag_name);
  const latestVersion = version?.join(".");
  if (!latestVersion || release.tag_name !== `v${latestVersion}`) return null;
  const tagPage = `${RELEASES_PAGE}/tag/v${latestVersion}`;
  return {
    latestVersion,
    available: isNewerVersion(latestVersion, currentVersion),
    releaseUrl: release.html_url === tagPage ? release.html_url : tagPage,
  };
}
