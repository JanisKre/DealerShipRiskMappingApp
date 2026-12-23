#!/usr/bin/env node
/**
 * Writes the CycloneDX SBOM of the installer built on this machine.
 *
 *   node scripts/create-sbom.mjs release/SBOM-macos-latest.cdx.json
 *
 * `npm sbom --omit dev` leaves out every package that a development
 * dependency also uses (React, zod and about fifty more) and knows nothing
 * of the browser and runtime inside Electron. This reads the lockfile
 * instead and asks the Electron binary for its parts.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  installedIn,
  readLockfile,
  shippedPackages,
} from "./shipped-packages.mjs";

const purl = (name, version) =>
  `pkg:npm/${name.replace(/^@/, "%40")}@${version}`;

/** npm's `sha512-<base64>` (or several, separated by spaces). */
function hashes(integrity) {
  const names = { sha1: "SHA-1", sha256: "SHA-256", sha512: "SHA-512" };
  return (integrity ?? "")
    .split(/\s+/)
    .map((part) => /^(sha\d+)-(.+)$/.exec(part))
    .filter((match) => match && names[match[1]])
    .map(([, algorithm, value]) => ({
      alg: names[algorithm],
      content: Buffer.from(value, "base64").toString("hex"),
    }));
}

/** Where `name`, required by the package at `path`, resolves to. */
function resolveFrom(path, name, known) {
  for (let base = path; ;) {
    const candidate = `${base ? `${base}/` : ""}node_modules/${name}`;
    if (known.has(candidate)) return candidate;
    if (!base) return null;
    const parent = base.lastIndexOf("/node_modules/");
    base = parent < 0 ? "" : base.slice(0, parent);
  }
}

/**
 * @param app       `{ name, version, license }` of package.json
 * @param lock      the parsed lockfile
 * @param packages  what shippedPackages() returned
 * @param runtime   `{ chrome, node, v8 }` of the Electron binary
 */
export function createSbom({ app, lock, packages, runtime }) {
  const refs = new Map();
  const taken = new Set();
  for (const { path, name, meta } of packages) {
    const id = `${name}@${meta.version}`;
    // The same version can be installed twice; a bom-ref must be unique.
    const ref = taken.has(id) ? `${id}|${path}` : id;
    taken.add(ref);
    refs.set(path, ref);
  }
  const appRef = `${app.name}@${app.version}`;
  const electronRef = refs.get("node_modules/electron");
  if (!electronRef)
    throw new Error("Electron is missing from the package list");

  const embedded = [
    {
      name: "chromium",
      version: runtime.chrome,
      cpe: `cpe:2.3:a:google:chrome:${runtime.chrome}:*:*:*:*:*:*:*`,
    },
    {
      name: "node",
      version: runtime.node,
      cpe: `cpe:2.3:a:nodejs:node.js:${runtime.node}:*:*:*:*:*:*:*`,
    },
    { name: "v8", version: runtime.v8 },
  ].map((part) => {
    if (!part.version)
      throw new Error(`Electron names no ${part.name} version`);
    return {
      "bom-ref": `${part.name}@${part.version}`,
      type: "library",
      description: "Part of Electron",
      ...part,
    };
  });

  const edges = (path, meta) =>
    [
      ...new Set(
        Object.keys({
          ...meta.dependencies,
          ...meta.optionalDependencies,
          ...meta.peerDependencies,
        })
          .map((name) => resolveFrom(path, name, refs))
          .filter(Boolean)
          .map((target) => refs.get(target)),
      ),
    ].sort();

  return {
    $schema: "http://cyclonedx.org/schema/bom-1.5.schema.json",
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    serialNumber: `urn:uuid:${randomUUID()}`,
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      component: {
        "bom-ref": appRef,
        type: "application",
        name: app.name,
        version: app.version,
        licenses: [{ expression: app.license }],
      },
    },
    components: [
      ...packages.map(({ path, name, meta }) => ({
        "bom-ref": refs.get(path),
        type: name === "electron" ? "framework" : "library",
        name,
        version: meta.version,
        purl: purl(name, meta.version),
        ...(meta.license ? { licenses: [{ expression: meta.license }] } : {}),
        ...(meta.integrity ? { hashes: hashes(meta.integrity) } : {}),
        ...(meta.resolved
          ? {
              externalReferences: [
                { type: "distribution", url: meta.resolved },
              ],
            }
          : {}),
      })),
      ...embedded,
    ],
    dependencies: [
      {
        ref: appRef,
        // Electron and the bundled styles are development dependencies.
        dependsOn: [
          ...new Set([...edges("", lock.packages[""] ?? {}), electronRef]),
        ].sort(),
      },
      ...packages.map(({ path, meta }) => ({
        ref: refs.get(path),
        dependsOn:
          refs.get(path) === electronRef
            ? [
                ...edges(path, meta),
                ...embedded.map((part) => part["bom-ref"]),
              ].sort()
            : edges(path, meta),
      })),
      ...embedded.map((part) => ({ ref: part["bom-ref"], dependsOn: [] })),
    ],
  };
}

function electronVersions() {
  // Downloads the binary when it is missing, checked against the hashes in
  // the npm package.
  const binary = createRequire(import.meta.url)("electron");
  return JSON.parse(
    execFileSync(binary, ["-p", "JSON.stringify(process.versions)"], {
      encoding: "utf8",
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    }),
  );
}

function main(target) {
  if (!target) throw new Error("usage: create-sbom.mjs <file>");
  const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const app = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8"));
  const lock = readLockfile(appDir);
  const packages = shippedPackages(lock, installedIn(appDir));
  const sbom = createSbom({
    app,
    lock,
    packages,
    runtime: electronVersions(),
  });
  writeFileSync(target, `${JSON.stringify(sbom, null, 2)}\n`);
  console.log(`wrote ${sbom.components.length} components to ${target}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main(process.argv[2]);
