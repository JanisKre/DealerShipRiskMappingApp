/**
 * The npm packages that ship with the app, read from the lockfile: every
 * production dependency installed here, plus the packages Vite only needs at
 * build time but whose code ends up in the window's style sheet.
 *
 * Used for the licence notices and the SBOM, so both name the same packages.
 * Dev-only packages are left out because they are not shipped;
 * platform-specific optional packages appear only on the platform that
 * installed them, which is the platform being packaged.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Development dependencies whose CSS is part of the built renderer. */
const BUNDLED_STYLES = [
  "node_modules/tailwindcss",
  "node_modules/tw-animate-css",
];

/** `node_modules/a/node_modules/@b/c` → `@b/c` */
export function packageName(path) {
  return path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
}

export function readLockfile(appDir) {
  return JSON.parse(readFileSync(join(appDir, "package-lock.json"), "utf8"));
}

/** `[{ path, name, meta }]`, `meta` being the lockfile entry. */
export function shippedPackages(lock, isInstalled = () => true) {
  const packages = lock.packages ?? {};
  for (const path of BUNDLED_STYLES)
    if (!packages[path]) throw new Error(`${path} is not in the lockfile`);
  return Object.entries(packages)
    .filter(
      ([path, meta]) =>
        path &&
        !meta.link &&
        (!meta.dev || BUNDLED_STYLES.includes(path)) &&
        isInstalled(path),
    )
    .map(([path, meta]) => ({ path, name: packageName(path), meta }));
}

export const installedIn = (appDir) => (path) =>
  existsSync(join(appDir, path, "package.json"));
