// Types for the parts of the plain Node script that tests import.

export interface ReleaseFile {
  name: string;
  path: string;
  size: number;
  sha256: string;
}

export interface ReleaseAsset {
  name: string;
  state: string;
  size: number;
  digest: string | null;
}

export const RELEASE_FILES: string[];

export function checkReleaseFiles(dir: string): Promise<ReleaseFile[]>;

export function compareAssets(
  assets: ReleaseAsset[],
  files: ReleaseFile[],
): void;

export function publishRelease(options: {
  dir: string;
  repo: string;
  tag: string;
  commit: string;
  token: string;
  apiUrl?: string;
  retryMs?: number;
  log?: (line: string) => void;
}): Promise<{ html_url: string }>;
