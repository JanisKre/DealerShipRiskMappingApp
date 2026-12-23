import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APP_BUNDLE_ID,
  bundleOfExecutable,
  replaceableBundle,
  stageFromDiskImage,
  swapBundle,
  verifyBundle,
  type CommandRunner,
} from "./update-mac-install";

const APP = "Dealership Risk Mapping.app";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "drm-mac-install-test-"));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** A folder that looks like an app bundle, with a marker to tell copies apart. */
function makeBundle(path: string, marker: string): string {
  mkdirSync(join(path, "Contents", "MacOS"), { recursive: true });
  writeFileSync(join(path, "Contents", "marker"), marker);
  return path;
}
const markerOf = (bundle: string): string =>
  readFileSync(join(bundle, "Contents", "marker"), "utf8");

describe("the app's own bundle", () => {
  it("uses the bundle id of the build configuration", () => {
    const config = JSON.parse(
      readFileSync(
        resolve(__dirname, "../../../../electron-builder.json"),
        "utf8",
      ),
    ) as { appId: string };
    expect(APP_BUNDLE_ID).toBe(config.appId);
  });

  it("is found from the executable inside it", () => {
    expect(
      bundleOfExecutable(`/Applications/${APP}/Contents/MacOS/Dealership`),
    ).toBe(`/Applications/${APP}`);
    expect(bundleOfExecutable("/usr/local/bin/electron")).toBeNull();
    expect(bundleOfExecutable("/opt/app/Contents/MacOS/Dealership")).toBeNull();
  });
});

// macOS only: the check rests on user ids, which Windows does not have.
describe.skipIf(process.platform === "win32")("replaceableBundle", () => {
  it("allows a bundle the user owns in a folder they can write", () => {
    const bundle = makeBundle(join(root, "Applications", APP), "old");
    expect(
      replaceableBundle(join(bundle, "Contents", "MacOS", "Dealership"), root),
    ).toEqual({ bundle });
  });

  it("leaves a bundle alone that belongs to someone else", () => {
    const bundle = makeBundle(join(root, APP), "old");
    const other = (process.getuid?.() ?? 0) + 1;
    expect(
      replaceableBundle(
        join(bundle, "Contents", "MacOS", "Dealership"),
        root,
        other,
      ).reason,
    ).toMatch(/another user/);
  });

  it("leaves a translocated copy alone", () => {
    const bundle = makeBundle(join(root, "AppTranslocation", "X", APP), "old");
    expect(
      replaceableBundle(join(bundle, "Contents", "MacOS", "Dealership"), root)
        .reason,
    ).toMatch(/translocated/);
  });

  it("leaves a bundle alone when the download is on another volume", () => {
    const bundle = makeBundle(join(root, APP), "old");
    // /dev is a file system of its own on macOS and Linux.
    expect(
      replaceableBundle(join(bundle, "Contents", "MacOS", "Dealership"), "/dev")
        .reason,
    ).toMatch(/another volume/);
  });

  // root may write everywhere, so the read-only folder proves nothing.
  it.skipIf(process.getuid?.() === 0)(
    "leaves a bundle alone whose folder is not writable",
    () => {
      const folder = join(root, "locked");
      const bundle = makeBundle(join(folder, APP), "old");
      chmodSync(folder, 0o555);
      try {
        expect(
          replaceableBundle(
            join(bundle, "Contents", "MacOS", "Dealership"),
            root,
          ).reason,
        ).toMatch(/not writable/);
      } finally {
        chmodSync(folder, 0o755);
      }
    },
  );

  it("needs the app to run from a bundle", () => {
    expect(replaceableBundle("/usr/local/bin/electron", root).reason).toMatch(
      /app bundle/,
    );
  });
});

