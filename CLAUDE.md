# Coding agent instructions

## Project scope

Dealership Risk Mapping is a local, single-user Electron application. The
renderer is untrusted web content, the preload is a narrow typed bridge, and
the main process owns filesystem, network, database, and native-module access.
Read the relevant skill in `.claude/skills/` before changing a governed area.
Renderer UI follows one shadcn/ui system: read `docs/ui-system.md` (skill
`ui-system`) before adding or changing pages, dialogs, panels or texts.

## Non-negotiable boundaries

- Keep `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`.
- Every IPC channel needs a constant, a Zod request/response schema, a main
  handler, and a typed preload method. Validate the sender and payload in the
  main process; never use unchecked casts at the IPC boundary.
- Never commit API keys, customer/dealership data, ONNX model binaries, or
  generated build output. The one exception is `datasets/`: public sample
  portfolios from OpenStreetMap (ODbL 1.0, see `datasets/README.md`).
- Keep external URLs and Electron navigation allowlisted and validate custom
  provider URLs before fetching.
- Preserve provenance, confidence, limitations, and fallback information in
  risk calculations.

## Development workflow

Run from `desktop-app/`:

```bash
npm ci
npm run rebuild
npm run typecheck
npm run lint
npm run format:check
npm test
npm run test:coverage
npm run build
npm run test:e2e
```

Native dependencies (`better-sqlite3`, `onnxruntime-node`, and `sharp`) must be
rebuilt after dependency or Electron changes. Update the lockfile together
with `package.json` and run `npm audit` for dependency changes.

## Training studio

When asked to start the training studio ("starte das Trainingsstudio",
"start the training studio") or to fine-tune the vehicle detector, follow
`.claude/skills/training-studio/SKILL.md`. In short: `training/start_studio.sh`
sets up the Python venv, Node packages and the studio UI build, then serves
the studio on `http://127.0.0.1:8770`.

## Pull requests and releases

- Keep changes focused and update tests and documentation together.
- The repository owner (GitHub: `JanisKre`) is an admin and has explicitly
  authorised pushing directly to `main`. When working for the owner, commit
  and push straight to `main` instead of creating a feature branch or PR,
  after typecheck, lint, tests, and build pass. Do not modify security
  controls or branch-protection settings to make a check pass.
- Some rules on `main` and on release tags have no bypass, not even for the
  owner (`.github/rulesets/README.md`): no force-push, no deletion, linear
  history; `v*` and `model-*` tags cannot be moved or deleted. Push
  fast-forward commits only (rebase onto `origin/main`, never merge), and
  check a tag before pushing it, because it cannot be taken back. A push
  that these rules reject is reported to the owner, not worked around.
  Rulesets, environments and Actions settings are changed only when the
  owner asks for it, and the files in `.github/rulesets/` change with them.
- The owner runs the app from the main checkout, which git does not update
  when a worktree pushes. After every successful push to `main`, run
  `desktop-app/scripts/update-local-app.sh` (it fast-forwards the main
  checkout, installs and rebuilds native modules only when the lockfile
  changed, and builds). If it reports that the app is running, tell the
  owner to restart it, or run it with `--restart` when they agree. If it
  stops because the main checkout is dirty or not on `main`, report that and
  leave the checkout alone.
- Use the PR template and explain user impact, risk, and verification.
- Releases are tag-driven. Generate checksums, the SBOM, and build provenance;
  code signing is optional until certificates are available.
- Dependabot is enabled (`.github/dependabot.yml`, plus Dependabot alerts and
  security updates in the repository settings). It runs monthly with a
  cooldown and groups updates into few PRs; keep it that way rather than
  adding per-package PRs. Review its PRs like any other dependency change and
  do not disable it.

## Data and risk-model changes

Risk-model changes require a short methodology note, deterministic fixtures or
tests, and a clear statement of data sources and limitations. Do not present a
screening estimate as an engineering, legal, or insurance decision without
the appropriate qualification.
