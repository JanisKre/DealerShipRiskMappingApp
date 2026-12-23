export interface LockEntry {
  version?: string;
  license?: string;
  integrity?: string;
  resolved?: string;
  dev?: boolean;
  link?: boolean;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}
export interface Lockfile {
  packages?: Record<string, LockEntry>;
}
export interface ShippedPackage {
  path: string;
  name: string;
  meta: LockEntry;
}
export function packageName(path: string): string;
export function readLockfile(appDir: string): Lockfile;
export function shippedPackages(
  lock: Lockfile,
  isInstalled?: (path: string) => boolean,
): ShippedPackage[];
export function installedIn(appDir: string): (path: string) => boolean;