describe("stageFromDiskImage", () => {
  /**
   * Stands in for diskutil, hdiutil, ditto, plutil and codesign: "mounting" fills the
   * mount point with `image`, "unmounting" empties it again. With
   * `oldMacOs`, diskutil knows neither `image attach` nor `eject force`.
   */
  function fakeTools(options: {
    image: (mount: string) => void;
    plist?: Record<string, string>;
    failCopy?: boolean;
    damaged?: boolean;
    oldMacOs?: boolean;
  }): { run: CommandRunner; calls: string[][] } {
    const calls: string[][] = [];
    const plist = {
      CFBundleIdentifier: APP_BUNDLE_ID,
      CFBundleShortVersionString: "0.9.0",
      ...options.plist,
    };
    const run: CommandRunner = async (file, args) => {
      calls.push([file, ...args]);
      if (file.endsWith("diskutil") && options.oldMacOs)
        throw new Error("diskutil: did not recognize verb");
      if (isAttach([file, ...args])) {
        options.image(String(args.at(-2)));
        return "";
      }
      if (isDetach([file, ...args])) {
        const mount = String(file.endsWith("diskutil") ? args[2] : args[1]);
        for (const entry of readdirSync(mount))
          rmSync(join(mount, entry), { recursive: true, force: true });
        return "";
      }
      if (file.endsWith("ditto")) {
        if (options.failCopy) throw new Error("ditto: disk full");
        cpSync(String(args[0]), String(args[1]), { recursive: true });
        return "";
      }
      if (file.endsWith("plutil"))
        return `${plist[String(args[1]) as keyof typeof plist]}\n`;
      if (file.endsWith("codesign")) {
        if (options.damaged) throw new Error("codesign: sealed resource");
        return "";
      }
      throw new Error(`unexpected command ${file}`);
    };
    return { run, calls };
  }

  const isAttach = (call: readonly string[]): boolean =>
    call[0] === "/usr/sbin/diskutil"
      ? call[1] === "image" && call[2] === "attach"
      : call[0] === "/usr/bin/hdiutil" && call[1] === "attach";
  const isDetach = (call: readonly string[]): boolean =>
    call[0] === "/usr/sbin/diskutil"
      ? call[1] === "eject"
      : call[0] === "/usr/bin/hdiutil" && call[1] === "detach";

  const releaseImage = (mount: string): void => {
    makeBundle(join(mount, APP), "new");
    symlinkSync("/Applications", join(mount, "Applications"));
  };

  function stage(run: CommandRunner): Promise<string> {
    return stageFromDiskImage({
      diskImage: join(root, "update.dmg"),
      version: "0.9.0",
      stagingDir: join(root, "staged"),
      mountRoot: root,
      run,
    });
  }

  /** What is left in the test folder besides the staging folder. */
  const mountFolders = (): string[] =>
    readdirSync(root).filter((name) => name.startsWith("dealership-risk-"));

  it("copies the app out of a hidden mount and unmounts it", async () => {
    // A copy from an earlier attempt must not survive.
    mkdirSync(join(root, "staged", "stale"), { recursive: true });
    const { run, calls } = fakeTools({ image: releaseImage });

    const staged = await stage(run);

    expect(staged).toBe(join(root, "staged", APP));
    expect(markerOf(staged)).toBe("new");
    expect(readdirSync(join(root, "staged"))).toEqual([APP]);
    const attach = calls[0] ?? [];
    expect(attach.slice(0, 6)).toEqual([
      "/usr/sbin/diskutil",
      "image",
      "attach",
      "--readOnly",
      "--nobrowse",
      "--mountPoint",
    ]);
    expect(attach.at(-1)).toBe(join(root, "update.dmg"));
    const eject = calls.find(isDetach) ?? [];
    expect(eject.slice(0, 3)).toEqual(["/usr/sbin/diskutil", "eject", "force"]);
    expect(eject.at(-1)).toBe(attach.at(-2));
    // The command macOS reports as deprecated is not needed.
    expect(calls.some((call) => call[0] === "/usr/bin/hdiutil")).toBe(false);
    expect(mountFolders()).toEqual([]);
  });

  it("falls back to hdiutil where diskutil cannot mount images", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const { run, calls } = fakeTools({ image: releaseImage, oldMacOs: true });

    const staged = await stage(run);

    expect(markerOf(staged)).toBe("new");
    const attach = calls.filter(isAttach).at(-1) ?? [];
    expect(attach.slice(0, 5)).toEqual([
      "/usr/bin/hdiutil",
      "attach",
      "-nobrowse",
      "-readonly",
      "-noautoopen",
    ]);
    expect(attach.at(-1)).toBe(join(root, "update.dmg"));
    expect(calls.filter(isDetach).at(-1)?.slice(0, 2)).toEqual([
      "/usr/bin/hdiutil",
      "detach",
    ]);
    expect(mountFolders()).toEqual([]);
  });

  it("fails when neither tool can mount the image", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const run: CommandRunner = async (file) => {
      throw new Error(`${file}: image not recognized`);
    };
    await expect(stage(run)).rejects.toThrow(/hdiutil: image not recognized/);
    expect(existsSync(join(root, "staged"))).toBe(false);
    expect(mountFolders()).toEqual([]);
  });

  it("refuses an image that holds another app", async () => {
    const { run } = fakeTools({
      image: releaseImage,
      plist: { CFBundleIdentifier: "com.example.other" },
    });
    await expect(stage(run)).rejects.toThrow(/another app/);
    expect(existsSync(join(root, "staged"))).toBe(false);
  });

  it("refuses an image that holds another version", async () => {
    const { run } = fakeTools({
      image: releaseImage,
      plist: { CFBundleShortVersionString: "0.1.0" },
    });
    await expect(stage(run)).rejects.toThrow(/version 0\.1\.0/);
    expect(existsSync(join(root, "staged"))).toBe(false);
  });

  it("refuses a copy that is not whole", async () => {
    const { run, calls } = fakeTools({ image: releaseImage, damaged: true });
    await expect(stage(run)).rejects.toThrow(/sealed resource/);
    expect(calls.at(-1)).toEqual([
      "/usr/bin/codesign",
      "--verify",
      "--deep",
      "--strict",
      join(root, "staged", APP),
    ]);
    expect(existsSync(join(root, "staged"))).toBe(false);
  });

  it("refuses an image without exactly one app", async () => {
    const none = fakeTools({
      image: (mount) => symlinkSync("/Applications", join(mount, "Apps.app")),
    });
    await expect(stage(none.run)).rejects.toThrow(/one app/);
    const two = fakeTools({
      image: (mount) => {
        makeBundle(join(mount, APP), "new");
        makeBundle(join(mount, "Other.app"), "other");
      },
    });
    await expect(stage(two.run)).rejects.toThrow(/one app/);
    expect(two.calls.some(isDetach)).toBe(true);
    expect(mountFolders()).toEqual([]);
  });

  it("unmounts the image when the copy fails", async () => {
    const { run, calls } = fakeTools({ image: releaseImage, failCopy: true });
    await expect(stage(run)).rejects.toThrow(/disk full/);
    expect(calls.some(isDetach)).toBe(true);
    expect(mountFolders()).toEqual([]);
  });

  it("never deletes inside an image that could not be unmounted", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const tools = fakeTools({ image: releaseImage });
    const run: CommandRunner = async (file, args, timeout) => {
      if (isDetach([file, ...args])) throw new Error("resource busy");
      return tools.run(file, args, timeout);
    };
    await stage(run);
    const [mount] = mountFolders();
    expect(mount).toBeDefined();
    // The "mounted" app is still there, untouched.
    expect(markerOf(join(root, String(mount), APP))).toBe("new");
  });
});

