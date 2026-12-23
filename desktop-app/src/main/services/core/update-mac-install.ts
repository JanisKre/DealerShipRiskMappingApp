import { execFile, execFileSync } from "child_process";
import {
  accessSync,
  constants,
  lstatSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
} from "fs";
import { mkdir, mkdtemp, readdir, rm, rmdir } from "fs/promises";
import { basename, dirname, join } from "path";

/**
 * macOS: installing a downloaded update without the user's hands.
 *
 * Squirrel.Mac, Electron's own updater, only installs signed updates, and
 * the builds are not signed. So the app does the three steps itself: it
 * copies the new app out of the checked disk image (`stageFromDiskImage`),
 * and when it quits it checks that copy once more, moves its own bundle aside
 * and the new one into its place (`swapBundle`); the restart then runs the
 * new version.
 *
 * This only happens where it cannot half-fail: the running bundle belongs
 * to the user, its folder is writable and on the same volume as the staged
 * copy, so the swap is two renames (`replaceableBundle`). Everywhere else
 * (standard users, packages installed by an MDM, an app started from its
 * download folder) the update stays a disk image the user installs.
 *
 * Kept free of Electron so it can be unit-tested. The system tools are
 * started by absolute path, without a shell, with paths this app built; the
 * window passes nothing in.
 */

/** `appId` in electron-builder.json; update-mac-install.test.ts compares. */
export const APP_BUNDLE_ID = "io.github.janiskre.dealership-risk-mapping";

const CODESIGN = "/usr/bin/codesign";
const DISKUTIL = "/usr/sbin/diskutil";
const HDIUTIL = "/usr/bin/hdiutil";
const DITTO = "/usr/bin/ditto";
const PLUTIL = "/usr/bin/plutil";

const ATTACH_TIMEOUT_MS = 120_000;
const COPY_TIMEOUT_MS = 300_000;
const SHORT_TIMEOUT_MS = 30_000;
const VERIFY_TIMEOUT_MS = 120_000;

/** Starts a program and returns what it printed; rejects on a failure. */
export type CommandRunner = (
  file: string,
  args: readonly string[],
  timeoutMs: number,
) => Promise<string>;

export const runSystemTool: CommandRunner = (file, args, timeoutMs) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      { timeout: timeoutMs, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        if (error) reject(error);
        else resolve(stdout);
      },
    );
  });

/** `<name>.app/Contents/MacOS/<binary>` → `<name>.app`; anything else → null. */
export function bundleOfExecutable(executable: string): string | null {
  const macOs = dirname(executable);
  const contents = dirname(macOs);
  const bundle = dirname(contents);
  if (basename(macOs) !== "MacOS" || basename(contents) !== "Contents")
    return null;
  return bundle.endsWith(".app") ? bundle : null;
}

export type ReplaceableBundle =
  | { bundle: string; reason?: undefined }
  | { bundle?: undefined; reason: string };

/**
 * The bundle of `executable` when the app may replace it by itself, else
 * the reason why not (for the log). `stagingVolume` is a folder on the
 * volume the new app is copied to.
 */
export function replaceableBundle(
  executable: string,
  stagingVolume: string,
  userId: number | undefined = process.getuid?.(),
): ReplaceableBundle {
  const bundle = bundleOfExecutable(executable);
  if (!bundle) return { reason: "the app does not run from an app bundle" };
  // Started from a quarantined download: macOS runs a read-only copy at a
  // random path, and the real bundle is somewhere else.
  if (bundle.includes("/AppTranslocation/"))
    return { reason: "macOS runs the app from a translocated copy" };
  try {
    const info = lstatSync(bundle);
    if (!info.isDirectory()) return { reason: "the bundle is not a folder" };
    // Installed by a package or an administrator: the folder may be
    // writable, but the old bundle could not be removed afterwards.
    if (userId === undefined || info.uid !== userId)
      return { reason: "the app belongs to another user" };
    const parent = dirname(bundle);
    accessSync(parent, constants.W_OK);
    accessSync(bundle, constants.W_OK);
    // A rename does not cross volumes, and a copy at quit could half-fail.
    if (statSync(parent).dev !== statSync(stagingVolume).dev)
      return { reason: "the app is on another volume than the download" };
  } catch (error) {
    return {
      reason: `the app's folder is not writable (${error instanceof Error ? error.message : String(error)})`,
    };
  }
  return { bundle };
}

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Mounts `diskImage` at `mount`: read-only and hidden, so no Finder window
 * opens and nothing shows on the desktop.
 *
 * `diskutil image` is the command macOS names for this; `hdiutil` still
 * works but is reported as deprecated. Older macOS versions do not have
 * `diskutil image`, so `hdiutil` stays as the second try. When both fail,
 * the error of the second one is thrown and the caller falls back to
 * handing the disk image to the user.
 */
