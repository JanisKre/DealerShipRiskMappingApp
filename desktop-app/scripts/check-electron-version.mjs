#!/usr/bin/env node
/**
 * Fails when a newer release of the locked Electron major is out.
 *
 *   node scripts/check-electron-version.mjs [--grace-days <n>]
 *
 * Electron patch releases carry Chromium and V8 security backports that npm
 * advisories never list, so `npm audit` does not see them. Used weekly
 * (electron-freshness.yml) and before a release is built (release.yml).
 * There a release younger than the grace period does not count: a pushed tag
 * cannot be moved, so an Electron published minutes ago must not void it.
 *
 * Reads the lockfile and the public npm registry only: no install, no token.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DAY_MS = 24 * 60 * 60 * 1000;
const parse = (version) =>
  /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * The newest release of the same major that is newer than `locked` and older
 * than the grace period, or null. `times` is the registry's `time` object.
 */
export function newerElectron(locked, times, graceDays, now = Date.now()) {
  const own = parse(locked);
  if (!own) throw new Error(`Unexpected Electron version: ${locked}`);
  if (!times?.[locked])
    throw new Error(`The registry does not list electron ${locked}`);
  const newer = Object.entries(times)
    .map(([version, time]) => ({ version, parts: parse(version), time }))
    .filter(
      ({ parts, time }) =>
        parts &&
        parts[0] === own[0] &&
        compare(parts, own) > 0 &&
        now - Date.parse(time) >= graceDays * DAY_MS,
    )
    .sort((a, b) => compare(a.parts, b.parts));
  return newer.at(-1)?.version ?? null;
}

async function main(args) {
  const at = args.indexOf("--grace-days");
  const graceDays = at < 0 ? 0 : Number(args[at + 1]);
  if (!Number.isFinite(graceDays) || graceDays < 0)
    throw new Error("--grace-days needs a number of days");
  const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const locked = JSON.parse(
    readFileSync(join(appDir, "package-lock.json"), "utf8"),
  ).packages["node_modules/electron"].version;
  const response = await fetch("https://registry.npmjs.org/electron", {
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`npm registry answered ${response.status}`);
  const { time } = await response.json();
  const newer = newerElectron(locked, time, graceDays);
  if (!newer) {
    console.log(
      `Electron ${locked} is current (grace period: ${graceDays} days).`,
    );
    return;
  }
  console.error(
    `::error::Electron ${newer} is out (locked: ${locked}). Read https://releases.electronjs.org/release/v${newer} and bump desktop-app.`,
  );
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  await main(process.argv.slice(2));
