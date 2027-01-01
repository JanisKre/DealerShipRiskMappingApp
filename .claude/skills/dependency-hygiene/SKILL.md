---
name: dependency-hygiene
description: Review npm and GitHub Actions dependency changes and Dependabot update PRs.
---

# Dependency hygiene

- Keep `package.json` and `package-lock.json` synchronized.
- Run `npm audit`, `npm outdated`, typecheck, lint, tests, and build after
  dependency changes. The CI and release gate is
  `npm audit --omit=dev --audit-level=high`: it blocks on what ships in the
  app. Advisories in build tools (electron-builder, node-gyp) come in as
  Dependabot alerts; fix them when a compatible version exists, otherwise
  dismiss them as tolerable risk with the reason and when to revisit.
- Review transitive dependencies and lockfile integrity, not only direct
  versions. CI, release and site builds run `npm audit signatures`; a
  package without a valid registry signature fails the build.
- New versions wait seven days (Dependabot's cooldown; pick the same when
  updating by hand; `.npmrc` enforces three days there and keeps install scripts
  off). Electron is exempt: its patch releases carry Chromium
  and V8 security backports that no npm advisory lists, and
  `.github/workflows/electron-freshness.yml` fails weekly while a newer
  release of the same major is out; a release stops when that version has been
  out for three days.
- Packages whose code ends up in the app belong in `dependencies`, also when
  only Vite reads them: the licence notices, the SBOM and the audit gate go by
  that.
- Python tools that run in a job holding a token are installed from a
  hash-pinned lock with `--require-hashes`
  (`training/requirements-publish.in` → `requirements-publish.txt`, compiled
  with pip-compile as that file describes).
- Dependabot raises single pins of the training locks without resolving them.
  When `training/check_locks.sh` fails on its PR (CI, job `training`), do not
  merge it: recompile the locks as their headers describe.
- Keep dependency-review checks on incoming PRs.
- GitHub Actions are referenced by full version tag and locked to a commit in
  `.github/workflows/actions.lock`. After changing any `uses:`, run
  `gh actions-lock` (extension `github/gh-actions-lock`), commit both files
  together and never edit the lockfile by hand; review a changed commit like
  any dependency update. Grant actions the minimum
  permissions they need. The repository enforces pinning and allows only
  GitHub-owned actions plus `ossf/scorecard-action`; a new third-party action
  has to be added to that allowlist in the repository settings first.
- Dependabot version and security updates are enabled
  (`.github/dependabot.yml`). Review its PRs with the same checks; keep
  native-module rebuilds in mind for Electron, `better-sqlite3`,
  `onnxruntime-node` and `sharp` bumps.
