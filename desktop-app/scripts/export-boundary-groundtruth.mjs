#!/usr/bin/env node
/**
 * Exports boundary ground truth from manual corrections in a local app database.
 *
 * Every dealership whose boundary the user corrected by hand gives us a matched
 * pair: the polygon the engine produced (`boundaryBeforeManualEdit`) and the
 * polygon a human decided was right (`boundary`). Every engine boundary the
 * user confirmed (`confirmedAt`) is a sample too, with the engine's outline
 * as the reference (`kind: "confirmed"`). That is the only real ground truth
 * this project has.
 *
 * CAVEAT, and it matters: this sample is biased. Users correct the boundaries
 * they *noticed* were wrong, so it over-represents visible failures and says
 * nothing about boundaries that were quietly wrong. Confirmations offset
 * that a little, but users confirm what looked right at a glance. Report
 * metrics from it separately from the public fixture set; never use it alone
 * to claim an improvement.
 *
 * Output carries a hashed id and coordinates only — no dealership name, no
 * address, no portfolio metadata. The script refuses to write anywhere inside
 * the git working tree, because this file must never be committed.
 *
 * Usage:
 *   node scripts/export-boundary-groundtruth.mjs --db <path/to/dealership-risk.db>
 *   node scripts/export-boundary-groundtruth.mjs --db <path> --out <file.json>
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve, sep } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const args = { db: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--db") args.db = argv[i + 1];
    else if (argv[i] === "--out") args.out = argv[i + 1];
    else if (argv[i] === "--help" || argv[i] === "-h") args.help = true;
  }
  return args;
}

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function defaultDbPath() {
  // Mirrors app.getPath("userData") on each platform: the product name for
  // the packaged app, the package name for older development profiles.
  const base =
    process.platform === "darwin"
      ? resolve(homedir(), "Library/Application Support")
      : process.platform === "win32"
        ? (process.env.APPDATA ?? resolve(homedir(), "AppData/Roaming"))
        : (process.env.XDG_CONFIG_HOME ?? resolve(homedir(), ".config"));
  const candidates = ["Dealership Risk Mapping", "dealership-risk-desktop"].map(
    (name) => resolve(base, name, "dealership-risk.db"),
  );
  return candidates.find((path) => existsSync(path)) ?? candidates[0];
}

function repoRoot() {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/** Refuses any destination inside the repository. Customer geometry stays out. */
function assertOutsideRepo(outPath) {
  const root = repoRoot();
  if (!root) return;
  const target = resolve(outPath);
  if (target === root || target.startsWith(root + sep)) {
    fail(
      `refusing to write ground truth inside the repository (${target}).\n` +
        "This file contains customer-derived geometry and must never be committed.\n" +
        "Pass --out with a path outside the working tree, or omit it to use the default.",
    );
  }
}

function hashId(lat, lon) {
  return createHash("sha256")
    .update(`${lat.toFixed(6)}|${lon.toFixed(6)}`)
    .digest("hex")
    .slice(0, 12);
}

/** A Polygon, or a MultiPolygon (site outlines since cascade v16). */
function isPolygon(value) {
  if (!value || !Array.isArray(value.coordinates)) return false;
  const ringOk = (ring) => Array.isArray(ring) && ring.length >= 4;
  if (value.type === "Polygon") return ringOk(value.coordinates[0]);
  if (value.type === "MultiPolygon") {
    return (
      value.coordinates.length > 0 &&
      value.coordinates.every((polygon) => ringOk(polygon?.[0]))
    );
  }
  return false;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      "Usage: node scripts/export-boundary-groundtruth.mjs --db <path> [--out <file.json>]",
    );
    process.exit(0);
  }

  // Validate the destination before touching the database, so a path that
  // would leak customer geometry into the repo fails immediately and loudly.
  const outPath = resolve(
    args.out ??
      resolve(
        homedir(),
        ".dealership-risk/benchmarks/boundary-groundtruth.local.json",
      ),
  );
  assertOutsideRepo(outPath);

  const dbPath = resolve(args.db ?? defaultDbPath());
  if (!existsSync(dbPath)) {
    fail(
      `database not found: ${dbPath}\nPass --db with the path to dealership-risk.db.`,
    );
  }

  let Database;
  try {
    Database = require("better-sqlite3");
  } catch {
    fail("better-sqlite3 is not available. Run `npm ci` in desktop-app first.");
  }

  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  // Since schema 6 each location is a row of `session_sites`; a portfolio
  // whose locations lack unique ids, and every portfolio of an older
  // database, keeps the list inline in `sessions.data`.
  const hasSiteTable = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'session_sites'",
    )
    .get();
  const siteRows = hasSiteTable
    ? Object.entries(
        Object.groupBy(
          db.prepare("SELECT session_id, data FROM session_sites").all(),
          (row) => row.session_id,
        ),
      ).map(([id, sites]) => ({
        id,
        data: `[${sites.map((site) => site.data).join(",")}]`,
      }))
    : [];
  const rows = [
    ...siteRows,
    ...db.prepare("SELECT id, data FROM sessions").all(),
  ];

  const samples = [];
  let sessionsScanned = 0;
  let dealershipsScanned = 0;

  for (const row of rows) {
    let dealerships;
    try {
      dealerships = JSON.parse(row.data);
    } catch {
      console.warn(`skipping session ${row.id}: unreadable JSON`);
      continue;
    }
    if (!Array.isArray(dealerships)) continue;
    sessionsScanned += 1;

    for (const dealership of dealerships) {
      dealershipsScanned += 1;
      const current = dealership?.boundary;
      if (
        typeof dealership.lat !== "number" ||
        typeof dealership.lon !== "number"
      ) {
        continue;
      }
      // A correction: the engine's outline before the edit and the user's.
      // A confirmation: the engine's outline, judged right as it was.
      const corrected = current?.source === "manual";
      const original = corrected
        ? dealership?.boundaryBeforeManualEdit
        : current;
      if (!corrected && !current?.confirmedAt) continue;
      if (!isPolygon(current?.polygon) || !isPolygon(original?.polygon))
        continue;

      samples.push({
        id: hashId(dealership.lat, dealership.lon),
        kind: corrected ? "corrected" : "confirmed",
        lat: Number(dealership.lat.toFixed(6)),
        lon: Number(dealership.lon.toFixed(6)),
        reference: current.polygon,
        predicted: original.polygon,
        predictedSource: original.source,
        predictedConfidence: original.confidence,
        predictedRole: original.role,
        ...(original.quality?.resultVersion != null
          ? { predictedVersion: original.quality.resultVersion }
          : {}),
      });
    }
  }
  db.close();

  // One correction per site; later sessions win.
  const deduped = [...new Map(samples.map((s) => [s.id, s])).values()];

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(
    outPath,
    `${JSON.stringify(
      {
        dataset: "boundary-groundtruth-local",
        generatedAt: new Date().toISOString(),
        source:
          "manual boundary corrections and confirmations in a local portfolio database",
        bias: "Users correct boundaries they noticed were wrong; this over-represents visible failures.",
        samples: deduped,
      },
      null,
      2,
    )}\n`,
  );

  console.log(
    `scanned ${dealershipsScanned} locations across ${sessionsScanned} portfolios`,
  );
  const corrections = deduped.filter((s) => s.kind === "corrected").length;
  console.log(
    `wrote ${deduped.length} ground-truth samples (${corrections} corrected, ${deduped.length - corrections} confirmed) to ${outPath}`,
  );
  if (deduped.length === 0) {
    console.log(
      "No corrected or confirmed boundaries found. Edit or confirm a boundary on the map first.",
    );
  }
}

main();
