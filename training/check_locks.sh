#!/usr/bin/env bash
# Can every lock file here be installed? Asks PyPI's metadata; downloads and installs nothing.
#
#   training/check_locks.sh        # needs uv; CI runs it (.github/workflows/ci.yml)
#
# Dependabot raises single pins of a lock without resolving it. A package that gained a
# dependency, or two pins that no longer fit together, then only shows when somebody
# installs the lock, perhaps on a rented GPU. The tests do not see it either: in CI they
# install two packages of the lock. If this fails, recompile the lock (its header says how).
set -uo pipefail
cd "$(dirname "$0")"

# The oldest macOS all wheels of the locks support.
export MACOSX_DEPLOYMENT_TARGET=15.0
export UV_PYTHON_DOWNLOADS=never # any Python will do: the version below is only compared
LINUX=x86_64-manylinux_2_28
WINDOWS=x86_64-pc-windows-msvc
MACOS=aarch64-apple-darwin

target="$(mktemp -d)" || exit 1
trap 'rm -f "${target:?}/.lock"; rmdir "$target"' EXIT # uv leaves an empty lock file

failed=0
check() { # lock, Python version, platforms
  local lock="$1" python="$2" platform output
  shift 2
  for platform in "$@"; do
    if output="$(uv pip install --dry-run --no-config --target "$target" \
      --python-version "$python" --python-platform "$platform" \
      --require-hashes --only-binary :all: -r "$lock" 2>&1)"; then
      echo "ok      $lock, Python $python, $platform"
    else
      echo "FAILED  $lock, Python $python, $platform"
      sed 's/^/        /' <<<"$output"
      failed=1
    fi
  done
}

check requirements.lock.txt 3.12 "$LINUX" "$WINDOWS" "$MACOS"
check requirements.lock-py311.txt 3.11 "$LINUX" "$WINDOWS" "$MACOS"
check requirements-label.lock.txt 3.12 "$LINUX" "$WINDOWS" "$MACOS"
check requirements-publish.txt 3.12 "$LINUX" # only used by model-publish.yml
exit "$failed"