async function attachDiskImage(
  run: CommandRunner,
  diskImage: string,
  mount: string,
): Promise<void> {
  try {
    await run(
      DISKUTIL,
      [
        "image",
        "attach",
        "--readOnly",
        "--nobrowse",
        "--mountPoint",
        mount,
        diskImage,
      ],
      ATTACH_TIMEOUT_MS,
    );
  } catch (error) {
    console.info(
      `Mounting the update image with diskutil failed (${reasonOf(error)}); trying hdiutil`,
    );
    await run(
      HDIUTIL,
      [
        "attach",
        "-nobrowse",
        "-readonly",
        "-noautoopen",
        "-mountpoint",
        mount,
        diskImage,
      ],
      ATTACH_TIMEOUT_MS,
    );
  }
}

/** Unmounts what `attachDiskImage` mounted, with the same two tries. */
async function detachDiskImage(
  run: CommandRunner,
  mount: string,
): Promise<void> {
  try {
    await run(DISKUTIL, ["eject", "force", mount], SHORT_TIMEOUT_MS);
  } catch {
    await run(HDIUTIL, ["detach", mount, "-force"], SHORT_TIMEOUT_MS);
  }
}

/**
 * Every file of the bundle against its (ad-hoc) signature. That says nothing
 * about who built it, which the signed checksum of the image does; it finds a
 * bundle that is incomplete or was changed after the copy.
 */
const verifyArguments = (bundle: string): string[] => [
  "--verify",
  "--deep",
  "--strict",
  bundle,
];

/** Throws when `bundle` is not whole. Synchronous, for `swapBundle`. */
export function verifyBundle(bundle: string): void {
  execFileSync(CODESIGN, verifyArguments(bundle), {
    timeout: VERIFY_TIMEOUT_MS,
    stdio: ["ignore", "ignore", "pipe"],
  });
}

async function plistValue(
  run: CommandRunner,
  plist: string,
  key: string,
): Promise<string> {
  return (
    await run(
      PLUTIL,
      ["-extract", key, "raw", "-o", "-", plist],
      SHORT_TIMEOUT_MS,
    )
  ).trim();
}

/**
 * Copies the app out of `diskImage` into `stagingDir` and returns its path.
 * The image is mounted hidden (no Finder window, not on the desktop) and
 * unmounted again in every case. The copy must be this app in the offered
 * version, or it is removed and the call fails.
 *
 * `stagingDir` is cleared first. The mount point is a fresh folder below
 * `mountRoot` and is never removed recursively: a failed unmount must not
 * turn into a delete inside the image.
 */
export async function stageFromDiskImage(options: {
  diskImage: string;
  version: string;
  stagingDir: string;
  mountRoot: string;
  run?: CommandRunner;
}): Promise<string> {
  const { diskImage, version, stagingDir, mountRoot } = options;
  const run = options.run ?? runSystemTool;
  const mount = await mkdtemp(join(mountRoot, "dealership-risk-mount-"));
  let staged: string;
  try {
    await attachDiskImage(run, diskImage, mount);
    try {
      // The image also holds a link to /Applications; a link is no folder.
      const apps = (await readdir(mount, { withFileTypes: true })).filter(
        (entry) => entry.isDirectory() && entry.name.endsWith(".app"),
      );
      const app = apps.length === 1 ? apps[0] : undefined;
      if (!app) throw new Error("The disk image does not hold one app");
      await rm(stagingDir, { recursive: true, force: true });
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      staged = join(stagingDir, app.name);
      // ditto keeps the bundle's links, attributes and ad-hoc signature.
      await run(DITTO, [join(mount, app.name), staged], COPY_TIMEOUT_MS);
    } finally {
      await detachDiskImage(run, mount).catch((error: unknown) =>
        console.warn("Unmounting the update image failed:", error),
      );
    }
  } finally {
    // Only an empty folder goes: after a failed unmount it stays.
    await rmdir(mount).catch(() => undefined);
  }

  try {
    const plist = join(staged, "Contents", "Info.plist");
    const bundleId = await plistValue(run, plist, "CFBundleIdentifier");
    if (bundleId !== APP_BUNDLE_ID)
      throw new Error(`The disk image holds another app (${bundleId})`);
    const found = await plistValue(run, plist, "CFBundleShortVersionString");
    if (found !== version)
      throw new Error(
        `The disk image holds version ${found}, not the offered ${version}`,
      );
    await run(CODESIGN, verifyArguments(staged), VERIFY_TIMEOUT_MS);
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true });
    throw error;
  }
  return staged;
}

/**
 * Puts `staged` in the place of `bundle` and keeps the old bundle at
 * `replaced`. Synchronous, for the app's `quit` event: two renames on one
 * volume. When the second fails, the old bundle goes back, so the path
 * never stays empty.
 *
 * The user may restart days after the download, and macOS clears old files
 * out of the temporary folder in the meantime. So `staged` is checked right
 * before the swap; when it is not whole, this throws and nothing has moved.
 */
export function swapBundle(
  bundle: string,
  staged: string,
  replaced: string,
  verify: (bundle: string) => void = verifyBundle,
): void {
  verify(staged);
  mkdirSync(dirname(replaced), { recursive: true });
  rmSync(replaced, { recursive: true, force: true });
  renameSync(bundle, replaced);
  try {
    renameSync(staged, bundle);
  } catch (error) {
    renameSync(replaced, bundle);
    throw error;
  }
}