describe("swapBundle", () => {
  it("puts the new app in place and keeps the old one aside", () => {
    const bundle = makeBundle(join(root, "Applications", APP), "old");
    const staged = makeBundle(join(root, "update", "staged", APP), "new");
    const replaced = join(root, "update", "replaced", APP);
    // Left over from an earlier update.
    makeBundle(replaced, "ancient");

    const verify = vi.fn((checked: string) => {
      // Before anything has moved.
      expect(markerOf(checked)).toBe("new");
      expect(markerOf(bundle)).toBe("old");
    });
    swapBundle(bundle, staged, replaced, verify);

    expect(verify).toHaveBeenCalledExactlyOnceWith(staged);
    expect(markerOf(bundle)).toBe("new");
    expect(markerOf(replaced)).toBe("old");
    expect(existsSync(staged)).toBe(false);
  });

  it("puts the old app back when the new one cannot move in", () => {
    const bundle = makeBundle(join(root, "Applications", APP), "old");
    const replaced = join(root, "update", "replaced", APP);
    expect(() =>
      swapBundle(
        bundle,
        join(root, "update", "staged", APP),
        replaced,
        () => {},
      ),
    ).toThrow();
    expect(markerOf(bundle)).toBe("old");
    expect(existsSync(replaced)).toBe(false);
  });

  it("moves nothing when the new app is not whole", () => {
    const bundle = makeBundle(join(root, "Applications", APP), "old");
    const staged = makeBundle(join(root, "update", "staged", APP), "new");
    const replaced = join(root, "update", "replaced", APP);
    expect(() =>
      swapBundle(bundle, staged, replaced, () => {
        throw new Error("a sealed resource is missing or invalid");
      }),
    ).toThrow(/sealed resource/);
    expect(markerOf(bundle)).toBe("old");
    expect(existsSync(replaced)).toBe(false);
  });
});

// The real codesign, with the kind of signature the builds have.
describe.skipIf(process.platform !== "darwin")("verifyBundle", () => {
  function signedBundle(): string {
    const bundle = makeBundle(join(root, APP), "new");
    writeFileSync(
      join(bundle, "Contents", "Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>app</string>
<key>CFBundleIdentifier</key><string>${APP_BUNDLE_ID}</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>`,
    );
    const executable = join(bundle, "Contents", "MacOS", "app");
    writeFileSync(executable, "#!/bin/sh\n", { mode: 0o755 });
    mkdirSync(join(bundle, "Contents", "Resources"));
    writeFileSync(join(bundle, "Contents", "Resources", "app.asar"), "code");
    rmSync(join(bundle, "Contents", "marker"));
    execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", bundle], {
      stdio: "ignore",
    });
    return bundle;
  }

  it("accepts a whole bundle", () => {
    expect(() => verifyBundle(signedBundle())).not.toThrow();
  });

  it("refuses a bundle with a missing or a changed file", () => {
    const bundle = signedBundle();
    const resource = join(bundle, "Contents", "Resources", "app.asar");
    writeFileSync(resource, "other code");
    expect(() => verifyBundle(bundle)).toThrow();
    rmSync(resource);
    expect(() => verifyBundle(bundle)).toThrow();
  });
});
