#!/usr/bin/env bash
# Bring the local app in the main checkout up to date with origin/main.
#
#   desktop-app/scripts/update-local-app.sh            # pull, install if needed, build
#   desktop-app/scripts/update-local-app.sh --start    # ... then start the app if it is not running
#   desktop-app/scripts/update-local-app.sh --restart  # ... then quit a running app and start it again
#
# Work happens in worktrees and is pushed straight to main, but the app runs
# from the main checkout, which git does not update on its own. This script
# can be run from the main checkout or from any of its worktrees; it always
# works on the main checkout (the first entry of `git worktree list`).
#
# It never discards work: if the main checkout is not on `main`, has
# uncommitted changes to tracked files, or cannot fast-forward, it stops and
# says why. `npm ci` and the native-module rebuild only run when
# package-lock.json changed since the last install by this script (or
# node_modules is missing), so a normal update is just pull and build.
set -euo pipefail

say() { printf '\033[1m▸ %s\033[0m\n' "$*"; }
fail() {
  printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2
  exit 1
}

MODE=""
case "${1:-}" in
  "") ;;
  --start | --restart) MODE="$1" ;;
  -h | --help)
    sed -n '2,18p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
    exit 0
    ;;
  *) fail "Unknown option: $1 (use --start, --restart or --help)" ;;
esac

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MAIN="$(git -C "$HERE" worktree list --porcelain | sed -n '1s/^worktree //p')"
[[ -n "$MAIN" && -d "$MAIN/desktop-app" ]] || fail "Main checkout not found."
APP="$MAIN/desktop-app"
GIT_DIR="$(git -C "$MAIN" rev-parse --absolute-git-dir)"

# Several sessions may push at about the same time; one update at a time.
LOCK="$GIT_DIR/update-local-app.lock"
for _ in $(seq 1 600); do
  if mkdir "$LOCK" 2>/dev/null; then
    echo $$ >"$LOCK/pid"
    break
  fi
  holder="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [[ -n "$holder" ]] && ! kill -0 "$holder" 2>/dev/null; then
    rm -rf "$LOCK" # left behind by a run that was killed
    continue
  fi
  sleep 1
done
[[ "$(cat "$LOCK/pid" 2>/dev/null || true)" == "$$" ]] ||
  fail "Another update has been running for 10 minutes ($LOCK)."
trap 'rm -rf "$LOCK"' EXIT

say "Main checkout: $MAIN"
branch="$(git -C "$MAIN" branch --show-current)"
[[ "$branch" == "main" ]] ||
  fail "The main checkout is on '${branch:-a detached HEAD}', not 'main'. Switch it back, then run this again."
if [[ -n "$(git -C "$MAIN" status --porcelain --untracked-files=no)" ]]; then
  git -C "$MAIN" status --short --untracked-files=no >&2
  fail "The main checkout has uncommitted changes (above). Commit or move them, then run this again."
fi

before="$(git -C "$MAIN" rev-parse HEAD)"
say "Fetching origin/main"
git -C "$MAIN" fetch --quiet origin main
git -C "$MAIN" merge --ff-only --quiet origin/main ||
  fail "main cannot fast-forward to origin/main (local commits that are not pushed?). Nothing was changed."
after="$(git -C "$MAIN" rev-parse HEAD)"
if [[ "$before" == "$after" ]]; then
  say "Already at $(git -C "$MAIN" log -1 --format='%h %s')"
else
  say "Updated to $(git -C "$MAIN" log -1 --format='%h %s')"
  git -C "$MAIN" log --format='    %h %s' "$before..$after"
fi

cd "$APP"
# The pre-commit secret check, as a copy in git's own hooks folder.
node scripts/install-git-hooks.mjs
STAMP="node_modules/.update-local-app.deps"
deps="$(shasum -a 256 package-lock.json | cut -d' ' -f1)"
if [[ ! -d node_modules || "$(cat "$STAMP" 2>/dev/null || true)" != "$deps" ]]; then
  say "Dependencies changed: npm ci and native rebuild"
  npm ci --no-audit --no-fund
  npm run rebuild
  echo "$deps" >"$STAMP"
fi

# The built app runs the Electron binary from this checkout's node_modules.
# Electron downloads that binary on first use, not during `npm ci`; resolving
# its path here fetches it when it is missing.
# The download prints a progress line first; the path is the last line.
ELECTRON_BIN="$(env -u ELECTRON_RUN_AS_NODE node -p 'require("electron")' | tail -n 1)"
[[ -x "$ELECTRON_BIN" ]] || fail "Electron binary not found ($ELECTRON_BIN)."
running() { pgrep -f "$ELECTRON_BIN" >/dev/null 2>&1; }

# A running app loads its pages and main-process modules lazily, by the
# hashed file names of the build it started with. A build deletes those
# files, and the running app then shows "This page could not be displayed"
# until it is restarted. So the files of the running build are put back next
# to the new ones; the next build while the app is closed clears them out.
kept=""
if running && [[ -d out ]]; then
  kept="$(mktemp -d -t update-local-app-kept)"
  for dir in out/renderer/assets out/main/chunks; do
    [[ -d "$dir" ]] && mkdir -p "$kept/$dir" && cp -R "$dir/." "$kept/$dir/"
  done
fi

restore_kept() {
  [[ -n "$kept" ]] || return 0
  # -n: a file of the new build is never overwritten by an old one.
  for dir in out/renderer/assets out/main/chunks; do
    if [[ -d "$kept/$dir" ]]; then
      mkdir -p "$dir"
      cp -Rn "$kept/$dir/." "$dir/" 2>/dev/null || true
    fi
  done
  rm -rf "$kept"
}

say "Building"
build_log="$(mktemp -t update-local-app-build)"
if ! npm run build >"$build_log" 2>&1; then
  restore_kept
  tail -40 "$build_log" >&2
  fail "Build failed (full log: $build_log). The app in out/ may be incomplete."
fi
rm -f "$build_log"
restore_kept

start_app() {
  local log="${TMPDIR:-/tmp}/dealership-risk-local-app.log"
  # ELECTRON_RUN_AS_NODE is set when this runs inside another Electron app
  # (for example a coding agent); the app would then start as plain Node.
  # Same as `electron-vite preview --skipBuild`, without a wrapper process.
  nohup env -u ELECTRON_RUN_AS_NODE "$ELECTRON_BIN" "$APP" >"$log" 2>&1 &
  disown
  sleep 3
  running || fail "The app did not start; see $log"
  say "App started (log: $log)"
}

case "$MODE" in
  --restart)
    if running; then
      say "Quitting the running app"
      pkill -TERM -f "$ELECTRON_BIN" || true
      for _ in $(seq 1 20); do
        running || break
        sleep 0.5
      done
      running && fail "The app did not quit within 10 seconds; close it and run this again."
    fi
    start_app
    ;;
  --start)
    if running; then
      say "The app is already running; restart it (or use --restart) to load this build."
    else
      start_app
    fi
    ;;
  *)
    if running; then
      say "Done. The app is running on the previous build: restart it (or use --restart)."
    else
      say "Done. Start the app with: $0 --start"
    fi
    ;;
esac
