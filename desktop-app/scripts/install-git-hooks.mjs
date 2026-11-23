#!/usr/bin/env node
/**
 * Points git at the repository's hooks in .githooks/ (core.hooksPath), so the
 * pre-commit secret check runs for every commit. Runs as the npm "prepare"
 * script after `npm ci` / `npm install`; outside a git checkout (an unpacked
 * tarball, a CI cache) it does nothing and never fails the install.
 *
 *   node scripts/install-git-hooks.mjs
 */
import { execFileSync } from "node:child_process";

const HOOKS_PATH = ".githooks";

function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

try {
  if (git("rev-parse", "--is-inside-work-tree") !== "true") process.exit(0);
} catch {
  process.exit(0); // no git, or not a checkout
}

let current = "";
try {
  current = git("config", "--local", "--get", "core.hooksPath");
} catch {
  // not set yet
}

if (current === HOOKS_PATH) process.exit(0);

try {
  git("config", "--local", "core.hooksPath", HOOKS_PATH);
  console.log(
    current
      ? `git hooks: core.hooksPath changed from ${current} to ${HOOKS_PATH}`
      : `git hooks: core.hooksPath set to ${HOOKS_PATH} (pre-commit secret check)`,
  );
} catch (error) {
  console.warn(`git hooks: could not set core.hooksPath (${error.message})`);
}
