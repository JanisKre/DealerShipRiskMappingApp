#!/usr/bin/env node
/**
 * Installs the pre-commit secret check: copies .githooks/pre-commit into
 * git's own hooks folder, which the main checkout and all worktrees share.
 *
 * A copy, not `core.hooksPath`: git would then run whatever hooks the checked
 * out branch brings along, also on the checkout itself, so looking at someone
 * else's branch would start its scripts. Earlier versions of this script set
 * that option; it is removed here, in every worktree. Changes to the hook
 * arrive with the next run of this script.
 *
 * Runs as part of `npm run rebuild` (dependency and lifecycle scripts are
 * off, see .npmrc) and from update-local-app.sh; outside a git checkout it
 * does nothing, and it never fails the caller.
 *
 *   node scripts/install-git-hooks.mjs
 */
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
/** In every version of our hook; a hook without it is someone else's. */
const MARKER = "Blocks a commit that would add an API key";

function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

/** Same, but null when git fails (an unset option, an old git). */
function tryGit(cwd, ...args) {
  try {
    return git(cwd, ...args);
  } catch {
    return null;
  }
}

/** Unsets core.hooksPath in this checkout if it points to a .githooks. */
function dropHooksPath(checkout) {
  for (const scope of ["--worktree", "--local"]) {
    const value = tryGit(checkout, "config", scope, "--get", "core.hooksPath");
    if (!value || !/(^|[\\/])\.githooks[\\/]?$/.test(value)) continue;
    if (tryGit(checkout, "config", scope, "--unset", "core.hooksPath") !== null)
      console.log(`git hooks: core.hooksPath removed in ${checkout}`);
  }
}

function main() {
  const root = tryGit(here, "rev-parse", "--show-toplevel");
  if (!root) return; // no git, or not a checkout
  const source = join(root, ".githooks", "pre-commit");
  if (!existsSync(source)) return;

  const worktrees = git(root, "worktree", "list", "--porcelain")
    .split(/\r?\n/)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length))
    .filter((path) => existsSync(path));
  for (const checkout of new Set([root, ...worktrees])) dropHooksPath(checkout);

  const hook = readFileSync(source, "utf8");
  const target = join(
    resolve(root, git(root, "rev-parse", "--git-common-dir")),
    "hooks",
    "pre-commit",
  );
  const current = existsSync(target) ? readFileSync(target, "utf8") : null;
  if (current !== null && !current.includes(MARKER)) {
    console.warn(
      `git hooks: ${target} is another hook and stays; call .githooks/pre-commit from it to check for keys`,
    );
    return;
  }
  if (current !== hook) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, hook);
    console.log(`git hooks: pre-commit secret check installed (${target})`);
  }
  chmodSync(target, 0o755);
}

try {
  main();
} catch (error) {
  console.warn(`git hooks: not installed (${error.message})`);
}
