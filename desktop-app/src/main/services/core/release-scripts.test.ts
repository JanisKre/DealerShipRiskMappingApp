import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newerElectron } from "../../../../scripts/check-electron-version.mjs";
import { createSbom } from "../../../../scripts/create-sbom.mjs";
import {
  readLockfile,
  shippedPackages,
} from "../../../../scripts/shipped-packages.mjs";

const root = join(__dirname, "../../../..");
const app = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  name: string;
  version: string;
  license: string;
  dependencies: Record<string, string>;
};
const runtime = { chrome: "156.0.1.2", node: "24.24.0", v8: "15.6.75" };

describe("the packages that ship", () => {
  const lock = readLockfile(root);
  const names = shippedPackages(lock).map((entry) => entry.name);

  it("hold every production dependency and the bundled styles", () => {
    for (const name of [
      ...Object.keys(app.dependencies),
      "electron",
      "tailwindcss",
      "tw-animate-css",
    ])
      expect(names).toContain(name);
  });

  it("hold no build tool", () => {
    for (const name of ["electron-builder", "vitest", "eslint", "vite"])
      expect(names).not.toContain(name);
  });
});

describe("createSbom", () => {
  const lock = readLockfile(root);
  const packages = shippedPackages(lock);
  const sbom = createSbom({ app, lock, packages, runtime });

  it("names every shipped package, Electron and what is inside it", () => {
    const listed = new Set(
      sbom.components.map((part) => `${part.name}@${part.version}`),
    );
    for (const { name, meta } of packages)
      expect(listed).toContain(`${name}@${meta.version}`);
    expect(listed).toContain("chromium@156.0.1.2");
    expect(listed).toContain("node@24.24.0");
  });

  it("uses each reference once and points to none that is missing", () => {
    const refs = sbom.components.map((part) => part["bom-ref"]);
    expect(new Set(refs).size).toBe(refs.length);
    const known = new Set(refs);
    for (const { dependsOn } of sbom.dependencies)
      for (const ref of dependsOn) expect(known).toContain(ref);
    const electron = sbom.dependencies.find((entry) =>
      entry.ref.startsWith("electron@"),
    );
    expect(electron?.dependsOn).toContain("chromium@156.0.1.2");
  });

  it("writes scoped names and hashes the way CycloneDX wants them", () => {
    const small = createSbom({
      app,
      runtime,
      lock: { packages: {} },
      packages: [
        {
          path: "node_modules/electron",
          name: "electron",
          meta: { version: "45.8.2" },
        },
        {
          path: "node_modules/@turf/area",
          name: "@turf/area",
          meta: { version: "7.5.1", integrity: "sha512-AAEC" },
        },
      ],
    });
    expect(small.components[1]).toMatchObject({
      purl: "pkg:npm/%40turf/area@7.5.1",
      hashes: [{ alg: "SHA-512", content: "000102" }],
    });
  });

  it("does not pass without the versions inside Electron", () => {
    expect(() =>
      createSbom({ app, lock, packages, runtime: { ...runtime, chrome: "" } }),
    ).toThrow(/chromium/);
  });
});

describe("the Electron version check", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  const times = {
    created: "2013-01-01T00:00:00Z",
    "45.8.1": "2026-12-10T00:00:00Z",
    "45.8.2": "2026-12-18T00:00:00Z",
    "45.10.0": "2026-12-22T00:00:00Z",
    "45.11.0-beta.1": "2026-12-01T00:00:00Z",
    "46.0.0": "2026-12-01T00:00:00Z",
  };

  it("names the newest release of the same major", () => {
    expect(newerElectron("45.8.1", times, 0, now)).toBe("45.10.0");
    expect(newerElectron("45.10.0", times, 0, now)).toBeNull();
  });

  it("does not count a release within the grace period", () => {
    expect(newerElectron("45.8.2", times, 3, now)).toBeNull();
    expect(newerElectron("45.8.1", times, 3, now)).toBe("45.8.2");
  });

  it("does not pass on an answer it cannot read", () => {
    expect(() => newerElectron("45.8.2", {}, 0, now)).toThrow();
  });
});

describe("the packaging configuration", () => {
  it("adds the checksums of the locked Electron to electron-builder.json", () => {
    const load = createRequire(__filename);
    const config = load(join(root, "electron-builder.config.cjs")) as {
      appId: string;
      electronDownload: { checksums: Record<string, string> };
    };
    const plain = load(join(root, "electron-builder.json")) as {
      appId: string;
    };
    const { version } = load("electron/package.json") as { version: string };
    expect(config.appId).toBe(plain.appId);
    for (const target of ["darwin-arm64", "win32-x64"])
      expect(
        config.electronDownload.checksums[`electron-v${version}-${target}.zip`],
      ).toMatch(/^[0-9a-f]{64}$/);
  });
});
